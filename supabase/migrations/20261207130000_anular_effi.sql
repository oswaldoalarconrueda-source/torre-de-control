-- 🗑 Anular en Effi desde cualquier pantalla (pedido de una empleada, aprobado por el dueño el 7-dic-2026): anular una orden
-- de venta o una remisión sin entrar a Effi, con su motivo. Reglas del dueño:
--   · Lo hacen el dueño, los socios y el equipo al que se le marque el módulo «Anular en Effi» (por tienda).
--   · Si la remisión tiene guía que todavía no salió (sin relación de despacho), se anulan la guía y luego la remisión; si
--     ya salió, no se anula nada y se explica.
--   · Ecuador se permite, con el aviso de que anular puede descuadrar LucidBot.
-- En Effi, al pasar una orden a remisión la orden queda cerrada (anulada) sola, y si después se anula la remisión la orden
-- sigue cerrada: por eso una orden con remisión se anula anulando su guía y su remisión.
-- La búsqueda y la anulación las hace la función anular-effi (en vivo contra Effi, una petición tras otra); aquí quedan el
-- permiso y la bitácora.

create table if not exists public.anulaciones (
  id bigint generated always as identity primary key,
  cuenta text not null,
  tipo text not null check (tipo in ('orden', 'remision')),
  sucursal integer not null,
  documento bigint not null,
  categoria text,
  motivo text not null,
  resumen jsonb,
  pasos jsonb not null default '[]'::jsonb,
  estado text not null default 'en_curso' check (estado in ('en_curso', 'ok', 'error', 'parcial')),
  mensaje text,
  user_id uuid,
  por text,
  creado_en timestamptz not null default now(),
  hecho_en timestamptz
);
create index if not exists anulaciones_cuenta_idx on public.anulaciones (cuenta, creado_en desc);
alter table public.anulaciones enable row level security;
revoke all on public.anulaciones from anon, authenticated;

-- ¿Puede esta persona anular en esta tienda? Dueño (todas), socios (las de su sociedad) y quien tenga el módulo «anular».
create or replace function public.anular_puede(p_cuenta text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.app_es_owner() or p_cuenta = any (public.app_cuentas_visibles('anular'));
$$;

-- Tiendas donde puede anular (para el selector de país). Honduras y El Salvador de A un clic van por Drop, no por Effi.
create or replace function public.anular_tiendas()
returns text[] language sql stable security definer set search_path = '' as $$
  select case when public.app_es_owner()
    then array(select a.slug from public.effi_accounts a where a.tipo = 'tienda' and a.activa and a.slug not in ('AUNCLIC_HN', 'AUNCLIC_SV'))
    else array(select c from unnest(public.app_cuentas_visibles('anular')) c
               join public.effi_accounts a on a.slug = c where a.tipo = 'tienda' and a.activa and a.slug not in ('AUNCLIC_HN', 'AUNCLIC_SV')) end;
$$;

-- Lo último que anuló esta persona (el dueño ve lo de todos), para la lista de la ventana.
create or replace function public.anular_recientes()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x.creado_en desc), '[]'::jsonb) from (
    select id, cuenta, tipo, sucursal, documento, categoria, motivo, estado, mensaje, por, creado_en, hecho_en, pasos
    from public.anulaciones
    where public.app_es_owner() or user_id = (select auth.uid())
    order by creado_en desc limit 15) x;
$$;

revoke all on function public.anular_puede(text), public.anular_tiendas(), public.anular_recientes() from public, anon;
grant execute on function public.anular_puede(text), public.anular_tiendas(), public.anular_recientes() to authenticated;
