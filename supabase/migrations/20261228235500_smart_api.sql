-- Smart Commerce por API (A un clic Guatemala, 28-dic-2026): los pedidos llegan cada hora con la clave de solo lectura (sck_…)
-- guardada en el Vault. La API trae estado, guía, transportadora, productos, venta y envío; no trae billetera ni retiros.
-- La ganancia se calcula como en los archivos: venta − costo del producto − envío − 4 % (igual al centavo en 281 liquidaciones).
create table if not exists public.smart_conexion (
  cuenta text primary key references public.effi_accounts (slug),
  guardado_en timestamptz not null default now(),
  ultima_sync timestamptz,
  ultimo_error text,
  resumen jsonb
);
alter table public.smart_conexion enable row level security;
revoke all on public.smart_conexion from anon, authenticated;

create or replace function public.smart_clave(p_cuenta text) returns text language sql stable security definer set search_path to '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'smart_clave_' || lower(p_cuenta);
$$;

-- Guarda la clave solo si los pedidos que ve son los de A un clic Guatemala (compara los números de pedido).
create or replace function public.smart_guardar_clave(p_sync text, p_clave text, p_pedidos text[]) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v uuid; v_suyos int; v_n int := coalesce(cardinality(p_pedidos), 0); c constant text := 'AUNCLIC_GT';
begin
  if not coalesce(public.effi_check_sync_token(p_sync), false) then raise exception 'Token de sincronización inválido'; end if;
  if coalesce(p_clave, '') !~ '^sck_[!-~]{10,}$' then raise exception 'La clave debe empezar por sck_'; end if;
  select count(*) into v_suyos from public.dropi_ordenes o where o.cuenta = c and o.plataforma = 'smart' and o.id_orden_tienda = any (p_pedidos);
  if v_n = 0 or v_suyos * 10 < v_n * 3 then
    raise exception 'La clave no parece de A un clic Guatemala: de % pedidos que ve, % son de esa tienda', v_n, v_suyos;
  end if;
  select id into v from vault.secrets where name = 'smart_clave_aunclic_gt';
  if v is null then perform vault.create_secret(p_clave, 'smart_clave_aunclic_gt');
  else perform vault.update_secret(v, p_clave, 'smart_clave_aunclic_gt'); end if;
  insert into public.smart_conexion (cuenta) values (c) on conflict (cuenta) do update set guardado_en = now(), ultimo_error = null;
  return jsonb_build_object('pedidos', v_n, 'suyos', v_suyos);
end $$;

create or replace function public.smart_sync_resultado(p_cuenta text, p_error text, p_resumen jsonb) returns void
language plpgsql security definer set search_path to '' as $$
begin
  update public.smart_conexion set ultima_sync = case when p_error is null then now() else ultima_sync end,
    ultimo_error = p_error, resumen = p_resumen where cuenta = p_cuenta;
  if p_error is null then
    insert into public.conexion_vigilada (clave, nombre, horas, arreglo)
    values ('smart:' || p_cuenta, 'Smart A un clic Guatemala', 4, 'Revisar la clave de API en Smart Commerce.') on conflict (clave) do nothing;
  end if;
end $$;

