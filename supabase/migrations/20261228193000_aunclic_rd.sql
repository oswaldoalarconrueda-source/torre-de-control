-- 🇩🇴 A un clic República Dominicana (pedido del dueño, 28-dic-2026): tienda AUNCLIC_RD, Effi empresa 60948, pesos dominicanos.
-- La tasa (pesos dominicanos por dólar) sale del Banco de Guatemala, moneda 39, igual que el colón de Costa Rica (16).
alter table public.app_trm_dia add column if not exists usd_dop numeric;

-- Cambia un texto dentro de una función y se detiene si no lo encuentra (así no queda a medias).
do $$
declare
  c record; v_def text;
begin
  for c in select * from (values
    (1, 'alerta_plata', $a$when 'HN' then 'L' else$a$, $b$when 'HN' then 'L' when 'DO' then 'RD$' else$b$),
    (2, 'app_cop_a_local_dia', $a$  a as (select pais from public.effi_accounts$a$, $b$  o as (select usd_dop from public.app_trm_dia where usd_dop is not null order by abs(fecha - p_fecha) limit 1),
  a as (select pais from public.effi_accounts$b$),
    (3, 'app_cop_a_local_dia', $a$* (select usd_crc from t)$a$, $b$* (select usd_crc from t)
    when 'DO' then p_cop / nullif((select usd_cop from t), 0) * (select usd_dop from o)$b$),
    (4, 'app_cop_a_local', $a$    when p_cuenta in ('TIENDA_GT', 'AUNCLIC_GT', 'VALKA_GT') then$a$, $b$    when p_cuenta = 'AUNCLIC_RD' then p_cop / t.usd_cop * coalesce(
      (select avg(x.usd_dop) from public.app_trm_dia x where x.fecha >= p_mes and x.fecha < p_mes + interval '1 month' and x.usd_dop is not null),
      (select x.usd_dop from public.app_trm_dia x where x.usd_dop is not null order by abs(x.fecha - p_mes) limit 1))
    when p_cuenta in ('TIENDA_GT', 'AUNCLIC_GT', 'VALKA_GT') then$b$),
    (5, 'publicidad_por_divisa', $a$order by x.fecha desc limit 1) as usd_crc) td$a$, $b$order by x.fecha desc limit 1) as usd_crc,
        (select x.usd_dop from public.app_trm_dia x where x.fecha <= d.fecha and x.usd_dop is not null order by x.fecha desc limit 1) as usd_dop) td$b$),
    (6, 'publicidad_por_divisa', $a$td.usd_gtq, td.usd_hnl, td.usd_crc$a$, $b$td.usd_gtq, td.usd_hnl, td.usd_crc, td.usd_dop$b$),
    (7, 'publicidad_por_divisa', $a$when 'CRC' then usd_crc end$a$, $b$when 'CRC' then usd_crc when 'DOP' then usd_dop end$b$),
    (8, 'flujo_caja_diario', $a$then interval '6 hours' else$a$, $b$then interval '6 hours' when a.pais = 'DO' then interval '4 hours' else$b$)
  ) x(n, fn, antes, despues) order by n
  loop
    select pg_get_functiondef(p.oid) into strict v_def from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = c.fn;
    if position(c.despues in v_def) > 0 then continue; end if;
    if position(c.antes in v_def) = 0 then raise exception 'No encontré el texto en %', c.fn; end if;
    execute replace(v_def, c.antes, c.despues);
  end loop;
end $$;

insert into public.effi_accounts (slug, nombre, pais, tipo, divisa, sociedad, activa, empresa_id, tz_offset_min)
values ('AUNCLIC_RD', 'A UN CLIC RD', 'DO', 'tienda', 'DOP', 'A un clic', false, 60948, -240)
on conflict (slug) do nothing;
