-- 📮 Peticiones (pedido del dueño, 5-dic-2026): los empleados, socios y proveedores de todas las sociedades le dejan al
-- dueño sus peticiones o necesidades (una herramienta o pantalla, un cambio, un problema, una mejora) en vez de escribirle
-- por WhatsApp. El dueño recibe aviso (push y correo) y las atiende como un CRM: estado, conversación y cierre.
-- Todo pasa por funciones: cada persona ve solo las suyas; el dueño ve todas.

create table if not exists public.peticiones (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  nombre text,
  email text,
  sociedad text,
  tipo text not null default 'mejora' check (tipo in ('mejora', 'herramienta', 'cambio', 'problema', 'otra')),
  titulo text not null check (length(titulo) between 3 and 140),
  detalle text check (length(detalle) <= 4000),
  urgencia text not null default 'normal' check (urgencia in ('normal', 'urgente')),
  estado text not null default 'nueva' check (estado in ('nueva', 'en_revision', 'en_proceso', 'resuelta', 'descartada')),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  cerrado_en timestamptz,
  -- Quién movió la petición por última vez y hasta cuándo la vio cada lado (para los números del menú).
  ultimo_por text not null default 'autor' check (ultimo_por in ('autor', 'dueno')),
  visto_dueno_en timestamptz,
  visto_autor_en timestamptz not null default now()
);
create index if not exists peticiones_user_idx on public.peticiones (user_id, actualizado_en desc);
create index if not exists peticiones_estado_idx on public.peticiones (estado, actualizado_en desc);