-- Pedidos de la API. En los que ya vinieron por archivo solo cambia el estado, la guía y la transportadora; la plata es la del
-- archivo. En los nuevos se guarda todo. Con p_comparar no escribe nada.
create or replace function public.smart_guardar_pedidos(p_cuenta text, p_filas jsonb, p_comparar boolean default false) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v jsonb;
begin
  if p_cuenta <> 'AUNCLIC_GT' then raise exception 'Cuenta inválida: %', p_cuenta; end if;
  create temp table if not exists _smart (id bigint, id_smart text, fecha date, hora text, guia text, estatus text, ultimo_movimiento text,
    transportadora text, ciudad text, venta numeric, flete numeric, producto text, fecha_guia timestamp, items jsonb, costo numeric, existe boolean) on commit drop;
  truncate _smart;
  insert into _smart
  select distinct on (r.id) r.id, r.id_smart, r.fecha, r.hora, r.guia, r.estatus, r.ultimo_movimiento, r.transportadora, r.ciudad, r.venta, r.flete,
    r.producto, r.fecha_guia, r.items,
    -- Costo: el precio del catálogo de Smart; si no viene, el último que trajo un archivo. Si falta alguno, queda sin costo.
    (select case when count(*) = count(u.precio) and count(*) > 0 then sum(u.precio * u.cantidad) end from (
      select i.cantidad, coalesce(i.precio, (select p.precio_proveedor from public.dropi_orden_productos p join public.dropi_ordenes o on o.cuenta = p.cuenta and o.id = p.orden_id
        where p.cuenta = p_cuenta and o.plataforma = 'smart' and p.sku = i.sku and p.precio_proveedor is not null order by o.fecha desc limit 1)) as precio
      from jsonb_to_recordset(r.items) as i(sku text, cantidad numeric, precio numeric)) u),
    exists (select 1 from public.dropi_ordenes o where o.cuenta = p_cuenta and o.id = r.id)
  from jsonb_to_recordset(p_filas) as r(id bigint, id_smart text, fecha date, hora text, guia text, estatus text, ultimo_movimiento text,
    transportadora text, ciudad text, venta numeric, flete numeric, producto text, fecha_guia timestamp, items jsonb)
  order by r.id;
  -- Igual que en el archivo: un pedido nuevo sin guía todavía no entra.
  delete from _smart where not existe and guia is null;

  select jsonb_build_object('pedidos', count(*), 'nuevos', count(*) filter (where not s.existe), 'cambian_estado', count(*) filter (where s.existe and o.estatus is distinct from s.estatus),
    'cambios', (select jsonb_object_agg(k, n) from (select o2.estatus || ' → ' || s2.estatus as k, count(*) as n from _smart s2 join public.dropi_ordenes o2 on o2.cuenta = p_cuenta and o2.id = s2.id
       where o2.estatus is distinct from s2.estatus group by 1) z),
    'difiere_venta', count(*) filter (where s.existe and o.venta is distinct from s.venta), 'difiere_envio', count(*) filter (where s.existe and o.flete is distinct from s.flete),
    'difiere_costo', count(*) filter (where s.existe and o.costo is distinct from s.costo), 'difiere_guia', count(*) filter (where s.existe and o.guia is distinct from s.guia),
    'difiere_fecha', count(*) filter (where s.existe and o.fecha is distinct from s.fecha), 'sin_costo', count(*) filter (where s.costo is null))
  into v from _smart s left join public.dropi_ordenes o on o.cuenta = p_cuenta and o.id = s.id;
  if p_comparar then return v; end if;

  update public.dropi_ordenes o set estatus = s.estatus, guia = coalesce(s.guia, o.guia), transportadora = coalesce(s.transportadora, o.transportadora),
    ultimo_movimiento = s.ultimo_movimiento, fecha_guia = coalesce(o.fecha_guia, s.fecha_guia),
    venta = case when o.carga_id is null then s.venta else o.venta end,
    flete = case when o.carga_id is null then s.flete else o.flete end,
    comision = case when o.carga_id is null then round(s.venta * 0.04, 2) else o.comision end,
    costo = case when o.carga_id is null then coalesce(o.costo, s.costo) else o.costo end,
    ganancia = case when o.carga_id is null then s.venta - coalesce(o.costo, s.costo) - s.flete - round(s.venta * 0.04, 2) else o.ganancia end,
    actualizado_en = now()
  from _smart s where s.existe and o.cuenta = p_cuenta and o.id = s.id and o.plataforma = 'smart';

  insert into public.dropi_ordenes (cuenta, id, fecha, hora, guia, estatus, transportadora, ciudad, venta, costo, flete, comision, ganancia,
    ultimo_movimiento, tipo_tienda, tienda, id_orden_tienda, categorias, fecha_guia, recuperado)
  select p_cuenta, s.id, s.fecha, s.hora, s.guia, s.estatus, s.transportadora, s.ciudad, s.venta, s.costo, s.flete, round(s.venta * 0.04, 2),
    s.venta - s.costo - s.flete - round(s.venta * 0.04, 2), s.ultimo_movimiento, 'SMART', 'smart', s.id_smart, s.producto, s.fecha_guia, false
  from _smart s where not s.existe;

  insert into public.dropi_orden_productos (cuenta, orden_id, linea, sku, producto, cantidad, precio_proveedor, precio_proveedor_total)
  select p_cuenta, s.id, i.n, i.e ->> 'sku', i.e ->> 'nombre', (i.e ->> 'cantidad')::numeric,
    case when jsonb_array_length(s.items) = 1 then s.costo / nullif((i.e ->> 'cantidad')::numeric, 0) else (i.e ->> 'precio')::numeric end,
    case when jsonb_array_length(s.items) = 1 then s.costo else (i.e ->> 'precio')::numeric * (i.e ->> 'cantidad')::numeric end
  from _smart s cross join lateral jsonb_array_elements(s.items) with ordinality as i(e, n) where not s.existe;

  -- Billetera calculada: solo para lo que la billetera real todavía no trae.
  delete from public.dropi_cartera c using _smart s
  where c.cuenta = p_cuenta and c.orden_id = s.id and c.descripcion like '%(Smart Commerce%' and c.descripcion not like '%billetera real%';
  insert into public.dropi_cartera (cuenta, id, fecha, tipo, monto, orden_id, guia, descripcion)
  select p_cuenta, o.id * 10 + case when o.estatus = 'ENTREGADO' then 1 else 2 end, coalesce(o.fecha_guia, o.fecha::timestamp),
    case when o.estatus = 'ENTREGADO' then 'ENTRADA' else 'SALIDA' end, case when o.estatus = 'ENTREGADO' then o.ganancia else 27.50 end, o.id, o.guia,
    case when o.estatus = 'ENTREGADO' then 'ENTRADA POR GANANCIA EN LA ORDEN (Smart Commerce, calculada con el pedido)'
      else 'SALIDA DE COBRO DE DEVOLUCION (Smart Commerce, provisional: Q26 de envío perdido + Q1,50 de penalización)' end
  from public.dropi_ordenes o join _smart s on s.id = o.id
  where o.cuenta = p_cuenta and o.plataforma = 'smart' and o.estatus in ('ENTREGADO', 'DEVOLUCION') and (o.estatus = 'DEVOLUCION' or o.ganancia is not null)
    and not exists (select 1 from public.dropi_cartera x where x.cuenta = p_cuenta and x.orden_id = o.id and x.descripcion like '%(Smart Commerce, billetera real%');
  return v;
