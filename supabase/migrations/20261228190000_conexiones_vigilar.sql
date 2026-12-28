-- 🔌 Alerta de conexiones caídas (pedido del dueño, 28-dic-2026): el permiso de Drop estuvo vencido 19 días y nadie lo notó.
-- Cada 30 minutos se mira cuándo sincronizó bien por última vez cada conexión de afuera (Drop, Dropi, icomfly, Meta, TikTok).
-- Si pasa su límite de horas: un correo y un aviso al celular del dueño; si sigue caída, un recordatorio cada 3 días; y otro
-- aviso cuando vuelve. Effi ya tiene sus propias alertas (effi_demora_vigilar y effi_webhooks_vigilar).
create table if not exists public.conexion_vigilada (
  clave text primary key,          -- 'drop:AUNCLIC_HN', 'meta:meta_access_token_x', 'tiktok:AUNCLIC'
  nombre text not null,
  horas numeric not null,          -- límite sin sincronizar
  arreglo text,                    -- qué hacer, en palabras simples
  activa boolean not null default true,
  caida_en timestamptz,            -- desde cuándo está abierta la alerta (null = bien)
  avisada_en timestamptz
);
alter table public.conexion_vigilada enable row level security;
revoke all on public.conexion_vigilada from anon, authenticated;

create or replace function public.conexiones_salud()
 returns table (clave text, nombre text, horas numeric, arreglo text, ultima timestamptz, error text, caida boolean, caida_en timestamptz, avisada_en timestamptz)
 language sql stable security definer set search_path to '' as $function$
  with lecturas as (
    select 'drop:' || c.cuenta as clave, c.ultima_sync as ultima, c.ultimo_error as error from public.drop_conexion c
    union all select 'dropi:' || c.cuenta, c.ultima_sync, c.ultimo_error from public.dropi_conexion c where c.sincroniza
    union all select 'icomfly:' || c.cuenta, c.ultima_sync, c.ultimo_error from public.icomfly_conexion c
    union all select 'meta:' || m.token, max(m.ultima_sync), max(m.ultimo_error) from public.meta_cuentas_ads m where not m.excluir group by m.token
    union all select 'tiktok:AUNCLIC', max(p.actualizado_en), null from public.app_publicidad_campanas p
      where p.cuenta like 'AUNCLIC%' and p.cuenta_ads like 'TikTok%'
  )
  select v.clave, v.nombre, v.horas, v.arreglo, l.ultima, l.error,
    l.ultima is null or l.ultima < now() - make_interval(mins => (v.horas * 60)::int), v.caida_en, v.avisada_en
  from public.conexion_vigilada v left join lecturas l on l.clave = v.clave
  where v.activa order by v.nombre;
$function$;

create or replace function public.conexiones_vigilar(p_simular boolean default false)
 returns text language plpgsql security definer set search_path to '' as $function$
declare
  r record; caidas text[] := '{}'; vueltas text[] := '{}'; n_caidas text[] := '{}'; n_vueltas text[] := '{}'; v_asunto text; v_texto text;
begin
  for r in select * from public.conexiones_salud() loop
    if r.caida and (r.caida_en is null or r.avisada_en < now() - interval '3 days') then
      n_caidas := n_caidas || r.nombre;
      caidas := caidas || ('• ' || r.nombre || ': sin datos nuevos desde ' ||
        coalesce('el ' || to_char(r.ultima at time zone 'America/Bogota', 'DD/MM/YYYY HH24:MI'), 'siempre') || '.' || coalesce(' ' || r.arreglo, ''));
      if not p_simular then
        update public.conexion_vigilada v set caida_en = coalesce(v.caida_en, now()), avisada_en = now() where v.clave = r.clave;
      end if;
    elsif not r.caida and r.caida_en is not null then
      n_vueltas := n_vueltas || r.nombre;
      vueltas := vueltas || ('• ' || r.nombre || ': volvió a sincronizar.');
      if not p_simular then update public.conexion_vigilada v set caida_en = null, avisada_en = null where v.clave = r.clave; end if;
    end if;
  end loop;
  if cardinality(caidas) + cardinality(vueltas) = 0 then return 'sin novedad'; end if;
  v_asunto := case when cardinality(caidas) > 0 then '🔌 Conexión caída: ' || array_to_string(n_caidas, ', ')
    else '✅ Conexión recuperada: ' || array_to_string(n_vueltas, ', ') end;
  v_texto := case when cardinality(caidas) > 0 then 'Estas conexiones dejaron de sincronizar con el Centro de Control:' || E'\n\n' || array_to_string(caidas, E'\n') || E'\n\n' else '' end ||
    case when cardinality(vueltas) > 0 then 'Ya funcionan otra vez:' || E'\n\n' || array_to_string(vueltas, E'\n') || E'\n\n' else '' end ||
    case when cardinality(caidas) > 0 then 'Mientras tanto, las cifras de esas tiendas están incompletas. Si sigue igual, se avisa de nuevo en 3 días.' else '' end;
  if p_simular then return v_asunto || E'\n' || v_texto; end if;
  perform public.push_avisar('conexiones', v_asunto, left(array_to_string(caidas || vueltas, ' '), 390), '/');
  perform public.peticiones_correo_dueno(v_asunto, v_texto);
  return v_asunto;
end $function$;
revoke all on function public.conexiones_salud() from public, anon, authenticated;
revoke all on function public.conexiones_vigilar(boolean) from public, anon, authenticated;

insert into public.conexion_vigilada (clave, nombre, horas, arreglo) values
  ('drop:AUNCLIC_HN', 'Drop Honduras', 4, 'Hay que autorizar Drop otra vez: pídeselo a Claude.'),
  ('drop:AUNCLIC_SV', 'Drop El Salvador', 4, 'Hay que autorizar Drop otra vez: pídeselo a Claude.'),
  ('dropi:AUNCLIC_GT', 'Dropi A un clic Guatemala', 4, 'Hay que autorizar Dropi otra vez: pídeselo a Claude.'),
  ('icomfly:AUNCLIC_HN', 'icomfly Honduras', 4, 'Revisar el token en icomfly.'),
  ('icomfly:AUNCLIC_SV', 'icomfly El Salvador', 4, 'Revisar el token en icomfly.'),
  ('icomfly:TIENDA_CO', 'icomfly Joalix Colombia', 4, 'Revisar el token en icomfly.'),
  ('icomfly:TIENDA_EC', 'icomfly Joalix Ecuador', 4, 'Revisar el token en icomfly.'),
  ('meta:meta_access_token_aunclic', 'Meta A un clic', 4, 'Revisar el token del portafolio en Meta.'),
  ('meta:meta_access_token_valka', 'Meta Valka', 4, 'Revisar el token del portafolio en Meta.'),
  ('meta:meta_access_token_joaquin', 'Meta Joalix (Joaquín)', 4, 'Revisar el token del portafolio en Meta.'),
  ('meta:meta_access_token_distrishop', 'Meta Joalix (Distri Shop)', 4, 'Revisar el token del portafolio en Meta.'),
  ('tiktok:AUNCLIC', 'TikTok A un clic', 30, 'Volver a conectar «TikTok for Business» en Claude.')
on conflict (clave) do nothing;

-- Cada 30 minutos.
select cron.schedule('conexiones-vigilar', '12,42 * * * *', $c$ select public.conexiones_vigilar(); $c$);
