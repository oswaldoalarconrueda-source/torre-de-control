-- Pagos de nómina persona por persona (dueño, 30-dic-2026). Un solo retiro puede pagar a varias personas, o salir de una
-- plataforma que no está en app_wallet_retiros. Cada fila es la parte de un retiro que fue para una persona. Si la fila
-- trae «solicitud», ese retiro de app_wallet_retiros ya no se muestra completo en Nómina: se muestran sus partes.
create table if not exists public.app_nomina_pagos (
  id bigint generated always as identity primary key,
  sociedad text not null,
  cuenta text not null references public.effi_accounts(slug),
  persona text not null,
  fecha date not null,
  valor numeric not null check (valor > 0),
  moneda text not null,
  valor_cop numeric,
  plataforma text not null,
  solicitud bigint,
  detalle text,
  creado_en timestamptz not null default now(),
  unique (cuenta, fecha, plataforma, persona, detalle)
);
alter table public.app_nomina_pagos enable row level security;
create policy app_nomina_pagos_owner on public.app_nomina_pagos for all to authenticated
  using ((select public.app_es_owner())) with check ((select public.app_es_owner()));
create policy app_nomina_pagos_socio on public.app_nomina_pagos for select to authenticated
  using (exists (select 1 from public.app_usuarios u
    where u.user_id = (select auth.uid()) and u.activo and u.rol = 'socio' and app_nomina_pagos.sociedad = any (u.sociedades)));
revoke all on public.app_nomina_pagos from anon;
