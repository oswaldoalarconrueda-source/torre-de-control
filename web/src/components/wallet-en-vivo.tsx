"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { CUENTAS, infoCuenta } from "@/lib/paises";
import { diaCorto, entero, haceCuanto } from "@/lib/formato";
import { hoyBogota, rangosRapidos, sumarDias } from "@/lib/filtros";
import { GastoPorDia } from "./charts";
import { SelectorFechas } from "./selector-fechas";
import { CashColombia } from "./cash-colombia";

// Saldo en vivo de la wallet Effi de cada país. Effi no da el saldo por API: wallet_en_vivo lo calcula sumando
// todos los movimientos, anulados incluidos, porque cada anulado tiene su reversión (historia completa en Supabase,
// al día cada minuto). Se consulta cada 15 s; cuando
// el saldo cambia, la tarjeta destella y muestra cuánto entró o salió.
// Abajo, los últimos movimientos de todas las wallets cruzados por fecha (cada uno con su bandera); al tocar una
// tarjeta se ven solo los de esa wallet, y al tocarla otra vez se vuelve a todas.
// Los países que también venden por Dropi (Joalix GT y CO, A un clic GT) muestran una segunda tarjeta con la billetera de
// Dropi, que sale del historial de cartera cargado. En la demostración no se muestran (dropi = false), para no alterarla.

type Movimiento = { fecha: string; tipo: string | null; t: number | null; valor: number; guia: string | null; anulado: boolean; origen?: string };
type Wallet = {
  cuenta: string; divisa: string | null; saldo: number; movimientos_total: number; desde: string | null; ultimo: string | null;
  hoy: { entradas: number; salidas: number; neto: number; movimientos: number; recaudos: number; recaudo: number };
  serie: number[]; recientes: Movimiento[];
  origen?: "drop" | "dropi" | "smart" | "todas";                        // todas: suma de las billeteras del país (pedido del dueño, 24-nov-2026)
  real?: boolean;                                                       // smart: true si el saldo sale de la billetera real cargada                                          // drop: A un clic HN/SV · dropi: cartera de Dropi del país (por archivo)
  retiros?: { fecha: string; concepto: string | null; monto: number }[]; // pendientes de saber cuántos pesos entraron y a qué cuenta
};
type Respuesta = { ahora: string; cuentas: Wallet[] };
// wallet_ingresos_diarios: ingresos por día de cada billetera y la tasa de hoy (pesos por unidad de la moneda de cada país).
type DiaWallet = { cuenta: string; origen: string; fecha: string; entro: number; neto: number; cop: number | null };
type Ingresos = { tasa_fecha: string | null; usd_cop: number | null; cop_por_unidad: Record<string, number | null> | null; dias: DiaWallet[] };

const ORDEN = Object.keys(CUENTAS);
const CADA_MS = 15_000;
const RENGLONES = 6;          // últimos movimientos que se ven (pedido del dueño, 4-dic-2026)
const INICIO_INGRESOS = "2026-07-01";

