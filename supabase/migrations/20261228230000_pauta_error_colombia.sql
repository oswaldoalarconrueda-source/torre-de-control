-- Pauta que Meta entregó en Colombia por error (28-dic-2026, pedido del dueño): A un clic no vende en Colombia. Ese gasto
-- sigue contando en la tienda que lo carga, pero va al producto «Error: se pautó en Colombia» y no al producto de la campaña.
-- Es por país de entrega, no por campaña: si una campaña salió unos días en Colombia y otros en su país, solo se separa lo de Colombia.

create or replace function public.prod_error_pais(p_cuenta text, p_pais text) returns text
language sql stable set search_path to '' as $f$
  select case when p_pais = 'CO' and exists (select 1 from public.effi_accounts a
      where a.slug = p_cuenta and a.sociedad = 'A un clic' and a.pais <> 'CO')
    then 'Error: se pautó en Colombia' end;
$f$;

create or replace function public.prod_de_pauta(p_cuenta text, p_campana text, p_pais text) returns text
language sql stable set search_path to '' as $f$
  select coalesce(public.prod_error_pais(p_cuenta, p_pais), public.prod_de_campana(p_cuenta, p_campana));
$f$;

-- Las funciones que reparten la pauta por producto pasan a mirar también el país de entrega.
do $do$
declare
  cambios text[][] := array[
    ['productos_datos(text,date,date)', 'c.cuenta_ads as b, c.campana, sum(c.monto_cop) as v', 'c.cuenta_ads as b, c.campana, coalesce(c.pais, '''') as pais, sum(c.monto_cop) as v'],
    ['productos_datos(text,date,date)', E'between p_desde and p_hasta\n    group by 1, 2, 3\n  ),\n  cp as (select x.campana, public.prod_de_campana(p_cuenta, x.campana) as producto from (select distinct campana from c) x)',
      E'between p_desde and p_hasta\n    group by 1, 2, 3, 4\n  ),\n  cp as (select x.campana, x.pais, public.prod_de_pauta(p_cuenta, x.campana, x.pais) as producto from (select distinct campana, pais from c) x)'],
    ['productos_datos(text,date,date)', E'select x.campana, string_agg(distinct t, '','' order by t) as paises', E'select x.campana, x.pais, string_agg(distinct t, '','' order by t) as paises'],
    ['productos_datos(text,date,date)', E'where a.slug = p_cuenta)\n    group by 1\n', E'where a.slug = p_cuenta)\n    group by 1, 2\n'],
    ['productos_datos(text,date,date)', 'using (campana)', 'using (campana, pais)'],
    ['publicidad_recargo_productos(text,date,date)', 'select c.fecha, c.cuenta_ads, c.campana, sum(c.monto_cop) as cop', 'select c.fecha, c.cuenta_ads, c.campana, coalesce(c.pais, '''') as pais, sum(c.monto_cop) as cop'],
    ['publicidad_recargo_productos(text,date,date)', E'between p_desde and p_hasta group by 1, 2, 3\n', E'between p_desde and p_hasta group by 1, 2, 3, 4\n'],
    ['publicidad_recargo_productos(text,date,date)', 'select x.campana, public.prod_de_campana(p_cuenta, x.campana) as producto from (select distinct campana from c) x', 'select x.campana, x.pais, public.prod_de_pauta(p_cuenta, x.campana, x.pais) as producto from (select distinct campana, pais from c) x'],
    ['publicidad_recargo_productos(text,date,date)', 'using (campana)', 'using (campana, pais)'],
    ['prod_productos_historicos(text)', 'select distinct campana from public.app_publicidad_campanas', 'select distinct campana, pais from public.app_publicidad_campanas'],
    ['prod_productos_historicos(text)', 'public.prod_de_campana(p_cuenta, c.campana)', 'public.prod_de_pauta(p_cuenta, c.campana, c.pais)'],
    ['prod_campanas_sin_identificar()', 'and p.monto_cop > 0', 'and p.monto_cop > 0 and public.prod_error_pais(p.cuenta, p.pais) is null']
  ];
  d text; nuevo text; i int;
