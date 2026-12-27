-- Recargo de la tarjeta sobre las compras de Meta (Davivienda, 2 %) como parte de la publicidad de cada país y producto
-- (decisión del dueño, 27-dic-2026: «se le carga al producto»). El total de cada mes es el de app_pub_recargos; se reparte
-- según lo que esa tarjeta le pagó a cada cuenta publicitaria (app_pub_pagos) y, dentro de la cuenta, según el gasto de
-- cada día, país y campaña. No cambia kpi_utilidad ni productos_datos: la web lo suma aparte.
create or replace function public.app_recargo_factores()
returns table(sociedad text, mes date, tarjeta text, banco text, pct numeric, cuenta_ads text, factor numeric)
language sql stable security definer set search_path to ''
as $function$
  with g as (
    select e.sociedad, date_trunc('month', d.fecha)::date as mes, d.cuenta_ads, sum(d.monto_cop) as gasto
    from public.app_publicidad_diaria d join public.effi_accounts e on e.slug = d.cuenta
    group by 1, 2, 3 having sum(d.monto_cop) > 0
  ),
  p as (
    select x.sociedad, x.mes, x.tarjeta, x.cuenta_ads, sum(coalesce(x.monto_banco, 0) + coalesce(x.monto_aviso, 0)) as pagado
    from public.app_pub_pagos x where x.moneda = 'COP' group by 1, 2, 3, 4
  ),
  w as (
    select r.sociedad, r.mes, r.tarjeta, r.banco, r.pct, r.recargo, g.cuenta_ads, g.gasto, coalesce(p.pagado, 0) as pagado
    from public.app_pub_recargos r
    join g on g.sociedad = r.sociedad and g.mes = r.mes
    left join p on p.sociedad = r.sociedad and p.mes = r.mes and p.tarjeta = r.tarjeta and p.cuenta_ads = g.cuenta_ads
  ),
  -- Si una tarjeta no tiene pagos por cuenta publicitaria ese mes, se reparte por el gasto de todas las cuentas.
  z as (
    select w.*, case when sum(w.pagado) over (partition by w.sociedad, w.mes, w.tarjeta) > 0 then w.pagado else w.gasto end as peso from w
  )
  select z.sociedad, z.mes, z.tarjeta, z.banco, z.pct, z.cuenta_ads,
    z.recargo * z.peso / sum(z.peso) over (partition by z.sociedad, z.mes, z.tarjeta) / z.gasto
  from z;
$function$;
revoke all on function public.app_recargo_factores() from public, anon, authenticated;

create or replace function public.publicidad_recargo(p_cuentas text[], p_desde date, p_hasta date)
returns table(cuenta text, mes date, tarjeta text, banco text, pct numeric, cop numeric, local numeric, local_dia numeric)
language sql stable security definer set search_path to ''
as $function$
  select d.cuenta, f.mes, f.tarjeta, f.banco, f.pct, sum(d.monto_cop * f.factor),
    public.app_cop_a_local(d.cuenta, sum(d.monto_cop * f.factor), f.mes),
    sum(public.app_cop_a_local_dia(d.cuenta, d.monto_cop * f.factor, d.fecha))
  from public.app_publicidad_diaria d
  join public.effi_accounts e on e.slug = d.cuenta
  join public.app_recargo_factores() f on f.sociedad = e.sociedad and f.mes = date_trunc('month', d.fecha)::date and f.cuenta_ads = d.cuenta_ads
  where d.fecha between p_desde and p_hasta and f.factor > 0
    and d.cuenta = any (public.app_cuentas_visibles()) and (p_cuentas is null or d.cuenta = any (p_cuentas))
  group by 1, 2, 3, 4, 5;
$function$;
revoke all on function public.publicidad_recargo(text[], date, date) from public, anon;
grant execute on function public.publicidad_recargo(text[], date, date) to authenticated, service_role;

-- Lo mismo por día y producto (producto nulo: campaña sin identificar o gasto sin detalle por campaña).
create or replace function public.publicidad_recargo_productos(p_cuenta text, p_desde date, p_hasta date)
returns jsonb
language sql stable security definer set search_path to ''
as $function$
  with f as (
    select x.mes, x.cuenta_ads, sum(x.factor) as factor from public.app_recargo_factores() x
    where x.sociedad = (select e.sociedad from public.effi_accounts e where e.slug = p_cuenta) group by 1, 2
  ),
  c as (
    select c.fecha, c.cuenta_ads, c.campana, sum(c.monto_cop) as cop from public.app_publicidad_campanas c
    where c.cuenta = p_cuenta and p_cuenta = any (public.app_cuentas_visibles('resumen')) and c.fecha between p_desde and p_hasta group by 1, 2, 3
  ),
  cp as (select x.campana, public.prod_de_campana(p_cuenta, x.campana) as producto from (select distinct campana from c) x),
  t as (
    select c.fecha, c.cuenta_ads, cp.producto, c.cop from c join cp using (campana)
    union all
    select d.fecha, d.cuenta_ads, null, sum(d.monto_cop) - coalesce((select sum(c.cop) from c where c.fecha = d.fecha and c.cuenta_ads = d.cuenta_ads), 0)
    from public.app_publicidad_diaria d
    where d.cuenta = p_cuenta and p_cuenta = any (public.app_cuentas_visibles('resumen')) and d.fecha between p_desde and p_hasta group by 1, 2
  )
  select coalesce(jsonb_agg(jsonb_build_array(q.fecha, q.producto, q.v) order by q.fecha), '[]'::jsonb)
  from (select t.fecha, t.producto, round(sum(t.cop * f.factor), 2) as v
        from t join f on f.mes = date_trunc('month', t.fecha)::date and f.cuenta_ads = t.cuenta_ads
        group by 1, 2) q where abs(q.v) > 0.005;
$function$;
revoke all on function public.publicidad_recargo_productos(text, date, date) from public, anon;
grant execute on function public.publicidad_recargo_productos(text, date, date) to authenticated, service_role;
