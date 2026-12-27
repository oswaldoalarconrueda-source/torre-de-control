-- 📈 Utilidad (pedido del dueño, 25-dic-2026): la misma lógica del proyecto viejo para sacar las utilidades y lo que se
-- reparten los socios. Cada sociedad tiene sus períodos (julio + agosto cerrado, luego mes a mes); un período cerrado guarda
-- la utilidad congelada de cada país en su moneda y la TRM con la que se repartió; uno abierto se calcula en vivo.
-- Los dividendos pagados van aparte, cada uno con su fecha, socio, plataforma de donde salió y período al que abona.
-- Las cifras NO van en este archivo (el repositorio es público): se cargan directo en la base.

create table if not exists public.app_utilidad_periodos (
  id bigint generated always as identity primary key,
  sociedad text not null,
  nombre text not null,
  desde date not null,
  hasta date not null,
  cerrado boolean not null default false,
  base jsonb,                 -- período cerrado: utilidad congelada por cuenta en su moneda, p. ej. {"TIENDA_GT": 0}
  usd_cop numeric,            -- TRM con la que se cerró (si es nula se usa el promedio del período)
  usd_gtq numeric,
  provision_pct numeric not null default 10,  -- imprevistos: no se reparte
  reparto jsonb not null default '[]'::jsonb, -- [{"socio": "...", "pct": 50, "asignado": null|monto GTQ, "nota": "..."}]
  nota text,
  creado_en timestamptz not null default now(),
  check (hasta >= desde)
);

create table if not exists public.app_dividendos (
  id bigint generated always as identity primary key,
  sociedad text not null,
  periodo_id bigint references public.app_utilidad_periodos (id) on delete set null,
  fecha date not null,
  socio text not null,
  concepto text not null,
  plataforma text,
  moneda text not null default 'GTQ',
  monto numeric not null,
  creado_en timestamptz not null default now()
);
create index if not exists app_dividendos_periodo on public.app_dividendos (periodo_id);

alter table public.app_utilidad_periodos enable row level security;
alter table public.app_dividendos enable row level security;

-- El dueño todo; los socios solo leen los de sus sociedades.
create policy app_utilidad_periodos_dueno on public.app_utilidad_periodos for all
  using ((select public.app_es_owner())) with check ((select public.app_es_owner()));
create policy app_utilidad_periodos_socio on public.app_utilidad_periodos for select
  using (exists (select 1 from public.app_usuarios u where u.user_id = (select auth.uid()) and u.activo and u.rol = 'socio' and sociedad = any (u.sociedades)));
create policy app_dividendos_dueno on public.app_dividendos for all
  using ((select public.app_es_owner())) with check ((select public.app_es_owner()));
create policy app_dividendos_socio on public.app_dividendos for select
  using (exists (select 1 from public.app_usuarios u where u.user_id = (select auth.uid()) and u.activo and u.rol = 'socio' and sociedad = any (u.sociedades)));
