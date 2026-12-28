-- Retiros de Effi automáticos (pedido del dueño, 28-dic-2026). Cada retiro de wallet entra solo a app_wallet_retiros al
-- minuto de salir, clasificado por su referencia: «nómina» → Nómina, «adelanto/anticipo de utilidad» → Adelanto de utilidad.
-- Lo demás entra igual y se verifica al conciliar. En Joalix, la nómina crea además su línea del PyG (persona y quincena) y
-- la comisión del retiro; si la persona no existe, queda marcada para el aviso «persona nueva, verificar si sí es nómina».
-- Lo cargado a mano (auto = false) nunca se toca. Un retiro rechazado se quita con todo lo que creó.
alter table public.app_wallet_retiros
  add column if not exists auto boolean not null default false,
  add column if not exists persona_nueva boolean not null default false,
  add column if not exists pyg_mes date,
  add column if not exists pyg_concepto text,
  add column if not exists pyg_monto numeric,
  add column if not exists comision numeric,
  add column if not exists dividendo_id bigint,
  add column if not exists socio text;

create table if not exists public.app_nomina_personas (
  sociedad text not null, clave text not null, beneficiario text not null, corto text not null,
  creado_en timestamptz not null default now(), primary key (sociedad, clave));
comment on table public.app_nomina_personas is 'Personas conocidas de la nómina. clave = beneficiario normalizado; corto = nombre con que sale en el PyG';
create table if not exists public.app_socio_alias (
  sociedad text not null, patron text not null, socio text not null, primary key (sociedad, patron));
comment on table public.app_socio_alias is 'Cómo reconocer de qué socio es un adelanto (patrón sobre la referencia y el beneficiario). Se llena por SQL, no en migraciones';
alter table public.app_nomina_personas enable row level security;
alter table public.app_socio_alias enable row level security;
create policy app_nomina_personas_dueno on public.app_nomina_personas for all to authenticated using ((select public.app_es_owner())) with check ((select public.app_es_owner()));
create policy app_socio_alias_dueno on public.app_socio_alias for all to authenticated using ((select public.app_es_owner())) with check ((select public.app_es_owner()));

create or replace function public.retiro_norm(p text) returns text language sql immutable set search_path to '' as $f$
  select btrim(regexp_replace(translate(lower(coalesce(p, '')), 'áéíóúüñ', 'aeiouun'), '[^a-z0-9]+', ' ', 'g'));
$f$;

-- La referencia la escriben a mano («PAAGO DE NOMINA», «PAGODE NOMINA»): se compara sin tildes, signos ni espacios.
create or replace function public.retiro_categoria(p_ref text) returns text language sql immutable set search_path to '' as $f$
  select case
    when j ~ 'nomina|nomna|nomima|nonima|nomia|quincena|sueldo|salario' then 'Nómina'
    when j ~ 'utilid|dividendo|(adelant|anticip|saldo|reparto|retiro).*(ganancia|profit|div)' then 'Adelanto de utilidad'
    when j ~ 'entrewallet' then 'Traslado entre wallets'
    when j ~ 'contin?gencia' then 'Gasto de la operación'
    when j ~ 'pauta|publicid|tarjeta|(abono|pago)tc' or t ~ '\m(tc|tdc|ads)\M' then 'Pauta'
    else 'Por confirmar' end
  from (select public.retiro_norm(p_ref) as t, replace(public.retiro_norm(p_ref), ' ', '') as j) x;
$f$;

create or replace function public.retiro_socio(p_sociedad text, p_ref text, p_benef text) returns text language sql stable set search_path to '' as $f$
  select coalesce(
    (select a.socio from public.app_socio_alias a where a.sociedad = p_sociedad and public.retiro_norm(p_ref) ~ a.patron order by a.patron limit 1),
    (select a.socio from public.app_socio_alias a where a.sociedad = p_sociedad and public.retiro_norm(p_benef) ~ a.patron order by a.patron limit 1));
$f$;

