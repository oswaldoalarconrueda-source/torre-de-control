-- Pagos de publicidad: respaldo por aviso del banco (correo, mensaje o app) cuando todavía no hay extracto.
-- pagos_banco sigue siendo lo que está en un extracto o archivo de movimientos; pagos_aviso es lo respaldado solo por aviso.
alter table public.app_pub_pagos
  add column if not exists pagos_aviso integer not null default 0,
  add column if not exists monto_aviso numeric not null default 0,
  add column if not exists nota_aviso text;
comment on column public.app_pub_pagos.pagos_aviso is 'Pagos aprobados que el banco avisó (correo, mensaje o app) y que aún no están en un extracto cargado';
