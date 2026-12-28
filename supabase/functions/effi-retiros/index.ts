// effi-retiros: quién recibió los retiros viejos de wallet de una tienda (nombre y banco). Solo lee de Effi.
// Los retiros nuevos los trae effi-sync; esta función se corre a mano para completar los anteriores.
//
// POST /functions/v1/effi-retiros?cuenta=AUNCLIC_GT&desde=2026-08-01   (cabecera x-sync-token)
//
// La respuesta de Effi pasa cruda a Postgres (rpc effi_retiros_nombres), que guarda solo el nombre, el banco y lo recibido:
// nunca el número de cuenta ni la identificación. No cambia categorías, gastos ni utilidad.

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const DAY_MS = 86_400_000;

async function rpc(fn: string, body: string) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' },
    body,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${fn} HTTP ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { ok: false });
  const token = req.headers.get('x-sync-token') || '';
  if (!token || !(await rpc('effi_check_sync_token', JSON.stringify({ p_token: token })))) return json(401, { ok: false });

  const q = new URL(req.url).searchParams;
  const cuenta = q.get('cuenta') || '';
  const inicio = Date.parse(`${q.get('desde')}T00:00:00Z`);
  if (!cuenta || !(inicio > Date.now() - 370 * DAY_MS)) return json(400, { ok: false, mensaje: 'Falta cuenta o desde' });
  try {
    const keys: { slug: string; api_key: string }[] = await rpc('effi_get_api_keys', '{}');
    const key = keys.find((k) => k.slug === cuenta)?.api_key;
    if (!key) return json(404, { ok: false, mensaje: 'Tienda sin conexión' });

    const dia = (ms: number) => new Date(ms).toISOString().slice(0, 10);
    let guardados = 0, leidos = 0;
    // Effi acepta rangos de hasta 31 días. Una petición a la vez.
    for (let t = inicio; t <= Date.now(); t += 30 * DAY_MS) {
      for (let pagina = 1, paginas = 1; pagina <= paginas; pagina++) {
        const p = new URLSearchParams({ fecha_desde: `${dia(t)} 00:00:00`, fecha_hasta: `${dia(t + 29 * DAY_MS)} 23:59:59`, por_pagina: '100', pagina: String(pagina) });
        const res = await fetch(`https://effi.com.co/api/solicitud_retiro_cuenta_effi?${p}`, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' } });
        const raw = await res.text();
        if (!res.ok || !/^\s*\{\s*"ok"\s*:\s*true/.test(raw)) throw new Error(`Effi HTTP ${res.status}`);
        const pag = JSON.parse(raw).paginacion ?? {};
        paginas = Number(pag.total_paginas ?? 1);
        if (pagina === 1) leidos += Number(pag.total ?? 0);
        guardados += await rpc('effi_retiros_nombres', `{"p_cuenta":${JSON.stringify(cuenta)},"p_payload":${raw}}`);
        await new Promise((r) => setTimeout(r, 700));
      }
    }
    return json(200, { ok: true, leidos, guardados });
  } catch (e) {
    return json(500, { ok: false, error: String(e).slice(0, 300) });
  }
});
