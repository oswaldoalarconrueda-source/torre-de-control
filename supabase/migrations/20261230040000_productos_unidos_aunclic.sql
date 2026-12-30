-- Productos de A un clic que estaban con dos nombres: la publicidad en uno y las ventas en otro (dueño, 30-dic-2026)

-- Honduras: los kits de pestañas de 2 y 4 pares son un solo producto
insert into public.prod_alias (cuenta, patron, producto, prioridad)
select 'AUNCLIC_HN', '^PESTANAS MAGNETICAS SIN PEGAMENTO', 'Pestañas Magnéticas Sin Pegamento', 40
where not exists (select 1 from public.prod_alias a where a.cuenta = 'AUNCLIC_HN' and a.patron = '^PESTANAS MAGNETICAS SIN PEGAMENTO');

update public.prod_campana_asignada set producto = 'Pestañas Magnéticas Sin Pegamento'
where cuenta = 'AUNCLIC_HN' and producto like 'Pestañas Magnéticas Sin Pegamento – Kit%';

-- Guatemala: crema morada y crema Nida
insert into public.prod_unificar (cuenta, desde, hacia)
select v.cuenta, v.desde, v.hacia
from (values
  ('AUNCLIC_GT', 'Crema Morada Blanqueador Dental', 'Crema Dental Morada'),
  ('AUNCLIC_GT', 'Crema Coreana Nida', 'Crema Nida')) v(cuenta, desde, hacia)
where not exists (select 1 from public.prod_unificar u where u.cuenta = v.cuenta and u.desde = v.desde);

-- Guatemala: los parches de cuero son un solo producto en Dropi, Effi y Smart
insert into public.prod_unificar (cuenta, desde, hacia)
select v.cuenta, v.desde, v.hacia
from (values
  ('AUNCLIC_GT', 'Parche De Cuero Adhesivo', 'Parche De Cuero Negro Yarda * Media Yarda'),
  ('AUNCLIC_GT', 'Repara Cuero - Repara Sin Cambiar Muebles', 'Parche De Cuero Negro Yarda * Media Yarda')) v(cuenta, desde, hacia)
where not exists (select 1 from public.prod_unificar u where u.cuenta = v.cuenta and u.desde = v.desde);

update public.prod_campana_asignada set producto = 'Parche De Cuero Negro Yarda * Media Yarda'
where cuenta = 'AUNCLIC_GT' and producto = 'Parche De Cuero Adhesivo';

-- Guatemala: la campaña «TALADRO WS V1» vende el de doble batería
update public.prod_campana_asignada set producto = 'Taladro Doble Bateria'
where cuenta = 'AUNCLIC_GT' and campana = 'TALADRO WS V1';

-- Honduras: Lingo Leap estaba con dos nombres
insert into public.prod_alias (cuenta, patron, producto, prioridad)
select 'AUNCLIC_HN', '^JOYSPRING LINGO LEAP', 'Joyspring Lingo Leap Herbal', 40
where not exists (select 1 from public.prod_alias a where a.cuenta = 'AUNCLIC_HN' and a.patron = '^JOYSPRING LINGO LEAP');

update public.prod_campana_asignada set producto = 'Joyspring Lingo Leap Herbal'
where cuenta = 'AUNCLIC_HN' and producto like 'Joyspring Lingo Leap Herbal —%';
