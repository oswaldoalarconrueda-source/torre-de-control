-- Pedido del dueño (28-dic-2026): wallet «Cash Colombia» en Wallet en vivo (solo Joalix). Es la plata que los clientes pagan por
-- fuera de la plataforma (la guía sale sin recaudo) y lo que se paga con ella. Se alimenta con el Excel de la relación: cada subida
-- reemplaza los años que trae el archivo y rehace lo que entra al PyG, así no se duplica nada:
--   · ingresos y reintegros → app_ajustes_pyg («Otros ingresos: …» y «Otros gastos: …»), en el mes en que entró la plata;
--   · gastos → app_gastos_mensuales («… (efectivo)»), que es lo que resta el PyG y lo que muestra el menú Gastos.
create table if not exists public.app_efectivo_soportes (
  id bigint generated always as identity primary key,
  cuenta text not null references public.effi_accounts(slug),
  nombre text not null,
  archivo text not null check (length(archivo) < 4000000),  -- el Excel en base64, para volver a abrirlo
  saldo_real numeric not null,                              -- lo que hay en la cuenta según el archivo
  nota text,                                                -- quién asume la diferencia, si la hay
  subido_en timestamptz not null default now(),
  subido_por uuid default auth.uid()
);
create table if not exists public.app_efectivo_mov (
  id bigint generated always as identity primary key,
  cuenta text not null references public.effi_accounts(slug),
  fecha date not null,
  tipo text not null check (tipo in ('ingreso', 'reintegro', 'gasto')),
  grupo text check (grupo in ('apps', 'operativo')),        -- solo gastos
  concepto text not null,
  monto numeric not null check (monto > 0),
  soporte_id bigint references public.app_efectivo_soportes(id),
  check ((tipo = 'gasto') = (grupo is not null))
);
create index if not exists app_efectivo_mov_cuenta on public.app_efectivo_mov (cuenta, fecha);
alter table public.app_efectivo_soportes enable row level security;
alter table public.app_efectivo_mov enable row level security;
revoke all on public.app_efectivo_soportes, public.app_efectivo_mov from anon, authenticated;
grant select on public.app_efectivo_soportes, public.app_efectivo_mov to authenticated;
drop policy if exists efectivo_soportes_leer on public.app_efectivo_soportes;
create policy efectivo_soportes_leer on public.app_efectivo_soportes for select to authenticated
  using (cuenta = any ((select public.app_cuentas_visibles('dinero'))::text[]));
drop policy if exists efectivo_mov_leer on public.app_efectivo_mov;
create policy efectivo_mov_leer on public.app_efectivo_mov for select to authenticated
  using (cuenta = any ((select public.app_cuentas_visibles('dinero'))::text[]));

create or replace function public.efectivo_cargar(p_cuenta text, p_nombre text, p_archivo text, p_saldo numeric, p_nota text, p_movs jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_soporte bigint; v_anios int[]; v_hoy date := (now() at time zone 'America/Bogota')::date; v_n int;
begin
  if not public.app_es_owner() then raise exception 'Solo el dueño puede cargar la relación de efectivo'; end if;
  if not exists (select 1 from public.effi_accounts where slug = p_cuenta and tipo = 'tienda') then raise exception 'Tienda desconocida'; end if;
  if coalesce(jsonb_array_length(p_movs), 0) = 0 or p_saldo is null then raise exception 'El archivo no trae movimientos o saldo'; end if;
  select array_agg(distinct extract(year from (x->>'fecha')::date)::int) into v_anios from jsonb_array_elements(p_movs) x;
  perform pg_advisory_xact_lock(hashtext('efectivo:' || p_cuenta));

  insert into public.app_efectivo_soportes (cuenta, nombre, archivo, saldo_real, nota)
    values (p_cuenta, p_nombre, p_archivo, p_saldo, nullif(btrim(p_nota), '')) returning id into v_soporte;
  delete from public.app_efectivo_mov where cuenta = p_cuenta and extract(year from fecha)::int = any (v_anios);
  insert into public.app_efectivo_mov (cuenta, fecha, tipo, grupo, concepto, monto, soporte_id)
    select p_cuenta, (x->>'fecha')::date, x->>'tipo', case when x->>'tipo' = 'gasto' then x->>'grupo' end, btrim(x->>'concepto'), (x->>'monto')::numeric, v_soporte
    from jsonb_array_elements(p_movs) x;
  get diagnostics v_n = row_count;

  -- PyG: se rehace desde los movimientos guardados.
  delete from public.app_ajustes_pyg where cuenta = p_cuenta and concepto in ('Otros ingresos: clientes que pagaron por Nequi', 'Otros gastos: devoluciones a clientes (Nequi)')
    and extract(year from fecha)::int = any (v_anios);
  insert into public.app_ajustes_pyg (cuenta, fecha, concepto, monto, n)
    select p_cuenta, least((mes + interval '1 month' - interval '1 day')::date, greatest(v_hoy, mes)),
      case tipo when 'ingreso' then 'Otros ingresos: clientes que pagaron por Nequi' else 'Otros gastos: devoluciones a clientes (Nequi)' end,
      case tipo when 'ingreso' then total else -total end, n
    from (select date_trunc('month', fecha)::date as mes, tipo, sum(monto) as total, count(*) as n from public.app_efectivo_mov
          where cuenta = p_cuenta and tipo in ('ingreso', 'reintegro') and extract(year from fecha)::int = any (v_anios) group by 1, 2) m;
  delete from public.app_gastos_mensuales where cuenta = p_cuenta and concepto like '% (efectivo)' and extract(year from mes)::int = any (v_anios);
  insert into public.app_gastos_mensuales (cuenta, mes, tipo, concepto, monto)
    select p_cuenta, date_trunc('month', fecha)::date, grupo, concepto || ' (efectivo)', sum(monto) from public.app_efectivo_mov
    where cuenta = p_cuenta and tipo = 'gasto' and extract(year from fecha)::int = any (v_anios) group by 2, 3, 4;
  return jsonb_build_object('soporte', v_soporte, 'movimientos', v_n);
end $$;
revoke all on function public.efectivo_cargar(text, text, text, numeric, text, jsonb) from public, anon;
grant execute on function public.efectivo_cargar(text, text, text, numeric, text, jsonb) to authenticated;
