-- Pedido del dueño (28-dic-2026): recordarle todos los días a las 8 a. m. (Colombia) que falta la clave de Smart. Se apaga solo.
create or replace function public.smart_recordar(p_simular boolean default false) returns text
language plpgsql security definer set search_path to '' as $$
declare v_asunto text := '🔔 Pendiente: conectar Smart de A un clic Guatemala';
  v_texto text := 'Falta guardar la clave para que los pedidos de Smart lleguen solos cada hora.' || E'\n\n' ||
    '1. En Smart, entre a «Herramientas para desarrolladores» → «Claves de API» y cree una clave.' || E'\n' ||
    '2. En el computador, en la carpeta del Centro de Control, corra: zsh scripts/guardar-smart.sh' || E'\n' ||
    '3. Pegue la clave ahí (no se ve al pegarla) y avise en el chat. No la mande por el chat ni por correo.' || E'\n\n' ||
    'Este recordatorio llega todos los días a las 8 a. m. y se apaga solo cuando la clave quede guardada.';
begin
  if exists (select 1 from public.smart_conexion where cuenta = 'AUNCLIC_GT') then
    if not p_simular and exists (select 1 from cron.job where jobname = 'smart-recordar') then perform cron.unschedule('smart-recordar'); end if;
    return 'clave guardada: recordatorio apagado';
  end if;
  if p_simular then return v_asunto || E'\n' || v_texto; end if;
  perform public.push_avisar('conexiones', v_asunto, 'Falta guardar la clave de Smart. Los pasos van en el correo.', '/');
  perform public.peticiones_correo_dueno(v_asunto, v_texto);
  return v_asunto;
end $$;
revoke all on function public.smart_recordar(boolean) from public, anon, authenticated;
select cron.schedule('smart-recordar', '0 13 * * *', $c$ select public.smart_recordar(); $c$);
