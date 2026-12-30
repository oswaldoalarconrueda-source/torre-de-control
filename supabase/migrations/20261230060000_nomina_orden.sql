-- Orden en que salen los empleados en Nómina, por sociedad (dueño, 30-dic-2026). Quien no esté aquí sale después, por nombre.
create table if not exists public.app_nomina_orden (
  sociedad text not null,
  persona text not null,
  orden smallint not null,
  primary key (sociedad, persona)
);
alter table public.app_nomina_orden enable row level security;
create policy app_nomina_orden_owner on public.app_nomina_orden for all to authenticated
  using ((select public.app_es_owner())) with check ((select public.app_es_owner()));
create policy app_nomina_orden_socio on public.app_nomina_orden for select to authenticated
  using (exists (select 1 from public.app_usuarios u
    where u.user_id = (select auth.uid()) and u.activo and u.rol = 'socio' and app_nomina_orden.sociedad = any (u.sociedades)));
revoke all on public.app_nomina_orden from anon;