end $$;

revoke all on function public.smart_clave(text), public.smart_guardar_clave(text, text, text[]), public.smart_sync_resultado(text, text, jsonb),
  public.smart_guardar_pedidos(text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.smart_clave(text), public.smart_sync_resultado(text, text, jsonb), public.smart_guardar_pedidos(text, jsonb, boolean) to service_role;
grant execute on function public.smart_guardar_clave(text, text, text[]) to anon, service_role;

-- Vigilancia: si Smart deja de sincronizar, avisa como las demás conexiones.
do $do$
declare d text := pg_get_functiondef('public.conexiones_salud()'::regprocedure); v text := d;
begin
  d := replace(d, $a$from public.icomfly_conexion c$a$, $a$from public.icomfly_conexion c
    union all select 'smart:' || c.cuenta, c.ultima_sync, c.ultimo_error from public.smart_conexion c$a$);
  if d = v then raise exception 'conexiones_salud: no se encontró icomfly'; end if;
  execute d;
end $do$;

-- Al volver a subir el archivo de pedidos se borraban también las liquidaciones reales de esos pedidos: ahora solo la calculada.
do $do$
declare d text := pg_get_functiondef('public.app_cargar(text,text,text,jsonb,bigint,jsonb)'::regprocedure); v text := d;
begin
  d := replace(d, $a$and c.orden_id = r.id and c.descripcion like '%(Smart Commerce%';$a$, $a$and c.orden_id = r.id and c.descripcion like '%(Smart Commerce%' and c.descripcion not like '%billetera real%';$a$);
  if d = v then raise exception 'app_cargar: no se encontró el borrado de Smart'; end if;
  execute d;
end $do$;

select cron.schedule('smart-sync', '25 * * * *', $c$
  select net.http_post(url := 'https://jlshlpotjpzwlxwdaktq.supabase.co/functions/v1/smart-sync',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-sync-token', (select decrypted_secret from vault.decrypted_secrets where name = 'effi_sync_token')),
    body := '{}'::jsonb, timeout_milliseconds := 120000); $c$);
