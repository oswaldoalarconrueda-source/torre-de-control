-- Pedido del dueño (26-dic-2026): los retiros que Effi rechaza y devuelve a la wallet no existen para los informes.
-- Se quitan los dos lados: el retiro rechazado (y su comisión) y el «Débito revertido» con origen
-- «Rechazar solicitud de retiro de Wallet». Antes, en Wallet y PyG Effi por fecha del movimiento, el reverso caía
-- en «Reversiones» y sumaba a la utilidad bruta; en Flujo de caja diario y en la línea de retiros salían de más.
create index if not exists effi_wallet_retiro_rechazado_idx on public.effi_wallet (cuenta, movimiento_dinero_effi_reversion)
  where tipo_origen = 'Rechazar solicitud de retiro de Wallet';

do $$
declare
  nr text := ' and not (%1$s.t_movimiento = 35 and coalesce(%1$s.tipo_origen, '''') = ''Rechazar solicitud de retiro de Wallet'')'
          || ' and not exists (select 1 from public.effi_wallet rr where rr.cuenta = %1$s.cuenta and rr.movimiento_dinero_effi_reversion = %1$s.id'
          || ' and rr.tipo_origen = ''Rechazar solicitud de retiro de Wallet'')';
  cambios text[][] := array[
    ['public.kpi_wallet(text[], date, date)', 'where m.vigente is not false', 'm'],
    ['public.kpi_wallet_diario(text[], date, date)', 'where m.vigente is not false', 'm'],
    ['public.kpi_utilidad(text, date, date, text)', 'and w.vigente is not false and w.t_movimiento in (17, 18, 31, 36, 40, 41)', 'w'],
    ['public.flujo_caja_diario(text[], date, date)', 'and w.fecha_trans < (select h from r) + interval ''2 days''', 'w']
  ];
  i int;
  def text;
begin
  for i in 1 .. array_length(cambios, 1) loop
    def := pg_get_functiondef(cambios[i][1]::regprocedure);
    if position('Rechazar solicitud de retiro' in def) > 0 then continue; end if;
    if position(cambios[i][2] in def) = 0 then raise exception 'No encontré el punto a cambiar en %', cambios[i][1]; end if;
    execute replace(def, cambios[i][2], cambios[i][2] || format(nr, cambios[i][3]));
  end loop;
end $$;
