// 🗑 anular-effi (7-dic-2026): anular una orden de venta o una remisión en Effi desde cualquier pantalla del Centro de
// Control, sin entrar a Effi. La llama la web con la sesión de la persona (supabase.functions.invoke):
//   { modo: 'buscar', cuenta, tipo: 'orden' | 'remision', numero }  → qué es, de quién y qué se anularía (en vivo en Effi).
//   { modo: 'anular', cuenta, tipo, sucursal, id, categoria, motivo } → anula, paso a paso, y lo deja en la bitácora.
// Reglas del dueño:
//   · Puede quien tenga permiso en esa tienda (anular_puede: dueño, socios y el módulo «Anular en Effi»).
//   · En Effi la orden queda cerrada sola al pasar a remisión, así que una orden con remisión se anula anulando su guía y su
//     remisión. Una orden sin remisión se anula directo.
//   · Remisión con guía: si la guía no ha salido (sin relación de despacho) se anula primero la guía y luego la remisión; si
//     ya salió, no se anula nada.
//   · Todo en Effi va una petición tras otra (nunca en paralelo), y se vuelve a revisar en vivo justo antes de anular.

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const EFFI_API = 'https://effi.com.co/api';
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function rpc(fn: string, body: unknown, auth?: string) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: auth ? { apikey: ANON_KEY, Authorization: auth, 'Content-Type': 'application/json' }
      : { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${fn} HTTP ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

async function tabla(path: string, init?: RequestInit) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json', Prefer: 'return=representation', ...(init?.headers ?? {}) },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path.split('?')[0]} HTTP ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

// Effi, una petición tras otra con un respiro entre ellas; con 429 se espera lo que pida.
let ultima = 0;
async function effi(key: string, metodo: 'GET' | 'DELETE', recurso: string, datos: Json) {
  for (let intento = 0; ; intento++) {
    const espera = ultima + 700 - Date.now();
    if (espera > 0) await sleep(espera);
    ultima = Date.now();
    const url = metodo === 'GET' ? `${EFFI_API}/${recurso}?${new URLSearchParams(Object.entries(datos).map(([k, v]) => [k, String(v)]))}` : `${EFFI_API}/${recurso}`;
    const res = await fetch(url, {
      method: metodo,
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json', ...(metodo === 'GET' ? {} : { 'Content-Type': 'application/json' }) },
      ...(metodo === 'GET' ? {} : { body: JSON.stringify(datos) }),
    });
    if (res.status === 429 && intento < 4) { await sleep(1000 * Math.min(30, Number(res.headers.get('retry-after')) || 8)); continue; }
    const texto = await res.text();
    let j: Json | null = null;
    try { j = JSON.parse(texto); } catch { j = { texto: texto.slice(0, 400) }; }
    return { status: res.status, ok: res.ok && j?.ok !== false, j };
  }
}
const mensajeEffi = (r: { status: number; j: Json | null }) => {
  const m = r.j?.mensaje ?? r.j?.error ?? r.j?.texto ?? `HTTP ${r.status}`;
  return (typeof m === 'string' ? m : JSON.stringify(m)).slice(0, 300);
};

// Por número se busca sin fechas: en Effi el «hasta» no incluye el día, y con fechas no salen los documentos de hoy.

type Guia = { sucursal: number; id: number; numero: string | null; transportadora: string | null; estado: string | null; vigente: boolean; relacion: string | null; verificada: boolean };
type Encontrado = {
  tipo: 'orden' | 'remision'; sucursal: number; id: number; fecha: string | null; cliente: string | null; telefono: string | null;
  ciudad: string | null; total: number | null; centro: string | null; vigente: boolean;
  orden?: { sucursal: number; id: number } | null; remision?: { sucursal: number; id: number; vigente: boolean } | null; guia?: Guia | null;
  pasos: { que: 'guia' | 'remision' | 'orden'; sucursal: number; id: number; etiqueta: string }[]; bloqueo?: string | null;
};

// Guía vigente de una remisión: la base sabe su sucursal; Effi dice en vivo si sigue vigente y si ya tiene relación de despacho.
async function guiaDeRemision(key: string, cuenta: string, rem: Json): Promise<Guia | null> {
  const idGuia = Number(rem.id_guia_transporte) || 0;
  let fila: Json | null = null;
  if (idGuia) [fila] = await tabla(`effi_guias?cuenta=eq.${cuenta}&id=eq.${idGuia}&select=sucursal,id,guia,nombre_transportadora_efficommerce,estado&limit=1`);
  if (!fila) [fila] = await tabla(`effi_guias?cuenta=eq.${cuenta}&t_trans_ref=eq.4&sucursal_ref=eq.${Number(rem.sucursal)}&id_ref=eq.${Number(rem.id)}&fecha_anular=is.null&select=sucursal,id,guia,nombre_transportadora_efficommerce,estado&order=id.desc&limit=1`);
  if (!fila && !idGuia) return null;
  const sucursal = Number(fila?.sucursal ?? rem.sucursal_guia_transporte ?? rem.sucursal), id = Number(fila?.id ?? idGuia);
  const r = await effi(key, 'GET', 'guia_transporte', { id, sucursal, por_pagina: 1, pagina: 1 });
  const g = r.ok ? (r.j?.data ?? [])[0] : null;
  if (!g) return fila ? { sucursal, id, numero: fila.guia ?? null, transportadora: fila.nombre_transportadora_efficommerce ?? null, estado: fila.estado ?? null, vigente: true, relacion: null, verificada: false } : null;
  return {
    sucursal, id, numero: g.guia ?? fila?.guia ?? null, transportadora: g.nombre_transportadora_efficommerce ?? g.nombre_transportadora ?? fila?.nombre_transportadora_efficommerce ?? null,
    estado: g.estado_efficommerce ?? g.estado ?? fila?.estado ?? null, vigente: String(g.vigente) !== '0', relacion: g.id_relacion_despacho ? String(g.id_relacion_despacho) : null, verificada: true,
  };
}

async function deRemision(key: string, cuenta: string, sucursal: number | null, id: number, orden?: { sucursal: number; id: number }): Promise<Encontrado[]> {
  const r = await effi(key, 'GET', 'remision_v', { id, ...(sucursal ? { sucursal } : {}), por_pagina: 10, pagina: 1 });
  if (!r.ok) throw new Error(`Effi no respondió la remisión: ${mensajeEffi(r)}`);
  const salida: Encontrado[] = [];
  for (const rem of (r.j?.data ?? []) as Json[]) {
    if (Number(rem.id) !== id) continue;
    const vigente = String(rem.vigente) !== '0';
    const guia = vigente ? await guiaDeRemision(key, cuenta, rem) : null;
    const e: Encontrado = {
      tipo: 'remision', sucursal: Number(rem.sucursal), id, fecha: rem.fecha_trans ?? null, cliente: rem.nombre_cliente ?? null,
      telefono: rem.telefono_cliente ?? null, ciudad: rem.nombre_ciudad ?? null, total: rem.total != null ? Number(rem.total) : null,
      centro: rem.nombre_centro_costos ?? null, vigente, orden: orden ?? null, remision: { sucursal: Number(rem.sucursal), id, vigente }, guia, pasos: [],
    };
    if (!vigente) e.bloqueo = 'La remisión ya está anulada en Effi.';
    else if (guia?.vigente && !guia.verificada) e.bloqueo = `Effi no confirmó en este momento si la guía ${guia.numero ?? guia.id} ya salió. Intenta de nuevo en un minuto.`;
    else if (guia?.vigente && guia.relacion) e.bloqueo = `La guía ${guia.numero ?? guia.id} ya salió (relación de despacho ${guia.relacion}). No se puede anular: gestiónala como devolución con la transportadora.`;
    else {
      if (guia?.vigente) e.pasos.push({ que: 'guia', sucursal: guia.sucursal, id: guia.id, etiqueta: `Guía ${guia.numero ?? guia.id}${guia.transportadora ? ` (${guia.transportadora})` : ''}` });
      e.pasos.push({ que: 'remision', sucursal: e.sucursal, id, etiqueta: `Remisión ${id}` });
    }
    salida.push(e);
  }
  return salida;
}

async function buscar(key: string, cuenta: string, tipo: 'orden' | 'remision', numero: number, sucursal?: number): Promise<Encontrado[]> {
  if (tipo === 'remision') return deRemision(key, cuenta, sucursal ?? null, numero);
  const r = await effi(key, 'GET', 'orden_v', { id: numero, ...(sucursal ? { sucursal } : {}), por_pagina: 10, pagina: 1 });
  if (!r.ok) throw new Error(`Effi no respondió la orden: ${mensajeEffi(r)}`);
  const salida: Encontrado[] = [];
  for (const o of (r.j?.data ?? []) as Json[]) {
    if (Number(o.id) !== numero) continue;
    const suc = Number(o.sucursal);
    if (o.id_remision_v) {
      // La orden ya pasó a remisión (en Effi quedó cerrada sola): lo que se anula es su guía y su remisión.
      const rems = await deRemision(key, cuenta, Number(o.sucursal_remision_v) || null, Number(o.id_remision_v), { sucursal: suc, id: numero });
      for (const e of rems) salida.push({ ...e, tipo: 'orden', sucursal: suc, id: numero, fecha: o.fecha_trans ?? e.fecha, centro: o.nombre_centro_costos ?? e.centro });
      if (rems.length) continue;
    }
    const vigente = String(o.vigente) !== '0';
    salida.push({
      tipo: 'orden', sucursal: suc, id: numero, fecha: o.fecha_trans ?? null, cliente: o.nombre_cliente ?? null, telefono: o.telefono_cliente ?? null,
      ciudad: o.nombre_ciudad ?? null, total: o.total != null ? Number(o.total) : null, centro: o.nombre_centro_costos ?? null, vigente,
      remision: null, guia: null,
      pasos: vigente ? [{ que: 'orden', sucursal: suc, id: numero, etiqueta: `Orden ${numero}` }] : [],
      bloqueo: vigente ? null : 'La orden ya está anulada en Effi.',
    });
  }
  return salida;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { ok: false, mensaje: 'Solo POST' });
  const auth = req.headers.get('authorization') ?? '';
  const u = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: ANON_KEY, Authorization: auth } });
  if (!u.ok) return json(401, { ok: false, mensaje: 'Inicia sesión de nuevo' });
  const usuario = await u.json() as Json;
  const b = await req.json().catch(() => ({})) as Json;
  const cuenta = String(b.cuenta ?? '');
  const tipo = b.tipo === 'remision' ? 'remision' : b.tipo === 'orden' ? 'orden' : null;
  if (!/^[A-Z0-9_]+$/.test(cuenta) || !tipo) return json(400, { ok: false, mensaje: 'Falta el país o el tipo' });
  if (!(await rpc('anular_puede', { p_cuenta: cuenta }, auth).catch(() => false))) return json(403, { ok: false, mensaje: 'No tienes permiso para anular en este país' });
  const keys: { slug: string; api_key: string }[] = await rpc('effi_get_api_keys', {});
  const key = keys.find((k) => k.slug === cuenta)?.api_key;
  if (!key) return json(400, { ok: false, mensaje: 'Esta tienda no tiene conexión con Effi' });

  try {
    if (b.modo === 'buscar') {
      const numero = Number(String(b.numero ?? '').replace(/\D/g, ''));
      if (!numero) return json(400, { ok: false, mensaje: 'Escribe el número' });
      return json(200, { ok: true, encontrados: await buscar(key, cuenta, tipo, numero) });
    }
    if (b.modo !== 'anular') return json(400, { ok: false, mensaje: 'Nada que hacer' });

    const id = Number(b.id), sucursal = Number(b.sucursal);
    const motivo = String(b.motivo ?? '').trim();
    if (!id || !sucursal) return json(400, { ok: false, mensaje: 'Falta el documento' });
    if (motivo.length < 3) return json(400, { ok: false, mensaje: 'Escribe el motivo de la anulación' });
    // Otra anulación del mismo documento en curso (doble clic o dos personas a la vez).
    const [enCurso] = await tabla(`anulaciones?cuenta=eq.${cuenta}&tipo=eq.${tipo}&sucursal=eq.${sucursal}&documento=eq.${id}&estado=eq.en_curso&creado_en=gt.${new Date(Date.now() - 3 * 60e3).toISOString()}&select=id`);
    if (enCurso) return json(409, { ok: false, mensaje: 'Ya se está anulando este documento' });
    // Se vuelve a mirar en vivo justo antes de anular.
    const [e] = await buscar(key, cuenta, tipo, id, sucursal);
    if (!e) return json(404, { ok: false, mensaje: 'Effi no encuentra el documento' });
    if (e.bloqueo || !e.pasos.length) return json(400, { ok: false, mensaje: e.bloqueo ?? 'No hay nada que anular' });

    const quien = String(usuario.email ?? 'una persona');
    const [fila] = await tabla('anulaciones', { method: 'POST', body: JSON.stringify({
      cuenta, tipo, sucursal, documento: id, categoria: b.categoria ? String(b.categoria).slice(0, 60) : null, motivo: motivo.slice(0, 200),
      resumen: { cliente: e.cliente, total: e.total, ciudad: e.ciudad, centro: e.centro, remision: e.remision, guia: e.guia, orden: e.orden }, user_id: usuario.id, por: quien,
    }) });
    const observacion = `${motivo} · anulada desde el Centro de Control por ${quien}`.slice(0, 255);
    const hechos: Json[] = [];
    let falla: string | null = null;
    for (const p of e.pasos) {
      const recurso = p.que === 'guia' ? 'guia_transporte' : p.que === 'remision' ? 'remision_v' : 'orden_v';
      const r = await effi(key, 'DELETE', recurso, { sucursal: p.sucursal, id: p.id, observacion_anular: observacion });
      hechos.push({ ...p, ok: r.ok, mensaje: r.ok ? null : mensajeEffi(r) });
      if (!r.ok) { falla = `${p.etiqueta}: Effi no dejó anular (${mensajeEffi(r)})`; break; }
    }
    const algunoOk = hechos.some((h) => h.ok);
    const estado = !falla ? 'ok' : algunoOk ? 'parcial' : 'error';
    const mensaje = !falla ? `Anulado en Effi: ${hechos.map((h) => h.etiqueta).join(' y ')}`
      : algunoOk ? `Quedó a medias. Anulado: ${hechos.filter((h) => h.ok).map((h) => h.etiqueta).join(', ')}. ${falla}` : falla;
    await tabla(`anulaciones?id=eq.${fila.id}`, { method: 'PATCH', body: JSON.stringify({ estado, mensaje, pasos: hechos, hecho_en: new Date().toISOString() }) });
    // Bitácora del agente, si la orden está en su lista.
    const orden = e.orden ?? (e.tipo === 'orden' ? { sucursal: e.sucursal, id: e.id } : null);
    if (orden) await rpc('auto_evento', { p_cuenta: cuenta, p_sucursal: orden.sucursal, p_id: orden.id, p_paso: 'fin', p_ok: estado === 'ok', p_mensaje: `${mensaje} (${quien}: ${motivo})`.slice(0, 500), p_datos: null }).catch(() => {});
    return json(200, { ok: estado === 'ok', estado, mensaje, pasos: hechos });
  } catch (err) {
    return json(500, { ok: false, mensaje: `Falla inesperada: ${String((err as Error).message ?? err).slice(0, 300)}` });
  }
});