-- Nombre corto con que la persona sale en el PyG; una persona nueva toma su primer nombre que no use otra.
create or replace function public.retiro_corto(p_sociedad text, p_benef text) returns text language sql stable set search_path to '' as $f$
  select coalesce(
    (select n.corto from public.app_nomina_personas n where n.sociedad = p_sociedad and n.clave = public.retiro_norm(p_benef)),
    (select initcap(t.w) from regexp_split_to_table(btrim(p_benef), '\s+') with ordinality t(w, i)
     where length(t.w) > 2 and not exists (select 1 from public.app_nomina_personas n where n.sociedad = p_sociedad and public.retiro_norm(n.corto) = public.retiro_norm(t.w))
     order by t.i limit 1),
    initcap(split_part(btrim(p_benef), ' ', 1)));
$f$;

-- Deja lo que depende del retiro (línea del PyG, dividendo, persona nueva) igual a su categoría. Se puede repetir sin duplicar.
create or replace function public.retiro_efectos(p_cuenta text, p_solicitud bigint) returns void
language plpgsql security definer set search_path to '' as $f$
declare
  r public.app_wallet_retiros; v_dia int; v_mes date; v_con text; v_corto text; v_nueva boolean; v_socio text; v_per bigint; v_id bigint; v_m int; v_t text;
  c_meses constant text[] := array['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
begin
  select * into r from public.app_wallet_retiros where cuenta = p_cuenta and solicitud = p_solicitud for update;
  if not found or not r.auto then return; end if;

  if r.pyg_concepto is not null then
    update public.app_gastos_mensuales set monto = monto - r.pyg_monto, actualizado_en = now()
    where cuenta = r.cuenta and mes = r.pyg_mes and tipo = 'admin' and concepto = r.pyg_concepto;
    delete from public.app_gastos_mensuales
    where cuenta = r.cuenta and mes = r.pyg_mes and tipo = 'admin' and concepto = r.pyg_concepto and monto < 0.005;
  end if;
  if r.dividendo_id is not null then delete from public.app_dividendos where id = r.dividendo_id; end if;
  update public.app_wallet_retiros set pyg_mes = null, pyg_concepto = null, pyg_monto = null, dividendo_id = null, persona_nueva = false
  where cuenta = p_cuenta and solicitud = p_solicitud;

  -- Nómina de Joalix: línea «Nombre (quincena)». Del 1 al 5 se paga la segunda quincena del mes anterior; hasta el 20, la primera.
  if r.categoria = 'Nómina' and r.sociedad = 'Joalix AA Group' and r.beneficiario is not null then
    v_nueva := not exists (select 1 from public.app_nomina_personas n where n.sociedad = r.sociedad and n.clave = public.retiro_norm(r.beneficiario));
    v_corto := public.retiro_corto(r.sociedad, r.beneficiario);
    v_dia := extract(day from r.fecha);
    v_mes := date_trunc('month', case when v_dia <= 5 then r.fecha - 10 else r.fecha end)::date;
    v_con := v_corto || ' (' || case when v_dia between 6 and 20 then '1-15'
      else '16-' || extract(day from v_mes + interval '1 month' - interval '1 day')::int end || ' ' || c_meses[extract(month from v_mes)::int] || ')';
    if exists (select 1 from public.app_gastos_mensuales g join public.effi_accounts a on a.slug = g.cuenta
               where a.sociedad = r.sociedad and g.mes = v_mes and g.tipo = 'admin' and g.concepto = v_con) then
      -- Segunda parte de la misma quincena: se suma. Si la línea la cargaron a mano, no se toca.
      if exists (select 1 from public.app_wallet_retiros o where o.cuenta = r.cuenta and o.pyg_mes = v_mes and o.pyg_concepto = v_con and o.solicitud <> r.solicitud) then
        update public.app_gastos_mensuales set monto = monto + r.valor, actualizado_en = now()
        where cuenta = r.cuenta and mes = v_mes and tipo = 'admin' and concepto = v_con;
      else v_con := null; end if;
    else
      insert into public.app_gastos_mensuales (cuenta, mes, tipo, concepto, monto) values (r.cuenta, v_mes, 'admin', v_con, r.valor);
    end if;
    update public.app_wallet_retiros set persona_nueva = v_nueva, pyg_mes = case when v_con is not null then v_mes end, pyg_concepto = v_con,
      pyg_monto = case when v_con is not null then r.valor end
    where cuenta = p_cuenta and solicitud = p_solicitud;
  end if;

  -- Adelanto de utilidad: queda en los dividendos del socio (menú Utilidad), en el mes que diga la referencia o el de la fecha.
  if r.categoria = 'Adelanto de utilidad' then
    v_socio := coalesce(r.socio, public.retiro_socio(r.sociedad, r.referencia, r.beneficiario));
    if v_socio is not null and exists (select 1 from public.app_utilidad_periodos p where p.sociedad = r.sociedad)
       and not exists (select 1 from public.app_dividendos d where d.sociedad = r.sociedad and d.concepto ~ ('retiro ' || r.solicitud || '\M')) then
      v_t := public.retiro_norm(r.referencia);
      select i into v_m from unnest(array['ener','febr','marz','abri','mayo','juni','juli[ o]','agos','sept?','octu','novi','dici']) with ordinality x(k, i)
      where (v_t || ' ') ~ ('\m' || k) order by i limit 1;
      if v_m is not null then
        select p.id into v_per from public.app_utilidad_periodos p
        where p.sociedad = r.sociedad and not p.cerrado and p.desde <= r.fecha and extract(month from p.desde) <= v_m and extract(month from p.hasta) >= v_m
        order by p.desde desc limit 1;
      end if;
      if v_per is null then
        select p.id into v_per from public.app_utilidad_periodos p
        where p.sociedad = r.sociedad and not p.cerrado and p.desde <= r.fecha order by p.desde desc limit 1;
      end if;
      insert into public.app_dividendos (sociedad, periodo_id, fecha, socio, concepto, plataforma, moneda, monto)
      values (r.sociedad, v_per, r.fecha, v_socio, 'Adelanto de utilidad · retiro ' || r.solicitud,
        'EFFI ' || (select a.pais from public.effi_accounts a where a.slug = r.cuenta),
        case when r.divisa_recibida = 'COP' and r.valor_recibido > 0 then 'COP' else r.moneda end,
        case when r.divisa_recibida = 'COP' and r.valor_recibido > 0 then r.valor_recibido else r.valor end)
      returning id into v_id;
      update public.app_wallet_retiros set dividendo_id = v_id, socio = v_socio where cuenta = p_cuenta and solicitud = p_solicitud;
    end if;
  end if;
end $f$;

create or replace function public.retiro_cambio() returns trigger language plpgsql security definer set search_path to '' as $f$
begin
  perform public.retiro_efectos(new.cuenta, new.solicitud);
  return null;
end $f$;
drop trigger if exists app_wallet_retiros_cambio on public.app_wallet_retiros;
create trigger app_wallet_retiros_cambio after update of categoria on public.app_wallet_retiros
  for each row when (new.auto and old.categoria is distinct from new.categoria) execute function public.retiro_cambio();

-- Retiro rechazado o revertido: se quita con su línea, su dividendo y su comisión (para los informes nunca existió).
create or replace function public.retiro_quitar(p_cuenta text, p_solicitud bigint) returns void
language plpgsql security definer set search_path to '' as $f$
declare r public.app_wallet_retiros;
begin
  select * into r from public.app_wallet_retiros where cuenta = p_cuenta and solicitud = p_solicitud and auto;
  if not found then return; end if;
  update public.app_wallet_retiros set categoria = 'Por confirmar' where cuenta = p_cuenta and solicitud = p_solicitud;
  if r.comision is not null then
    update public.app_gastos_mensuales set monto = monto - r.comision, actualizado_en = now()
    where cuenta = r.cuenta and mes = date_trunc('month', r.fecha)::date and tipo = 'operativo' and concepto = 'Comisión por retiros de wallet';
  end if;
  delete from public.app_wallet_retiros where cuenta = p_cuenta and solicitud = p_solicitud;
end $f$;

create or replace function public.retiro_a_cop(p_valor numeric, p_moneda text, p_fecha date) returns numeric language sql stable set search_path to '' as $f$
  select case when p_moneda = 'COP' then p_valor else (
    select round(p_valor * t.usd_cop / nullif(case p_moneda when 'USD' then 1 when 'GTQ' then t.usd_gtq when 'HNL' then t.usd_hnl when 'CRC' then t.usd_crc when 'DOP' then t.usd_dop end, 0), 2)
    from public.app_trm_dia t where t.fecha <= p_fecha and t.usd_gtq > 0 order by t.fecha desc limit 1) end;
$f$;

-- Cada minuto: retiros de la wallet que falten (tiendas, no la proveeduría) desde el 28-dic-2026.
create or replace function public.retiros_cargar() returns integer
language plpgsql security definer set search_path to '' as $f$
declare w record; v_ref text; v_cat text; v_m text[]; v_rec numeric; v_div text; v_com numeric; n int := 0;
begin
  if not pg_try_advisory_xact_lock(hashtext('retiros_cargar')) then return 0; end if;
  for w in
    select x.cuenta, x.solicitud_retiro as sol, (x.fecha_trans at time zone 'America/Bogota')::date as fecha, abs(x.valor) as valor, x.detalle, a.sociedad, a.divisa
    from public.effi_wallet x join public.effi_accounts a on a.slug = x.cuenta
    where a.tipo = 'tienda' and x.t_movimiento = 18 and x.solicitud_retiro is not null and x.valor < 0 and coalesce(x.vigente, true)
      and x.fecha_trans >= greatest(now() - interval '20 days', '2026-12-28 05:00+00'::timestamptz)
      and not exists (select 1 from public.app_wallet_retiros r where r.cuenta = x.cuenta and r.solicitud = x.solicitud_retiro)
      and not exists (select 1 from public.effi_wallet v where v.cuenta = x.cuenta and v.movimiento_dinero_effi_reversion = x.id
                      and v.tipo_origen = 'Rechazar solicitud de retiro de Wallet')
    order by x.fecha_trans
  loop
    v_ref := nullif(btrim(substring(w.detalle from 'Referencia: (.*?)(?:\. TRM:.*| \| Valor recibido.*)?$')), '');
    v_m := regexp_match(w.detalle, 'Valor recibido: \$?([0-9.,]+) ([A-Z]{3,4})');
    v_rec := replace(v_m[1], ',', '')::numeric; v_div := v_m[2];
    v_cat := public.retiro_categoria(v_ref);
    -- En Valka todo lo que toma la socia es adelanto de utilidad.
    if v_cat = 'Por confirmar' and w.sociedad = 'Valka' and public.retiro_socio(w.sociedad, v_ref, null) is not null then v_cat := 'Adelanto de utilidad'; end if;
    insert into public.app_wallet_retiros (cuenta, solicitud, sociedad, fecha, valor, moneda, valor_cop, referencia, categoria, detalle, fuente, confirmado, valor_recibido, divisa_recibida, auto)
    values (w.cuenta, w.sol, w.sociedad, w.fecha, w.valor, w.divisa,
      case when v_div = 'COP' then v_rec else public.retiro_a_cop(w.valor, w.divisa, w.fecha) end, v_ref, v_cat,
      case v_cat when 'Nómina' then 'Pago de nómina según Effi' when 'Adelanto de utilidad' then 'Adelanto de utilidad según Effi' when 'Pauta' then 'Retiro para pagar publicidad' end,
      'Automático de Effi', false, v_rec, v_div, true);
    if w.sociedad = 'Joalix AA Group' then
      select sum(-c.valor) into v_com from public.effi_wallet c
      where c.cuenta = w.cuenta and c.t_movimiento = 36 and c.solicitud_retiro = w.sol and coalesce(c.vigente, true);
      if v_com > 0 then
        insert into public.app_gastos_mensuales as g (cuenta, mes, tipo, concepto, monto)
        values (w.cuenta, date_trunc('month', w.fecha)::date, 'operativo', 'Comisión por retiros de wallet', v_com)
        on conflict (cuenta, mes, tipo, concepto) do update set monto = g.monto + excluded.monto, actualizado_en = now();
        update public.app_wallet_retiros set comision = v_com where cuenta = w.cuenta and solicitud = w.sol;
      end if;
    end if;
    perform public.retiro_efectos(w.cuenta, w.sol);
    n := n + 1;
  end loop;
  perform public.retiro_quitar(r.cuenta, r.solicitud)
  from public.app_wallet_retiros r join public.effi_wallet x on x.cuenta = r.cuenta and x.t_movimiento = 18 and x.solicitud_retiro = r.solicitud
  where r.auto and r.fecha >= current_date - 20
    and (x.vigente = false or exists (select 1 from public.effi_wallet v where v.cuenta = x.cuenta and v.movimiento_dinero_effi_reversion = x.id
                                      and v.tipo_origen = 'Rechazar solicitud de retiro de Wallet'));
  return n;
end $f$;

-- El nombre de quien recibió solo lo da api/solicitud_retiro_cuenta_effi (función effi-sync). Se guardan el nombre y el banco;
-- nunca el número de cuenta ni la identificación.
create or replace function public.effi_ingest_retiros(p_cuenta text, p_payload jsonb) returns integer
language plpgsql security definer set search_path to '' as $f$
declare x record; n int := 0;
begin
  perform public.retiros_cargar();
  for x in
    select (j ->> 'id')::bigint as sol, j ->> 'est_solicitud' as est, nullif(btrim(j ->> 'titular_cuenta_bancaria'), '') as benef,
      nullif(btrim(j ->> 'nombre_banco'), '') as banco, nullif(j ->> 'valor_recibido', '')::numeric as rec, nullif(j ->> 'divisa_cuenta', '') as div
    from jsonb_array_elements(coalesce(p_payload -> 'data', '[]'::jsonb)) j
  loop
    if x.est = '3' then perform public.retiro_quitar(p_cuenta, x.sol); continue; end if;
    update public.app_wallet_retiros r set beneficiario = x.benef, banco_destino = x.banco,
      valor_recibido = coalesce(r.valor_recibido, x.rec), divisa_recibida = coalesce(r.divisa_recibida, x.div)
    where r.cuenta = p_cuenta and r.solicitud = x.sol and r.auto and r.beneficiario is null and x.benef is not null;
    if found then perform public.retiro_efectos(p_cuenta, x.sol); n := n + 1; end if;
  end loop;
  insert into public.effi_sync_state (cuenta, recurso, cursor_utc, ultimo_ok, filas_ultima, ultimo_error) values (p_cuenta, 'retiros', now(), now(), n, null)
  on conflict (cuenta, recurso) do update set cursor_utc = now(), ultimo_ok = now(), filas_ultima = excluded.filas_ultima, ultimo_error = null;
  return n;
end $f$;

-- Tiendas a las que toca pedirles los retiros: cada 30 minutos, o cada 2 si hay un retiro de hoy o ayer sin nombre.
create or replace function public.effi_retiros_toca() returns setof text
language sql stable security definer set search_path to '' as $f$
  select a.slug from public.effi_accounts a left join public.effi_sync_state s on s.cuenta = a.slug and s.recurso = 'retiros'
  where a.tipo = 'tienda' and a.activa
    and (s.cursor_utc is null or s.cursor_utc < now() - interval '30 minutes'
      or (s.cursor_utc < now() - interval '2 minutes' and exists (select 1 from public.app_wallet_retiros r
            where r.cuenta = a.slug and r.auto and r.beneficiario is null and r.fecha >= current_date - 1)));
$f$;

-- Respuesta al aviso «persona nueva»: sí es nómina (queda conocida) o no (el retiro vuelve a «Por confirmar» y sale del PyG).
create or replace function public.nomina_persona_responder(p_cuenta text, p_solicitud bigint, p_es_nomina boolean) returns void
language plpgsql security definer set search_path to '' as $f$
declare r public.app_wallet_retiros;
begin
  if not public.app_es_owner() then raise exception 'Solo el dueño puede confirmar la nómina'; end if;
  select * into r from public.app_wallet_retiros where cuenta = p_cuenta and solicitud = p_solicitud;
  if not found or r.beneficiario is null then raise exception 'Retiro no encontrado'; end if;
  if p_es_nomina then
    insert into public.app_nomina_personas (sociedad, clave, beneficiario, corto)
    values (r.sociedad, public.retiro_norm(r.beneficiario), r.beneficiario,
      coalesce(btrim(split_part(r.pyg_concepto, ' (', 1)), public.retiro_corto(r.sociedad, r.beneficiario)))
    on conflict do nothing;
    update public.app_wallet_retiros set persona_nueva = false
    where sociedad = r.sociedad and persona_nueva and public.retiro_norm(beneficiario) = public.retiro_norm(r.beneficiario);
  else
    update public.app_wallet_retiros set categoria = 'Por confirmar', detalle = 'No es nómina (respuesta del dueño)', actualizado_en = now()
    where cuenta = p_cuenta and solicitud = p_solicitud;
  end if;
end $f$;

-- De qué socio es un adelanto que la referencia no dice.
create or replace function public.retiro_asignar_socio(p_cuenta text, p_solicitud bigint, p_socio text) returns void
language plpgsql security definer set search_path to '' as $f$
begin
  if not public.app_es_owner() then raise exception 'Solo el dueño puede asignar el socio'; end if;
  if not exists (select 1 from public.app_wallet_retiros r join public.app_utilidad_periodos p on p.sociedad = r.sociedad, jsonb_array_elements(p.reparto) x
                 where r.cuenta = p_cuenta and r.solicitud = p_solicitud and r.auto and x ->> 'socio' = p_socio) then
    raise exception 'Socio o retiro inválido';
  end if;
  update public.app_wallet_retiros set socio = p_socio, actualizado_en = now() where cuenta = p_cuenta and solicitud = p_solicitud;
  perform public.retiro_efectos(p_cuenta, p_solicitud);
end $f$;

revoke all on function public.retiro_efectos(text, bigint), public.retiro_cambio(), public.retiro_quitar(text, bigint), public.retiros_cargar(),
  public.effi_ingest_retiros(text, jsonb), public.effi_retiros_toca(), public.retiro_socio(text, text, text), public.retiro_corto(text, text),
  public.nomina_persona_responder(text, bigint, boolean), public.retiro_asignar_socio(text, bigint, text) from public, anon, authenticated;
grant execute on function public.effi_ingest_retiros(text, jsonb), public.effi_retiros_toca() to service_role;
grant execute on function public.nomina_persona_responder(text, bigint, boolean), public.retiro_asignar_socio(text, bigint, text) to authenticated;

-- Personas ya conocidas: las que han cobrado nómina y tienen su línea en el PyG con ese primer nombre.
insert into public.app_nomina_personas (sociedad, clave, beneficiario, corto)
select distinct on (r.sociedad, public.retiro_norm(r.beneficiario)) r.sociedad, public.retiro_norm(r.beneficiario), r.beneficiario, split_part(r.beneficiario, ' ', 1)
from public.app_wallet_retiros r
where r.sociedad = 'Joalix AA Group' and r.categoria = 'Nómina' and r.beneficiario is not null
on conflict do nothing;

select cron.schedule('retiros-cargar', '* * * * *', 'select public.retiros_cargar();');
