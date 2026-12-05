-- Wallet en vivo (pedido del dueño, 4-dic-2026): ingresos día a día por billetera y tasa de hoy para el equivalente en dólares o pesos.
-- entro = lo que suma la wallet ese día (recaudos, indemnizaciones, ventas de proveeduría, ganancias de Others), sin retiros
--   rechazados, transferencias entre wallets ni reversiones, que no son ingresos.
-- neto  = lo que quedó ese día después de producto, fletes y devoluciones, sin retiros ni transferencias (igual que Flujo de Caja).
-- cop   = pesos por cada unidad de la moneda del país, con la tasa de ese día. Día según la hora del país.
create or replace function public.wallet_ingresos_diarios(p_desde date, p_hasta date)
returns jsonb language sql stable security definer set search_path to '' set work_mem to '16MB' as $function$
  with c as materialized (
    select a.slug, a.tz_offset_min as tz, a.empresa_id is null as es_drop
    from public.effi_accounts a
    where a.tipo in ('tienda', 'proveeduria') and a.activa and a.slug = any (public.app_cuentas_visibles('dinero'))
  ), m as (
    select w.cuenta, 'effi' as origen, ((w.fecha_trans at time zone 'UTC') + make_interval(mins => c.tz))::date as fecha, w.valor,
      w.valor > 0 and w.vigente is not false and coalesce(w.t_movimiento, 0) not in (34, 35) as ingreso
    from c join public.effi_wallet w on w.cuenta = c.slug
    where not c.es_drop
      and w.fecha_trans >= p_desde::timestamp at time zone 'UTC' and w.fecha_trans < (p_hasta + 2)::timestamp at time zone 'UTC'
      -- 18, 31 y 36: retiros y su comisión · 40 y 41: transferencias entre wallets · 35 con ese origen: retiro rechazado.
      and coalesce(w.t_movimiento, 0) not in (18, 31, 36, 40, 41)
      and not (w.t_movimiento = 35 and w.tipo_origen = 'Rechazar solicitud de retiro de Wallet')
    union all
    select x.cuenta, case when x.descripcion like '%(Smart Commerce%' then 'smart' when c.es_drop then 'drop' else 'dropi' end,
      x.fecha::date, x.valor, x.valor > 0
    from c join public.dropi_cartera x on x.cuenta = c.slug
    where x.fecha >= p_desde and x.fecha < p_hasta + 1 and x.concepto not in ('retiro', 'transferencia', 'recarga')
      and (coalesce(x.descripcion, '') not like '%(Smart Commerce%' or x.descripcion like '%billetera real%'
        or not exists (select 1 from public.dropi_cartera y where y.cuenta = x.cuenta and y.descripcion like '%(Smart Commerce, billetera real%'))
  ), d as (
    select cuenta, origen, fecha, coalesce(sum(valor) filter (where ingreso), 0) as entro, sum(valor) as neto
    from m where fecha between p_desde and p_hasta group by 1, 2, 3
  ), hoy as (select (now() at time zone 'America/Bogota')::date as f)
  select jsonb_build_object(
    'tasa_fecha', (select max(t.fecha) from public.app_trm_dia t, hoy where t.fecha <= hoy.f),
    'usd_cop', (select t.usd_cop from public.app_trm_dia t, hoy where t.fecha <= hoy.f order by t.fecha desc limit 1),
    'cop_por_unidad', (select jsonb_object_agg(c.slug, 1000000 / nullif(public.app_cop_a_local_dia(c.slug, 1000000, hoy.f), 0)) from c, hoy),
    'dias', coalesce((select jsonb_agg(jsonb_build_object('cuenta', d.cuenta, 'origen', d.origen, 'fecha', d.fecha, 'entro', d.entro, 'neto', d.neto,
        'cop', 1000000 / nullif(public.app_cop_a_local_dia(d.cuenta, 1000000, d.fecha), 0)) order by d.fecha, d.cuenta) from d), '[]'::jsonb));
$function$;
revoke all on function public.wallet_ingresos_diarios(date, date) from public, anon;
grant execute on function public.wallet_ingresos_diarios(date, date) to authenticated;