create table if not exists public.peticiones_mensajes (
  id bigint generated always as identity primary key,
  peticion_id bigint not null references public.peticiones (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  lado text not null check (lado in ('autor', 'dueno')),
  nombre text,
  texto text check (length(texto) <= 4000),
  estado_nuevo text,
  creado_en timestamptz not null default now()
);
create index if not exists peticiones_mensajes_idx on public.peticiones_mensajes (peticion_id, creado_en);

alter table public.peticiones enable row level security;
alter table public.peticiones_mensajes enable row level security;
-- Sin políticas: nadie lee ni escribe directo; solo por las funciones de abajo.
revoke all on public.peticiones, public.peticiones_mensajes from anon, authenticated;

-- Correo al dueño por la función «correo» (Gmail del Centro de Control). Si falla, la petición igual queda guardada.
create or replace function public.peticiones_correo_dueno(p_asunto text, p_texto text)
returns void language plpgsql security definer set search_path = '' as $$
declare para text[];
begin
  select array_agg(email) into para from public.app_usuarios where rol = 'owner' and activo and email is not null;
  if para is null then return; end if;
  perform net.http_post(url := 'https://jlshlpotjpzwlxwdaktq.supabase.co/functions/v1/correo',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-sync-token', (select decrypted_secret from vault.decrypted_secrets where name = 'effi_sync_token')),
    body := jsonb_build_object('para', to_jsonb(para), 'asunto', left(p_asunto, 150), 'texto', p_texto),
    timeout_milliseconds := 15000);
exception when others then null;
end $$;
revoke all on function public.peticiones_correo_dueno(text, text) from public, anon, authenticated;

-- Crear una petición (cualquier usuario activo). Avisa al dueño por push y por correo.
create or replace function public.peticion_crear(p_tipo text, p_titulo text, p_detalle text, p_urgencia text default 'normal')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  u public.app_usuarios;
  soc text;
  nuevo bigint;
  tipos jsonb := '{"mejora":"Mejora","herramienta":"Herramienta o pantalla","cambio":"Cambio","problema":"Problema","otra":"Otra"}';
begin
  select * into u from public.app_usuarios where user_id = (select auth.uid());
  if u.user_id is null or not u.activo or u.rol in ('pendiente', 'rechazado') then raise exception 'Tu usuario no está activo'; end if;
  if length(trim(coalesce(p_titulo, ''))) < 3 then raise exception 'Escribe qué necesitas (al menos 3 letras)'; end if;
  -- Sociedad de quien pide: la de socio, o las de las tiendas que tiene asignadas.
  soc := case when u.rol = 'owner' then 'Dueño'
    else coalesce(array_to_string(u.sociedades, ', '),
      (select string_agg(distinct a.sociedad, ', ') from public.app_permisos p join public.effi_accounts a on a.slug = p.cuenta
        where p.user_id = u.user_id and a.sociedad is not null)) end;
  insert into public.peticiones (user_id, nombre, email, sociedad, tipo, titulo, detalle, urgencia)
  values (u.user_id, coalesce(nullif(trim(u.nombre), ''), u.email), u.email, soc,
    coalesce(nullif(p_tipo, ''), 'mejora'), left(trim(p_titulo), 140), nullif(left(trim(coalesce(p_detalle, '')), 4000), ''),
    case when p_urgencia = 'urgente' then 'urgente' else 'normal' end)
  returning id into nuevo;
  if u.rol <> 'owner' then
    perform public.push_avisar('peticion',
      case when p_urgencia = 'urgente' then '🚨 Petición urgente' else '📮 Nueva petición' end || ' de ' || coalesce(nullif(trim(u.nombre), ''), u.email),
      left(trim(p_titulo), 200), '/peticiones?p=' || nuevo, null);
    perform public.peticiones_correo_dueno(
      (case when p_urgencia = 'urgente' then '🚨 Petición urgente: ' else '📮 Nueva petición: ' end) || left(trim(p_titulo), 100),
      coalesce(nullif(trim(u.nombre), ''), u.email) || coalesce(' (' || soc || ')', '') || ' te dejó una petición en el Centro de Control.' || E'\n\n' ||
      'Tipo: ' || coalesce(tipos ->> p_tipo, 'Otra') || E'\n' ||
      'Qué necesita: ' || trim(p_titulo) || E'\n' ||
      coalesce(E'\n' || nullif(trim(coalesce(p_detalle, '')), '') || E'\n', '') || E'\n' ||
      'Respóndela aquí: https://torre-de-control-inky.vercel.app/peticiones?p=' || nuevo);
  end if;
  return nuevo;
end $$;

-- Responder (el dueño o quien la hizo) y, solo el dueño, cambiar el estado. Avisa al otro lado.
create or replace function public.peticion_responder(p_id bigint, p_texto text default null, p_estado text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.peticiones;
  yo uuid := (select auth.uid());
  dueno boolean := public.app_es_owner();
  lado text;
  quien text;
  nombres jsonb := '{"nueva":"Nueva","en_revision":"En revisión","en_proceso":"En proceso","resuelta":"Resuelta","descartada":"Descartada"}';
begin
  select * into p from public.peticiones where id = p_id;
  if p.id is null or not (dueno or p.user_id = yo) then raise exception 'Esa petición no existe'; end if;
  if p_estado is not null and not dueno then raise exception 'Solo el dueño cambia el estado'; end if;
  if p_estado is not null and not (nombres ? p_estado) then raise exception 'Estado no válido'; end if;
  if nullif(trim(coalesce(p_texto, '')), '') is null and (p_estado is null or p_estado = p.estado) then return; end if;
  lado := case when dueno and p.user_id <> yo then 'dueno' else 'autor' end;
  select coalesce(nullif(trim(nombre), ''), email) into quien from public.app_usuarios where user_id = yo;
  insert into public.peticiones_mensajes (peticion_id, user_id, lado, nombre, texto, estado_nuevo)
  values (p_id, yo, lado, quien, nullif(left(trim(coalesce(p_texto, '')), 4000), ''),
    case when p_estado is not null and p_estado <> p.estado then p_estado end);
  update public.peticiones set
    estado = coalesce(p_estado, estado),
    cerrado_en = case when coalesce(p_estado, estado) in ('resuelta', 'descartada') then coalesce(cerrado_en, now()) else null end,
    actualizado_en = now(), ultimo_por = lado,
    visto_dueno_en = case when lado = 'dueno' then now() else visto_dueno_en end,
    visto_autor_en = case when lado = 'autor' then now() else visto_autor_en end
  where id = p_id;
  if lado = 'dueno' then
    perform public.push_avisar('peticion', '📮 Respuesta a tu petición',
      case when p_estado is not null and p_estado <> p.estado then (nombres ->> p_estado) || ': ' else '' end || left(p.titulo, 120),
      '/peticiones?p=' || p_id, p.user_id);
  elsif not dueno then
    perform public.push_avisar('peticion', '📮 ' || coalesce(quien, 'Alguien') || ' respondió', left(p.titulo, 200), '/peticiones?p=' || p_id, null);
  end if;
end $$;

-- Marcar como vista (al abrirla): apaga su número en el menú.
create or replace function public.peticion_visto(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.peticiones set
    visto_dueno_en = case when public.app_es_owner() then now() else visto_dueno_en end,
    visto_autor_en = case when user_id = (select auth.uid()) then now() else visto_autor_en end
  where id = p_id and (public.app_es_owner() or user_id = (select auth.uid()));
end $$;

-- Lista con su conversación. El dueño ve todas; los demás, las suyas.
create or replace function public.peticiones_lista()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'nombre', p.nombre, 'email', p.email, 'sociedad', p.sociedad, 'tipo', p.tipo, 'titulo', p.titulo,
    'detalle', p.detalle, 'urgencia', p.urgencia, 'estado', p.estado, 'creado_en', p.creado_en, 'actualizado_en', p.actualizado_en,
    'cerrado_en', p.cerrado_en, 'mia', p.user_id = (select auth.uid()),
    'sin_leer', case when public.app_es_owner() and p.user_id <> (select auth.uid())
      then p.ultimo_por = 'autor' and (p.visto_dueno_en is null or p.visto_dueno_en < p.actualizado_en)
      else p.ultimo_por = 'dueno' and p.visto_autor_en < p.actualizado_en end,
    'mensajes', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'lado', m.lado, 'nombre', m.nombre, 'texto', m.texto,
        'estado_nuevo', m.estado_nuevo, 'creado_en', m.creado_en) order by m.creado_en), '[]'::jsonb)
      from public.peticiones_mensajes m where m.peticion_id = p.id)
  ) order by p.actualizado_en desc), '[]'::jsonb)
  from public.peticiones p
  where public.app_es_owner() or p.user_id = (select auth.uid());
$$;

-- Número del menú: al dueño, las que tienen algo nuevo de quien pidió; a los demás, las que el dueño les respondió.
create or replace function public.peticiones_menu()
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.peticiones p
  where case when public.app_es_owner() and p.user_id <> (select auth.uid())
    then p.ultimo_por = 'autor' and (p.visto_dueno_en is null or p.visto_dueno_en < p.actualizado_en)
    else p.user_id = (select auth.uid()) and p.ultimo_por = 'dueno' and p.visto_autor_en < p.actualizado_en end;
$$;

revoke all on function public.peticion_crear(text, text, text, text), public.peticion_responder(bigint, text, text),
  public.peticion_visto(bigint), public.peticiones_lista(), public.peticiones_menu() from public, anon;
grant execute on function public.peticion_crear(text, text, text, text), public.peticion_responder(bigint, text, text),
  public.peticion_visto(bigint), public.peticiones_lista(), public.peticiones_menu() to authenticated;
