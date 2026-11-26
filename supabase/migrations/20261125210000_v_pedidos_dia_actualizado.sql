-- La vista v_pedidos_dia perdió la columna actualizado_en cuando se sumaron los pedidos de icomfly (23-nov-2026) y la alerta
-- «Despacho bajo» (alerta_despacho, cada 10 min) fallaba desde entonces. Se devuelve la columna; los avisos de días
-- anteriores a hoy se marcan como enviados para no mandar alertas viejas de golpe.
create or replace view public.v_pedidos_dia as
 select cuenta, fecha, (sum(pedidos))::integer as pedidos, max(actualizado_en) as actualizado_en
   from (select app_pedidos_diarios.cuenta, app_pedidos_diarios.fecha, app_pedidos_diarios.pedidos, app_pedidos_diarios.actualizado_en
           from public.app_pedidos_diarios
         union all
         select app_pedidos_plataforma.cuenta, app_pedidos_plataforma.fecha, app_pedidos_plataforma.pedidos, app_pedidos_plataforma.actualizado_en
           from public.app_pedidos_plataforma) x
  group by cuenta, fecha;

insert into public.alerta_enviada (clave, ref)
select 'despacho', p.cuenta || ':' || p.fecha from public.v_pedidos_dia p
where p.fecha >= current_date - 3 and p.fecha < (now() at time zone 'America/Bogota')::date and p.pedidos > 0
on conflict do nothing;
