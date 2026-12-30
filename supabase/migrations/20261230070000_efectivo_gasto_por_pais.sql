-- Relación de efectivo de Colombia: un gasto cuyo concepto nombra a Ecuador va al PyG de Ecuador, en dólares con la tasa del
-- día del pago (dueño, 30-dic-2026). Antes todo quedaba en Colombia y cada subida del Excel lo volvía a poner ahí.
create or replace function public.efectivo_gastos_a_su_pais(p_cuenta text, p_anios int[]) returns void
language plpgsql security definer set search_path to '' as $$
begin
  if p_cuenta <> 'TIENDA_CO' then return; end if;
  delete from public.app_gastos_mensuales where cuenta = 'TIENDA_EC' and concepto like '% (efectivo)' and extract(year from mes)::int = any (p_anios);
  insert into public.app_gastos_mensuales (cuenta, mes, tipo, concepto, monto)
    select 'TIENDA_EC', date_trunc('month', m.fecha)::date, m.grupo, m.concepto || ' (efectivo)',
      round(sum(m.monto / (select t.usd_cop from public.app_trm_dia t where t.usd_cop > 0 and t.fecha <= m.fecha order by t.fecha desc limit 1)), 2)
    from public.app_efectivo_mov m
    where m.cuenta = p_cuenta and m.tipo = 'gasto' and m.concepto ~* '\mecuador\M' and extract(year from m.fecha)::int = any (p_anios)
    group by 2, 3, 4;
  delete from public.app_gastos_mensuales where cuenta = p_cuenta and concepto like '% (efectivo)' and concepto ~* '\mecuador\M' and extract(year from mes)::int = any (p_anios);
end $$;
revoke all on function public.efectivo_gastos_a_su_pais(text, int[]) from public, anon, authenticated;

-- efectivo_cargar queda igual; solo llama a la función de arriba al final.
do $$
declare v_def text := pg_get_functiondef('public.efectivo_cargar(text,text,text,numeric,text,jsonb)'::regprocedure);
begin
  if v_def not like '%efectivo_gastos_a_su_pais%' then
    v_def := replace(v_def, '  return jsonb_build_object(''soporte''', '  perform public.efectivo_gastos_a_su_pais(p_cuenta, v_anios);' || chr(10) || '  return jsonb_build_object(''soporte''');
    if v_def not like '%efectivo_gastos_a_su_pais%' then raise exception 'No se pudo ajustar efectivo_cargar'; end if;
    execute v_def;
  end if;
end $$;
