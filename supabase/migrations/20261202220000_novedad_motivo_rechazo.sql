-- Motivo del rechazo de una solución (pedido de Joalix, 2-dic-2026): Effi guarda por qué la transportadora rechazó la
-- solución (comentario_rechazar de api/gestion_novedad_guia_transporte) y el Centro de Control solo decía «Solución
-- rechazada». Se guarda el texto tal cual, sin recortarlo ni cambiarlo, y la bandeja lo muestra en la novedad.
create table if not exists public.novedad_rechazos (
  cuenta text not null references public.effi_accounts(slug),
  empresa bigint not null,
  novedad bigint not null,
  id_gestion integer not null,
  guia text,
  transportadora_efficommerce integer,
  nombre_transportadora text,
  nombre_solucion text,
  gestion text,
  motivo text,          -- comentario_rechazar, exacto
  respuesta_api text,   -- response_api, si la transportadora rechazó por su API
  enviada_en timestamptz,
  rechazada_en timestamptz,
  visto_en timestamptz not null default now(),
  primary key (cuenta, empresa, novedad, id_gestion)
);
alter table public.novedad_rechazos enable row level security;
revoke all on public.novedad_rechazos from anon, authenticated;

-- 'rechazo' = el último rechazo de la novedad que sigue pendiente, si es posterior a lo último que se envió desde aquí.
-- 'rechazada' también sale apenas Effi la rechaza (sin esperar 20 minutos) y cuando la solución se mandó desde Effi.
do $do$
declare d text := pg_get_functiondef('public.novedades_bandeja(text[])'::regprocedure); v text;
begin
  v := d;
  d := replace(d, $a$    'rechazada', (n.est_novedad = 1 and n.envio_estado = 'enviada' and n.envio_en < now() - interval '20 minutes'),$a$,
    $a$    'rechazada', (n.est_novedad = 1 and ((n.envio_estado = 'enviada' and n.envio_en < now() - interval '20 minutes') or r.novedad is not null)),
    'rechazo', case when r.novedad is null then null else jsonb_build_object('motivo', coalesce(nullif(r.motivo, ''), nullif(r.respuesta_api, '')),
      'solucion', r.nombre_solucion, 'en', r.rechazada_en) end,$a$);
  if d = v then raise exception 'novedades_bandeja: no encontré rechazada'; end if;
  v := d;
  d := replace(d, $a$and g.sucursal = n.sucursal_guia and g.id = n.id_guia;$a$, $a$and g.sucursal = n.sucursal_guia and g.id = n.id_guia
  left join lateral (
    select x.* from public.novedad_rechazos x
    where x.cuenta = n.cuenta and x.empresa = n.empresa and x.novedad = n.id and n.est_novedad = 1
    order by x.id_gestion desc limit 1
  ) r on n.envio_id is null or n.envio_estado = 'error' or (n.envio_estado = 'enviada' and r.rechazada_en > n.envio_en);$a$);
  if d = v then raise exception 'novedades_bandeja: no encontré la guía'; end if;
  execute d;
end $do$;
