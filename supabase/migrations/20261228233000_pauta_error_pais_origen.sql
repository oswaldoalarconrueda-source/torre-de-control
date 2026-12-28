-- Pauta que Meta entregó en Colombia por error: la pérdida la carga el país donde se pautó primero el producto
-- (pedido del dueño, 28-dic-2026). Antes todo iba a la tienda por defecto del portafolio (Honduras). Se conserva el
-- producto «Error: se pautó en Colombia» y la casilla «Gasto en otros países», ahora en la tienda que corresponde.

-- La misma campaña y el mismo día puede tener gasto bueno (en su país) y gasto por error (en Colombia) en la misma tienda:
-- cada parte va en su renglón.
alter table public.app_publicidad_campanas add column if not exists fuera boolean not null default false;
comment on column public.app_publicidad_campanas.fuera is 'true = gasto entregado por error en Colombia, donde la sociedad no vende';
update public.app_publicidad_campanas c set fuera = true
from public.effi_accounts a where a.slug = c.cuenta and a.sociedad = 'A un clic' and c.pais = 'CO';
alter table public.app_publicidad_campanas drop constraint app_publicidad_campanas_pkey;
alter table public.app_publicidad_campanas add primary key (cuenta, fecha, cuenta_ads, campana, fuera);

-- Tienda que carga la pérdida: (1) la tienda donde esa misma campaña se pautó primero; (2) la del país que dice el nombre
-- de la campaña (GT, HN, SV, RD); (3) la tienda donde salió primero el producto (otra campaña con las mismas dos primeras
-- palabras); (4) la tienda por defecto.
create or replace function public.pauta_tienda_origen(p_sociedad text, p_campana text, p_defecto text) returns text
language sql stable set search_path to '' as $f$
  with t as (
    select a.slug, a.pais, case a.pais when 'DO' then 'RD' else a.pais end as sigla
    from public.effi_accounts a where a.sociedad = p_sociedad and a.tipo = 'tienda'
  ),
  k as (select regexp_split_to_array(btrim(regexp_replace(upper(regexp_replace(p_campana, '\([^)]*\)', ' ', 'g')), '[^A-ZÁÉÍÓÚÑ0-9]+', ' ', 'g')), ' ') as p),
  propio as (
    select c.campana, c.cuenta, min(c.fecha) as desde
    from public.app_publicidad_campanas c join t on t.slug = c.cuenta
    where not c.fuera and (c.pais is null or t.pais = any (string_to_array(c.pais, ',')))
    group by 1, 2
  )
  select coalesce(
    (select x.cuenta from propio x where x.campana = p_campana order by x.desde, x.cuenta limit 1),
    (select t.slug from t where upper(p_campana) ~ ('(^|[^A-Z])' || t.sigla || '([^A-Z]|$)') order by t.slug limit 1),
    (select x.cuenta from propio x, k where array_length(k.p, 1) >= 2
       and (' ' || regexp_replace(upper(x.campana), '[^A-ZÁÉÍÓÚÑ0-9]+', ' ', 'g') || ' ') like '% ' || k.p[1] || ' %'
       and (' ' || regexp_replace(upper(x.campana), '[^A-ZÁÉÍÓÚÑ0-9]+', ' ', 'g') || ' ') like '% ' || k.p[2] || ' %'
     order by x.desde, x.cuenta limit 1),
    p_defecto);
$f$;
revoke all on function public.pauta_tienda_origen(text, text, text) from public, anon, authenticated;

