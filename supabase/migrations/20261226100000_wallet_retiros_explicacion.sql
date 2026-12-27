-- Retiros de wallet con su explicación (pedido del dueño, 26-dic-2026): cada retiro de las wallets de Effi de Joalix,
-- A un clic y Valka con para qué fue (pauta, nómina, adelanto de utilidad, traslado entre wallets, gasto o por confirmar).
-- La explicación sale de la referencia que se escribió en Effi al pedir el retiro y, si no hay, de la conciliación con la
-- cuenta principal. El dueño la puede corregir y confirmar desde /flujo-caja. Los datos se cargan aparte (no van en el repo).
create table if not exists public.app_wallet_retiros (
  cuenta text not null,
  solicitud bigint not null,
  sociedad text,
  fecha date not null,
  valor numeric not null,
  moneda text,
  valor_cop numeric,
  referencia text,
  categoria text not null default 'Por confirmar'
    check (categoria in ('Pauta','Nómina','Adelanto de utilidad','Traslado entre wallets','Gasto de la operación','Personal','Por confirmar')),
  detalle text,
  fuente text,
  confirmado boolean not null default false,
  actualizado_en timestamptz not null default now(),
  primary key (cuenta, solicitud)
);
create index if not exists app_wallet_retiros_soc_fecha on public.app_wallet_retiros (sociedad, fecha);

alter table public.app_wallet_retiros enable row level security;
drop policy if exists app_wallet_retiros_owner on public.app_wallet_retiros;
create policy app_wallet_retiros_owner on public.app_wallet_retiros for all to authenticated
  using (public.app_es_owner()) with check (public.app_es_owner());
drop policy if exists app_wallet_retiros_socio on public.app_wallet_retiros;
create policy app_wallet_retiros_socio on public.app_wallet_retiros for select to authenticated
  using (exists (select 1 from public.app_usuarios u where u.user_id = (select auth.uid()) and u.activo and u.rol = 'socio'
                 and app_wallet_retiros.sociedad = any(u.sociedades)));
