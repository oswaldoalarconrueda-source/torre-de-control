-- Wallet en vivo, billeteras de Drop:
-- 1) «Retiros pendientes de pesos y cuenta» solo lista los que aún no tienen sus pesos en app_flujo_retiros (antes listaba todos).
-- 2) El saldo parte del último del archivo de billetera y suma lo que llegó después por la API (antes se quedaba congelado).
-- 3) Un retiro ya registrado que el archivo todavía no trae se resta del saldo; al cargar el archivo, manda el del archivo.
do $mig$
declare
  d text := pg_get_functiondef('public.wallet_en_vivo(text[])'::regprocedure);
  v text;
begin
  v := replace(d,
$a$      (x.fecha - make_interval(mins => c.tz_offset_min)) at time zone 'UTC' as f
    from c join public.dropi_cartera x on x.cuenta = c.slug
    where c.es_drop
  )$a$,
$b$      (x.fecha - make_interval(mins => c.tz_offset_min)) at time zone 'UTC' as f,
      x.concepto = 'retiro' and exists (select 1 from public.app_flujo_retiros r
        where 'AUNCLIC_' || r.pais = c.slug and 'Solicitud ' || r.solicitud = x.concepto_retiro and r.valor_cop is not null) as con_pesos
    from c join public.dropi_cartera x on x.cuenta = c.slug
    where c.es_drop
    union all
    select c.slug, -r.id::bigint, -r.valor, 'retiro', 'Solicitud ' || r.solicitud, null, null, null,
      (r.fecha::timestamp + interval '12 hours' - make_interval(mins => c.tz_offset_min)) at time zone 'UTC', r.valor_cop is not null
    from c join public.app_flujo_retiros r on 'AUNCLIC_' || r.pais = c.slug
    where c.es_drop and r.solicitud is not null
      and not exists (select 1 from public.dropi_cartera y where y.cuenta = c.slug and y.concepto = 'retiro' and y.concepto_retiro = 'Solicitud ' || r.solicitud)
  )$b$);
  if v = d then raise exception 'No se encontró el bloque dc'; end if;
  d := v;
  v := replace(d,
$a$(select d.monto_previo + d.valor from dc d where d.slug = c.slug and d.monto_previo is not null order by d.f desc, d.id desc limit 1) as saldo$a$,
$b$(select u.s + coalesce((select sum(d.valor) from dc d where d.slug = c.slug and d.f > u.f), 0)
        from (select d.monto_previo + d.valor as s, d.f from dc d where d.slug = c.slug and d.monto_previo is not null order by d.f desc, d.id desc limit 1) u) as saldo$b$);
  if v = d then raise exception 'No se encontró el saldo'; end if;
  d := v;
  v := replace(d, $a$when 'retiro' then 'Retiro (pendiente de pesos y cuenta)'$a$,
    $b$when 'retiro' then case when d.con_pesos then 'Retiro' else 'Retiro (pendiente de pesos y cuenta)' end$b$);
  if v = d then raise exception 'No se encontró el texto del retiro'; end if;
  d := v;
  v := replace(d, $a$from dc d where d.slug = c.slug and d.concepto = 'retiro')$a$,
    $b$from dc d where d.slug = c.slug and d.concepto = 'retiro' and not d.con_pesos)$b$);
  if v = d then raise exception 'No se encontró la lista de retiros'; end if;
  execute v;
end $mig$;