do $do$
declare
  cambios text[][] := array[
    ['meta_guardar(jsonb,text[],date,date)', 'p.tienda as ptienda, p.desde as pdesde',
      E'\n      case when p.sociedad = ''A un clic'' and r.pais = ''CO'' then public.pauta_tienda_origen(p.sociedad, r.campana, p.tienda) else p.tienda end as ptienda,\n      p.desde as pdesde, (p.sociedad = ''A un clic'' and r.pais = ''CO'') is true as fuera'],
    ['meta_guardar(jsonb,text[],date,date)', E'as pais\n  from r\n', E'as pais, r.fuera\n  from r\n'],
    ['meta_guardar(jsonb,text[],date,date)', E'coalesce(r.pdesde, r.fecha)\n  group by 1, 2, 3, 4;', E'coalesce(r.pdesde, r.fecha)\n  group by 1, 2, 3, 4, r.fuera;'],
    ['meta_guardar(jsonb,text[],date,date)', 'monto_cop, carga_id, pais, compras)', 'monto_cop, carga_id, pais, compras, fuera)'],
    ['meta_guardar(jsonb,text[],date,date)', 'monto_cop, null, pais, compras from pg_temp._meta', 'monto_cop, null, pais, compras, fuera from pg_temp._meta'],
    ['tiktok_guardar(jsonb,text[],date,date)', 'select coalesce(a.slug, ''AUNCLIC_HN'') as cuenta',
      E'select coalesce(a.slug, case when upper(btrim(r.pais)) = ''CO'' then public.pauta_tienda_origen(''A un clic'', btrim(r.campana), ''AUNCLIC_HN'') end, ''AUNCLIC_HN'') as cuenta'],
    ['tiktok_guardar(jsonb,text[],date,date)', 'monto_cop, pais, compras, actualizado_en)', 'monto_cop, pais, compras, actualizado_en, fuera)'],
    ['tiktok_guardar(jsonb,text[],date,date)', E'sum(compras), now()\n  from pg_temp._tt group by cuenta, fecha, cuenta_ads, campana;', E'sum(compras), now(), pais = ''CO''\n  from pg_temp._tt group by cuenta, fecha, cuenta_ads, campana, pais = ''CO'';'],
    ['app_cargar(text,text,text,jsonb,bigint,jsonb)', 'on conflict (cuenta, fecha, cuenta_ads, campana) do update', 'on conflict (cuenta, fecha, cuenta_ads, campana, fuera) do update']
  ];
  d text; nuevo text; i int;
begin
  perform set_config('check_function_bodies', 'off', true); -- los pasos intermedios no compilan solos
  for i in 1 .. array_length(cambios, 1) loop
    d := pg_get_functiondef(('public.' || cambios[i][1])::regprocedure);
    nuevo := replace(d, cambios[i][2], cambios[i][3]);
    if nuevo = d then raise exception 'No se encontró el texto % en %', i, cambios[i][1]; end if;
    execute nuevo;
  end loop;
end $do$;

-- Lo ya cargado: cada campaña pasa a la tienda que corresponde, y el total por día de esas tiendas se recalcula con la diferencia.
create temp table _mov on commit drop as
select c.cuenta as de, public.pauta_tienda_origen('A un clic', c.campana, c.cuenta) as a, c.fecha, c.cuenta_ads, c.campana, c.monto_cop
from public.app_publicidad_campanas c join public.effi_accounts t on t.slug = c.cuenta
where c.fuera and t.sociedad = 'A un clic';
delete from _mov where de = a;
update public.app_publicidad_campanas c set cuenta = m.a, actualizado_en = now()
from _mov m where c.fuera and c.cuenta = m.de and c.fecha = m.fecha and c.cuenta_ads = m.cuenta_ads and c.campana = m.campana;
update public.app_publicidad_diaria d set monto_cop = d.monto_cop - x.v, actualizado_en = now()
from (select de, fecha, cuenta_ads, sum(monto_cop) v from _mov group by 1, 2, 3) x
where d.cuenta = x.de and d.fecha = x.fecha and d.cuenta_ads = x.cuenta_ads;
insert into public.app_publicidad_diaria as d (cuenta, fecha, cuenta_ads, monto_cop)
select a, fecha, cuenta_ads, sum(monto_cop) from _mov group by 1, 2, 3
on conflict (cuenta, fecha, cuenta_ads) do update set monto_cop = d.monto_cop + excluded.monto_cop, actualizado_en = now();
delete from public.app_publicidad_diaria d using (select distinct de, fecha, cuenta_ads from _mov) x
where d.cuenta = x.de and d.fecha = x.fecha and d.cuenta_ads = x.cuenta_ads and abs(d.monto_cop) < 0.01;
