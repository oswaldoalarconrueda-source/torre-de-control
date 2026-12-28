// Prueba la clave de Smart contra su API y la guarda cifrada en el Vault (smart_guardar_clave), que revisa que los pedidos sean
// de A un clic Guatemala. Nunca imprime la clave ni datos de clientes. Se usa desde scripts/guardar-smart.sh.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, sync = process.env.EFFI_SYNC_TOKEN;
const clave = (process.env.SMART_CLAVE ?? '').replace(/["'`]+$/, '');
if (!url || !anon || !sync) { console.error('Faltan datos de Supabase en el .env'); process.exit(1); }
if (!clave.startsWith('sck_')) { console.error('Falta la clave: usa zsh scripts/guardar-smart.sh'); process.exit(1); }
const r = await fetch('https://api.smartcommerce.lat/api/public/v1/orders?size=100', { headers: { Authorization: `Bearer ${clave}` } });
const b = await r.json().catch(() => ({}));
if (!r.ok) { console.error(`✗ Smart respondió ${r.status} (${r.status === 401 ? 'la clave no sirve o fue revocada' : b.businessCode ?? 'error'}). No se guardó.`); process.exit(1); }
const ids = (b.payload?.items ?? []).map((o) => o.id);
const g = await fetch(`${url}/rest/v1/rpc/smart_guardar_clave`, {
  method: 'POST', headers: { apikey: anon, Authorization: `Bearer ${anon}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ p_sync: sync, p_clave: clave, p_pedidos: ids }),
});
const res = await g.json().catch(() => ({}));
if (!g.ok) { console.error(`✗ No se guardó: ${res.message ?? g.status}`); process.exit(1); }
console.log(`✓ La clave funciona: ${res.suyos} de ${res.pedidos} pedidos revisados son de A un clic Guatemala. Quedó guardada cifrada.`);
console.log('  Vuelve al chat y escribe: listo');
