-- Decisión del dueño (27-dic-2026): ya no se guarda el 10 % para imprevistos; se reparte el 100 % de la utilidad en todos
-- los períodos de 2026 y en los que se creen desde ahora. La columna queda por si algún día se vuelve a usar.
alter table public.app_utilidad_periodos alter column provision_pct set default 0;
update public.app_utilidad_periodos set provision_pct = 0 where sociedad = 'Joalix AA Group' and desde >= '2026-07-01' and hasta <= '2026-12-31';
