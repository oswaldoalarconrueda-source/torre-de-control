import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { createClient, exigirSocio } from "@/lib/supabase/server";
import { hoyBogota } from "@/lib/filtros";
import { infoCuenta } from "@/lib/paises";
import { Vacio } from "@/components/ui";

// 💳 Pagos de publicidad (pedido del dueño, 25-dic-2026): el mismo formato del proyecto anterior. Por cuenta publicitaria
// (BM): lo que cobró Meta, con qué tarjeta se pagó y si está conciliado contra el banco. Arriba los 4 indicadores, luego
// «Pagado por tarjeta» (una ficha por tarjeta con su extracto), «Meta Ads por cuenta» (una ficha por cuenta con el reparto
// por país y una fila por tarjeta), el subtotal y el informativo de extractos (cobros sin pago, intereses y cargos).
// Lo nuevo frente al proyecto anterior: el 4x1000 que cobra el banco al mover el dinero para pagar las tarjetas. Las tarjetas
// son del dueño, pero ese 4x1000 lo cubre la sociedad (en Utilidad se resta el 0,4 % de la pauta). Las tarjetas marcadas como ajenas no cuentan como pagado.
// Datos: app_pub_* (cargados desde los extractos y los CSV de Meta, que no se suben) y app_publicidad_diaria (gasto de Meta).

type Pago = { sociedad: string; cuenta_ads_id: string; cuenta_ads: string | null; tarjeta: string; moneda: string; mes: string; pagos: number; monto: number; pagos_banco: number; monto_banco: number; pagos_aviso: number; monto_aviso: number; nota_aviso: string | null };
type Gmf = { cuenta_banco: string; mes: string; categoria: string; tarjeta: string | null; sociedad: string | null; base: number; gmf: number };
type Recargo = { tarjeta: string; banco: string; mes: string; pct: number; compras: number; base: number; recargo: number };
type Extra = { tarjeta: string; mes: string; concepto: string; nota: string | null; cobros: number; monto: number };
type Extracto = { tarjeta: string; moneda: string; mes: string; sociedad: string | null; cobros: number; monto: number };
type Cargo = { tarjeta: string; corte: string; intereses: number; intereses_mora: number; cuota_manejo: number; seguro: number; otros: number; cubre: string; nota: string | null };
type Tarjeta = { tarjeta: string; banco: string; red: string | null; nota: string | null; ajena: boolean };

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MESES_LARGOS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const fecha = (d: string) => `${d.slice(8, 10)}-${MESES[Number(d.slice(5, 7)) - 1]}-${d.slice(0, 4)}`;
const mesTxt = (d: string) => MESES_LARGOS[Number(d.slice(5, 7)) - 1];
const pesos = (v: number) => `${v < 0 ? "−" : ""}$ ${Math.round(Math.abs(v)).toLocaleString("es-CO")}`;
const n = (x: unknown) => Number(x) || 0;
const SOCIEDADES = ["Joalix AA Group", "A un clic", "Valka"];
const ETIQUETA_SOCIEDAD: Record<string, string> = { "Joalix AA Group": "Joalix Group & AA", "A un clic": "A un clic", Valka: "Valka" };

// Color de cada tarjeta, como en el proyecto anterior (borde izquierdo y punto).
const COLORES_TARJETA = ["var(--text, #111)", "#4a7fd6", "#8b5cf6", "#0ea5e9", "#14b8a6", "#6366f1", "#1f9e8f", "#e0a030", "#e06b5f"];
const colorTarjeta = (t: string) => COLORES_TARJETA[((Number(t) * 2) % 134) % 9] ?? "#94a3b8";
const GRADIENTE: CSSProperties = { background: "linear-gradient(90deg, #f0a35e, #8a94a8 50%, #4a8bf0)" };

// Períodos: los mismos de Utilidad (julio + agosto juntos, luego mes a mes).
// A un clic empezó el 1 de agosto: su primer período es solo agosto.
function periodos(hoy: string, sociedad: string) {
  const out = [sociedad === "A un clic" ? { id: "jul-ago", nombre: "Agosto", desde: "2026-08-01", hasta: "2026-08-31" } : { id: "jul-ago", nombre: "Julio + Agosto", desde: "2026-07-01", hasta: "2026-08-31" }];
  for (let m = 9; m <= 12; m++) {
    const mm = String(m).padStart(2, "0");
    const desde = `2026-${mm}-01`;
    if (desde > hoy) break;
    out.push({ id: `2026-${mm}`, nombre: MESES_LARGOS[m - 1], desde, hasta: new Date(Date.UTC(2026, m, 0)).toISOString().slice(0, 10) });
  }
  return out;
}

