-- Auditoría de sociedades independientes (dueño, 28-dic-2026): quien está en una sociedad no ve nada de otra.
-- 1. v_pedidos_dia perdió security_invoker al recrearla el 25-nov: respondía los pedidos de todas las tiendas, incluso sin sesión.
alter view public.v_pedidos_dia set (security_invoker = on);
revoke all on public.v_pedidos_dia from anon;
revoke all on public.v_dropi_ordenes from anon;

-- 2. La lista de sociedades: el dueño ve todas; los demás, solo las de sus tiendas.
drop policy if exists sociedades_lectura on public.app_sociedades;
create policy sociedades_lectura on public.app_sociedades for select to authenticated
  using ((select public.app_es_owner()) or nombre in (
    select a.sociedad from public.effi_accounts a where a.slug = any ((select public.app_cuentas_visibles(null))::text[])));

-- 3. Funciones internas que nombraban todas las tiendas: solo las usan los procesos automáticos.
revoke execute on function public.effi_webhooks_salud() from public, anon, authenticated;
revoke execute on function public.auto_restriccion(text, text, text, text) from public, anon, authenticated;
grant execute on function public.effi_webhooks_salud() to service_role;
grant execute on function public.auto_restriccion(text, text, text, text) to service_role;

-- 4. Ajustes puntuales dentro de funciones existentes (se cambia solo la parte que faltaba).
do $$
declare d text; n text;
begin
  -- Configuración del Agente: solo de las tiendas que la persona ve.
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'auto_lista';
  n := replace(d, '''error_conversion'', error_conversion) from cfg)', '''error_conversion'', error_conversion) from cfg where p_cuenta = any (public.app_cuentas_visibles(null)))');
  if n = d then raise exception 'auto_lista no cambió'; end if; execute n;
  -- Avance de la carga de proveeduría.
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'prov_datos';
  n := replace(d, 'from public.prov_sync s where s.cuenta = p_cuenta)', 'from public.prov_sync s where s.cuenta = p_cuenta and p_cuenta = any (public.app_cuentas_visibles(''proveeduria'')))');
  if n = d then raise exception 'prov_datos no cambió'; end if; execute n;
  -- Trayectos: con sesión, solo de las tiendas que la persona ve (los procesos automáticos van sin sesión).
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'auto_trayectos_ruta';
  n := replace(d, 'where cuenta = p_cuenta and id = p_remitente)', 'where cuenta = p_cuenta and id = p_remitente and ((select auth.uid()) is null or p_cuenta = any (public.app_cuentas_visibles(null))))');
  if n = d then raise exception 'auto_trayectos_ruta no cambió'; end if; execute n;
  -- Verificador de archivos: a quien no es el dueño, una tienda ajena le sale como «OTRA TIENDA», sin decir cuál.
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'dropi_verificar';
  n := replace(d, 'jsonb_agg(distinct o.cuenta)', 'jsonb_agg(distinct case when (select public.app_es_owner()) or o.cuenta = any ((select public.app_cuentas_visibles(null))::text[]) then o.cuenta else ''OTRA TIENDA'' end)');
  n := replace(n, 'select o.cuenta, count(*) as n', 'select case when (select public.app_es_owner()) or o.cuenta = any ((select public.app_cuentas_visibles(null))::text[]) then o.cuenta else ''OTRA TIENDA'' end as cuenta, count(*) as n');
  if n = d then raise exception 'dropi_verificar no cambió'; end if; execute n;
  -- Lista de productos para homologar: los nombres comunes nacieron en Joalix; las demás sociedades ven solo los suyos.
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'prod_campanas';
  n := replace(d, 'from public.prod_alias where cuenta is null or cuenta = p_cuenta', 'from public.prod_alias where cuenta = p_cuenta or (cuenta is null and p_cuenta like ''TIENDA\_%'')');
  n := replace(n, 'select producto from public.prod_campana_reglas where cuenta is null or cuenta = p_cuenta', 'select producto from public.prod_campana_reglas where cuenta = p_cuenta or (cuenta is null and p_cuenta like ''TIENDA\_%'')');
  if n = d then raise exception 'prod_campanas no cambió'; end if; execute n;
end $$;
