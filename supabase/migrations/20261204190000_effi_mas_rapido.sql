-- Datos de Effi en el Centro de Control lo más rápido posible (4-dic-2026).
-- 1. effi-sync corría cada 5 minutos apenas llegaba cualquier aviso; los avisos de guías llegan con ~1 h de atraso desde
--    Effi, así que los estados tardaban hasta 5 minutos. Ahora corre siempre, cada 30 segundos. effi_sync_try_lock ya
--    impide que dos corridas se crucen.
create or replace function public.effi_sync_disparar()
returns bigint language plpgsql security definer set search_path to '' as $function$
begin
  return net.http_post(
    url := 'https://jlshlpotjpzwlxwdaktq.supabase.co/functions/v1/effi-sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-sync-token', (select decrypted_secret from vault.decrypted_secrets where name = 'effi_sync_token')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  );
end $function$;

select cron.alter_job(job_id := (select jobid from cron.job where jobname = 'effi-sync'), schedule := '30 seconds');

-- 2. Tableros con resumen: cada 3 minutos (antes 5). Cada refresco tarda unos 15 segundos.
select cron.alter_job(job_id := (select jobid from cron.job where jobname = 'effi-resumenes'), schedule := '*/3 * * * *');

-- 3. Órdenes de venta por aviso (llegan en ~45 s; auto-vigilancia las traía cada 2 minutos).
--    crear: solo si la orden todavía no está, para que un aviso tardío nunca la devuelva a «sin remisión».
--    anular: Effi lo manda cuando la orden pasa a remisión (trae id_remision_v) o cuando la anulan; es el estado final.
--    El Agente vuelve a leer cada orden en Effi antes de crear algo, así que esto no puede producir duplicados.
create or replace function public.auto_orden_por_aviso(p_cuenta text, p_evento text, d jsonb)
returns void language plpgsql security definer set search_path to '' as $function$
declare
  v_corrida timestamptz;
  v_error text;
  v_existe boolean;
begin
  select ultima_corrida, ultimo_error into v_corrida, v_error from public.auto_config where cuenta = p_cuenta;
  if not found or not (d ? 'id' and d ? 'sucursal' and d ? 'fecha_trans') then return; end if;
  v_existe := exists (select 1 from public.auto_ordenes a
    where a.cuenta = p_cuenta and a.sucursal = (d ->> 'sucursal')::int and a.id = (d ->> 'id')::int);
  if p_evento = 'orden_v.crear' then
    if v_existe or ((d ->> 'fecha_trans') || '+00')::timestamptz < now() - interval '15 minutes' then return; end if;
  elsif p_evento <> 'orden_v.anular' or not v_existe then
    return;
  end if;
  perform public.auto_ingest(p_cuenta, jsonb_build_array(jsonb_build_object('data', jsonb_build_array(d))), '[]'::jsonb);
  -- auto_ingest marca la corrida de auto-vigilancia; un aviso no es una corrida.
  update public.auto_config set ultima_corrida = v_corrida, ultimo_error = v_error where cuenta = p_cuenta;
end $function$;
revoke all on function public.auto_orden_por_aviso(text, text, jsonb) from public, anon, authenticated;

do $mig$
declare f text := pg_get_functiondef('public.effi_webhook_aplicar(text,jsonb)'::regprocedure);
begin
  if f not like '%auto_orden_por_aviso%' then
    f := replace(f, E'  end if;\n  return null;\nend',
      E'  elsif v_ev in (''orden_v.crear'', ''orden_v.anular'') then\n    perform public.auto_orden_por_aviso(p_cuenta, v_ev, d);\n  end if;\n  return null;\nend');
    if f not like '%auto_orden_por_aviso%' then raise exception 'No se encontró dónde agregar los avisos de órdenes'; end if;
    execute f;
  end if;
end $mig$;

-- 4. Medir la demora real (minutos entre el cambio en Effi y su llegada aquí) y avisar al dueño si se vuelve a atrasar.
create or replace function public.effi_demora()
returns jsonb language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object(
    'ultima_consulta_min', (select round((extract(epoch from now() - max(fin)) / 60)::numeric, 1) from public.effi_sync_runs),
    'avisos_guias_min', (select round((percentile_cont(0.5) within group (order by extract(epoch from w.recibido_en
        - (w.payload ->> 'fecha_evento')::timestamp at time zone 'UTC') / 60))::numeric, 1)
      from public.effi_webhook_events w
      where w.recibido_en > now() - interval '30 minutes' and w.payload ->> 'evento' = 'guia_transporte.tracking'));
$function$;
revoke all on function public.effi_demora() from public, anon, authenticated;

create or replace function public.effi_demora_vigilar()
returns text language plpgsql security definer set search_path to '' as $function$
declare d jsonb := public.effi_demora(); m numeric := (d ->> 'ultima_consulta_min')::numeric;
begin
  if m is not null and m <= 10 then return 'bien: ' || m || ' min'; end if;
  if exists (select 1 from public.app_push_cola where tipo = 'effi_demora' and creado_en > now() - interval '3 hours') then
    return 'atrasado, ya avisado'; end if;
  perform public.push_avisar('effi_demora', 'Los datos de Effi están atrasados',
    'La última consulta a Effi que terminó bien fue hace ' || coalesce(round(m)::text, 'muchos') || ' minutos.', '/');
  return 'atrasado: ' || coalesce(m::text, 'sin corridas');
end $function$;
revoke all on function public.effi_demora_vigilar() from public, anon, authenticated;

select cron.schedule('effi-demora-vigilar', '4-59/10 * * * *', 'select public.effi_demora_vigilar();');
