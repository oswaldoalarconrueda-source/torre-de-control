-- Guías anuladas por consulta directa (4-dic-2026). La consulta normal de guías filtra por fecha de creación, así que una
-- anulación solo llegaba con el aviso de Effi (~1 h de atraso) o en la reconciliación de la noche. effi-sync pide ahora las
-- anuladas creadas en los últimos 5 días (guia_transporte?vigente=0) y aquí solo se escriben las que todavía no estaban anuladas.
create or replace function public.effi_ingest_anuladas(p_cuenta text, p_payload jsonb)
returns integer language plpgsql security definer set search_path to '' as $function$
declare v jsonb;
begin
  select jsonb_agg(x) into v
  from jsonb_array_elements(coalesce(p_payload -> 'data', '[]'::jsonb)) x
  where x ->> 'vigente' = '0'
    and not exists (select 1 from public.effi_guias g where g.cuenta = p_cuenta and g.empresa = (x ->> 'empresa')::bigint
      and g.sucursal = (x ->> 'sucursal')::int and g.id = (x ->> 'id')::bigint and g.vigente is false);
  if v is null then return 0; end if;
  return public.effi_ingest(p_cuenta, 'guias', jsonb_build_object('data', v));
end $function$;
revoke all on function public.effi_ingest_anuladas(text, jsonb) from public, anon, authenticated;
grant execute on function public.effi_ingest_anuladas(text, jsonb) to service_role;
