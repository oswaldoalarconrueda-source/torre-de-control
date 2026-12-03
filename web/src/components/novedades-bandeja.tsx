"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Copy, PhoneCall, Send, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { dinero, entero, minutosDesde, nombrePropio, transCorta } from "@/lib/formato";
import { sumarDias } from "@/lib/filtros";
import { BarraHorizontal } from "./barra-horizontal";
import { infoCuenta } from "@/lib/paises";

// 📞 Bandeja de novedades: una línea por novedad, para solucionar cientos sin salir de la Torre. En cada línea la
// asesora marca Contacto 1, 2 y 3 (el mismo CRM de Disponible en oficina), escoge la solución de la transportadora y
// la envía a Effi con Enter o con el botón. Las nuevas llegan solas: Effi se sincroniza cada minuto.
// "📌 Hacer seguimiento" es interno (no va a Effi ni a la transportadora): se pone el día en que el cliente pidió que lo
// llamen y, desde ese día, la novedad sube arriba resaltada hasta que se quite o la novedad se cierre en Effi.
// Lo que se escribe en la línea se guarda como borrador (novedad_borrador) para que no se pierda al recargar.

type Resultado = "contesto" | "no_contesto" | "telefono_malo";
export type FilaNovedad = {
  cuenta: string; empresa: number; id: number; guia: string | null; transportadora: string | null; transportadora_id: number;
  novedad: string | null; aclaracion: string | null; llego: string; est_novedad: number; estado_novedad: string | null;
  cliente: string | null; telefono: string | null; direccion: string | null; ciudad: string | null; provincia: string | null;
  contenido: string | null; // lo que se vendió (contenido de la guía)
  borrador: Borrador | null; // lo escrito en la línea y aún no enviado (se guarda mientras se escribe)
  seguimiento: { fecha: string; nota: string | null; u: string | null; en: string } | null; // interno, no va a Effi
  recaudo: number | null; estado_guia: string | null;
  devolucion: string | null; // la guía ya va de regreso (p. ej. "Devolución en Tránsito"): igual pide solución de la empresa
  llamadas: Record<string, { r: Resultado; u: string | null; en: string }>;
  envio: { id: number; estado: "enviando" | "enviada" | "error"; mensaje: string | null; solucion: string | null; usuario: string | null; en: string } | null;
  // La transportadora rechazó la solución enviada: Effi la devolvió a «Pendiente de solución» y vuelve a «Por solucionar»
  // para mandar otra (pedido de una asesora, 24-nov-2026).
  rechazada?: boolean;
  // Por qué la rechazó, con el texto exacto de Effi (comentario_rechazar; pedido de Joalix, 2-dic-2026).
  rechazo?: { motivo: string | null; solucion: string | null; en: string | null } | null;
};
export type Solucion = { cuenta: string; transportadora_efficommerce: number; id_solucion: number; nombre_solucion: string; pide_entrega: boolean; veces: number };
type Medidor = { llegaron: number; llamadas: number; contactados: number; solucionadas: number; cambiaron: number; entregadas: number; pendientes: number; respuesta_min: number | null };
export type Medidores = { cuentas: (Medidor & { cuenta: string })[]; asesoras: (Medidor & { email: string; nombre: string })[] };
type Borrador = { sol?: string; fecha?: string; tel?: string; dir?: string; ges?: string };

