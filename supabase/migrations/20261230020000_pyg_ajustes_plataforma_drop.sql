-- Estado de PyG: en las tiendas que solo usan Drop (sin empresa de Effi), los ajustes salen con su plataforma y no como «Effi».
do $mig$
declare
  r record; v text; n int := 0;
begin
  for r in select p.oid, pg_get_functiondef(p.oid) d from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = 'kpi_utilidad' loop
    v := replace(r.d, $a$select 'Effi', a.concepto, sum(a.monto)$a$,
      $b$select case when exists (select 1 from public.effi_accounts e where e.slug = p_cuenta and e.empresa_id is null) then 'Dropi' else 'Effi' end, a.concepto, sum(a.monto)$b$);
    if v <> r.d then execute v; n := n + 1; end if;
  end loop;
  if n = 0 then raise exception 'No se encontró el renglón de ajustes'; end if;
end $mig$;
