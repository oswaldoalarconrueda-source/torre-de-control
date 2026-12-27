-- Recargo que algunas tarjetas cobran sobre cada compra de publicidad (la Visa Davivienda cobra 2 % más de lo que factura Meta).
-- Va aparte de la pauta y lo cubre la sociedad (decisión del dueño, 27-dic-2026). Solo estructura: los datos se cargan aparte.
create table if not exists public.app_pub_recargos (
  id bigserial primary key,
  tarjeta text not null,                  -- últimos 4 dígitos
  banco text not null,
  mes date not null,                      -- mes de la compra
  sociedad text not null,
  pct numeric not null default 0,         -- porcentaje que cobra la tarjeta
  compras integer not null default 0,
  base numeric not null default 0,        -- lo que facturó Meta
  recargo numeric not null default 0,     -- lo que cobró de más el banco, según el extracto
  unique (tarjeta, mes, sociedad)
);
alter table public.app_pub_recargos enable row level security;
create policy pub_recargos_owner on public.app_pub_recargos for all using (public.app_es_owner()) with check (public.app_es_owner());
create policy pub_recargos_socio on public.app_pub_recargos for select using (exists (
  select 1 from public.app_usuarios u where u.user_id = (select auth.uid()) and u.activo and u.rol = 'socio' and app_pub_recargos.sociedad = any(u.sociedades)));