// Piezas del formato
function Seccion({ titulo, extra, detalle, children, id }: { titulo: string; extra?: ReactNode; detalle?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section id={id} className="card relative overflow-hidden p-4 sm:p-5 mb-4 scroll-mt-4">
      <div className="absolute inset-x-0 top-0 h-[3px]" style={GRADIENTE} />
      <h2 className="font-semibold text-base sm:text-lg">{titulo}{extra && <span className="font-normal text-sm text-muted"> — {extra}</span>}</h2>
      {detalle && <div className="text-xs text-muted mt-1">{detalle}</div>}
      <div className="mt-3">{children}</div>
    </section>
  );
}
const Rotulo = ({ children }: { children: ReactNode }) => <div className="font-mono text-[10px] tracking-[0.14em] uppercase text-muted">{children}</div>;
const Pildora = ({ children, tono }: { children: ReactNode; tono?: "verde" | "ambar" | "gris" }) => (
  <span className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
    tono === "verde" ? "border-green/40 bg-green/10 text-green" : tono === "ambar" ? "border-amber/40 bg-amber/10 text-amber" : "border-line text-muted"}`}>{children}</span>
);
const NombreTarjeta = ({ t, info }: { t: string; info?: Tarjeta }) => (
  <><b>{info?.red && info.red !== "—" ? `${info.red} ` : ""}····{t}</b> <span className="text-muted">{info?.banco ?? "Sin identificar"}</span></>
);
const Diferencia = ({ d, grande }: { d: number; grande?: boolean }) => (
  <>
    <div className={`num font-semibold ${grande ? "text-2xl sm:text-[1.7rem]" : "text-base"} ${Math.abs(d) < 1 ? "" : d < 0 ? "text-green" : "text-red"}`}>
      {Math.abs(d) < 1 ? "$ 0" : `${d < 0 ? "▼ −" : "▲ +"}${pesos(Math.abs(d))}`}
    </div>
    <div className="text-xs text-muted mt-0.5">{Math.abs(d) < 1 ? "Sin diferencia" : d < 0 ? "Pagado menos que Meta" : "Pagado más que Meta"}</div>
  </>
);

export default async function PagosPublicidadPage({ searchParams }: PageProps<"/pagos-publicidad">) {
  const u = await exigirSocio();
  const esDueno = u.rol === "owner";
  const sp = await searchParams;
  const supabase = await createClient();
  const hoy = hoyBogota();

  // Sociedad: la de las tiendas visibles (el selector de sociedad del menú); el dueño puede cambiarla aquí.
  const { data: vis } = await supabase.rpc("app_cuentas_visibles", { p_modulo: "resumen" });
  const { data: cuentasData } = await supabase.from("effi_accounts").select("slug, sociedad").in("slug", ((vis as string[] | null) ?? ["-"]));
  const sociedadesVisibles = SOCIEDADES.filter((s) => (cuentasData ?? []).some((c) => c.sociedad === s));
  const sociedad = sociedadesVisibles.includes(String(sp.s)) ? String(sp.s) : sociedadesVisibles[0] ?? "";
  // Lo que no tiene sociedad y el informativo de extractos (tarjetas de varias sociedades) salen solo al dueño y cuando mira
  // «Todas las sociedades»: cada sociedad es independiente (dueño, 28-dic-2026).
  const mirandoTodas = esDueno && sociedadesVisibles.length > 1;
  const tiendas = (cuentasData ?? []).filter((c) => c.sociedad === sociedad).map((c) => c.slug as string);

  const pers = periodos(hoy, sociedad);
  const per = pers.find((p) => p.id === sp.p) ?? pers[0];
  const hastaReal = per.hasta > hoy ? hoy : per.hasta;
  const url = (o: { s?: string; p?: string }) => `?s=${encodeURIComponent(o.s ?? sociedad)}&p=${o.p ?? per.id}`;

  const [pagosR, gmfR, extR, cargosR, tarjR, gastoR, trmR, recR, extraR] = await Promise.all([
    supabase.from("app_pub_pagos").select("*").eq("sociedad", sociedad).gte("mes", per.desde).lte("mes", per.hasta),
    supabase.from("app_pub_gmf").select("*").gte("mes", per.desde).lte("mes", per.hasta),
    supabase.from("app_pub_extracto").select("*").gte("mes", per.desde).lte("mes", per.hasta),
    supabase.from("app_pub_cargos").select("*").order("corte"),
    supabase.from("app_pub_tarjetas").select("*"),
    supabase.from("app_publicidad_diaria").select("cuenta, cuenta_ads, monto_cop").in("cuenta", tiendas.length ? tiendas : ["-"]).gte("fecha", per.desde).lte("fecha", hastaReal).limit(20000),
    supabase.from("app_trm_dia").select("usd_cop").gte("fecha", per.desde).lte("fecha", hastaReal),
    supabase.from("app_pub_recargos").select("tarjeta, banco, mes, pct, compras, base, recargo").eq("sociedad", sociedad).gte("mes", per.desde).lte("mes", per.hasta),
    supabase.from("app_pub_extras").select("tarjeta, mes, concepto, nota, cobros, monto").eq("sociedad", sociedad).gte("mes", per.desde).lte("mes", per.hasta).order("tarjeta"),
  ]);
  const tarjetas = new Map(((tarjR.data ?? []) as Tarjeta[]).map((t) => [t.tarjeta, t]));
  const todosPagos = ((pagosR.data ?? []) as Pago[]).map((p) => ({ ...p, monto: n(p.monto), monto_banco: n(p.monto_banco), monto_aviso: n(p.monto_aviso) }));
  const pagos = todosPagos.filter((p) => !tarjetas.get(p.tarjeta)?.ajena);
  const ajenos = todosPagos.filter((p) => tarjetas.get(p.tarjeta)?.ajena);
  const gmfTodas = ((gmfR.data ?? []) as Gmf[]).map((g) => ({ ...g, base: n(g.base), gmf: n(g.gmf) }));
  const gmf = gmfTodas.filter((g) => g.sociedad === sociedad);
  const gmfSinSociedad = gmfTodas.filter((g) => !g.sociedad);
  const extracto = ((extR.data ?? []) as Extracto[]).map((e) => ({ ...e, monto: n(e.monto) }));
  const cargos = ((cargosR.data ?? []) as Cargo[]).filter((c) => c.corte >= per.desde && c.corte <= per.hasta)
    .map((c) => ({ ...c, intereses: n(c.intereses) + n(c.intereses_mora), otrosCargos: n(c.cuota_manejo) + n(c.seguro) + n(c.otros) }));
  const trmVals = (trmR.data ?? []).map((r) => n(r.usd_cop)).filter((x) => x > 0);
  const trm = trmVals.length ? trmVals.reduce((a, b) => a + b, 0) / trmVals.length : 0;
  const aCop = (p: { moneda: string }, v: number) => (p.moneda === "USD" ? v * trm : v);

  // Gasto de Meta por cuenta publicitaria y país (sin TikTok).
  const gasto = new Map<string, Map<string, number>>();
  for (const r of gastoR.data ?? []) {
    // El IVA que cobró Meta («VALKA GT 1 · IVA 19 %») se junta con su cuenta: los pagos ya lo traen incluido.
    const k = String(r.cuenta_ads).split(" · IVA")[0];
    if (k.startsWith("TikTok")) continue;
    const m = gasto.get(k) ?? new Map<string, number>();
    m.set(String(r.cuenta), (m.get(String(r.cuenta)) ?? 0) + n(r.monto_cop));
    gasto.set(k, m);
  }
  const gastoDe = (nombre: string) => [...(gasto.get(nombre)?.values() ?? [])].reduce((a, b) => a + b, 0);
  const gastoMeta = [...gasto.keys()].reduce((a, k) => a + gastoDe(k), 0);

  // Por tarjeta (toda la sociedad)
  const resumenTarjeta = (xs: typeof pagos, t: string) => {
    const ys = xs.filter((p) => p.tarjeta === t);
    return { t, info: tarjetas.get(t), total: ys.reduce((a, p) => a + aCop(p, p.monto), 0), pagos: ys.reduce((a, p) => a + p.pagos, 0), extracto: ys.reduce((a, p) => a + p.pagos_banco, 0), aviso: ys.reduce((a, p) => a + n(p.pagos_aviso), 0), banco: ys.reduce((a, p) => a + p.pagos_banco + n(p.pagos_aviso), 0) };
  };
  const tarjetasPagadas = [...new Set(pagos.map((p) => p.tarjeta))];
  const porTarjeta = tarjetasPagadas.map((t) => {
    const r = resumenTarjeta(pagos, t);
    const sinPago = extracto.filter((e) => e.tarjeta === t && !e.sociedad);
    return { ...r, conExtracto: r.extracto > 0 || extracto.some((e) => e.tarjeta === t), // el extracto solo lo lee el dueño: a un socio se lo dicen sus pagos
      sinPago: sinPago.reduce((a, e) => a + e.cobros, 0), sinPagoMonto: sinPago.reduce((a, e) => a + aCop(e, e.monto), 0) };
  }).sort((a, b) => b.total - a.total);

  // Recargo de la tarjeta sobre cada compra de Meta (Davivienda, 2 %): va aparte de la pauta y lo cubre la sociedad.
  const recargos = ((recR.data ?? []) as Recargo[]).map((x) => ({ ...x, pct: n(x.pct), base: n(x.base), recargo: n(x.recargo) }));
  const recargoTotal = recargos.reduce((a, x) => a + x.recargo, 0);
  // Cobros de Meta sin cuenta publicitaria que cubre la sociedad («Error Meta», 27-dic-2026): en su propio renglón.
  const extras = ((extraR.data ?? []) as Extra[]).map((x) => ({ ...x, monto: n(x.monto) }));
  const extrasTotal = extras.reduce((a, x) => a + x.monto, 0);
  // WhatsApp API no es pauta: en el desglose va en su propio renglón.
  const wpDe = (t: string) => pagos.filter((p) => p.tarjeta === t && (p.cuenta_ads ?? "").startsWith("WhatsApp API")).reduce((a, p) => a + aCop(p, p.monto), 0);
  const wpTarjetas = porTarjeta.reduce((a, t) => a + wpDe(t.t), 0);
  const pautaTarjetas = porTarjeta.reduce((a, t) => a + t.total, 0) - wpTarjetas;

  // Por cuenta publicitaria
  const porCuentaTodas = [...new Set(pagos.map((p) => p.cuenta_ads_id))].map((id) => {
    const xs = pagos.filter((p) => p.cuenta_ads_id === id);
    const nombre = xs[0].cuenta_ads ?? id;
    const pagado = xs.reduce((a, p) => a + aCop(p, p.monto), 0);
    const filas = [...new Set(xs.map((p) => p.tarjeta))].map((t) => resumenTarjeta(xs, t)).sort((a, b) => b.total - a.total);
    return { id, nombre, paises: [...(gasto.get(nombre) ?? new Map()).entries()].filter(([, v]) => v > 0), gasto: gastoDe(nombre), pagado, pagos: filas.reduce((a, f) => a + f.pagos, 0), banco: filas.reduce((a, f) => a + f.banco, 0), aviso: filas.reduce((a, f) => a + f.aviso, 0), filas };
  }).sort((a, b) => b.gasto - a.gasto || b.pagado - a.pagado);
  // WhatsApp API (WP): lo que cobra Meta por los mensajes. Va aparte, como en el proyecto viejo; su gasto es lo pagado.
  const esWp = (nombre: string) => nombre.startsWith("WhatsApp API");
  const porCuenta = porCuentaTodas.filter((c) => !esWp(c.nombre));
  const porWp = porCuentaTodas.filter((c) => esWp(c.nombre));
  const wpPagado = porWp.reduce((a, c) => a + c.pagado, 0);
  const conPagos = new Set(porCuenta.map((c) => c.nombre));
  const soloGasto = [...gasto.keys()].filter((k) => !conPagos.has(k) && gastoDe(k) > 0).map((nombre) => ({ nombre, paises: [...gasto.get(nombre)!.entries()], gasto: gastoDe(nombre) }));

  const pagadoCop = porCuenta.reduce((a, c) => a + c.pagado, 0);
  const nPagos = porCuenta.reduce((a, c) => a + c.pagos, 0);
  const nBanco = porCuenta.reduce((a, c) => a + c.banco, 0);
  const nAviso = porCuenta.reduce((a, c) => a + c.aviso, 0);
  // Respaldo de cada pago: extracto, aviso del banco (correo, mensaje o app) o nada todavía. Una fila por tarjeta.
  const respaldo = porTarjeta.map((t) => {
    const xs = pagos.filter((p) => p.tarjeta === t.t);
    const suma = (f: (p: Pago) => number) => xs.reduce((a, p) => a + aCop(p, f(p)), 0);
    const montoExtracto = suma((p) => p.monto_banco), montoAviso = suma((p) => p.monto_aviso);
    return { ...t, montoExtracto, montoAviso, falta: t.pagos - t.banco, montoFalta: suma((p) => p.monto) - montoExtracto - montoAviso, notas: [...new Set(xs.map((p) => p.nota_aviso).filter(Boolean))] as string[] };
  });
  const tot = (f: (r: (typeof respaldo)[number]) => number) => respaldo.reduce((a, r) => a + f(r), 0);
  const completas = porCuenta.filter((c) => c.banco === c.pagos).length;
  const nCuentas = new Set([...gasto.keys(), ...conPagos]).size;
  const gmfTotal = gmf.reduce((a, g) => a + g.gmf, 0);
  const gmfSinTotal = gmfSinSociedad.reduce((a, g) => a + g.gmf, 0);
  const mesesGmf = [...new Set(gmf.map((g) => g.mes))].sort();
  const categorias = [...new Set(gmf.map((g) => g.categoria))];

  // Informativo por tarjeta: cobros sin pago (por mes) e intereses y cargos.
  const tarjetasInfo = [...new Set([...tarjetasPagadas, ...cargos.map((c) => c.tarjeta)])]
    .filter((t) => extracto.some((e) => e.tarjeta === t) || cargos.some((c) => c.tarjeta === t))
    .sort((a, b) => tarjetasPagadas.indexOf(a) - tarjetasPagadas.indexOf(b));
  const mesesPer = (t: string) => [...new Set(extracto.filter((e) => e.tarjeta === t).map((e) => e.mes))].sort();

  const Kpi = ({ etiqueta, children, nota }: { etiqueta: string; children: ReactNode; nota: ReactNode }) => (
    <div className="card p-4"><Rotulo>{etiqueta}</Rotulo><div className="mt-1.5">{children}</div><div className="text-xs text-muted mt-1">{nota}</div></div>
  );
  const FilaTarjeta = ({ f, total }: { f: ReturnType<typeof resumenTarjeta>; total: number }) => (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-line bg-tinte/[0.03] px-3 py-2.5 mt-2" style={{ borderLeft: `4px solid ${colorTarjeta(f.t)}` }}>
      <span className="size-2.5 rounded-full shrink-0" style={{ background: colorTarjeta(f.t) }} />
      <span className="text-sm min-w-0 flex-1"><NombreTarjeta t={f.t} info={f.info} /></span>
      <span className="num text-sm font-semibold whitespace-nowrap">{pesos(f.total)}</span>
      <span className="flex flex-wrap items-center gap-1.5">
        <Pildora>{f.pagos} {f.pagos === 1 ? "pago" : "pagos"}</Pildora>
        <Pildora tono="verde">Conciliados {f.banco}</Pildora>
        {f.aviso > 0 && <Pildora>{f.aviso} por aviso</Pildora>}
        <Pildora tono={f.pagos - f.banco ? "ambar" : "verde"}>Faltantes {f.pagos - f.banco}</Pildora>
        <span className="text-[11px] text-muted num w-9 text-right">{total ? Math.round((f.total / total) * 100) : 0}%</span>
      </span>
    </div>
  );

  return (
    <>
      <header className="mb-4">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-blue px-3 py-1 font-mono text-[11px] font-bold tracking-[0.14em] uppercase text-white">● {ETIQUETA_SOCIEDAD[sociedad] ?? sociedad}</span>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight mt-3">Pagos de publicidad</h1>
        <div className="h-[3px] w-8 rounded mt-2" style={GRADIENTE} />
        <p className="text-sm text-muted mt-2">Por cuenta publicitaria (BM): lo que cobró Meta, con qué tarjeta se pagó y si está conciliado contra el banco</p>
      </header>

      {sociedadesVisibles.length > 1 && (
        <div className="flex flex-wrap gap-2 mb-2">
          {sociedadesVisibles.map((s) => (
            <Link key={s} href={url({ s })} scroll={false} className={`rounded-lg border px-3 py-1.5 font-mono text-xs ${s === sociedad ? "bg-blue text-white border-blue" : "border-line hover:bg-tinte/5"}`}>{s}</Link>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2 pb-4 mb-4 border-b border-line">
        {pers.map((p) => (
          <Link key={p.id} href={url({ p: p.id })} scroll={false} className={`rounded-lg border px-4 py-2 font-mono text-sm ${p.id === per.id ? "bg-blue text-white border-blue" : "border-line hover:bg-tinte/5"}`}>{p.nombre}</Link>
        ))}
      </div>

      <div className="grid grid-cols-1 min-[440px]:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Kpi etiqueta="Gasto Meta Ads" nota={`${nCuentas} cuentas publicitarias`}><div className="num text-2xl sm:text-[1.7rem] font-semibold">{pesos(gastoMeta)}</div></Kpi>
        <Kpi etiqueta="Pagado" nota="sobre las cuentas con pagos cargados"><div className="num text-2xl sm:text-[1.7rem] font-semibold">{pesos(pagadoCop)}</div></Kpi>
        <div className="card p-4"><Rotulo>Diferencia</Rotulo><div className="mt-1.5"><Diferencia d={pagadoCop - gastoMeta} grande /></div></div>
        <Kpi etiqueta="Pagos conciliados con el banco" nota={nAviso ? `${nBanco - nAviso} con extracto y ${nAviso} con aviso del banco` : `${completas} de ${porCuenta.length} cuentas completas`}><div className="num text-2xl sm:text-[1.7rem] font-semibold">{nBanco} de {nPagos}</div></Kpi>
      </div>

      {/* Pagado por tarjeta */}
      <Seccion titulo="Pagado por tarjeta" detalle="Total cobrado a cada tarjeta de la sociedad en el período (en pesos). Úsalo para cruzar contra el extracto del banco.">
        {porTarjeta.length ? (
          <div className="grid grid-cols-1 min-[440px]:grid-cols-2 lg:grid-cols-4 gap-3">
            {porTarjeta.map((t) => (
              <div key={t.t} className="rounded-xl border border-line bg-tinte/[0.03] p-4" style={{ borderLeft: `4px solid ${colorTarjeta(t.t)}` }}>
                <div className="text-sm"><b>{t.info?.red && t.info.red !== "—" ? `${t.info.red} ` : ""}····{t.t}</b></div>
                <div className="text-xs text-muted">{t.info?.banco ?? "Sin identificar"}</div>
                <div className="num text-lg font-semibold mt-1.5">{pesos(t.total)}</div>
                <div className="text-xs text-muted">{t.pagos} {t.pagos === 1 ? "pago" : "pagos"}</div>
                <div className="border-t border-dashed border-line mt-2 pt-2 text-xs">
                  {t.conExtracto ? <div className="font-semibold text-green">✓ Extracto cargado</div> : t.pagos && t.banco === t.pagos ? <div className="font-semibold text-green">✓ Con aviso del banco</div> : <div className="font-semibold text-amber">Sin extracto cargado</div>}
                  {(t.conExtracto || t.aviso > 0) && (
                    <div className="text-muted">
                      {mirandoTodas && t.sinPago ? `${t.sinPago} cobros de Meta en el extracto sin pago cargado (${pesos(t.sinPagoMonto)})` : t.extracto === t.pagos ? "Todos los cobros de Meta del extracto tienen pago cargado" : t.pagos > t.banco ? `${t.pagos - t.banco} pagos de Meta sin respaldo del banco` : `${t.aviso} con aviso del banco, sin extracto de esa fecha`}
                      {mirandoTodas && tarjetasInfo.includes(t.t) && <> <a href={`#ext-${t.t}`} className="font-semibold text-[var(--text)]">Ver informativo ↓</a></>}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : <Vacio>No hay pagos de Meta cargados para esta sociedad en el período.</Vacio>}
        {porTarjeta.length > 0 && (
          <div className="rounded-xl border border-line mt-3 px-4 py-3 text-sm">
            <Rotulo>Cuánto valió la pauta</Rotulo>
            {porTarjeta.filter((t) => t.total - wpDe(t.t) >= 1).map((t) => (
              <div key={t.t} className="flex items-baseline justify-between gap-3 py-1.5 border-b border-dashed border-line">
                <span className="min-w-0">Pauta con <NombreTarjeta t={t.t} info={t.info} /></span>
                <span className="num whitespace-nowrap">{pesos(t.total)}</span>
              </div>
            ))}
            <div className="flex items-baseline justify-between gap-3 py-1.5 font-semibold"><span>Total pauta</span><span className="num whitespace-nowrap">{pesos(pautaTarjetas)}</span></div>
            {wpTarjetas > 0 && (
              <div className="flex items-baseline justify-between gap-3 py-1.5 border-t border-dashed border-line"><span>WhatsApp API <span className="text-xs text-muted">mensajes de Meta, no es pauta</span></span><span className="num whitespace-nowrap">+ {pesos(wpTarjetas)}</span></div>
            )}
            {recargos.map((x) => (
              <div key={`${x.tarjeta}${x.mes}`} className="flex items-baseline justify-between gap-3 py-1.5 border-t border-dashed border-line text-amber">
                <span className="min-w-0"><b>Recargo {x.pct} % {x.banco}</b> <span className="text-xs text-muted">····{x.tarjeta} · sobre {pesos(x.base)} en {x.compras} compras de su extracto; ya va en la publicidad de cada país</span></span>
                <span className="num whitespace-nowrap font-semibold">+ {pesos(x.recargo)}</span>
              </div>
            ))}
            {extras.map((x) => (
              <div key={`${x.tarjeta}${x.mes}${x.concepto}`} className="flex items-baseline justify-between gap-3 py-1.5 border-t border-dashed border-line text-amber">
                <span className="min-w-0"><b>{x.concepto}</b> <span className="text-xs text-muted">····{x.tarjeta} · {x.cobros} {x.cobros === 1 ? "cobro" : "cobros"}{x.nota ? ` · ${x.nota}` : ""}</span></span>
                <span className="num whitespace-nowrap font-semibold">+ {pesos(x.monto)}</span>
              </div>
            ))}
            {(recargos.length > 0 || extras.length > 0 || wpTarjetas > 0) && (
              <div className="flex items-baseline justify-between gap-3 pt-2 border-t border-line font-semibold"><span>Total pagado con las tarjetas</span><span className="num whitespace-nowrap">{pesos(pautaTarjetas + wpTarjetas + recargoTotal + extrasTotal)}</span></div>
            )}
          </div>
        )}
        {ajenos.length > 0 && (
          <p className="text-xs text-amber mt-3">
            Aparte, no cuenta como pagado por la sociedad: {[...new Set(ajenos.map((p) => p.tarjeta))].map((t) => {
              const xs = ajenos.filter((p) => p.tarjeta === t);
              return `${pesos(xs.reduce((a, p) => a + aCop(p, p.monto), 0))} en ${xs.reduce((a, p) => a + p.pagos, 0)} pagos con la ····${t} (${tarjetas.get(t)?.nota ?? "tarjeta ajena"})`;
            }).join(" · ")}.
          </p>
        )}
      </Seccion>

      {/* Respaldo de cada pago */}
      {respaldo.length > 0 && (
        <Seccion titulo="Respaldo de los pagos" extra={tot((x) => x.falta) ? `faltan ${tot((x) => x.falta)}` : "no falta ninguno"}
          detalle={<><b>Extracto</b>: el cobro está en el extracto o en los movimientos del banco. <b>Aviso del banco</b>: el banco avisó la compra por correo, mensaje o en su app, y no hay extracto de esa fecha. <b>Sin respaldo</b>: no aparece en ninguno. Incluye Meta Ads y WhatsApp API.</>}>
          <div className="space-y-2">
            {respaldo.map((x) => (
              <div key={x.t} className="rounded-lg border border-line px-3 py-2.5" style={{ borderLeft: `4px solid ${colorTarjeta(x.t)}` }}>
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="min-w-0"><NombreTarjeta t={x.t} info={x.info} /></span>
                  {x.falta ? <Pildora tono="ambar">Faltan {x.falta}</Pildora> : <Pildora tono="verde">✓ {x.pagos} de {x.pagos}</Pildora>}
                </div>
                <div className="grid grid-cols-1 min-[440px]:grid-cols-3 gap-x-3 gap-y-1.5 mt-2 text-sm">
                  {([["Extracto", x.extracto, x.montoExtracto, ""], ["Aviso del banco", x.aviso, x.montoAviso, ""], ["Sin respaldo", x.falta, x.montoFalta, "text-amber"]] as const).map(([k, c, v, tono]) => (
                    <div key={k} className="flex items-baseline justify-between gap-2 min-[440px]:block">
                      <Rotulo>{k}</Rotulo>
                      <span className={`num whitespace-nowrap ${c ? `font-semibold ${tono}` : "text-muted"}`}>{c ? `${c} · ${pesos(v)}` : "—"}</span>
                    </div>
                  ))}
                </div>
                {x.notas.map((k) => <div key={k} className="text-xs text-muted mt-1.5">{k}</div>)}
              </div>
            ))}
          </div>
        </Seccion>
      )}

      {/* Meta Ads por cuenta */}
      <Seccion titulo="Meta Ads por cuenta" extra={`${completas} de ${porCuenta.length} cuentas conciliadas`}
        detalle={<>Montos en pesos colombianos. <b className="text-green">▼ Verde</b>: se pagó menos de lo que reporta Meta (cobros de fin de mes que el banco aún no procesa). <b className="text-red">▲ Rojo</b>: se pagó más (probable IVA aplicado al cobrar).</>}>
        {porCuenta.map((c) => (
          <div key={c.id} className="rounded-xl border border-line p-4 mb-3">
            <h3 className="font-semibold text-lg">{c.nombre}</h3>
            {c.paises.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {c.paises.map(([tienda, v]) => <Pildora key={tienda}>{infoCuenta(tienda).bandera} {pesos(v)}</Pildora>)}
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-dashed border-line mt-3 pt-3">
              <div><Rotulo>Total Meta</Rotulo><div className="num font-semibold">{c.gasto ? pesos(c.gasto) : "—"}</div></div>
              <div><Rotulo>Pagado</Rotulo><div className="num font-semibold">{pesos(c.pagado)}</div></div>
              <div><Rotulo>Diferencia</Rotulo>{c.gasto ? <Diferencia d={c.pagado - c.gasto} /> : <div className="text-xs text-muted">Sin gasto de Meta en el período</div>}</div>
              <div>
                <Rotulo>Estado</Rotulo>
                <div className="mt-0.5">{c.banco === c.pagos ? <Pildora tono="verde">✓ Conciliado</Pildora> : <Pildora tono="ambar">Por conciliar</Pildora>}</div>
                <div className="text-xs font-semibold mt-1">{c.banco} de {c.pagos} pagos conciliados</div>
              </div>
            </div>
            {c.filas.map((f) => <FilaTarjeta key={f.t} f={f} total={c.pagado} />)}
          </div>
        ))}
        {soloGasto.map((c) => (
          <div key={c.nombre} className="rounded-xl border border-line p-4 mb-3">
            <h3 className="font-semibold text-lg">{c.nombre}</h3>
            <div className="flex flex-wrap gap-1.5 mt-1.5">{c.paises.map(([tienda, v]) => <Pildora key={tienda}>{infoCuenta(tienda).bandera} {pesos(v)}</Pildora>)}</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-dashed border-line mt-3 pt-3">
              <div><Rotulo>Total Meta</Rotulo><div className="num font-semibold">{pesos(c.gasto)}</div></div>
              <div><Rotulo>Pagado</Rotulo><div className="num text-muted">—</div></div>
              <div><Rotulo>Diferencia</Rotulo><div className="text-xs text-muted">—</div></div>
              <div><Rotulo>Estado</Rotulo><div className="mt-0.5"><Pildora tono="ambar">Sin pagos cargados</Pildora></div></div>
            </div>
          </div>
        ))}
        {!porCuenta.length && !soloGasto.length && <Vacio>No hay gasto ni pagos de Meta en el período.</Vacio>}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-tinte/[0.05] px-4 py-3">
          <b>Subtotal Meta Ads</b>
          <div className="flex flex-wrap gap-5">
            <div><Rotulo>Total Meta</Rotulo><div className="num font-semibold">{pesos(gastoMeta)}</div></div>
            <div><Rotulo>Pagado</Rotulo><div className="num font-semibold">{pesos(pagadoCop)}</div></div>
            <div><Rotulo>Diferencia</Rotulo><div className={`num font-semibold ${pagadoCop - gastoMeta < 0 ? "text-green" : "text-red"}`}>{pagadoCop - gastoMeta < 0 ? "▼ −" : "▲ +"}{pesos(Math.abs(pagadoCop - gastoMeta))}</div></div>
          </div>
        </div>
      </Seccion>

      {/* WhatsApp API (WP) */}
      {porWp.length > 0 && (
        <Seccion titulo="WhatsApp API (WP)" extra={`${porWp.filter((c) => c.banco === c.pagos).length} de ${porWp.length} cuentas conciliadas`}
          detalle="Cobros de Meta por los mensajes de WhatsApp de cada país. No es pauta: va aparte del gasto de Meta Ads. Los pagos en dólares se pasan a pesos con la TRM promedio del período.">
          {porWp.map((c) => (
            <div key={c.id} className="rounded-xl border border-line p-4 mb-3">
              <h3 className="font-semibold text-lg">{c.nombre}</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 border-t border-dashed border-line mt-3 pt-3">
                <div><Rotulo>Pagado</Rotulo><div className="num font-semibold">{pesos(c.pagado)}</div></div>
                <div><Rotulo>Pagos</Rotulo><div className="num font-semibold">{c.pagos}</div></div>
                <div>
                  <Rotulo>Estado</Rotulo>
                  <div className="mt-0.5">{c.banco === c.pagos ? <Pildora tono="verde">✓ Conciliado</Pildora> : <Pildora tono="ambar">Por conciliar</Pildora>}</div>
                  <div className="text-xs font-semibold mt-1">{c.banco} de {c.pagos} pagos conciliados</div>
                </div>
              </div>
              {c.filas.map((f) => <FilaTarjeta key={f.t} f={f} total={c.pagado} />)}
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-tinte/[0.05] px-4 py-3">
            <b>Subtotal WhatsApp API</b>
            <div><Rotulo>Pagado</Rotulo><div className="num font-semibold">{pesos(wpPagado)}</div></div>
          </div>
        </Seccion>
      )}

      {/* 4x1000 (nuevo) */}
      <Seccion titulo="4x1000 que cobró el banco" extra={pesos(gmfTotal)}
        detalle="Lo cobra el banco por cada salida de la cuenta al bajar el dinero y pagar las tarjetas. Las tarjetas son del dueño, pero este cobro lo cubre la sociedad. Aquí se reparte según qué sociedad gastó en Meta con la tarjeta que se pagó, y cuadra con lo que cobró el banco cada mes. En Utilidad se resta la regla acordada: 0,4 % de toda la pauta, desde agosto.">
        {gmf.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="font-mono text-[10px] tracking-[0.14em] uppercase text-muted"><th className="text-left py-1.5">Mes</th>{categorias.map((c) => <th key={c} className="text-right py-1.5">{c}</th>)}<th className="text-right py-1.5">Total</th></tr></thead>
              <tbody>
                {mesesGmf.map((m) => (
                  <tr key={m} className="border-t border-line">
                    <td className="py-1.5 font-semibold">{mesTxt(m)}</td>
                    {categorias.map((c) => <td key={c} className="num text-right whitespace-nowrap">{pesos(gmf.filter((g) => g.mes === m && g.categoria === c).reduce((a, g) => a + g.gmf, 0))}</td>)}
                    <td className="num text-right whitespace-nowrap font-semibold">{pesos(gmf.filter((g) => g.mes === m).reduce((a, g) => a + g.gmf, 0))}</td>
                  </tr>
                ))}
                <tr className="border-t border-line font-semibold">
                  <td className="py-1.5">Total</td>
                  {categorias.map((c) => <td key={c} className="num text-right whitespace-nowrap">{pesos(gmf.filter((g) => g.categoria === c).reduce((a, g) => a + g.gmf, 0))}</td>)}
                  <td className="num text-right whitespace-nowrap text-red">{pesos(gmfTotal)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : <Vacio>No hay 4x1000 de esta sociedad en el período.</Vacio>}
        {mirandoTodas && gmfSinTotal > 0 && (
          <p className="text-xs text-amber mt-3">Sin sociedad todavía en el período: {pesos(gmfSinTotal)} (transferencias, retiro en efectivo, consumos y tarjetas sin cobros de Meta identificados). Falta decir a quién le toca.</p>
        )}
      </Seccion>

      {/* Informativo de extractos */}
      {mirandoTodas && tarjetasInfo.length > 0 && (
        <Seccion titulo="Informativo · extractos de tarjeta: cobros sin conciliar, intereses y otros cargos"
          detalle="Cobros de Meta que aparecen en el banco y no tienen pago cargado (pueden ser de otra sociedad u otro BM), e intereses y cargos de cada extracto con quién los cubre.">
          {tarjetasInfo.map((t) => {
            const info = tarjetas.get(t);
            const meses = mesesPer(t);
            const sinPago = extracto.filter((e) => e.tarjeta === t && !e.sociedad);
            const cs = cargos.filter((c) => c.tarjeta === t);
            const color = colorTarjeta(t);
            return (
              <div key={t} id={`ext-${t}`} className="rounded-xl border border-line overflow-hidden mb-4 scroll-mt-4">
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-white" style={{ background: color === "var(--text, #111)" ? "#1c1f26" : color }}>
                  <div>
                    <div className="font-semibold text-lg">Extractos {info?.banco ?? ""} {info?.red && info.red !== "—" ? info.red : ""} ····{t}</div>
                    <div className="text-xs opacity-90">{meses.length ? `${mesTxt(meses[0])}${meses.length > 1 ? ` a ${mesTxt(meses[meses.length - 1]).toLowerCase()}` : ""} 2026` : "Sin cobros de Meta en el período"}</div>
                  </div>
                  <span className="rounded-full border border-white/70 px-2.5 py-0.5 font-mono text-[10px] tracking-[0.14em] uppercase">{meses.length ? "Extracto cargado" : "Solo cargos"}</span>
                </div>
                <div className="p-4 space-y-4">
                  <div>
                    <div className="flex flex-wrap justify-between gap-2">
                      <b>1. Cobros de Meta en el banco sin pago cargado</b>
                      <span className="font-mono text-sm text-muted">{sinPago.length ? `${sinPago.reduce((a, e) => a + e.cobros, 0)} cobros · ${pesos(sinPago.reduce((a, e) => a + aCop(e, e.monto), 0))}` : "ninguno"}</span>
                    </div>
                    {sinPago.length ? (
                      <>
                        <div className="text-xs text-muted">Pueden ser de esta sociedad con alguna novedad, o de otro BM u otra sociedad. Falta el reporte de pagos de Meta que traiga estos códigos.</div>
                        <div className="overflow-x-auto">
                        <table className="w-full text-sm mt-2">
                          <thead><tr className="font-mono text-[10px] tracking-[0.14em] uppercase text-muted"><th className="text-left py-1">Mes</th><th className="text-right">Cobros</th><th className="text-right">Valor en el banco</th><th className="text-left pl-3">Estado</th></tr></thead>
                          <tbody>
                            {sinPago.sort((a, b) => a.mes.localeCompare(b.mes)).map((e) => (
                              <tr key={e.mes + e.moneda} className="border-t border-line">
                                <td className="py-1.5 font-semibold">{mesTxt(e.mes)}{e.moneda === "USD" ? " (dólares)" : ""}</td>
                                <td className="num text-right pl-2">{e.cobros}</td>
                                <td className="num text-right whitespace-nowrap">{e.moneda === "USD" ? `US$ ${e.monto.toLocaleString("es-CO", { maximumFractionDigits: 2 })}` : pesos(e.monto)}</td>
                                <td className="pl-3"><Pildora>Por identificar</Pildora></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        </div>
                      </>
                    ) : meses.length ? <div className="text-xs font-semibold text-green">✓ Todos los cobros de Meta que trae el extracto tienen su pago cargado.</div> : null}
                  </div>
                  <div>
                    <div className="flex flex-wrap justify-between gap-2">
                      <b>2. Intereses y cargos del banco</b>
                      <span className="font-mono text-sm text-muted">{pesos(cs.reduce((a, c) => a + c.intereses + c.otrosCargos, 0))}</span>
                    </div>
                    {cs.length ? (
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm mt-2">
                          <thead><tr className="font-mono text-[10px] tracking-[0.14em] uppercase text-muted"><th className="text-left py-1">Corte</th><th className="text-right">Intereses</th><th className="text-right">Otros cargos</th><th className="text-right">Total</th><th className="text-left pl-3">Lo cubre</th></tr></thead>
                          <tbody>
                            {cs.map((c) => (
                              <tr key={c.corte} className="border-t border-line">
                                <td className="py-1.5 font-semibold whitespace-nowrap">{fecha(c.corte)}</td>
                                <td className="num text-right whitespace-nowrap">{pesos(c.intereses)}</td>
                                <td className="num text-right whitespace-nowrap">{pesos(c.otrosCargos)}</td>
                                <td className="num text-right whitespace-nowrap">{pesos(c.intereses + c.otrosCargos)}</td>
                                <td className="pl-3 text-xs">{c.cubre === "Por definir" ? <Pildora tono="ambar">Por definir</Pildora> : <Pildora tono="verde">{c.cubre}</Pildora>}</td>
                              </tr>
                            ))}
                            <tr className="border-t border-line font-semibold">
                              <td className="py-1.5">Total</td>
                              <td className="num text-right whitespace-nowrap">{pesos(cs.reduce((a, c) => a + c.intereses, 0))}</td>
                              <td className="num text-right whitespace-nowrap">{pesos(cs.reduce((a, c) => a + c.otrosCargos, 0))}</td>
                              <td className="num text-right whitespace-nowrap">{pesos(cs.reduce((a, c) => a + c.intereses + c.otrosCargos, 0))}</td>
                              <td />
                            </tr>
                          </tbody>
                        </table>
                        {cs.some((c) => c.nota && c.cubre !== "Por definir") && <div className="text-xs text-muted mt-1.5">{cs.find((c) => c.nota && c.cubre !== "Por definir")!.nota}</div>}
                      </div>
                    ) : <div className="text-xs text-muted">Sin intereses ni cargos leídos de este extracto todavía.</div>}
                  </div>
                </div>
              </div>
            );
          })}
        </Seccion>
      )}
    </>
  );
}
