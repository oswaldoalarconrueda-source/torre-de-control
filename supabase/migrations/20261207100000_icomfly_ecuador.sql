-- icomfly en Joalix Ecuador (pedido del dueño, 7-dic-2026): a Ecuador también le entran ventas por icomfly. Igual que Colombia:
-- el token de la tienda (scripts/guardar-icomfly.sh ec + push-icomfly.mjs) queda en el Vault como icomfly_token_tienda_ec,
-- icomfly-sync guarda sus pedidos en icomfly_pedidos con cuenta TIENDA_EC y Pedidos plataformas le pone a Ecuador una segunda
-- casilla automática («icomfly»), aparte de la de Lucid a mano.

-- 1. Tiendas permitidas: se suma TIENDA_EC.
do $do$
declare f text; d text; v text;
begin
  foreach f in array array['public.icomfly_guardar_token(text,text,text,jsonb)', 'public.icomfly_guardar_pedidos(text,jsonb)'] loop
    d := pg_get_functiondef(f::regprocedure);
    v := d;
    d := replace(d, $a$('AUNCLIC_HN', 'AUNCLIC_SV', 'TIENDA_CO')$a$, $a$('AUNCLIC_HN', 'AUNCLIC_SV', 'TIENDA_CO', 'TIENDA_EC')$a$);
    if d = v then raise exception '% sin la lista de tiendas', f; end if;
    execute d;
  end loop;
end $do$;

-- 2. Un token por tienda de icomfly: si la tienda que ve el token ya está guardada en otro país (p. ej. se pegó el de Colombia
-- en Ecuador), no se guarda. Así los pedidos de un país nunca se cuentan en otro.
do $do$
declare d text; v text;
begin
  d := pg_get_functiondef('public.icomfly_guardar_token(text,text,text,jsonb)'::regprocedure);
  v := d;
  d := replace(d, $a$  nombre := 'icomfly_token_' || lower(p_cuenta);$a$,
$a$  if p_prueba ? 'store_id' and exists (select 1 from public.icomfly_conexion c where c.cuenta <> p_cuenta
      and c.prueba ->> 'store_id' = p_prueba ->> 'store_id') then
    raise exception 'Ese token es de la tienda de icomfly % (%), que ya está guardada en otro país. Genera el token estando dentro de la tienda correcta.',
      p_prueba ->> 'store_id', coalesce(p_prueba ->> 'store_name', 'sin nombre');
  end if;
  nombre := 'icomfly_token_' || lower(p_cuenta);$a$);
  if d = v then raise exception 'icomfly_guardar_token sin el punto de inserción'; end if;
  execute d;
end $do$;

-- 3. Llenado de cada hora (cron pedidos-icomfly, minuto 45): Ecuador va como Colombia, en app_pedidos_plataforma. Ecuador sin
-- tope de 7 días (desde noviembre), para que el primer día cargue todo lo que ya entró.
create or replace function public.pedidos_icomfly_llenar() returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare v_n integer; v_m integer;
begin
  with dias as (
    select c, d::date f
    from unnest(array['AUNCLIC_HN', 'AUNCLIC_SV']) c,
         generate_series((now() at time zone 'America/Tegucigalpa')::date - 7, (now() at time zone 'America/Tegucigalpa')::date, '1 day') d),
  i as (
    select cuenta, fecha, count(distinct id)::int n from icomfly_pedidos
    where cuenta in ('AUNCLIC_HN', 'AUNCLIC_SV') and fecha >= (now() at time zone 'America/Tegucigalpa')::date - 7
    group by 1, 2),
  ins as (
    insert into app_pedidos_diarios (cuenta, fecha, pedidos, fuente, actualizado_en, actualizado_por)
    select dias.c, dias.f, coalesce(i.n, 0), 'icomfly (automático)', now(), 'icomfly'
    from dias left join i on i.cuenta = dias.c and i.fecha = dias.f
    on conflict (cuenta, fecha) do update set pedidos = excluded.pedidos, fuente = excluded.fuente,
      actualizado_en = excluded.actualizado_en, actualizado_por = excluded.actualizado_por
      where app_pedidos_diarios.fuente like 'icomfly%' and app_pedidos_diarios.pedidos is distinct from excluded.pedidos
    returning 1)
  select count(*)::int into v_n from ins;

  with i as (
    select cuenta, fecha, count(distinct id)::int n from icomfly_pedidos
    where (cuenta = 'TIENDA_CO' and fecha >= greatest(date '2026-11-01', (now() at time zone 'America/Bogota')::date - 7))
       or (cuenta = 'TIENDA_EC' and fecha >= date '2026-11-01')
    group by 1, 2),
  ins as (
    insert into app_pedidos_plataforma (cuenta, fecha, plataforma, pedidos, actualizado_en)
    select cuenta, fecha, 'icomfly', n, now() from i
    on conflict (cuenta, fecha, plataforma) do update set pedidos = excluded.pedidos, actualizado_en = excluded.actualizado_en
      where app_pedidos_plataforma.pedidos is distinct from excluded.pedidos
    returning 1)
  select count(*)::int into v_m from ins;
  return v_n + v_m;
end $function$;