const RESULTADOS: Record<Resultado, { label: string; corto: string; color: string }> = {
  contesto: { label: "Contactado", corto: "C", color: "var(--green)" },
  no_contesto: { label: "No contesta", corto: "NC", color: "var(--red)" },
  telefono_malo: { label: "No aplica", corto: "NA", color: "#b48cff" },
};
const hoyLocal = (cuenta: string) => new Intl.DateTimeFormat("en-CA", { timeZone: infoCuenta(cuenta).zona }).format(new Date());
const minutos = (m: number | null) => (m == null ? "—" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`);
const ESTADOS = [{ id: "pendientes", label: "Por solucionar" }, { id: "seguimiento", label: "Seguimiento hoy" }, { id: "enviadas", label: "Enviadas hoy" }, { id: "todas", label: "Todas" }];
const SEGUIR = "seguir"; // valor de "Hacer seguimiento" en la lista de soluciones
const fechaHora = (iso: string) => new Date(iso).toLocaleString("es-CO", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export function NovedadesBandeja({ cuenta, desde, hasta, filas: inicial, soluciones, medidores: medInicial, verEquipo, email, demo = false }: {
  cuenta: string; desde: string; hasta: string; filas: FilaNovedad[]; soluciones: Solucion[]; medidores: Medidores | null;
  verEquipo: boolean; email: string;
  demo?: boolean; // 🎬 modo demostración: las novedades del rango (bandeja_demo), abre en «Todas» y no se recarga sola
}) {
  const [filas, setFilas] = useState(inicial);
  const [med, setMed] = useState(medInicial);
  const [borr, setBorr] = useState<Record<number, Borrador>>({});
  const [aviso, setAviso] = useState<Record<number, string>>({});
  const [ocupada, setOcupada] = useState<Record<number, boolean>>({});
  const [filtro, setFiltro] = useState({ estado: demo ? "todas" : "pendientes", transp: "", novedad: "", buscar: "", mias: false, quien: "" });
  const [ahora, setAhora] = useState(() => Date.now());
  const [copiada, setCopiada] = useState<string | null>(null);
  const supabase = useMemo(() => createClient(), []);
  const vivo = useRef(true);

  // Bandeja y medidores se refrescan solos: las novedades nuevas aparecen arriba sin recargar la página.
  const recargar = useCallback(async () => {
    const [b, m] = await Promise.all([
      demo
        ? supabase.rpc("novedades_bandeja_demo", { p_cuentas: [cuenta], p_desde: desde, p_hasta: hasta })
        : supabase.rpc("novedades_bandeja", { p_cuentas: [cuenta] }),
      supabase.rpc("novedades_medidores", { p_cuentas: [cuenta], p_desde: desde, p_hasta: hasta }),
    ]);
    if (!vivo.current) return;
    if (b.data) setFilas(b.data as FilaNovedad[]);
    if (m.data) setMed(m.data as Medidores);
  }, [supabase, cuenta, desde, hasta, demo]);
  useEffect(() => {
    vivo.current = true;
    const t = setInterval(recargar, 30_000), r = setInterval(() => setAhora(Date.now()), 30_000);
    return () => { vivo.current = false; clearInterval(t); clearInterval(r); };
  }, [recargar]);
  // Mientras haya envíos en camino a Effi, se revisa cada 2 segundos cómo terminaron.
  const enCamino = filas.some((f) => f.envio?.estado === "enviando");
  useEffect(() => {
    if (!enCamino) return;
    const t = setInterval(recargar, 2000);
    return () => clearInterval(t);
  }, [enCamino, recargar]);

  const catalogo = useMemo(() => {
    const m = new Map<number, Solucion[]>();
    for (const s of soluciones) m.set(s.transportadora_efficommerce, [...(m.get(s.transportadora_efficommerce) ?? []), s]);
    for (const xs of m.values()) xs.sort((a, b) => b.veces - a.veces);
    return m;
  }, [soluciones]);

  const hoy = hoyLocal(cuenta);
  const enviadaHoy = (f: FilaNovedad) => !f.rechazada && f.envio && f.envio.estado !== "error" && hoyLocal(cuenta) === new Intl.DateTimeFormat("en-CA", { timeZone: infoCuenta(cuenta).zona }).format(new Date(f.envio.en));
  const transportadoras = [...new Set(filas.map((f) => f.transportadora ?? "—"))].sort();
  const tipos = [...new Set(filas.map((f) => f.novedad ?? "—"))].sort();
  const q = filtro.buscar.trim().toLowerCase();
  // «Gestiones de» (pedido del dueño, 24-nov-2026, para la encargada): las novedades que esa persona llamó, solucionó o dejó
  // en seguimiento en los días del calendario. Solo para quien ve el equipo.
  const diaDe = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: infoCuenta(cuenta).zona }).format(new Date(iso));
  const enRango = (iso: string) => { const d = diaDe(iso); return d >= desde && d <= hasta; };
  const gestiono = (f: FilaNovedad, quien: string) =>
    Object.values(f.llamadas).some((l) => l.u === quien && enRango(l.en)) || (f.envio?.usuario === quien && enRango(f.envio.en))
    || (f.seguimiento?.u === quien && enRango(f.seguimiento.en));
  const equipo = verEquipo ? [...(med?.asesoras ?? [])].sort((a, z) => a.nombre.localeCompare(z.nombre)) : [];
  // Seguimiento que ya toca (su día es hoy o ya pasó) y la novedad sigue abierta en Effi.
  const toca = (f: FilaNovedad) => (f.seguimiento && f.est_novedad === 1 && f.seguimiento.fecha <= hoy ? f.seguimiento.fecha : null);
  const porSeguir = filas.filter(toca).length;
  // Cantidad de cada pestaña (pedido del dueño, 11-nov-2026), igual en todos los países.
  const esPendiente = (f: FilaNovedad) => (f.est_novedad === 1 && (!f.envio || f.envio.estado === "error" || !!f.rechazada)) || f.envio?.estado === "enviando";
  const cuantas: Record<string, number> = {
    pendientes: filas.filter(esPendiente).length, seguimiento: porSeguir, enviadas: filas.filter((f) => enviadaHoy(f)).length, todas: filas.length,
  };
  const vista = filas.filter((f) => {
    const pendiente = f.est_novedad === 1 && (!f.envio || f.envio.estado === "error" || !!f.rechazada);
    if (filtro.estado === "seguimiento" && !toca(f)) return false;
    if (filtro.estado === "pendientes" && !pendiente && f.envio?.estado !== "enviando") return false;
    if (filtro.estado === "enviadas" && !enviadaHoy(f)) return false;
    if (filtro.transp && (f.transportadora ?? "—") !== filtro.transp) return false;
    if (filtro.novedad && (f.novedad ?? "—") !== filtro.novedad) return false;
    if (filtro.mias && !Object.values(f.llamadas).some((l) => l.u === email) && f.envio?.usuario !== email) return false;
    if (filtro.quien && !gestiono(f, filtro.quien)) return false;
    if (q && ![f.guia, f.telefono, f.cliente].some((x) => (x ?? "").toLowerCase().includes(q))) return false;
    return true;
  // Los seguimientos que ya tocan van siempre arriba (el más atrasado primero); el resto sigue en su orden.
  }).map((f, i) => ({ f, i, t: toca(f) }))
    .sort((a, z) => (a.t ? 0 : 1) - (z.t ? 0 : 1) || (a.t && z.t ? a.t.localeCompare(z.t) : 0) || a.i - z.i)
    .map((x) => x.f);

  // Borrador de la línea: lo de esta pantalla o, si no se ha tocado aquí, el guardado en la Torre.
  const borrador = (f: FilaNovedad) => borr[f.id] ?? f.borrador ?? {};
  const pendiente = useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  const guardar = useCallback((f: FilaNovedad, datos: Borrador | null, espera = 600) => {
    clearTimeout(pendiente.current[f.id]);
    pendiente.current[f.id] = setTimeout(async () => {
      delete pendiente.current[f.id];
      const limpio = Object.fromEntries(Object.entries(datos ?? {}).filter(([, v]) => v != null && v !== ""));
      const { error } = await supabase.rpc("novedad_borrador", { p_cuenta: f.cuenta, p_empresa: f.empresa, p_novedad: f.id, p_datos: limpio });
      if (error && vivo.current) setAviso((a) => ({ ...a, [f.id]: `No se guardó el borrador: ${error.message}` }));
    }, espera);
  }, [supabase]);
  const cambiar = (f: FilaNovedad, c: Borrador) => {
    const nuevo = { ...borrador(f), ...c };
    setBorr((b) => ({ ...b, [f.id]: nuevo }));
    guardar(f, nuevo);
  };

  async function marcar(f: FilaNovedad, intento: number, r: string) {
    const antes = f.llamadas;
    setFilas((xs) => xs.map((x) => x.id === f.id ? { ...x, llamadas: r ? { ...x.llamadas, [intento]: { r: r as Resultado, u: email, en: new Date().toISOString() } } : Object.fromEntries(Object.entries(x.llamadas).filter(([k]) => k !== String(intento))) } : x));
    const { error } = await supabase.rpc("novedad_llamar", { p_cuenta: f.cuenta, p_empresa: f.empresa, p_novedad: f.id, p_intento: intento, p_resultado: r });
    if (error) { setFilas((xs) => xs.map((x) => x.id === f.id ? { ...x, llamadas: antes } : x)); setAviso((a) => ({ ...a, [f.id]: error.message })); }
  }

  // Seguimiento interno: se guarda en la Torre (novedad_seguir), nunca se envía a Effi. Sin fecha = quitarlo.
  async function seguir(f: FilaNovedad, fecha: string | null) {
    const b = borrador(f);
    if (fecha === undefined || (fecha !== null && !fecha)) return;
    setOcupada((o) => ({ ...o, [f.id]: true }));
    const nota = fecha ? (b.ges ?? "").trim() || null : null;
    const { error } = await supabase.rpc("novedad_seguir", { p_cuenta: f.cuenta, p_empresa: f.empresa, p_novedad: f.id, p_fecha: fecha, p_nota: nota });
    setOcupada((o) => ({ ...o, [f.id]: false }));
    if (error) { setAviso((a) => ({ ...a, [f.id]: error.message })); return; }
    setAviso((a) => ({ ...a, [f.id]: "" }));
    setFilas((xs) => xs.map((x) => x.id === f.id ? { ...x, seguimiento: fecha ? { fecha, nota, u: email, en: new Date().toISOString() } : null } : x));
    if (fecha) { setBorr((x) => ({ ...x, [f.id]: {} })); guardar(f, null, 0); }
  }

  async function enviar(f: FilaNovedad) {
    if (ocupada[f.id]) return;
    const b = borrador(f);
    if (b.sol === SEGUIR) {
      if (!b.fecha) { setAviso((a) => ({ ...a, [f.id]: "¿Qué día lo llamamos?" })); return; }
      return seguir(f, b.fecha);
    }
    const sols = catalogo.get(f.transportadora_id) ?? [];
    const s = sols.find((x) => String(x.id_solucion) === b.sol);
    const falta = !s ? "Elige la solución" : s.pide_entrega && !b.fecha ? "Pon la fecha de nueva entrega" : !(b.ges ?? "").trim() ? "Escribe qué se habló" : null;
    if (falta) { setAviso((a) => ({ ...a, [f.id]: falta })); return; }
    setOcupada((o) => ({ ...o, [f.id]: true }));
    setAviso((a) => ({ ...a, [f.id]: "" }));
    const { data, error } = await supabase.rpc("novedad_enviar", {
      p_cuenta: f.cuenta, p_empresa: f.empresa, p_novedad: f.id, p_id_solucion: s!.id_solucion, p_gestion: b.ges,
      p_fecha: s!.pide_entrega ? b.fecha : null, p_destinatario: s!.pide_entrega ? (f.cliente ?? "").slice(0, 50) : null,
      p_direccion: s!.pide_entrega ? (b.dir ?? f.direccion ?? "").slice(0, 100) : null,
      p_telefonos: s!.pide_entrega ? (b.tel ?? f.telefono ?? "").slice(0, 40) : null,
    });
    setOcupada((o) => ({ ...o, [f.id]: false }));
    if (error) { setAviso((a) => ({ ...a, [f.id]: error.message })); return; }
    setFilas((xs) => xs.map((x) => x.id === f.id ? { ...x, rechazada: false, envio: { id: Number(data), estado: "enviando", mensaje: null, solucion: s!.nombre_solucion, usuario: email, en: new Date().toISOString() } } : x));
  }

  const m = med?.cuentas.find((c) => c.cuenta === cuenta);
  const asesoras = (med?.asesoras ?? []).filter((a) => verEquipo || a.email === email);
  const copiar = async (g: string) => { try { await navigator.clipboard.writeText(g); setCopiada(g); setTimeout(() => setCopiada(null), 1500); } catch { /* sin portapapeles */ } };
  const sel = "h-7 rounded-md border border-line bg-tinte/[0.03] px-1.5 text-xs text-text";
  const inp = "h-7 rounded-md border border-line bg-tinte/[0.03] px-2 text-xs text-text placeholder:text-muted/60";

  return (
    <div className="space-y-4">
      {/* Medidores del periodo del calendario (hoy por defecto). */}
      <div className="grid gap-2 grid-cols-2 sm:grid-cols-4 xl:grid-cols-8">
        <Medidor titulo="Llegaron" valor={m?.llegaron} />
        <Medidor titulo="Llamadas" valor={m?.llamadas} />
        <Medidor titulo="Contactados" valor={m?.contactados} sub={m?.llamadas ? `${Math.round((m.contactados / m.llamadas) * 100)}% de las llamadas` : undefined} />
        <Medidor titulo="Solucionadas" valor={m?.solucionadas} color="var(--blue-2)" />
        <Medidor titulo="Cambiaron de estado" valor={m?.cambiaron} />
        <Medidor titulo="Entregadas" valor={m?.entregadas} color="var(--green)" sub={m?.solucionadas ? `${Math.round((m.entregadas / m.solucionadas) * 100)}% de las solucionadas` : undefined} />
        <Medidor titulo="Pendientes ahora" valor={m?.pendientes} color="var(--amber)" />
        <Medidor titulo="Respuesta promedio" texto={minutos(m?.respuesta_min ?? null)} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl border border-line bg-tinte/[0.02] p-0.5 text-xs">
          {ESTADOS.map((e) => (
            <button key={e.id} onClick={() => setFiltro((x) => ({ ...x, estado: e.id }))}
              className={`rounded-lg px-3 py-1 font-semibold transition-colors ${filtro.estado === e.id ? "bg-blue/25 text-text" : e.id === "seguimiento" && cuantas.seguimiento > 0 ? "text-naranja hover:text-text" : "text-muted hover:text-text"}`}>{e.label} · {entero(cuantas[e.id] ?? 0)}</button>
          ))}
        </div>
        <select value={filtro.transp} onChange={(e) => setFiltro((x) => ({ ...x, transp: e.target.value }))} className={`${sel} h-8 max-md:h-10 max-md:w-full`}>
          <option value="">Todas las transportadoras</option>
          {transportadoras.map((t) => <option key={t} value={t} className="bg-bg">{t}</option>)}
        </select>
        <select value={filtro.novedad} onChange={(e) => setFiltro((x) => ({ ...x, novedad: e.target.value }))} className={`${sel} h-8 max-w-[16rem] max-md:h-10 max-md:w-full max-md:max-w-none`}>
          <option value="">Todas las novedades</option>
          {tipos.map((t) => <option key={t} value={t} className="bg-bg">{t}</option>)}
        </select>
        {verEquipo && (
          // Al escoger a alguien se ven todas sus gestiones del periodo (también las ya enviadas), no solo las pendientes.
          <select value={filtro.quien} onChange={(e) => setFiltro((x) => ({ ...x, quien: e.target.value, estado: e.target.value ? "todas" : x.estado }))}
            title="Las novedades que esa persona llamó, solucionó o dejó en seguimiento en los días del calendario"
            className={`${sel} h-8 max-w-[14rem] max-md:h-10 max-md:w-full max-md:max-w-none ${filtro.quien ? "border-blue/60 bg-blue/15" : ""}`}>
            <option value="">Gestiones de: todo el equipo</option>
            {equipo.map((a) => <option key={a.email} value={a.email} className="bg-bg">{nombrePropio(a.nombre)}</option>)}
          </select>
        )}
        <label className="flex items-center gap-1.5 text-xs text-muted">
          <input type="checkbox" checked={filtro.mias} onChange={(e) => setFiltro((x) => ({ ...x, mias: e.target.checked }))} /> Solo las mías
        </label>
        <input value={filtro.buscar} onChange={(e) => setFiltro((x) => ({ ...x, buscar: e.target.value }))} placeholder="Buscar guía, teléfono o cliente" className={`${inp} h-8 w-56 max-md:h-10 max-md:w-full`} />
        <span className="ml-auto text-xs text-muted max-md:ml-0">{entero(vista.length)} {vista.length === 1 ? "novedad" : "novedades"} · llegan solas cada minuto</span>
      </div>

      {/* Clientes que pidieron que los llamaran hoy (o antes) y la novedad sigue abierta: siempre a la vista. */}
      {porSeguir > 0 && (
        <button onClick={() => setFiltro((x) => ({ ...x, estado: "seguimiento" }))}
          className="w-full flex flex-wrap items-center gap-3 rounded-2xl border border-naranja/50 bg-naranja/10 px-4 py-3 text-left hover:bg-naranja/15">
          <span className="text-2xl">📌</span>
          <span className="font-display text-lg font-semibold text-naranja">
            {porSeguir === 1 ? "1 novedad para hacer seguimiento hoy" : `${entero(porSeguir)} novedades para hacer seguimiento hoy`}
          </span>
          <span className="text-xs text-muted">Pidieron que los llamaran hoy o antes y la novedad sigue abierta. Van de primeras en la lista.</span>
        </button>
      )}

      <BarraHorizontal>
        <table className="fichas w-full min-w-max text-xs">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-wider text-muted border-b border-line">
              {/* Pedido de las asesoras (11-nov-2026): guía, novedad y cliente (con provincia / ciudad y dirección, como en Effi) seguidos. */}
              {["Llegó", "Trans.", "Contenido", "Recaudo", "Guía", "Novedad", "Cliente", "Teléfono", "C1", "C2", "C3", "Solución", "Entrega", "Qué se habló", "", "Asesora"].map((h, i) => (
                <th key={i} className="px-1.5 py-2 font-semibold whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {vista.map((f) => {
              const b = borrador(f);
              const sols = catalogo.get(f.transportadora_id) ?? [];
              const s = sols.find((x) => String(x.id_solucion) === b.sol);
              // Rechazada: se trabaja como si no se hubiera enviado (se puede mandar otra solución).
              const env = f.rechazada ? null : f.envio;
              const enviada = env && env.estado !== "error";
              const fondo = f.rechazada ? "bg-red/10" : env?.estado === "enviada" ? "bg-green/10" : env?.estado === "enviando" ? "bg-amber/10" : aviso[f.id] || env?.estado === "error" ? "bg-red/10" : "";
              const bloqueada = !!enviada || ocupada[f.id];
              const asesora = env?.usuario ?? Object.values(f.llamadas).sort((a, z) => z.en.localeCompare(a.en))[0]?.u ?? null;
              const seg = toca(f), sigue = b.sol === SEGUIR;
              return (
                <tr key={`${f.empresa}-${f.id}`} className={`border-b border-line/60 align-middle ${seg ? "bg-naranja/[0.08] hover:bg-naranja/[0.12] shadow-[inset_3px_0_0_var(--naranja)]" : `hover:bg-tinte/[0.03] ${fondo}`}`}>
                  <td data-l="Llegó" className="max-md:order-1 px-1.5 py-1.5 whitespace-nowrap text-muted" title={new Date(f.llego).toLocaleString("es-CO")} suppressHydrationWarning>
                    {seg && (
                      <div className="mb-1 inline-block rounded-full bg-naranja px-2 py-0.5 text-[10px] font-bold text-black">
                        📌 {seg === hoy ? "Hoy" : ddmm(seg)}
                      </div>
                    )}
                    <div suppressHydrationWarning>{minutosDesde(f.llego, ahora)}</div>
                  </td>
                  <td data-l="Trans." className="max-md:order-13 px-1.5 py-1.5 whitespace-nowrap" title={f.transportadora ?? ""}>{transCorta(f.transportadora)}</td>
                  <td data-l="Contenido" className="max-md:order-6 max-md:col-span-6 px-1.5 py-1.5 min-w-[6rem] max-w-[8.5rem] font-semibold text-blue-2" title={f.contenido ?? ""}>
                    <div className="md:line-clamp-2">{f.contenido ?? "—"}</div>
                  </td>
                  <td data-l="Recaudo" className="max-md:order-2 px-1.5 py-1.5 whitespace-nowrap num max-md:text-right max-md:font-semibold">{f.recaudo != null ? dinero(f.recaudo, f.cuenta) : "—"}</td>
                  <td data-l="Guía" className="max-md:order-5 px-1.5 py-1.5 whitespace-nowrap">
                    {f.guia && (
                      <button onClick={() => copiar(f.guia!)} title="Copiar guía" className="group inline-flex items-center gap-1 font-mono font-semibold hover:text-blue-2">
                        {f.guia}<Copy size={10} className="opacity-40 group-hover:opacity-100" />
                        {copiada === f.guia && <span className="text-[10px] text-green font-sans">copiada</span>}
                      </button>
                    )}
                    <div className="max-w-[7.5rem] truncate text-[10px] text-muted" title={f.estado_guia ?? ""}>{f.estado_guia}</div>
                  </td>
                  <td data-l="Novedad" className={`max-md:order-5 max-md:col-span-6 px-1.5 py-1.5 ${f.rechazada ? "md:min-w-[15rem] md:max-w-[17rem]" : "max-w-[10rem]"}`}>
                    {f.devolucion && (
                      <div className="mb-1 inline-block rounded-full bg-red/15 px-2 py-0.5 text-[10px] font-bold text-red" title={f.devolucion}>
                        ↩ En devolución
                      </div>
                    )}
                    {f.rechazada && (
                      <div className="mb-1.5">
                        <div className="inline-block rounded-full bg-red px-2 py-0.5 text-[10px] font-bold text-white"
                          title={f.envio
                            ? `Se envió «${f.envio.solucion ?? "solución"}» el ${fechaHora(f.envio.en)}${f.envio.usuario ? ` (${f.envio.usuario.split("@")[0]})` : ""} y la transportadora la rechazó${f.rechazo?.en ? ` el ${fechaHora(f.rechazo.en)}` : ""}: Effi la devolvió a «Pendiente de solución». Envía otra solución.`
                            : `La transportadora rechazó «${f.rechazo?.solucion ?? "la solución"}»${f.rechazo?.en ? ` el ${fechaHora(f.rechazo.en)}` : ""}: Effi la devolvió a «Pendiente de solución». Envía otra solución.`}>
                          ⛔ Solución rechazada
                        </div>
                        {/* El motivo va completo y tal como lo escribe Effi (con sus saltos de línea y mayúsculas). */}
                        <div className="mt-1 rounded-lg border-l-2 border-red bg-red/10 px-2 py-1 text-[11px] leading-snug whitespace-normal">
                          {f.rechazo?.motivo
                            ? <><span className="block text-[10px] font-semibold text-red">Motivo del rechazo en Effi</span><span className="whitespace-pre-wrap break-words">{f.rechazo.motivo}</span></>
                            : <span className="text-muted">{f.rechazo ? "Effi no trae el motivo de este rechazo" : "El motivo llega de Effi en unos minutos"}</span>}
                        </div>
                      </div>
                    )}
                    <div className="font-semibold md:truncate" title={f.novedad ?? ""}>{f.novedad}</div>
                    <div className="text-muted md:truncate" title={f.aclaracion ?? ""}>{f.aclaracion}</div>
                  </td>
                  {/* Cliente como en la remisión de Effi (pedido del dueño, 11-nov-2026): nombre, provincia / ciudad y la
                      dirección en la misma celda; la dirección se sigue pudiendo corregir para la solución. */}
                  <td data-l="Cliente" className="max-md:order-3 max-md:col-span-6 px-1.5 py-1.5 min-w-[13rem] max-w-[17rem] whitespace-normal leading-snug">
                    <div className="truncate text-[13px] font-semibold" title={f.cliente ?? ""}>{f.cliente}</div>
                    <div className="text-[11px] text-muted"><b className="font-semibold text-text/80">Dirección:</b> {[f.provincia, f.ciudad].filter(Boolean).join(" / ") || "—"}</div>
                    <input value={b.dir ?? f.direccion ?? ""} disabled={bloqueada} onChange={(e) => cambiar(f, { dir: e.target.value })}
                      title={b.dir ?? f.direccion ?? ""} aria-label="Dirección" className={`${inp} mt-0.5 w-full`} />
                  </td>
                  <td data-l="Teléfono" className="max-md:order-4 px-1.5 py-1.5">
                    <input value={b.tel ?? f.telefono ?? ""} disabled={bloqueada} onChange={(e) => cambiar(f, { tel: e.target.value })} className={`${inp} w-24`} />
                    {/* En celular: llamar de un toque. */}
                    {(b.tel ?? f.telefono) && (
                      <a href={`tel:${b.tel ?? f.telefono}`} className="mt-1.5 flex items-center justify-center gap-1 rounded-lg border border-green/40 bg-green/10 py-2 text-xs font-semibold text-green md:hidden">
                        <PhoneCall size={13} /> Llamar
                      </a>
                    )}
                  </td>
                  {[1, 2, 3].map((i) => {
                    const l = f.llamadas[String(i)];
                    const res = l ? RESULTADOS[l.r] : null;
                    // Cerrado muestra solo la sigla (C, NC, NA) con su color; al abrir salen los nombres completos.
                    return (
                      <td key={i} data-l={`C${i}`} className="max-md:order-7 max-md:col-span-2 px-1 py-1.5">
                        <div className="relative w-10 max-md:w-full">
                          <select value={l?.r ?? ""} onChange={(e) => marcar(f, i, e.target.value)} title={res ? `${res.label}${l?.u ? ` · ${l.u.split("@")[0]}` : ""}` : "Sin llamar"}
                            className={`${sel} w-full appearance-none text-transparent`} style={res ? { borderColor: res.color } : undefined}>
                            <option value="" className="bg-bg text-text">—</option>
                            {(Object.keys(RESULTADOS) as Resultado[]).map((r) => <option key={r} value={r} className="bg-bg text-text">{RESULTADOS[r].corto} · {RESULTADOS[r].label}</option>)}
                          </select>
                          <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs font-bold" style={{ color: res?.color ?? "var(--muted)" }}>
                            {res?.corto ?? "—"}
                          </span>
                        </div>
                      </td>
                    );
                  })}
                  <td data-l="Solución" className="max-md:order-8 max-md:col-span-6 px-1.5 py-1.5">
                    {/* Seguimiento interno guardado: el día y la nota (completa al pasar el mouse), con ✕ para quitarlo. */}
                    {f.seguimiento && (
                      <div className="mb-1 flex items-center gap-1" title={`Seguimiento ${ddmm(f.seguimiento.fecha)}${f.seguimiento.nota ? ` · ${f.seguimiento.nota}` : ""}${f.seguimiento.u ? ` · ${f.seguimiento.u.split("@")[0]}` : ""}`}>
                        <span className="max-w-[9rem] truncate rounded-full border border-naranja/60 bg-naranja/10 px-2 py-0.5 text-[10px] font-semibold text-naranja">
                          📌 {ddmm(f.seguimiento.fecha)}{f.seguimiento.nota ? ` · ${f.seguimiento.nota}` : ""}
                        </span>
                        <button onClick={() => seguir(f, null)} disabled={ocupada[f.id]} title="Quitar el seguimiento" className="rounded p-0.5 text-muted hover:text-red"><X size={11} /></button>
                      </div>
                    )}
                    {enviada ? <div className="max-w-[9.5rem] truncate font-semibold text-green" title={env!.solucion ?? ""}>{env!.solucion}</div> : (
                      <select value={b.sol ?? ""} disabled={bloqueada} onChange={(e) => cambiar(f, { sol: e.target.value, fecha: undefined })} className={`${sel} w-[9.5rem]`}
                        style={sigue ? { color: "var(--naranja)", borderColor: "var(--naranja)" } : undefined}>
                        <option value="" className="bg-bg">{sols.length ? "Elegir…" : "Elegir… (sin catálogo de Effi)"}</option>
                        <option value={SEGUIR} className="bg-bg">📌 Hacer seguimiento (interno)</option>
                        {sols.map((x, i) => (
                          <option key={x.id_solucion} value={x.id_solucion} className="bg-bg">
                            {x.nombre_solucion}{sols.findIndex((y) => y.nombre_solucion === x.nombre_solucion) < i ? ` (opción ${x.id_solucion})` : ""}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td data-l="Entrega" className={`max-md:order-9 max-md:col-span-6 px-1.5 py-1.5 ${(sigue || s?.pide_entrega) && !enviada ? "" : "max-md:hidden"}`}>
                    {sigue && !enviada
                      ? <input type="date" value={b.fecha ?? ""} min={hoy} disabled={bloqueada} title="Día en que el cliente pidió que lo llamen"
                          onChange={(e) => cambiar(f, { fecha: e.target.value })} className={`${inp} w-28 border-naranja/60`} />
                      : s?.pide_entrega && !enviada
                      ? <input type="date" value={b.fecha ?? ""} min={sumarDias(hoy, 1)} max={sumarDias(hoy, 5)} disabled={bloqueada} onChange={(e) => cambiar(f, { fecha: e.target.value })} className={`${inp} w-28`} />
                      : <span className="text-muted">—</span>}
                  </td>
                  <td data-l="Qué se habló" className="max-md:order-9 max-md:col-span-6 px-1.5 py-1.5">
                    {enviada ? <span className="text-muted">{env!.estado === "enviando" ? "Enviando a Effi…" : env!.mensaje ?? "Recibida por Effi"}</span> : (
                      <input value={b.ges ?? ""} disabled={bloqueada} maxLength={sigue ? 500 : 1024} placeholder={sigue ? "Llámeme el martes en la tarde" : "Recibe el jueves en la tarde"}
                        onChange={(e) => cambiar(f, { ges: e.target.value })} enterKeyHint="done"
                        // En celular, la tecla de terminar solo cierra el teclado: lo enviado no se puede deshacer en Effi.
                        onKeyDown={(e) => { if (e.key !== "Enter") return; if (window.matchMedia("(pointer: coarse)").matches) e.currentTarget.blur(); else enviar(f); }} className={`${inp} w-40`} />
                    )}
                  </td>
                  <td className="max-md:order-10 max-md:col-span-6 px-1.5 py-1.5 whitespace-nowrap">
                    {env?.estado === "enviada" ? <span className="font-semibold text-green">✓ En Effi</span>
                      : env?.estado === "enviando" ? <span className="text-amber">Enviando…</span>
                      : (
                        <div>
                          {sigue ? (
                            <button onClick={() => enviar(f)} disabled={ocupada[f.id]} title="Se guarda en el Centro de Control; no se envía a Effi"
                              className="inline-flex items-center gap-1 rounded-md bg-naranja px-2.5 py-1 max-md:w-full max-md:justify-center max-md:py-2.5 max-md:text-sm text-[11px] font-bold text-black disabled:opacity-40">
                              📌 Guardar
                            </button>
                          ) : (
                            <button onClick={() => enviar(f)} disabled={ocupada[f.id] || !sols.length}
                              className="inline-flex items-center gap-1 rounded-md bg-blue px-2.5 py-1 max-md:w-full max-md:justify-center max-md:py-2.5 max-md:text-sm text-[11px] font-semibold text-white disabled:opacity-40">
                              <Send size={11} /> Enviar
                            </button>
                          )}
                          {(aviso[f.id] || env?.estado === "error") && <div className="mt-0.5 max-w-[14rem] whitespace-normal text-[10px] text-red">{aviso[f.id] || env?.mensaje}</div>}
                        </div>
                      )}
                  </td>
                  <td data-l="Asesora" className="max-md:order-15 px-1.5 py-1.5 whitespace-nowrap text-muted">{asesora ? asesora.split("@")[0] : "—"}</td>
                </tr>
              );
            })}
            {!vista.length && (
              <tr><td colSpan={16} className="px-4 py-10 text-center text-sm text-muted">
                {filtro.estado === "pendientes" ? "Sin novedades por solucionar en este país. Las nuevas aparecen aquí solas." : "Nada con estos filtros."}
              </td></tr>
            )}
          </tbody>
        </table>
      </BarraHorizontal>
      <p className="text-[11px] text-muted max-md:hidden">Tab pasa de casilla en casilla dentro de la línea; Enter en “Qué se habló” envía la línea a Effi. Lo enviado no se puede deshacer en Effi.</p>

      <div className="space-y-2">
        <div className="font-display text-lg font-semibold">{verEquipo ? "Rendimiento por asesora" : "Tu rendimiento"}</div>
        <div className="card overflow-x-auto p-0">
          <table className="w-full min-w-max text-sm">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-wider text-muted border-b border-line">
                {["Asesora", "Llamadas", "Contactados", "Solucionadas", "Cambiaron de estado", "Entregadas", "Pendientes suyas", "Respuesta promedio"].map((h) => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {asesoras.map((a) => (
                <tr key={a.email} className={`border-b border-line/60 ${verEquipo ? "cursor-pointer hover:bg-tinte/[0.03]" : ""} ${filtro.quien === a.email ? "bg-blue/10" : ""}`}
                  onClick={verEquipo ? () => setFiltro((x) => (x.quien === a.email ? { ...x, quien: "" } : { ...x, quien: a.email, estado: "todas" })) : undefined}
                  title={verEquipo ? "Ver arriba las novedades que gestionó en estos días" : undefined}>
                  <td className="px-3 py-2 font-semibold">{nombrePropio(a.nombre)}</td>
                  <td className="px-3 py-2 num">{entero(a.llamadas)}</td>
                  <td className="px-3 py-2 num">{entero(a.contactados)} <span className="text-muted text-xs">{a.llamadas ? `${Math.round((a.contactados / a.llamadas) * 100)}%` : ""}</span></td>
                  <td className="px-3 py-2 num text-blue-2">{entero(a.solucionadas)}</td>
                  <td className="px-3 py-2 num">{entero(a.cambiaron)}</td>
                  <td className="px-3 py-2 num text-green">{entero(a.entregadas)} <span className="text-muted text-xs">{a.solucionadas ? `${Math.round((a.entregadas / a.solucionadas) * 100)}%` : ""}</span></td>
                  <td className="px-3 py-2 num text-amber">{entero(a.pendientes)}</td>
                  <td className="px-3 py-2">{minutos(a.respuesta_min)}</td>
                </tr>
              ))}
              {!asesoras.length && <tr><td colSpan={8} className="px-4 py-6 text-center text-sm text-muted">Todavía nadie ha llamado ni solucionado en este periodo.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Medidor({ titulo, valor, texto, color, sub }: { titulo: string; valor?: number; texto?: string; color?: string; sub?: string }) {
  return (
    <div className="card p-3">
      <div className="text-[10px] uppercase tracking-[0.15em] font-mono text-muted">{titulo}</div>
      <div className="num text-2xl font-semibold mt-0.5" style={color ? { color } : undefined}>{texto ?? entero(valor ?? 0)}</div>
      {sub && <div className="text-[10px] text-muted">{sub}</div>}
    </div>
  );
}
