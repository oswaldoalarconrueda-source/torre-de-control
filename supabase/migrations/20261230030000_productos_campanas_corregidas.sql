-- Correcciones de producto pedidas por el dueño (30-dic-2026). Solo reglas por tienda: no cambia el total de ningún país.
insert into public.prod_campana_reglas (cuenta, patron, producto, prioridad, nota)
select v.* from (values
  ('AUNCLIC_GT', 'MELAXIN', 'Dr. Melaxin Peel Shot', 10, 'El spray de cúrcuma es el mismo Peel Shot, no Funrich'),
  ('TIENDA_CO', 'RINON', 'Vino Rompe Cálculos', 20, 'En Colombia Stone Disolver no se vende: esa campaña vende el Vino')
) v(cuenta, patron, producto, prioridad, nota)
where not exists (select 1 from public.prod_campana_reglas r where r.cuenta = v.cuenta and r.patron = v.patron);

insert into public.prod_alias (cuenta, patron, producto, prioridad)
select v.* from (values
  ('TIENDA_CO', 'VITAL ?DROPS?', 'Amua Vital Drops', 40),
  ('AUNCLIC_SV', 'MELAXIN', 'Dr Melaxin Peel Shot®', 40)
) v(cuenta, patron, producto, prioridad)
where not exists (select 1 from public.prod_alias a where a.cuenta = v.cuenta and a.patron = v.patron);

-- «DTENAJE LANDING» es Drenaje mal escrito
update public.prod_campana_asignada set producto = 'Drenaje Linfático', asignado_en = now()
where cuenta = 'TIENDA_EC' and campana like '%DTENAJE LANDING%' and producto = 'Aguaje Complex 3-1';

-- «DRENAJE VINO» es publicidad del Drenaje con un anuncio de vino (dueño, 30-dic-2026)
insert into public.prod_campana_reglas (cuenta, patron, producto, prioridad, nota)
select 'TIENDA_CO', 'DRENAJE VINO', 'Drenaje Linfático', 10, 'Anuncio de vino del Drenaje, no es el Vino Rompe Cálculos'
where not exists (select 1 from public.prod_campana_reglas r where r.cuenta = 'TIENDA_CO' and r.patron = 'DRENAJE VINO');
