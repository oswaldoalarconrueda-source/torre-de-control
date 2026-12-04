-- Guías con problema del proveedor (pedido del dueño, 3-dic-2026): guías que el proveedor despachó mal o tarde. Se vigilan
-- y, si se devuelven, hay que cobrarle al proveedor el flete y el CPA. Las guías se cargan aparte (no van en el repositorio).
create table if not exists public.guias_proveedor (
  cuenta text not null references public.effi_accounts(slug),
  guia text not null,
  motivo text,
  orden bigint, -- orden de venta y día en que entró el pedido (para el CPA de ese día)
  fecha_pedido date,
  creado_en timestamptz not null default now(),
  avisado_en timestamptz,
  cobrada_en timestamptz,
  cobrada_por text,
  cobrada_flete numeric,
  cobrada_cpa numeric,
  primary key (cuenta, guia)
);
alter table public.guias_proveedor enable row level security;

-- Flete: lo que Effi descontó en la wallet por la devolución (ida + devolución); mientras no lo descuente, el de la guía.
-- CPA: gasto de publicidad ÷ pedidos del país el día en que entró la orden (el mismo CPA real del correo diario).
create or replace function public.guias_proveedor_calculo()
 returns table (cuenta text, guia text, motivo text, proveedor text, producto text, cliente text, ciudad text, transportadora text, orden bigint,
   fecha date, valor numeric, est integer, estado text, estado_transportadora text, cambio timestamptz, vigente boolean, devuelta boolean,
   flete numeric, flete_real boolean, cpa numeric, avisado_en timestamptz, cobrada_en timestamptz, cobrada_por text)
 language sql
 stable security definer
 set search_path to ''
as $function$
  select p.cuenta, p.guia, p.motivo, g.nombre_empresa_proveedor, btrim(g.contenido, ' .'), g.nombre_destinatario, g.nombre_ciudad_destinatario,
    btrim(replace(split_part(g.nombre_transportadora, '|', 1), 'EFFI', '')), p.orden, p.fecha_pedido, g.valor_recaudo, g.est_guia_efficommerce,
    g.estado_efficommerce, g.estado, g.ultimo_cambio_estado, g.vigente is not false and g.fecha_anular is null,
    coalesce(g.est_guia_efficommerce = 5, false) or w.flete is not null,
    coalesce(p.cobrada_flete, w.flete, g.valor_flete), w.flete is not null,
    coalesce(p.cobrada_cpa, round((select sum(x.monto_cop) from public.app_publicidad_diaria x where x.cuenta = p.cuenta and x.fecha = p.fecha_pedido)
      / nullif((select sum(y.pedidos) from public.v_pedidos_dia y where y.cuenta = p.cuenta and y.fecha = p.fecha_pedido), 0))),
    p.avisado_en, p.cobrada_en, p.cobrada_por
  from public.guias_proveedor p
  left join lateral (select * from public.effi_guias gg where gg.cuenta = p.cuenta and gg.guia = p.guia order by gg.fecha_trans desc limit 1) g on true
  left join lateral (select nullif(-sum(m.valor), 0) as flete from public.effi_wallet m
    where m.cuenta = p.cuenta and m.guia_inicial = p.guia and m.t_movimiento = 9 and m.vigente is not false) w on true;
$function$;

-- Para sumar guías a la lista: busca su orden y el día del pedido.
create or replace function public.guias_proveedor_agregar(p_cuenta text, p_guias text[], p_motivo text default null)
 returns integer
 language sql
 security definer
 set search_path to ''
as $function$
  with nuevas as (
    insert into public.guias_proveedor (cuenta, guia, motivo, orden, fecha_pedido)
    select g.cuenta, g.guia, p_motivo, o.id, ((coalesce(o.fecha_orden, g.fecha_trans) at time zone 'UTC') + make_interval(mins => a.tz_offset_min))::date
    from public.effi_guias g
    join public.effi_accounts a on a.slug = g.cuenta
    left join public.auto_ordenes o on o.cuenta = g.cuenta and o.guia = g.guia
    where g.cuenta = p_cuenta and g.guia = any (p_guias)
    on conflict do nothing returning 1)
  select count(*)::int from nuevas;
$function$;

-- Para la pantalla: solo quien ve el dinero de la tienda.
create or replace function public.guias_proveedor_lista()
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  select coalesce(jsonb_agg(to_jsonb(c) order by (c.devuelta and c.cobrada_en is null) desc, c.cobrada_en is null desc, c.fecha, c.guia), '[]'::jsonb)
  from public.guias_proveedor_calculo() c
  where c.cuenta = any (public.app_cuentas_visibles('dinero'));
$function$;

-- «Ya se cobró» deja fijos el flete y el CPA con que se cobró; se puede deshacer.
create or replace function public.guia_proveedor_cobrada(p_cuenta text, p_guia text, p_cobrada boolean)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare c record;
begin
  if not coalesce(p_cuenta = any (public.app_cuentas_visibles('dinero')), false) then raise exception 'No tienes permiso en esta tienda'; end if;
  select * into c from public.guias_proveedor_calculo() x where x.cuenta = p_cuenta and x.guia = p_guia;
  if not found then raise exception 'La guía % no está en la lista', p_guia; end if;
  if p_cobrada and not c.devuelta then raise exception 'La guía % todavía no está devuelta', p_guia; end if;
  update public.guias_proveedor set
    cobrada_en = case when p_cobrada then now() end, cobrada_por = case when p_cobrada then (select auth.jwt()->>'email') end,
    cobrada_flete = case when p_cobrada then c.flete end, cobrada_cpa = case when p_cobrada then c.cpa end
  where cuenta = p_cuenta and guia = p_guia;
end $function$;

-- Aviso al celular del dueño apenas una se devuelve (una sola vez por guía).
create or replace function public.alerta_guias_proveedor()
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare c record; n int := 0;
begin
  for c in select * from public.guias_proveedor_calculo() x where x.devuelta and x.avisado_en is null and x.cobrada_en is null loop
    perform public.push_avisar('guia_proveedor', '💸 Guía devuelta: cobrar a ' || coalesce(c.proveedor, 'el proveedor'),
      'Guía ' || c.guia || ' · ' || coalesce(c.ciudad, '') || ' · flete $' || replace(to_char(coalesce(c.flete, 0), 'FM999,999,999'), ',', '.')
        || coalesce(' + CPA $' || replace(to_char(c.cpa, 'FM999,999,999'), ',', '.'), ''), '/sin-liquidar#cobro-proveedor');
    update public.guias_proveedor set avisado_en = now() where cuenta = c.cuenta and guia = c.guia;
    n := n + 1;
  end loop;
  return n;
end $function$;

revoke all on function public.guias_proveedor_calculo() from public, anon, authenticated;
revoke all on function public.guias_proveedor_agregar(text, text[], text) from public, anon, authenticated;
revoke all on function public.alerta_guias_proveedor() from public, anon, authenticated;
revoke all on function public.guias_proveedor_lista() from public, anon;
revoke all on function public.guia_proveedor_cobrada(text, text, boolean) from public, anon;
grant execute on function public.guias_proveedor_lista() to authenticated;
grant execute on function public.guia_proveedor_cobrada(text, text, boolean) to authenticated;

select cron.schedule('alerta-guias-proveedor', '3-59/10 * * * *', $cron$ select public.alerta_guias_proveedor(); $cron$);