begin
  perform set_config('check_function_bodies', 'off', true); -- los pasos intermedios no compilan solos
  for i in 1 .. array_length(cambios, 1) loop
    d := pg_get_functiondef(('public.' || cambios[i][1])::regprocedure);
    nuevo := replace(d, cambios[i][2], cambios[i][3]);
    if nuevo = d then raise exception 'No se encontró el texto del cambio % en %', i, cambios[i][1]; end if;
    execute nuevo;
  end loop;
  perform set_config('check_function_bodies', 'on', true);
end $do$;

-- La lista de campañas separa en dos filas la que salió en Colombia por error y en su país.
create or replace function public.prod_campanas(p_cuenta text, p_desde date, p_hasta date) returns jsonb
language sql stable security definer set search_path to '' as $function$
  with permitido as (select (p_cuenta = any (public.app_cuentas_visibles('resumen')) or p_cuenta = any (public.app_cuentas_visibles('campanas'))) as ok),
  tienda as (select a.pais from public.effi_accounts a where a.slug = p_cuenta),
  base as (
    select x.*, coalesce(public.prod_error_pais(p_cuenta, x.pais), '') as error
    from public.app_publicidad_campanas x
    where x.cuenta = p_cuenta and (select ok from permitido) and x.fecha between p_desde and p_hasta
  ),
  c as (
    select c.campana, c.error, string_agg(distinct c.cuenta_ads, ', ') as cuentas, sum(c.monto_cop) as cop,
      count(distinct c.fecha) as dias, min(c.fecha) as desde, max(c.fecha) as hasta,
      array_agg(distinct c.cuenta_ads) as cuentas_arr,
      bool_or(c.pais is null or (select pais from tienda) = any (string_to_array(c.pais, ','))) as en_casa
    from base c
    group by 1, 2
  ),
  h as (
    select x.campana, min(x.fecha) as primer_gasto, max(x.fecha) as ultimo_gasto
    from public.app_publicidad_campanas x
    where x.cuenta = p_cuenta and (select ok from permitido)
    group by 1
  ),
  o as (
    select x.campana, x.error, string_agg(distinct t, ',' order by t) as paises
    from base x, unnest(string_to_array(x.pais, ',')) t
    where t <> (select pais from tienda)
    group by 1, 2
  )
  select jsonb_build_object(
    'campanas', coalesce((select jsonb_agg(jsonb_build_object('campana', c.campana, 'cuentas', c.cuentas, 'cop', round(c.cop),
        'dias', c.dias, 'desde', c.desde, 'hasta', c.hasta,
        'primer_gasto', h.primer_gasto, 'ultimo_gasto', h.ultimo_gasto,
        'creada', (m.creada at time zone 'America/Bogota')::date, 'inicio', (m.inicio at time zone 'America/Bogota')::date,
        'fin', (m.fin at time zone 'America/Bogota')::date, 'estado', m.estado,
        'otros_paises', o.paises, 'en_casa', c.en_casa, 'error_pais', c.error <> '',
        'manual', case when c.error = '' then a.producto end, 'asignado_por', case when c.error = '' then a.asignado_por end,
        'regla', coalesce(nullif(c.error, ''), r.producto), 'patron', case when c.error = '' then r.patron else 'país donde salió la pauta' end) order by c.cop desc)
      from c
      left join h on h.campana = c.campana
      left join o on o.campana = c.campana and o.error = c.error
      left join lateral (
        select min(mc.creada) as creada, min(mc.inicio) as inicio, max(mc.fin) as fin,
          (array_agg(mc.estado order by (mc.estado = 'ACTIVE') desc, mc.actualizado_en desc))[1] as estado
        from public.meta_campanas mc where mc.nombre = c.campana and mc.cuenta_ads = any (c.cuentas_arr)
      ) m on true
      left join public.prod_campana_asignada a on a.cuenta = p_cuenta and a.campana = c.campana
      left join lateral (select r.producto, r.patron from public.prod_campana_reglas r
        where (r.cuenta is null or r.cuenta = p_cuenta) and public.prod_clave(c.campana) ~ r.patron
        order by r.prioridad, r.id limit 1) r on true), '[]'::jsonb),
    'productos', coalesce((select jsonb_agg(distinct x.p order by x.p) from (
        select producto as p from public.prod_alias where cuenta is null or cuenta = p_cuenta
        union select producto from public.prod_campana_reglas where cuenta is null or cuenta = p_cuenta
        union select producto from public.prod_campana_asignada where cuenta = p_cuenta) x where (select ok from permitido)), '[]'::jsonb)
  );
$function$;
