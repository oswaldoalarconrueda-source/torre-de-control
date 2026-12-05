-- Colombia, pedido del dueño (4-dic-2026): el flete se cotiza en Effi ANTES de hacer la guía. Si queda en la regla de flete alto
-- (recaudo menor de $150.000 y flete mayor de $30.000), ValerIA no la hace: la deja en el filtro «Flete alto» con lo que cobra
-- cada transportadora y una persona decide. El control de guías ya hechas (auto_flete_alertas) sigue como respaldo.
create table public.auto_flete_previo (
  cuenta text not null,
  tipo text not null check (tipo in ('orden', 'remision')),  -- 'remision': remisión sin orden de venta (no sale en la lista de órdenes)
  sucursal integer not null,
  id bigint not null,
  transportadora integer not null,   -- la que iba a usar el agente (id de la empresa en Effi)
  flete numeric not null,
  recaudo numeric not null,
  ciudad_id integer not null,
  ciudad text,
  cliente text,
  opciones jsonb not null default '[]'::jsonb,  -- [{id, nombre, flete, dias}] de las transportadoras habilitadas
  creado_en timestamptz not null default now(),
  decision text check (decision in ('aprobada', 'descartada')),
  decision_por text,
  decision_en timestamptz,
  primary key (cuenta, tipo, sucursal, id)
);
alter table public.auto_flete_previo enable row level security;

-- Los montos de la regla (pesos colombianos). Son los mismos de auto_guias_flete_alto: si cambian, cambian en los dos.
create or replace function public.auto_flete_limites(p_cuenta text) returns jsonb
language sql immutable set search_path = '' as $$
  select case when p_cuenta = 'TIENDA_CO' then jsonb_build_object('flete', 30000, 'recaudo', 150000) end;
$$;

