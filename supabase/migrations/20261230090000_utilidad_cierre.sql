-- % cerrado de cada período de Utilidad (dueño, 30-dic-2026): de los pedidos despachados en el período, cuántos ya terminaron en
-- plata (recaudo o ganancia pagada, flete de devolución ya descontado, o indemnización). Sin anuladas ni canceladas.
create or replace function public.utilidad_cierre(p_cuentas text[], p_desde date, p_hasta date)
returns jsonb language sql stable security definer set search_path to '' set "TimeZone" to 'UTC' as $$
  with c as (select unnest(p_cuentas) as cuenta intersect select unnest(public.app_cuentas_visibles())),
  x as (
    select v.fecha_local as fecha,
      (coalesce(w.recaudo, 0) <> 0 or coalesce(w.flete_dev, 0) <> 0 or coalesce(w.indemnizacion, 0) <> 0) as cerrado
    from public.v_guias v
    left join public.effi_mv_guia_wallet w on w.cuenta = v.cuenta and w.guia = v.guia
    where v.cuenta in (select cuenta from c) and not v.anulada and v.estado_u <> 'CANCELADA'
      and v.fecha_trans >= p_desde::timestamptz - interval '1 day' and v.fecha_trans < p_hasta::timestamptz + interval '2 days'
      and v.fecha_local between p_desde and p_hasta
    union all
    select o.fecha, (o.ganancia_cartera is not null or o.flete_dev_cartera is not null)
    from public.v_dropi_ordenes o
    where o.cuenta in (select cuenta from c) and o.fecha between p_desde and p_hasta and o.estado_u <> 'EXCLUIDA'
  )
  select coalesce(jsonb_object_agg(mes, jsonb_build_object('total', total, 'cerrados', cerrados)), '{}'::jsonb)
  from (select to_char(fecha, 'YYYY-MM') as mes, count(*) as total, count(*) filter (where cerrado) as cerrados from x group by 1) m;
$$;
revoke all on function public.utilidad_cierre(text[], date, date) from public, anon;
grant execute on function public.utilidad_cierre(text[], date, date) to authenticated;
