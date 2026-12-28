-- Lista de productos históricos más rápida (28-dic-2026): el nombre del producto de los pedidos de Dropi, Drop y Smart se
-- resuelve una vez por nombre y no una vez por pedido (Honduras: 4,5 s → 0,1 s). El resultado es idéntico.
do $$
declare src text; nuevo text;
begin
  src := pg_get_functiondef('public.prod_productos_historicos(text)'::regprocedure);
  if src like '%nombres_dropi%' then return; end if;
  nuevo := replace(src, $q$  dropi as (
    select public.prod_nombre(p_cuenta, x.producto) as producto, count(distinct x.orden_id) as guias
    from (select distinct p.orden_id, p.producto from public.dropi_orden_productos p
          where p.cuenta = p_cuenta and (select ok from permitido)) x
    group by 1
  ),$q$, $q$  lineas_dropi as materialized (
    select distinct p.orden_id, p.producto from public.dropi_orden_productos p
    where p.cuenta = p_cuenta and (select ok from permitido)
  ),
  nombres_dropi as materialized (
    select n.nombre, public.prod_nombre(p_cuenta, n.nombre) as producto from (select distinct producto as nombre from lineas_dropi) n
  ),
  dropi as (
    select nm.producto, count(distinct l.orden_id) as guias
    from lineas_dropi l join nombres_dropi nm on nm.nombre is not distinct from l.producto
    group by 1
  ),$q$);
  if nuevo = src then raise exception 'prod_productos_historicos cambió: revisar antes de aplicar'; end if;
  execute nuevo;
end $$;