-- Retener: queda el registro y la orden vuelve a estar libre, sin tocar su plan ni su estado.
create or replace function public.auto_flete_retener(p_cuenta text, p_tipo text, p_sucursal integer, p_id bigint, p_datos jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.auto_flete_previo (cuenta, tipo, sucursal, id, transportadora, flete, recaudo, ciudad_id, ciudad, cliente, opciones)
  values (p_cuenta, p_tipo, p_sucursal, p_id, (p_datos->>'transportadora')::int, (p_datos->>'flete')::numeric, (p_datos->>'recaudo')::numeric,
    (p_datos->>'ciudad_id')::int, p_datos->>'ciudad', p_datos->>'cliente', coalesce(p_datos->'opciones', '[]'::jsonb))
  on conflict (cuenta, tipo, sucursal, id) do update set transportadora = excluded.transportadora, flete = excluded.flete,
    recaudo = excluded.recaudo, ciudad_id = excluded.ciudad_id, ciudad = excluded.ciudad, cliente = excluded.cliente,
    opciones = excluded.opciones, creado_en = now(), decision = null, decision_por = null, decision_en = null;
  if p_tipo = 'orden' then
    update public.auto_ordenes set decision = null, decision_en = null
    where cuenta = p_cuenta and sucursal = p_sucursal and id = p_id and decision = 'ejecutar';
  end if;
end $$;

-- Al empezar cada corrida: se borra la retención de la orden a la que le cambiaron la ciudad o el total (se vuelve a
-- cotizar), y se devuelven las que el agente no debe tocar.
create or replace function public.auto_fletes_previos(p_cuenta text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  delete from public.auto_flete_previo f using public.auto_ordenes o
  where f.cuenta = p_cuenta and f.tipo = 'orden' and f.decision is null
    and o.cuenta = f.cuenta and o.sucursal = f.sucursal and o.id = f.id and o.guia is null and o.plan->'guia' is not null
    and ((o.plan->'guia'->'id_ciudad_destinatario'->>0)::int is distinct from f.ciudad_id
      or (o.plan->'resumen'->>'total')::numeric is distinct from f.recaudo);
  return coalesce((select jsonb_agg(jsonb_build_object('tipo', tipo, 'sucursal', sucursal, 'id', id, 'decision', decision, 'transportadora', transportadora))
    from public.auto_flete_previo where cuenta = p_cuenta and creado_en > now() - interval '31 days'), '[]'::jsonb);
end $$;

-- «Ejecutar» sobre una orden retenida es la aprobación de esa persona (la marca auto-convertir).
create or replace function public.auto_flete_previo_aprobada(p_cuenta text, p_sucursal integer, p_id bigint, p_por text)
returns void language sql security definer set search_path = '' as $$
  update public.auto_flete_previo set decision = 'aprobada', decision_por = p_por, decision_en = now()
  where cuenta = p_cuenta and tipo = 'orden' and sucursal = p_sucursal and id = p_id and decision is null;
$$;
revoke all on function public.auto_flete_limites(text) from public, anon, authenticated;
revoke all on function public.auto_flete_retener(text, text, integer, bigint, jsonb) from public, anon, authenticated;
revoke all on function public.auto_fletes_previos(text) from public, anon, authenticated;
revoke all on function public.auto_flete_previo_aprobada(text, integer, bigint, text) from public, anon, authenticated;
grant execute on function public.auto_flete_limites(text) to service_role;
grant execute on function public.auto_flete_retener(text, text, integer, bigint, jsonb) to service_role;
grant execute on function public.auto_fletes_previos(text) to service_role;
grant execute on function public.auto_flete_previo_aprobada(text, integer, bigint, text) to service_role;

-- Pantalla: las remisiones sin orden retenidas (las órdenes se marcan en su propia lista con auto_fletes_retenidos).
create or replace function public.auto_fletes_retenidos(p_cuenta text)
returns jsonb language sql stable security definer set search_path = '' as $$
  with f as (
    select f.* from public.auto_flete_previo f
    where f.cuenta = p_cuenta and p_cuenta = any (public.app_cuentas_visibles('automatizacion'))
      and f.decision is null and f.creado_en > now() - interval '31 days'
  )
  select jsonb_build_object(
    'ordenes', coalesce((select jsonb_object_agg(f.sucursal || '-' || f.id, jsonb_build_object('transportadora', f.transportadora,
        'flete', f.flete, 'recaudo', f.recaudo, 'opciones', f.opciones, 'creado_en', f.creado_en))
      from f join public.auto_ordenes o on o.cuenta = f.cuenta and o.sucursal = f.sucursal and o.id = f.id
      where f.tipo = 'orden' and o.guia is null), '{}'::jsonb),
    'remisiones', coalesce((select jsonb_agg(jsonb_build_object('sucursal', f.sucursal, 'id', f.id, 'transportadora', f.transportadora,
        'flete', f.flete, 'recaudo', f.recaudo, 'ciudad', f.ciudad, 'cliente', f.cliente, 'opciones', f.opciones, 'creado_en', f.creado_en) order by f.creado_en desc)
      from f where f.tipo = 'remision' and not exists (select 1 from public.effi_guias g where g.cuenta = f.cuenta and g.t_trans_ref = 4
        and g.sucursal_ref = f.sucursal and g.id_ref = f.id and g.vigente)), '[]'::jsonb));
$$;
revoke all on function public.auto_fletes_retenidos(text) from public, anon;
grant execute on function public.auto_fletes_retenidos(text) to authenticated;

-- Remisión sin orden retenida: hacerle la guía por la transportadora que escoja la persona, o no enviarla.
create or replace function public.auto_flete_previo_decidir(p_cuenta text, p_sucursal integer, p_id bigint, p_transportadora integer)
returns void language plpgsql security definer set search_path = '' as $$
declare v_por text := (select email from auth.users where id = auth.uid());
begin
  if not (p_cuenta = any (public.app_cuentas_visibles('automatizacion'))) then raise exception 'No tienes permiso en este país'; end if;
  if p_transportadora is not null and not exists (
    select 1 from public.auto_config c where c.cuenta = p_cuenta and c.reglas->'transportes' ? p_transportadora::text) then
    raise exception 'Esa transportadora no está entre las que usa este país'; end if;
  update public.auto_flete_previo set decision = case when p_transportadora is null then 'descartada' else 'aprobada' end,
    transportadora = coalesce(p_transportadora, transportadora), decision_por = v_por, decision_en = now()
  where cuenta = p_cuenta and tipo = 'remision' and sucursal = p_sucursal and id = p_id and decision is null;
  if not found then raise exception 'Esta remisión ya no está pendiente por flete alto'; end if;
  perform public.auto_evento(p_cuenta, null, null, 'guia', null, 'Remisión ' || p_id || ': '
    || case when p_transportadora is null then 'no se envía por flete alto' else 'flete alto aprobado, ValerIA hace la guía' end
    || ' (' || coalesce(v_por, 'una persona') || ')');
end $$;
revoke all on function public.auto_flete_previo_decidir(text, integer, bigint, integer) from public, anon;
grant execute on function public.auto_flete_previo_decidir(text, integer, bigint, integer) to authenticated;
