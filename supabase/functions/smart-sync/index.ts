// smart-sync: trae los pedidos de Smart Commerce (A un clic Guatemala) por su API pública y los guarda en las tablas de Dropi
// con tienda 'smart' (smart_guardar_pedidos). Solo lee: la clave sck_… (Vault) no puede crear ni cancelar pedidos.
// No guarda nombre, teléfono, correo ni dirección del comprador (solo la ciudad). Billetera y retiros siguen por archivo.
//
// POST /functions/v1/smart-sync   (cabecera x-sync-token) ← cron smart-sync (cada hora)
//   ?desde=2026-08-01   pedidos creados desde ese día (por defecto, los últimos 60 días)
//   ?prueba=1           compara con lo guardado y no escribe
// Límite de Smart: 60 solicitudes por minuto, 100 pedidos por página.

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const API = 'https://api.smartcommerce.lat/api/public/v1';
const CUENTA = 'AUNCLIC_GT';
const ZONA = 'America/Guatemala';
type O = Record<string, any>;

async function rpc(fn: string, body: unknown) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`supabase ${fn} HTTP ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function leer(clave: string, ruta: string): Promise<O> {
  for (let i = 0; ; i++) {
    const r = await fetch(`${API}${ruta}`, { headers: { Authorization: `Bearer ${clave}`, Accept: 'application/json' } });
    if (r.status === 429 && i < 3) { await espera(Math.min(Number(r.headers.get('retry-after')) || 10, 30) * 1000); continue; }
    const b = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Smart HTTP ${r.status} ${b.businessCode ?? ''}${r.status === 401 ? ': la clave no sirve o fue revocada' : ''}`);
    return b.payload ?? {};
  }
}

// Mismo criterio que el archivo (estadoSmart en web/src/lib/cargas.ts): entregado o devuelto manda, venga del pedido o del envío.
function estado(p: string, e: string): string {
  if (p === 'DELIVERED' || e === 'DELIVERED' || e === 'COD_PAID') return 'ENTREGADO';
  if (p === 'RETURNED' || e === 'RETURNED') return 'DEVOLUCION';
  if (p.startsWith('CANCELLED') || e === 'CANCELLED') return 'CANCELADO';
  if (e === 'INCIDENT') return 'INCIDENCIA';
  if (p.startsWith('PENDING') || p.startsWith('CONFIRM') || p === 'GUIDE_GENERATING' || p === 'GUIDE_GENERATION_FAILED') return 'PENDIENTE';
  if (p.startsWith('GUIDE') || p === 'PREPARED' || e === 'LABEL_CREATED' || e === 'PICKUP_SCHEDULED' || e === 'NOT_PICKED_UP') return 'GUIA_GENERADA';
  return 'EN REPARTO';
}

const formato = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function local(ms: number) {
  const p = Object.fromEntries(formato.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

function fila(o: O, precios: Map<string, number>): O {
  const id = String(o.id), envio = o.shipment ?? {};
  // El número del pedido lleva la hora exacta (UTC) en que se creó. Smart a veces escribe horas locales con «Z»: se compara.
  const creado = parseInt(id.slice(0, 8), 16) * 1000;
  const dicho = Date.parse(o.createdAt ?? '');
  const esLocal = Number.isFinite(dicho) && Math.abs(dicho - creado) > 3 * 3600e3;
  const g = Date.parse(envio.createdAt ?? '');
  const fecha = local(creado);
  const items = ((o.items ?? []) as O[]).map((i) => ({ sku: i.sku ?? null, nombre: i.name ?? null, cantidad: Number(i.quantity ?? 1), precio: precios.get(String(i.sku)) ?? null }));
  return {
    id: parseInt(id.slice(-12), 16), id_smart: id, fecha: fecha.slice(0, 10), hora: fecha.slice(11),
    guia: envio.trackingNumber || null, transportadora: envio.courier || null,
    estatus: estado(String(o.status ?? '').toUpperCase(), String(envio.status ?? '').toUpperCase()),
    ultimo_movimiento: `${o.status ?? '—'} · envío ${envio.status ?? '—'}`,
    ciudad: o.shippingAddress?.city ?? null, venta: Number(o.totals?.grandTotal ?? 0), flete: Number(o.totals?.shipping ?? 0),
    producto: items.map((i) => i.nombre).filter(Boolean).join(' + ') || null,
    fecha_guia: Number.isFinite(g) ? (esLocal ? new Date(g).toISOString().slice(0, 16).replace('T', ' ') : local(g)) : null, items,
  };
}

async function sincronizar(desde: string, prueba: boolean) {
  const clave = (await rpc('smart_clave', { p_cuenta: CUENTA })) as string | null;
  if (!clave) return { omitida: 'sin clave' };
  const pedidos: O[] = [];
  for (let pag = 1, total = 1; pag <= total && pag <= 40; pag++) {
    const p = await leer(clave, `/orders?size=100&page=${pag}&startDate=${desde}`);
    total = Number(p.pagination?.totalPages ?? 1);
    pedidos.push(...((p.items ?? []) as O[]));
    await espera(300);
  }
  const otros = pedidos.filter((o) => o.countryISO2 && o.countryISO2 !== 'GT').length;
  const gt = pedidos.filter((o) => !o.countryISO2 || o.countryISO2 === 'GT');
  // Costo de cada producto: el precio que ve el dropshipper en el catálogo.
  const precios = new Map<string, number>();
  for (const sku of new Set(gt.flatMap((o) => ((o.items ?? []) as O[]).map((i) => i.sku).filter(Boolean)))) {
    const p = await leer(clave, `/products/by-sku?sku=${encodeURIComponent(sku)}`).catch(() => null);
    const v = ((p?.variants ?? []) as O[]).find((x) => x.sku === sku) ?? p?.variant ?? p?.product ?? p;
    if (v?.price != null) precios.set(String(sku), Number(v.price));
    await espera(300);
  }
  const r = await rpc('smart_guardar_pedidos', { p_cuenta: CUENTA, p_filas: gt.map((o) => fila(o, precios)), p_comparar: prueba });
  const estados: Record<string, number> = {};
  for (const o of gt) { const k = `${o.status ?? '—'} · ${o.shipment?.status ?? '—'}`; estados[k] = (estados[k] ?? 0) + 1; }
  return { desde, prueba, leidos: pedidos.length, otros_paises: otros, precios: Object.fromEntries(precios), estados, ...r };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { ok: false, mensaje: 'Solo POST' });
  const token = req.headers.get('x-sync-token') || '';
  if (!token || !(await rpc('effi_check_sync_token', { p_token: token }))) return json(401, { ok: false, mensaje: 'Token inválido' });
  const url = new URL(req.url);
  const d = url.searchParams.get('desde') ?? '';
  const desde = /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : new Date(Date.now() - 60 * 86400e3).toISOString().slice(0, 10);
  const prueba = url.searchParams.get('prueba') === '1';
  try {
    const r = await sincronizar(desde, prueba);
    if (!('omitida' in r) && !prueba) await rpc('smart_sync_resultado', { p_cuenta: CUENTA, p_error: null, p_resumen: r });
    return json(200, { ok: true, ...r });
  } catch (e) {
    const msg = String((e as Error).message ?? e).slice(0, 300);
    if (!prueba) await rpc('smart_sync_resultado', { p_cuenta: CUENTA, p_error: msg, p_resumen: { error: msg, en: new Date().toISOString() } }).catch(() => {});
    return json(200, { ok: false, error: msg });
  }
});
