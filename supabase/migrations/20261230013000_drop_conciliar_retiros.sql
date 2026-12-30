-- Cargar archivos (Drop): «Retiros pendientes de pesos y cuenta» solo lista los que aún no tienen sus pesos en app_flujo_retiros.
do $mig$
declare
  d text := pg_get_functiondef('public.drop_conciliar(text)'::regprocedure);
  v text;
begin
  v := replace(d, $a$from public.dropi_cartera c where c.cuenta = p_cuenta and c.concepto = 'retiro')$a$,
    $b$from public.dropi_cartera c where c.cuenta = p_cuenta and c.concepto = 'retiro'
                  and not exists (select 1 from public.app_flujo_retiros r where 'AUNCLIC_' || r.pais = c.cuenta
                    and 'Solicitud ' || r.solicitud = c.concepto_retiro and r.valor_cop is not null))$b$);
  if v = d then raise exception 'No se encontró la lista de retiros'; end if;
  execute v;
end $mig$;
