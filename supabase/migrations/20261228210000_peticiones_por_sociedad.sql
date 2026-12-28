-- 📮 Peticiones por sociedad (pedido del dueño, 28-dic-2026): al mirar una sociedad, la lista y el número del menú
-- traen solo las peticiones de esa sociedad. La sociedad quedaba vacía para los empleados: su lista de sociedades es
-- {} (no null) y array_to_string devolvía ''.

-- Sociedades de una persona: las suyas (socio) o las de las tiendas donde tiene permisos (empleado, proveedor).
create or replace function public.peticion_sociedad(p_user uuid) returns text
language sql stable security definer set search_path to '' as $$
  select case when u.rol = 'owner' then 'Dueño' else coalesce(
    nullif(array_to_string(u.sociedades, ', '), ''),
    (select string_agg(distinct a.sociedad, ', ') from public.app_permisos p join public.effi_accounts a on a.slug = p.cuenta
      where p.user_id = u.user_id and a.sociedad is not null)) end
  from public.app_usuarios u where u.user_id = p_user;
$$;
revoke all on function public.peticion_sociedad(uuid) from public, anon, authenticated;

-- ¿Se ve esta petición en la sociedad que el dueño está mirando? Sin sociedad (o del propio dueño), siempre: no se pierde.
create or replace function public.peticion_en_vista(p_sociedad text) returns boolean
language sql stable security definer set search_path to '' as $$
  select coalesce(p_sociedad, '') in ('', 'Dueño') or coalesce(
    (select u.sociedad_vista is null or u.sociedad_vista = any (string_to_array(p_sociedad, ', '))
     from public.app_usuarios u where u.user_id = (select auth.uid())), true);
$$;
revoke all on function public.peticion_en_vista(text) from public, anon, authenticated;

do $$
declare v text; a text;
begin
  select pg_get_functiondef('public.peticion_crear(text,text,text,text)'::regprocedure) into v;
  a := substring(v from 'soc := case when u\.rol.*?end;');
  if a is null then raise exception 'peticion_crear: no encontré la sociedad'; end if;
  execute replace(v, a, 'soc := public.peticion_sociedad(u.user_id);');

  select pg_get_functiondef('public.peticiones_menu()'::regprocedure) into v;
  a := 'then p.ultimo_por = ''autor'' and';
  if position(a in v) = 0 then raise exception 'peticiones_menu: no encontré el texto'; end if;
  execute replace(v, a, 'then public.peticion_en_vista(p.sociedad) and p.ultimo_por = ''autor'' and');

  -- La que se abre desde el aviso (p_abierta) se trae siempre, aunque sea de otra sociedad.
  select pg_get_functiondef('public.peticiones_lista()'::regprocedure) into v;
  a := 'where public.app_es_owner() or p.user_id';
  if position(a in v) = 0 then raise exception 'peticiones_lista: no encontré el texto'; end if;
  drop function public.peticiones_lista();
  execute replace(replace(v, 'public.peticiones_lista()', 'public.peticiones_lista(p_abierta bigint default null)'), a,
    'where (public.app_es_owner() and (p.id = p_abierta or public.peticion_en_vista(p.sociedad))) or p.user_id');
end $$;
revoke all on function public.peticiones_lista(bigint) from public, anon;
grant execute on function public.peticiones_lista(bigint) to authenticated, service_role;

update public.peticiones set sociedad = public.peticion_sociedad(user_id) where coalesce(sociedad, '') = '';
