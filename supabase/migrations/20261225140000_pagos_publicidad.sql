-- 💳 Pagos de publicidad (pedido del dueño, 25-dic-2026): lo que se pagó a Meta por tarjeta y por cuenta publicitaria, la
-- conciliación contra los extractos de las tarjetas y el 4x1000 que cobra el banco al mover el dinero para pagarlas, que
-- cubre la sociedad dueña de la publicidad. Las tarjetas son del dueño. Solo estructura: los datos se cargan aparte desde
-- los archivos locales (tools/, no se suben) y nunca van en el repositorio.

create table if not exists public.app_pub_tarjetas (
  tarjeta text primary key,               -- últimos 4 dígitos
  banco text not null,
  red text,                               -- Visa, Mastercard
  nota text
);

-- Pagos que Meta le cobró a cada tarjeta, por cuenta publicitaria y mes, y cuántos de ellos aparecen en el extracto.
create table if not exists public.app_pub_pagos (
  id bigserial primary key,
  sociedad text not null,
  cuenta_ads_id text not null,
  cuenta_ads text,
  tarjeta text not null,
  moneda text not null default 'COP',
  mes date not null,
  pagos int not null default 0,
  monto numeric not null default 0,
  pagos_banco int not null default 0,     -- de esos, los que se encontraron en el extracto de la tarjeta
  monto_banco numeric not null default 0,
  unique (sociedad, cuenta_ads_id, tarjeta, moneda, mes)
);

-- Cobros de Meta (FACEBK) en los extractos de cada tarjeta por mes: cruzados con un pago de Meta (por sociedad) o sin cruce.
create table if not exists public.app_pub_extracto (
  id bigserial primary key,
  tarjeta text not null,
  moneda text not null default 'COP',
  mes date not null,
  sociedad text,                          -- null = cobro sin pago de Meta encontrado
  cobros int not null default 0,
  monto numeric not null default 0,
  unique (tarjeta, moneda, mes, sociedad)
);

-- 4x1000 del banco por cuenta bancaria, mes y tipo de salida, repartido por sociedad (null = por definir).
create table if not exists public.app_pub_gmf (
  id bigserial primary key,
  cuenta_banco text not null,
  mes date not null,
  categoria text not null,                -- Pago de tarjeta, Transferencia, Retiro en efectivo, Otros
  tarjeta text,
  sociedad text,
  base numeric not null default 0,        -- lo que salió de la cuenta
  gmf numeric not null default 0,         -- 4x1000 que le toca, ajustado a lo que cobró el banco ese mes
  unique (cuenta_banco, mes, categoria, tarjeta, sociedad)
);

-- Intereses, seguros y otros cargos de cada extracto de tarjeta, y quién los cubre.
create table if not exists public.app_pub_cargos (
  id bigserial primary key,
  tarjeta text not null,
  corte date not null,
  intereses numeric not null default 0,
  intereses_mora numeric not null default 0,
  cuota_manejo numeric not null default 0,
  seguro numeric not null default 0,
  otros numeric not null default 0,
  cubre text not null default 'Por definir',  -- el dueño, una sociedad o 'Por definir'
  nota text,
  unique (tarjeta, corte)
);

alter table public.app_pub_tarjetas enable row level security;
alter table public.app_pub_pagos enable row level security;
alter table public.app_pub_extracto enable row level security;
alter table public.app_pub_gmf enable row level security;
alter table public.app_pub_cargos enable row level security;

-- El dueño ve y cambia todo; los socios ven lo de su sociedad (tarjetas, extractos y cargos son del dueño: solo él).
create policy pub_tarjetas_owner on public.app_pub_tarjetas for all using (public.app_es_owner()) with check (public.app_es_owner());
create policy pub_extracto_owner on public.app_pub_extracto for all using (public.app_es_owner()) with check (public.app_es_owner());
create policy pub_cargos_owner on public.app_pub_cargos for all using (public.app_es_owner()) with check (public.app_es_owner());
create policy pub_pagos_owner on public.app_pub_pagos for all using (public.app_es_owner()) with check (public.app_es_owner());
create policy pub_gmf_owner on public.app_pub_gmf for all using (public.app_es_owner()) with check (public.app_es_owner());
create policy pub_pagos_socio on public.app_pub_pagos for select using (exists (
  select 1 from public.app_usuarios u where u.user_id = (select auth.uid()) and u.activo and u.rol = 'socio' and app_pub_pagos.sociedad = any(u.sociedades)));
create policy pub_gmf_socio on public.app_pub_gmf for select using (exists (
  select 1 from public.app_usuarios u where u.user_id = (select auth.uid()) and u.activo and u.rol = 'socio' and app_pub_gmf.sociedad = any(u.sociedades)));

-- Tarjetas que no son del dueño ni de la sociedad (ajenas): sus pagos se muestran aparte y no cuentan como pagado.
alter table public.app_pub_tarjetas add column if not exists ajena boolean not null default false;
