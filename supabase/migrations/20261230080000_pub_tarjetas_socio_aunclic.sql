-- Los socios de A un clic no podían leer app_pub_tarjetas: en Pagos de publicidad las tarjetas salían «Sin identificar» y las
-- ajenas se sumaban como pagadas por la sociedad. Ahora leen solo las tarjetas que aparecen en los pagos o el flujo de A un clic.
drop policy if exists pub_tarjetas_socio_aunclic on public.app_pub_tarjetas;
create policy pub_tarjetas_socio_aunclic on public.app_pub_tarjetas for select to authenticated using (
  exists (select 1 from public.app_usuarios u where u.user_id = (select auth.uid()) and u.activo and u.rol = 'socio' and 'A un clic' = any (u.sociedades))
  and (exists (select 1 from public.app_pub_pagos p where p.sociedad = 'A un clic' and p.tarjeta = app_pub_tarjetas.tarjeta)
    or exists (select 1 from public.app_flujo_caja f where f.sociedad = 'A un clic' and f.tarjeta = app_pub_tarjetas.tarjeta)));