// Montos de wallet con 2 decimales, como los muestra Effi.
const plata = (v: number, cuenta: string, divisa?: string | null) =>
  new Intl.NumberFormat("es-CO", {
    style: "currency", currency: divisa || infoCuenta(cuenta).divisa || "USD", currencyDisplay: "narrowSymbol",
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(v);
// Equivalente de hoy (pedido del dueño, 4-dic-2026): Colombia en dólares y los demás países en pesos.
function equivalente(v: number, cuenta: string, t: Ingresos | null) {
  const enPesos = infoCuenta(cuenta).divisa === "COP";
  const tasa = enPesos ? t?.usd_cop : t?.cop_por_unidad?.[cuenta];
  if (!tasa) return null;
  const numero = (x: number, dec: number) => x.toLocaleString("es-CO", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  return {
    texto: enPesos ? `≈ US$ ${numero(v / tasa, 2)}` : `≈ $ ${numero(v * tasa, 0)} COP`,
    detalle: `Con la tasa del ${diaCorto(t?.tasa_fecha)}: 1 ${enPesos ? "USD" : infoCuenta(cuenta).divisa} = $ ${numero(tasa, 2)} COP`,
  };
}
const conSigno = (v: number, cuenta: string, divisa?: string | null) => `${v >= 0 ? "+" : "−"}${plata(Math.abs(v), cuenta, divisa)}`;
// Destello de la tarjeta «Todas»: suma lo que cambió en sus billeteras en los últimos segundos.
const cambioSuma = (cs: ({ delta: number; en: number } | undefined)[]) => {
  const recientes = cs.filter((c): c is { delta: number; en: number } => !!c && Date.now() - c.en < 6000);
  return recientes.length ? { delta: recientes.reduce((a, c) => a + c.delta, 0), en: Math.max(...recientes.map((c) => c.en)) } : undefined;
};
// Un país puede tener dos wallets (Effi y Dropi): la clave las distingue.
const clave = (w: { cuenta: string; origen?: string }) => `${w.cuenta}:${w.origen ?? "effi"}`;
// Nombre corto de cada billetera para el selector y las etiquetas (pedido del dueño, 24-nov-2026: «Todo · Effi · Others»): en Joalix la de Dropi es «Others»; en A un clic, su nombre real.
const etiqueta = (cuenta: string, origen?: string) =>
  origen === "todas" ? "Todo" : origen === "dropi" ? (infoCuenta(cuenta).sociedad === "A un clic" ? "Dropi" : "Others")
    : origen === "smart" ? "Smart" : origen === "drop" ? "Drop" : "Effi";
// Suma de las billeteras de un país (misma moneda): saldo, lo de hoy, la serie de 24 horas y los movimientos cruzados por fecha.
function sumar(ws: Wallet[]): Wallet {
  const base = ws[0];
  const largo = Math.max(...ws.map((w) => w.serie.length));
  const serie = ws.every((w) => w.serie.length === largo)
    ? Array.from({ length: largo }, (_, i) => ws.reduce((a, w) => a + w.serie[i], 0)) : base.serie;
  const hoy = { entradas: 0, salidas: 0, neto: 0, movimientos: 0, recaudos: 0, recaudo: 0 };
  for (const w of ws) for (const k of Object.keys(hoy) as (keyof typeof hoy)[]) hoy[k] += Number(w.hoy[k] ?? 0);
  return {
    cuenta: base.cuenta, divisa: base.divisa, origen: "todas", hoy, serie,
    saldo: ws.reduce((a, w) => a + w.saldo, 0),
    movimientos_total: ws.reduce((a, w) => a + w.movimientos_total, 0),
    desde: ws.map((w) => w.desde).filter(Boolean).sort()[0] ?? null,
    ultimo: ws.map((w) => w.ultimo).filter(Boolean).sort().at(-1) ?? null,
    recientes: ws.flatMap((w) => w.recientes.map((m) => ({ ...m, origen: w.origen ?? "effi" }))).sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 40),
    retiros: ws.flatMap((w) => w.retiros ?? []),
  };
}

// dropi = false es la demostración, congelada el 17-nov-2026: sin billeteras de Others, sin equivalentes ni ingresos por día.
export function WalletEnVivo({ dropi = true, dueno = false }: { dropi?: boolean; dueno?: boolean }) {
  const [datos, setDatos] = useState<Respuesta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null); // null = todas las wallets
  // Países con más de una billetera: qué se ve en su tarjeta (todas sumadas, o una sola). Por defecto, todas.
  const [vista, setVista] = useState<Record<string, string>>({});
  // Cambio de saldo por cuenta desde la consulta anterior (para el destello y el "+Q 329,01").
  const [cambio, setCambio] = useState<Record<string, { delta: number; en: number }>>({});
  const previo = useRef<Record<string, number>>({});
  const [, setTic] = useState(0);
  const hoy = hoyBogota();
  const [rango, setRango] = useState(() => ({ desde: sumarDias(hoyBogota(), -29), hasta: hoyBogota() }));
  const [ingresos, setIngresos] = useState<Ingresos | null>(null);
  const [cargandoRango, setCargandoRango] = useState(false);

  // Ingresos por día y tasa de hoy: el periodo se pide al cambiar el calendario; después, cada minuto, solo el día de hoy.
  useEffect(() => {
    if (!dropi) return;
    const supabase = createClient();
    let vivo = true;
    const pedir = async (d: string, h: string) => {
      const { data } = await supabase.rpc("wallet_ingresos_diarios", { p_desde: d, p_hasta: h });
      return vivo ? (data as Ingresos | null) : null;
    };
    pedir(rango.desde, rango.hasta).then((r) => { if (vivo) setCargandoRango(false); if (r) setIngresos(r); });
    const t = setInterval(async () => {
      const dia = hoyBogota();
      const r = await pedir(dia, dia);
      if (r) setIngresos((x) => (x ? { ...r, dias: rango.hasta >= dia ? [...x.dias.filter((d) => d.fecha !== dia), ...r.dias] : x.dias } : x));
    }, 60_000);
    return () => { vivo = false; clearInterval(t); };
  }, [dropi, rango]);

  useEffect(() => {
    const supabase = createClient();
    let vivo = true;
    const cargar = async () => {
      const { data, error: e } = await supabase.rpc("wallet_en_vivo", { p_cuentas: null });
      if (!vivo) return;
      if (e) return setError("Sin señal de la base de datos; se reintenta solo.");
      setError(null);
      const r0 = data as Respuesta;
      const r = { ...r0, cuentas: dropi ? r0.cuentas : r0.cuentas.filter((w) => w.origen !== "dropi") };
      const nuevos: Record<string, { delta: number; en: number }> = {};
      for (const w of r.cuentas) {
        const k = clave(w);
        const antes = previo.current[k];
        if (antes != null && Math.abs(w.saldo - antes) >= 0.005) nuevos[k] = { delta: w.saldo - antes, en: Date.now() };
        previo.current[k] = w.saldo;
      }
      if (Object.keys(nuevos).length) setCambio((c) => ({ ...c, ...nuevos }));
      setDatos(r);
    };
    cargar();
    const t = setInterval(cargar, CADA_MS);
    const reloj = setInterval(() => setTic((x) => x + 1), 1000);
    return () => { vivo = false; clearInterval(t); clearInterval(reloj); };
  }, [dropi]);

  // Orden de países; dentro de cada país, primero Effi y luego Dropi.
  const cuentas = (datos?.cuentas ?? []).slice()
    .sort((a, b) => ORDEN.indexOf(a.cuenta) - ORDEN.indexOf(b.cuenta) || Number(!!a.origen) - Number(!!b.origen) || Number(a.origen === "smart") - Number(b.origen === "smart"));
  const conDropi = new Set(cuentas.filter((w) => w.origen === "dropi").map((w) => w.cuenta));
  // Una tarjeta por país. Si el país tiene varias billeteras en la misma moneda, la tarjeta trae el selector
  // Todo / Effi / Others (o Dropi y Smart en A un clic) y muestra la suma o la billetera elegida.
  const grupos = cuentas.reduce<Wallet[][]>((g, w) => {
    const ultimo = g.at(-1);
    if (ultimo && ultimo[0].cuenta === w.cuenta) ultimo.push(w); else g.push([w]);
    return g;
  }, []);
  const tarjetas = grupos.map((ws) => {
    const sumable = ws.length > 1 && ws.every((w) => (w.divisa ?? "") === (ws[0].divisa ?? ""));
    const opciones = sumable ? ["todas", ...ws.map((w) => w.origen ?? "effi")] : [];
    const v = vista[ws[0].cuenta] ?? "todas";
    const w = !sumable ? ws[0] : v === "todas" ? sumar(ws) : ws.find((x) => (x.origen ?? "effi") === v) ?? sumar(ws);
    return { w, ws, opciones, v: sumable ? (w.origen ?? "effi") : null, resto: sumable ? [] : ws.slice(1) };
  });
  const visibles = tarjetas.flatMap((t) => [t.w, ...t.resto]);
  const elegida = sel ? visibles.find((w) => clave(w) === sel) ?? null : null;
  // En A un clic cada billetera con su nombre (Dropi, Smart); en Joalix la de Dropi es «Others».
  const nombre = (w: { cuenta: string; origen?: string }) => `${infoCuenta(w.cuenta).nombre}${w.origen && w.origen !== "effi" ? ` · ${etiqueta(w.cuenta, w.origen)}` : ""}`;
  // Todas: los recientes de cada wallet, cruzados por fecha.
  const todos = cuentas.flatMap((w) => w.recientes.map((m) => ({ ...m, cuenta: w.cuenta, origen: w.origen, divisa: w.divisa })))
    .sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 40);
  const lista = (elegida ? elegida.recientes.map((m) => ({ ...m, cuenta: elegida.cuenta, origen: m.origen ?? elegida.origen, divisa: elegida.divisa })) : todos)
    .slice(0, dropi ? RENGLONES : 40);

  if (!datos) return <div className="card p-10 text-center text-sm text-muted">{error ?? "Calculando saldos…"}</div>;

  return (
    <div className="space-y-4">
      {error && <p className="text-xs text-amber" role="status">{error}</p>}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {tarjetas.flatMap((t) => [
          <Tarjeta key={t.w.cuenta + (t.opciones.length ? ":grupo" : `:${t.w.origen ?? "effi"}`)} w={t.w}
            cambio={t.w.origen === "todas" ? cambioSuma(t.ws.map((x) => cambio[clave(x)])) : cambio[clave(t.w)]}
            activa={!!elegida && clave(elegida) === clave(t.w)}
            marcarEffi={!t.opciones.length && !t.w.origen && conDropi.has(t.w.cuenta)}
            opciones={t.opciones} vista={t.v} equivale={equivalente(t.w.saldo, t.w.cuenta, ingresos)}
            onVista={(o) => {
              setVista((x) => ({ ...x, [t.w.cuenta]: o }));
              // Los movimientos de abajo siguen al selector (pedido del dueño, 25-nov-2026): Effi u Others muestran solo los de
              // esa billetera del país; Todo vuelve a los de todas las wallets.
              setSel(o === "todas" ? null : `${t.w.cuenta}:${o}`);
            }}
            onClick={() => setSel((s) => (s === clave(t.w) ? null : clave(t.w)))} />,
          ...t.resto.map((w) => (
            <Tarjeta key={clave(w)} w={w} cambio={cambio[clave(w)]} activa={!!elegida && clave(elegida) === clave(w)}
              equivale={equivalente(w.saldo, w.cuenta, ingresos)}
              marcarEffi={false} onClick={() => setSel((s) => (s === clave(w) ? null : clave(w)))} />
          )),
        ])}
        {/* Joalix: la plata que los clientes pagan por fuera de la plataforma (no en la demostración). */}
        {dropi && cuentas.some((w) => w.cuenta === "TIENDA_CO") && <CashColombia dueno={dueno} equivale={(v) => equivalente(v, "TIENDA_CO", ingresos)} />}
      </div>

      {ingresos && (
        <IngresosPorDia datos={ingresos} rango={rango} hoy={hoy} cargando={cargandoRango}
          titulo={elegida ? `${infoCuenta(elegida.cuenta).bandera} ${nombre(elegida)}` : "todas las wallets"}
          filtro={elegida ? { cuenta: elegida.cuenta, origen: elegida.origen === "todas" ? null : elegida.origen ?? "effi" } : null}
          onRango={(desde, hasta) => { setCargandoRango(true); setRango({ desde, hasta }); }} />
      )}

      {lista.length > 0 && (
        <div className="card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <span className="font-display font-semibold">
              Últimos movimientos · {elegida ? `${infoCuenta(elegida.cuenta).bandera} ${nombre(elegida)}` : "todas las wallets"}
            </span>
            <span className="text-[11px] font-mono text-muted">
              {elegida ? <>{entero(elegida.movimientos_total)} movimientos · toca la tarjeta otra vez para ver todas</> : "toca una tarjeta para ver solo esa wallet"}
            </span>
          </div>
          <ul className="divide-y divide-line">
            {lista.map((m, i) => {
              const hora = new Intl.DateTimeFormat("es-CO", { timeZone: infoCuenta(m.cuenta).zona, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(m.fecha));
              return (
                <li key={`${clave(m)}-${m.fecha}-${i}`} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-2 text-sm sm:flex-nowrap">
                  <span className="shrink-0 whitespace-nowrap text-[11px] font-mono text-muted sm:w-36">{hora}</span>
                  {!elegida && <span className="shrink-0 truncate text-xs sm:w-36" title={nombre(m)}>{infoCuenta(m.cuenta).bandera} {nombre(m)}</span>}
                  {elegida?.origen === "todas" && <span className="shrink-0 rounded-full border border-line px-1.5 text-[10px] font-mono text-muted">{etiqueta(m.cuenta, m.origen)}</span>}
                  <span className="min-w-0 flex-1 truncate max-sm:order-last max-sm:basis-full">
                    {m.tipo ?? "—"}
                    {m.anulado && <span className="ml-2 rounded-full border border-line px-1.5 text-[10px] text-muted">anulado</span>}
                  </span>
                  {m.guia && <span className="hidden sm:inline font-mono text-[11px] text-muted">{m.guia}</span>}
                  <span className={`num shrink-0 font-semibold max-sm:ml-auto ${m.valor >= 0 ? "text-green" : "text-red"}`}>{conSigno(m.valor, m.cuenta, m.divisa)}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <p className="text-[11px] text-muted">
        El saldo es la suma de todos los movimientos de la wallet desde su primer día, como lo calcula Effi: un movimiento anulado y su reversión se cancelan entre sí. Se actualiza cada minuto con Effi y esta pantalla consulta cada 15 segundos.
        {conDropi.size > 0 && ` Las tarjetas de ${[...conDropi].every((c) => infoCuenta(c).sociedad === "A un clic") ? "Dropi" : "Others"} muestran el saldo del último historial de cartera cargado: se ponen al día cada vez que se carga la cartera.`}
      </p>
    </div>
  );
}

// Ingresos día a día de todas las wallets (en pesos, con la tasa de cada día) o de la elegida arriba (en su moneda).
const COLOR_PAIS: Record<string, string> = { CO: "#f5c542", EC: "#2f7bff", GT: "#36c5f0", CR: "#ff5a6a", HN: "#b48cff", SV: "#2fd28f" }; // los de Publicidad
const COLOR_CUENTA: Record<string, string> = { DISTRI_LAB: "#b48cff" }; // dos empresas del mismo país en Distrilatam

function IngresosPorDia({ datos, rango, hoy, cargando, titulo, filtro, onRango }: {
  datos: Ingresos; rango: { desde: string; hasta: string }; hoy: string; cargando: boolean; titulo: string;
  filtro: { cuenta: string; origen: string | null } | null; onRango: (d: string, h: string) => void;
}) {
  const divisa = filtro ? infoCuenta(filtro.cuenta).divisa || "USD" : "COP";
  const filas = datos.dias
    .filter((d) => !filtro || (d.cuenta === filtro.cuenta && (!filtro.origen || d.origen === filtro.origen)))
    .map((d) => {
      const tasa = filtro ? 1 : Number(d.cop ?? 0);
      return { fecha: d.fecha, cuenta: d.cuenta, monto: Number(d.entro) * tasa, neto: Number(d.neto) * tasa, local: filtro ? null : Number(d.entro) };
    });
  const cuentas = [...new Set(filas.map((f) => f.cuenta))].sort((a, b) => ORDEN.indexOf(a) - ORDEN.indexOf(b));
  const dias: string[] = [];
  for (let d = rango.desde; d <= rango.hasta; d = sumarDias(d, 1)) dias.push(d);
  // Los días sin movimientos también se ven, en cero.
  const conCeros = cuentas.length ? [...dias.map((fecha) => ({ fecha, cuenta: cuentas[0], monto: 0, local: filtro ? null : 0 })), ...filas] : [];
  const entro = filas.reduce((a, f) => a + f.monto, 0), neto = filas.reduce((a, f) => a + f.neto, 0);
  const porDia = new Map<string, number>();
  for (const f of filas) porDia.set(f.fecha, (porDia.get(f.fecha) ?? 0) + f.monto);
  const mejor = [...porDia].sort((a, b) => b[1] - a[1])[0];
  // El día de hoy va incompleto: no cuenta para el promedio (salvo que sea el único).
  const cerrados = dias.filter((d) => d < hoy);
  const promedio = cerrados.length ? cerrados.reduce((a, d) => a + (porDia.get(d) ?? 0), 0) / cerrados.length : entro;
  const p = (v: number) => new Intl.NumberFormat("es-CO", { style: "currency", currency: divisa, currencyDisplay: divisa === "USD" ? "symbol" : "narrowSymbol", maximumFractionDigits: divisa === "COP" || divisa === "CRC" || divisa === "DOP" ? 0 : 2 }).format(v);
  const rangos = rangosRapidos(hoy, INICIO_INGRESOS);
  rangos.splice(3, 0, { id: "30d", label: "Últimos 30 días", d: sumarDias(hoy, -29), h: hoy });
  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <span className="font-display font-semibold">Ingresos día a día · {titulo}</span>
        <SelectorFechas desde={rango.desde} hasta={rango.hasta} rangos={rangos} hoy={hoy} minimo={INICIO_INGRESOS} onAplicar={onRango} />
      </div>
      <div className={cargando ? "opacity-50 transition-opacity" : "transition-opacity"}>
        <div className="mb-3 grid grid-cols-2 gap-3 text-[11px] lg:grid-cols-4">
          <Dato titulo="Entró" valor={p(entro)} color="var(--green)" />
          <Dato titulo="Neto, sin retiros" valor={p(neto)} color={neto >= 0 ? "var(--text)" : "var(--red)"} />
          <Dato titulo="Promedio por día" valor={p(promedio)} color="var(--text)" />
          <Dato titulo="Mejor día" valor={mejor ? `${diaCorto(mejor[0])} · ${p(mejor[1])}` : "—"} color="var(--text)" />
        </div>
        {filas.length ? (
          <GastoPorDia filas={conCeros} divisa={divisa}
            paises={cuentas.map((c) => ({ cuenta: c, nombre: infoCuenta(c).nombre, color: COLOR_CUENTA[c] ?? COLOR_PAIS[infoCuenta(c).pais] ?? "#8a94a8", divisa: infoCuenta(c).divisa }))} />
        ) : <p className="py-10 text-center text-sm text-muted">Sin ingresos en este periodo.</p>}
        <p className="mt-2 text-[11px] text-muted">
          {filtro ? "En la moneda del país." : "En pesos, con la tasa de cada día; toca una tarjeta para ver solo esa wallet en su moneda."} Entró: lo que sumó la wallet, sin transferencias, retiros rechazados ni reversiones. Neto: lo que quedó después de producto, fletes y devoluciones.
        </p>
      </div>
    </div>
  );
}

function Tarjeta({ w, cambio, activa, marcarEffi, onClick, opciones = [], vista = null, onVista, equivale }: {
  w: Wallet; cambio?: { delta: number; en: number }; activa: boolean; marcarEffi: boolean; onClick: () => void;
  opciones?: string[]; vista?: string | null; onVista?: (o: string) => void; equivale?: { texto: string; detalle: string } | null;
}) {
  const pais = infoCuenta(w.cuenta);
  const reciente = cambio && Date.now() - cambio.en < 6000;
  const color = cambio && cambio.delta >= 0 ? "var(--green)" : "var(--red)";
  if (!w.movimientos_total) {
    return (
      <div className="card p-5 opacity-60">
        <div className="flex items-center gap-2 text-sm font-semibold">{pais.bandera} {pais.nombre}</div>
        <div className="text-sm text-muted mt-4">Sin wallet conectada todavía</div>
      </div>
    );
  }
  return (
    <div
      role="button" tabIndex={0} onClick={onClick}
      onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onClick(); } }}
      className={`card p-5 text-left cursor-pointer transition-all ${activa ? "ring-1 ring-blue/50" : "hover:ring-1 hover:ring-line"}`}
      style={reciente ? { boxShadow: `0 0 0 1px ${color}, 0 0 32px -6px ${color}` } : undefined}
    >
      <div className="flex flex-wrap items-center justify-between gap-y-2">
        <span className="flex items-center gap-2 text-sm font-semibold">{pais.bandera} {pais.nombre}</span>
        <span className="flex items-center gap-1">
          {opciones.length > 0 && (
            <span className="flex rounded-full border border-line p-0.5" role="group" aria-label="Qué billetera ver">
              {opciones.map((o) => (
                <button key={o} type="button" aria-pressed={vista === o}
                  onClick={(e) => { e.stopPropagation(); onVista?.(o); }}
                  className={`rounded-full px-2 py-0.5 text-[10px] font-mono transition-colors ${vista === o ? "bg-blue/15 text-blue" : "text-muted hover:text-text"}`}>
                  {etiqueta(w.cuenta, o)}
                </button>
              ))}
            </span>
          )}
          {w.origen === "smart" && opciones.length > 0 && !w.real && <span className="text-[10px] font-mono text-muted" title="Billetera de Smart Commerce calculada con los pedidos cargados (provisional hasta cargar el reporte de transacciones)">calculada</span>}
          {opciones.length === 0 && w.origen === "drop" && <span className="rounded-full border border-line px-2 py-0.5 text-[10px] font-mono text-muted" title="Billetera de Drop, cargada por archivo">Drop</span>}
          {opciones.length === 0 && w.origen === "dropi" && <span className="rounded-full border border-blue/40 px-2 py-0.5 text-[10px] font-mono text-blue" title="Billetera de Others: saldo del último historial de cartera cargado">{infoCuenta(w.cuenta).sociedad === "A un clic" ? "Dropi" : "Others"}</span>}
          {opciones.length === 0 && w.origen === "smart" && <span className="rounded-full border border-green/40 px-2 py-0.5 text-[10px] font-mono text-green" title={w.real ? "Billetera real de Smart Commerce: liquidaciones del reporte de transacciones cargado" : "Billetera de Smart Commerce calculada con los pedidos cargados (provisional hasta cargar el reporte de transacciones)"}>{w.real ? "Smart" : "Smart · calculada"}</span>}
          {marcarEffi && <span className="rounded-full border border-line px-2 py-0.5 text-[10px] font-mono text-muted" title="Wallet de Effi, al día cada minuto">Effi</span>}
          <span className="rounded-full border border-line px-2 py-0.5 text-[10px] font-mono text-muted">{w.divisa ?? pais.divisa}</span>
        </span>
      </div>
      <div className="mt-3 text-[11px] uppercase tracking-widest font-mono text-muted">Saldo ahora</div>
      <div className="num text-3xl font-semibold tracking-tight mt-0.5">{plata(w.saldo, w.cuenta, w.divisa)}</div>
      <div className="h-5 mt-0.5 flex items-center justify-between gap-2 text-xs num whitespace-nowrap">
        <span className="font-semibold truncate" style={{ color }}>{reciente && cambio ? `${conSigno(cambio.delta, w.cuenta, w.divisa)} recién` : ""}</span>
        {equivale && <span className="shrink-0 text-muted" title={equivale.detalle}>{equivale.texto}</span>}
      </div>
      <Linea valores={w.serie} />
      <div className="mt-3 grid grid-cols-3 gap-2 text-[11px]">
        <Dato titulo="Entró hoy" valor={plata(w.hoy.entradas, w.cuenta, w.divisa)} color="var(--green)" />
        <Dato titulo="Salió hoy" valor={plata(Math.abs(w.hoy.salidas), w.cuenta, w.divisa)} color="var(--red)" />
        <Dato titulo="Neto hoy" valor={conSigno(w.hoy.neto, w.cuenta, w.divisa)} color={w.hoy.neto >= 0 ? "var(--green)" : "var(--red)"} />
      </div>
      <div className="mt-3 flex items-center justify-between text-[11px] text-muted font-mono">
        <span>{entero(w.hoy.recaudos)} {w.hoy.recaudos === 1 ? "entrega pagada" : "entregas pagadas"} hoy</span>
        <span>{w.ultimo ? `último ${haceCuanto(w.ultimo)}` : ""}</span>
      </div>
      {!!w.retiros?.length && (
        <div className="mt-3 border-t border-line pt-2 text-[11px]">
          <div className="uppercase tracking-wider font-mono text-amber">Retiros pendientes de pesos y cuenta</div>
          {w.retiros.slice(0, 6).map((r) => (
            <div key={`${r.fecha}${r.concepto}`} className="mt-1 flex justify-between gap-2 text-muted">
              <span className="truncate">{r.fecha.slice(0, 10)} · {r.concepto ?? "—"}</span>
              <span className="num shrink-0 text-text">{plata(r.monto, w.cuenta, w.divisa)}</span>
            </div>
          ))}
          {w.retiros.length > 6 && <div className="mt-1 text-muted">… y {w.retiros.length - 6} más</div>}
        </div>
      )}
    </div>
  );
}

function Dato({ titulo, valor, color }: { titulo: string; valor: string; color: string }) {
  return (
    <div className="min-w-0">
      <div className="uppercase tracking-wider font-mono text-muted truncate">{titulo}</div>
      <div className="num font-semibold truncate" style={{ color }} title={valor}>{valor}</div>
    </div>
  );
}

// Saldo de las últimas 24 horas, hora por hora (el último punto es ahora).
function Linea({ valores }: { valores: number[] }) {
  if (valores.length < 2) return null;
  const w = 240, h = 44, min = Math.min(...valores), max = Math.max(...valores), r = max - min || 1;
  const pts = valores.map((v, i) => `${((i / (valores.length - 1)) * w).toFixed(1)},${(h - 4 - ((v - min) / r) * (h - 8)).toFixed(1)}`).join(" ");
  const sube = valores[valores.length - 1] >= valores[0];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-11 block" preserveAspectRatio="none" aria-label="Saldo en las últimas 24 horas">
      <polyline points={pts} fill="none" stroke={sube ? "var(--green)" : "var(--red)"} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
