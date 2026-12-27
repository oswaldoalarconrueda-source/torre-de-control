-- Cobros de Meta que el banco sí cobró pero no aparecen en ninguna cuenta publicitaria, y que la sociedad decidió cubrir
-- (dueño, 27-dic-2026). Van en su propio renglón, con su nota, aparte de la pauta. Solo estructura: los datos se cargan aparte.
create table if not exists public.app_pub_extras (
  id bigserial primary key,
  sociedad text not null,
  tarjeta text not null,                  -- últimos 4 dígitos
  mes date not null,                      -- mes de la compra
  concepto text not null,
  nota text,
  cobros integer not null default 0,
  monto numeric not null default 0,       -- pesos
  unique (sociedad, tarjeta, mes, concepto)
);
alter table public.app_pub_extras enable row level security;
create policy pub_extras_owner on public.app_pub_extras for all using (public.app_es_owner()) with check (public.app_es_owner());
create policy pub_extras_socio on public.app_pub_extras for select using (exists (
  select 1 from public.app_usuarios u where u.user_id = (select auth.uid()) and u.activo and u.rol = 'socio' and app_pub_extras.sociedad = any(u.sociedades)));
