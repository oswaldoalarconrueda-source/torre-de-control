-- Cada 5 minutos se traen los motivos de rechazo de las novedades que siguen pendientes (una consulta por tienda).
-- Se aplica junto con el despliegue de la función novedades (accion=rechazos).
select cron.schedule('novedades-rechazos', '*/5 * * * *', $c$
  select net.http_post(url := 'https://jlshlpotjpzwlxwdaktq.supabase.co/functions/v1/novedades?accion=rechazos',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-sync-token', (select decrypted_secret from vault.decrypted_secrets where name = 'effi_sync_token')),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
$c$);
