-- Historial del Agente más liviano (3-dic-2026). Abrir una semana de Colombia en la pantalla del Agente coincidió con un
-- reinicio de la base: auto_lista y auto_fabrica tardaban de 8 a 12 s, y la pantalla las volvía a pedir cada minuto.
--
-- 1. Índice que sí sirve para «resuelta con otra guía»: desde el 5-nov el nombre se compara sin * ni +, y el índice viejo
--    solo quitaba * (0 usos): cada orden sin remisión recorría todas las guías desde su fecha.
create index if not exists effi_guias_cuenta_cliente_signos on public.effi_guias
  (cuenta, upper(regexp_replace(nombre_destinatario, '^[*+]+\s*', '')), fecha_trans);
drop index if exists public.effi_guias_cuenta_cliente;

-- 2. Remisiones y guías que creó el agente: la cuenta sale solo del índice, sin leer la bitácora entera del periodo.
create index if not exists auto_eventos_creadas on public.auto_eventos (cuenta, creado_en) include (id_orden, paso)
  where ok and ((paso = 'remision' and mensaje like 'Remisión % creada%') or (paso = 'guia' and mensaje like 'Guía % creada%'));

-- 3. Las funciones, cambiando solo lo necesario sobre la versión vigente (si algo no calza, falla y no toca nada).
do $mig$
declare
  d text;
  n text;
begin
  -- auto_fabrica: usa el índice de creadas.
  d := pg_get_functiondef('public.auto_fabrica(text, date, date)'::regprocedure);
  n := replace(d, $$bool_or(e.paso = 'remision' and e.mensaje like 'Remisión % creada%')$$, $$bool_or(e.paso = 'remision')$$);
  n := replace(n, $$bool_or(e.paso = 'guia' and e.mensaje like 'Guía % creada%')$$, $$bool_or(e.paso = 'guia')$$);
  n := replace(n, $$where e.cuenta = p_cuenta and e.ok and e.creado_en >= a.ini$$,
    $$where e.cuenta = p_cuenta and e.ok
      and ((e.paso = 'remision' and e.mensaje like 'Remisión % creada%') or (e.paso = 'guia' and e.mensaje like 'Guía % creada%'))
      and e.creado_en >= a.ini$$);
  if length(n) = length(d) or position('e.paso = ''remision'' and e.mensaje like' in n) = 0 then raise exception 'auto_fabrica no calza'; end if;
  execute n;

  -- auto_directas: el evento de la guía se busca alrededor de su fecha, no en toda la bitácora de la tienda.
  d := pg_get_functiondef('public.auto_directas(text, date, date)'::regprocedure);
  n := replace(d, $$where e.cuenta = g.cuenta and e.paso = 'guia' and e.ok$$,
    $$where e.cuenta = g.cuenta and e.paso = 'guia' and e.ok and e.mensaje like 'Guía % creada%'
              and e.creado_en >= g.fecha_trans - interval '1 day' and e.creado_en < g.fecha_trans + interval '2 days'$$);
  if n = d then raise exception 'auto_directas no calza'; end if;
  execute n;

  -- auto_lista: las fechas usan el índice (un día de margen por la zona horaria; el filtro exacto sigue igual) y en el
  -- historial el plan de toda orden va resumido, con lo único que muestra la tabla.
  d := pg_get_functiondef('public.auto_lista(text, integer, date, date, boolean)'::regprocedure);
  n := replace(d, $$where x.cuenta = p_cuenta and (select ok from permitido)
      and (x.fecha_orden + make_interval(mins => (select tz_offset_min from tz)))::date between$$,
    $$where x.cuenta = p_cuenta and (select ok from permitido)
      and x.fecha_orden >= (select d1 from rango)::timestamp - interval '1 day' and x.fecha_orden < (select d2 from rango)::timestamp + interval '2 days'
      and (x.fecha_orden + make_interval(mins => (select tz_offset_min from tz)))::date between$$);
  if n = d then raise exception 'auto_lista no calza (periodo)'; end if;
  d := n;
  n := replace(d, $$where a.cuenta = p_cuenta and (select ok from permitido)
      and case when p_desde is null$$,
    $$where a.cuenta = p_cuenta and (select ok from permitido)
      and a.fecha_orden >= case when p_desde is null then now() - make_interval(days => greatest(1, least(p_dias, 31))) else p_desde::timestamp - interval '1 day' end
      and a.fecha_orden < case when p_desde is null then 'infinity'::timestamp else (select d2 from rango)::timestamp + interval '2 days' end
      and case when p_desde is null$$);
  if n = d then raise exception 'auto_lista no calza (base)'; end if;
  d := n;
  n := replace(d, $$where x.cuenta = p_cuenta and (select ok from permitido)
      and (x.fecha_orden + make_interval(mins => (select tz_offset_min from tz)))::date
          >= date_trunc$$,
    $$where x.cuenta = p_cuenta and (select ok from permitido)
      and x.fecha_orden >= date_trunc('month', now() + make_interval(mins => (select tz_offset_min from tz))) - interval '1 day'
      and (x.fecha_orden + make_interval(mins => (select tz_offset_min from tz)))::date
          >= date_trunc$$);
  if n = d then raise exception 'auto_lista no calza (mes)'; end if;
  d := n;
  n := replace(d, $$'plan', case when plan is not null and estado in$$,
    $$'plan', case when p_desde is not null and plan is not null then jsonb_strip_nulls(jsonb_build_object( -- plan_historial
            'resumen', plan->'resumen', 'remision_existente', plan->'remision_existente',
            'remision', case when plan ? 'remision' then jsonb_build_object('direccion_cliente', plan->'remision'->'direccion_cliente') end,
            'guia', case when plan ? 'guia' then jsonb_build_object('direccion_destinatario', plan->'guia'->'direccion_destinatario') end))
          when plan is not null and estado in$$);
  if n = d then raise exception 'auto_lista no calza (plan)'; end if;
  execute n;

  -- La tabla del historial muestra las 300 órdenes más recientes: las demás van solo con lo que usan los contadores.
  d := pg_get_functiondef('public.auto_lista(text, integer, date, date, boolean)'::regprocedure);
  n := replace(d, $$coalesce((select jsonb_agg(jsonb_build_object(
        'sucursal', sucursal, 'id', id, 'fecha', fecha_orden,$$,
    $$coalesce((select jsonb_agg(case when p_desde is not null and fecha_orden < (select y.fecha_orden from e y order by y.fecha_orden desc offset 299 limit 1)
        then jsonb_build_object('sucursal', sucursal, 'id', id, 'fecha', fecha_orden, 'cliente', cliente, 'total', total, 'recuperado', recuperado, -- fila_historial
          'id_remision', id_remision, 'guia', guia, 'estado', estado, 'motivos', motivos, 'minutos', minutos, 'decision', decision, 'plan', null, 'plan_estado', plan_estado, 'plan_motivo', plan_motivo)
        else jsonb_build_object(
        'sucursal', sucursal, 'id', id, 'fecha', fecha_orden,$$);
  if n = d then raise exception 'auto_lista no calza (filas)'; end if;
  d := n;
  n := replace(d, $$'plan_motivo', plan_motivo, 'plan_en', plan_en
      ) order by fecha_orden desc)$$, $$'plan_motivo', plan_motivo, 'plan_en', plan_en
      ) end order by fecha_orden desc)$$);
  if n = d then raise exception 'auto_lista no calza (fin de filas)'; end if;
  execute n;
end $mig$;
