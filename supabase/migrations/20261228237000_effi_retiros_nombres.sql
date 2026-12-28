-- Completa quién recibió los retiros de wallet cargados a mano (antes del 28-dic-2026). Guarda el nombre, el banco y lo recibido;
-- nunca el número de cuenta ni la identificación. No toca la categoría, así que no mueve gastos, dividendos ni utilidad.
create or replace function public.effi_retiros_nombres(p_cuenta text, p_payload jsonb) returns integer
language sql security definer set search_path to '' as $f$
  with x as (
    select (j ->> 'id')::bigint as sol, nullif(btrim(j ->> 'titular_cuenta_bancaria'), '') as benef, nullif(btrim(j ->> 'nombre_banco'), '') as banco,
      nullif(j ->> 'valor_recibido', '')::numeric as rec, nullif(j ->> 'divisa_cuenta', '') as div
    from jsonb_array_elements(coalesce(p_payload -> 'data', '[]'::jsonb)) j
    where j ->> 'est_solicitud' is distinct from '3'
  ), u as (
    update public.app_wallet_retiros r set beneficiario = x.benef, banco_destino = x.banco,
      valor_recibido = coalesce(r.valor_recibido, x.rec), divisa_recibida = coalesce(r.divisa_recibida, x.div)
    from x where r.cuenta = p_cuenta and r.solicitud = x.sol and not r.auto and r.beneficiario is null and x.benef is not null
    returning 1
  ) select count(*)::int from u;
$f$;
revoke all on function public.effi_retiros_nombres(text, jsonb) from public, anon, authenticated;
grant execute on function public.effi_retiros_nombres(text, jsonb) to service_role;
