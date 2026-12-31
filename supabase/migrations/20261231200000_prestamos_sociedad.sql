-- Préstamos de un socio a la sociedad (dueño, 31-dic-2026): se ven en Utilidad, aparte del reparto.
-- Son deuda de la sociedad: no restan en la utilidad ni cuentan como dividendo. Los movimientos se cargan aparte.
create table if not exists public.app_prestamos (
  id bigint generated always as identity primary key,
  sociedad text not null,
  acreedor text not null,
  fecha date not null,
  tipo text not null check (tipo in ('prestamo', 'abono', 'descuento')),
  concepto text not null,
  monto numeric(16, 2) not null check (monto > 0),
  creado_en timestamptz not null default now()
);
create index if not exists app_prestamos_sociedad_idx on public.app_prestamos (sociedad, fecha);
alter table public.app_prestamos enable row level security;
revoke all on public.app_prestamos from anon;
revoke all on public.app_prestamos from authenticated;
grant select, insert, update, delete on public.app_prestamos to authenticated;

create policy app_prestamos_dueno on public.app_prestamos for all to authenticated
  using ((select public.app_es_owner())) with check ((select public.app_es_owner()));
create policy app_prestamos_socio on public.app_prestamos for select to authenticated
  using (exists (select 1 from public.app_usuarios u
    where u.user_id = (select auth.uid()) and u.activo and u.rol = 'socio' and app_prestamos.sociedad = any (u.sociedades)));
