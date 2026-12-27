-- 💵 Flujo de Caja como el proyecto viejo (25-dic-2026): toda la plata que entra y sale de las cuentas del negocio.
-- Cada fila es un movimiento de la cuenta principal (o un pago de tarjeta del negocio hecho desde la cuenta personal), ya conciliado
-- contra su respaldo. Los datos se cargan por SQL desde tools/cierre-costos (no van en el repo).
--   grupo: flujo (suma al saldo de su sociedad) · entre_cuentas (traslados con la cuenta personal) · personal (del dueño, no suma)
--          · sin_identificar (por verificar, no suma hasta saber qué es)
create table if not exists public.app_flujo_caja (
  id bigserial primary key,
  sociedad text,
  cuenta_banco text not null,
  fecha date not null,
  tipo text not null check (tipo in ('INGRESO','GASTO')),
  concepto text not null,
  pais text,
  tarjeta text,
  observacion text,
  original text,
  monto numeric not null,
  conciliado boolean not null default false,
  estado text,
  grupo text not null default 'flujo',
  nota text
);
create index if not exists app_flujo_caja_fecha on public.app_flujo_caja (sociedad, fecha);

-- Retiros de wallet que no llegaron a la cuenta principal (nómina, terceros, otras cuentas).
create table if not exists public.app_flujo_retiros (
  id bigserial primary key,
  sociedad text,
  fecha date not null,
  pais text,
  solicitud text,
  valor numeric,
  moneda text,
  valor_cop numeric,
  destino text,
  estado text,
  nota text
);

alter table public.app_flujo_caja enable row level security;
alter table public.app_flujo_retiros enable row level security;

create policy app_flujo_caja_owner on public.app_flujo_caja for all using (public.app_es_owner()) with check (public.app_es_owner());
create policy app_flujo_retiros_owner on public.app_flujo_retiros for all using (public.app_es_owner()) with check (public.app_es_owner());
create policy app_flujo_caja_socio on public.app_flujo_caja for select using (
  exists (select 1 from public.app_usuarios u where u.user_id = (select auth.uid()) and u.activo and u.rol = 'socio' and app_flujo_caja.sociedad = any(u.sociedades)));
create policy app_flujo_retiros_socio on public.app_flujo_retiros for select using (
  exists (select 1 from public.app_usuarios u where u.user_id = (select auth.uid()) and u.activo and u.rol = 'socio' and app_flujo_retiros.sociedad = any(u.sociedades)));
