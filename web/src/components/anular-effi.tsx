"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Trash2, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { dinero, fechaHora } from "@/lib/formato";
import { infoCuenta, ordenCuenta } from "@/lib/paises";

// 🗑 Anular en Effi (pedido de una empleada, aprobado por el dueño el 7-dic-2026): desde cualquier pantalla se busca una orden
// o una remisión por su número, se ve qué es y qué se va a anular, se escoge el motivo y se anula en Effi sin entrar a Effi.
// Si la remisión tiene guía que no ha salido, se anulan la guía y la remisión; si ya salió, no se deja. La búsqueda y la
// anulación las hace la función anular-effi, en vivo contra Effi. Otra pantalla puede abrirla ya llena con:
//   window.dispatchEvent(new CustomEvent("anular-effi", { detail: { cuenta, tipo: "orden" | "remision", numero } }))

type Tipo = "orden" | "remision";
type Paso = { que: "guia" | "remision" | "orden"; sucursal: number; id: number; etiqueta: string; ok?: boolean; mensaje?: string | null };
type Encontrado = {
  tipo: Tipo; sucursal: number; id: number; fecha: string | null; cliente: string | null; telefono: string | null; ciudad: string | null;
  total: number | null; centro: string | null; vigente: boolean; remision?: { sucursal: number; id: number; vigente: boolean } | null;
  guia?: { numero: string | null; transportadora: string | null; estado: string | null; vigente: boolean; relacion: string | null } | null;
  pasos: Paso[]; bloqueo?: string | null;
};
type Reciente = { id: number; cuenta: string; tipo: Tipo; documento: number; motivo: string; estado: string; mensaje: string | null; por: string | null; creado_en: string };
type Resultado = { ok: boolean; estado?: string; mensaje: string; pasos?: Paso[] };

const MOTIVOS = ["Cliente canceló", "Pedido duplicado", "No contesta / no confirma", "Dirección errada o incompleta", "Sin cobertura",
  "Sin stock", "Pedido de prueba", "Error al crear", "Otro"];
const ESTADO: Record<string, { txt: string; color: string }> = {
  ok: { txt: "Anulado", color: "var(--green)" }, parcial: { txt: "A medias", color: "var(--amber)" },
  error: { txt: "No se anuló", color: "var(--red)" }, en_curso: { txt: "En curso", color: "var(--blue-2)" },
};

// La función responde el motivo en el cuerpo aunque falle (403, 400…); supabase-js lo deja en error.context.
async function llamar(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await createClient().functions.invoke("anular-effi", { body });
  if (!error) return data as Record<string, unknown>;
  const ctx = (error as { context?: Response }).context;
  try { if (ctx && typeof ctx.json === "function") return await ctx.json(); } catch { /* sin cuerpo */ }
  return { ok: false, mensaje: /failed to send|fetch/i.test(error.message) ? "No hubo conexión con el servicio de anular. Revisa el internet e intenta de nuevo." : error.message };
}

export function AnularEffi() {
  const [abierto, setAbierto] = useState(false);
  const [tiendas, setTiendas] = useState<string[] | null>(null);
  const [cuenta, setCuenta] = useState("");
  const [tipo, setTipo] = useState<Tipo>("orden");
  const [numero, setNumero] = useState("");
  const [buscando, setBuscando] = useState(false);
  const [encontrados, setEncontrados] = useState<Encontrado[] | null>(null);
  const [elegido, setElegido] = useState(0);
  const [categoria, setCategoria] = useState("");
  const [detalle, setDetalle] = useState("");
  const [confirmar, setConfirmar] = useState(false);
  const [anulando, setAnulando] = useState(false);
  const [aviso, setAviso] = useState<{ txt: string; error?: boolean } | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [recientes, setRecientes] = useState<Reciente[] | null>(null);
  const campo = useRef<HTMLInputElement>(null);

  const cargarTiendas = useCallback(async () => {
    const { data } = await createClient().rpc("anular_tiendas");
    const t = ((data as string[] | null) ?? []).sort((a, b) => ordenCuenta(a) - ordenCuenta(b));
    setTiendas(t);
    setCuenta((c) => (c && t.includes(c) ? c : t[0] ?? ""));
  }, []);
  const cargarRecientes = useCallback(async () => {
    const { data } = await createClient().rpc("anular_recientes");
    setRecientes((data as Reciente[] | null) ?? []);
  }, []);

  useEffect(() => { cargarTiendas(); }, [cargarTiendas]);
  useEffect(() => {
    if (!abierto) return;
    cargarRecientes();
    document.body.style.overflow = "hidden";
    setTimeout(() => campo.current?.focus({ preventScroll: true }), 50);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !anulando) setAbierto(false); };
    window.addEventListener("keydown", esc);
    return () => { document.body.style.overflow = ""; window.removeEventListener("keydown", esc); };
  }, [abierto, anulando, cargarRecientes]);
  // Abrir ya lleno desde otra pantalla.
  useEffect(() => {
    const abrir = (e: Event) => {
      const d = (e as CustomEvent<{ cuenta?: string; tipo?: Tipo; numero?: string | number }>).detail ?? {};
      limpiar();
      if (d.cuenta) setCuenta(d.cuenta);
      if (d.tipo) setTipo(d.tipo);
      if (d.numero != null) setNumero(String(d.numero));
      setAbierto(true);
    };
    window.addEventListener("anular-effi", abrir);
    return () => window.removeEventListener("anular-effi", abrir);
  }, []);

  function limpiar() {
    setEncontrados(null); setElegido(0); setCategoria(""); setDetalle(""); setConfirmar(false); setAviso(null); setResultado(null);
  }

  async function buscar(e?: React.FormEvent) {
    e?.preventDefault();
    const n = numero.replace(/\D/g, "");
    if (!cuenta || !n) return;
    limpiar();
    setBuscando(true);
    const r = await llamar({ modo: "buscar", cuenta, tipo, numero: n });
    setBuscando(false);
    if (!r.ok) return setAviso({ txt: String(r.mensaje ?? "No se pudo buscar"), error: true });
    const lista = (r.encontrados as Encontrado[]) ?? [];
    setEncontrados(lista);
    // Si hay varias sucursales con el mismo número, se propone la que sí se puede anular.
    const i = lista.findIndex((x) => !x.bloqueo && x.pasos.length);
    setElegido(i >= 0 ? i : 0);
  }

  const doc = encontrados?.[elegido];
  const motivo = [categoria, detalle.trim()].filter(Boolean).join(": ");
  const motivoListo = !!categoria && (categoria !== "Otro" || detalle.trim().length >= 3);

  async function anular() {
    if (!doc || !motivoListo) return;
    setAnulando(true);
    const r = await llamar({ modo: "anular", cuenta, tipo: doc.tipo, sucursal: doc.sucursal, id: doc.id, categoria, motivo });
    setAnulando(false);
    setConfirmar(false);
    setResultado({ ok: !!r.ok, estado: r.estado as string | undefined, mensaje: String(r.mensaje ?? (r.ok ? "Anulado" : "No se pudo anular")), pasos: r.pasos as Paso[] | undefined });
    cargarRecientes();
  }

  if (!tiendas?.length) return null;
  const ec = cuenta === "TIENDA_EC";
  const etiquetaTienda = (c: string) => { const i = infoCuenta(c); return `${i.bandera} ${i.nombre}${i.sociedad ? ` · ${i.sociedad}` : ""}`; };

  return (
    <>
      {!abierto && (
        <button onClick={() => { limpiar(); setAbierto(true); }} title="Anular una orden o remisión en Effi sin salir de esta pantalla"
          aria-label="Anular en Effi"
          className="fixed z-30 flex items-center justify-center border border-red/40 bg-panel/95 text-red shadow-[0_0_20px_rgb(255_77_77_/_0.18)] backdrop-blur hover:bg-red/10 max-lg:bottom-4 max-lg:right-[4.75rem] max-lg:size-12 max-lg:rounded-full lg:bottom-6 lg:right-0 lg:flex-col lg:gap-1.5 lg:rounded-l-2xl lg:border-r-0 lg:px-2 lg:py-3">
          <Trash2 size={18} />
          <span className="hidden text-[11px] font-semibold tracking-wider text-text [writing-mode:vertical-rl] rotate-180 lg:inline">Anular</span>
        </button>
      )}
      {abierto && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="anular-effi-titulo"
          onClick={(e) => { if (e.target === e.currentTarget && !anulando) setAbierto(false); }}>
          <div className="entra flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-line bg-panel shadow-2xl sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 id="anular-effi-titulo" className="flex items-center gap-2 font-display text-lg font-semibold"><Trash2 size={18} className="text-red" /> Anular en Effi</h2>
              <button onClick={() => !anulando && setAbierto(false)} className="rounded-lg p-1.5 text-muted hover:text-text" aria-label="Cerrar"><X size={18} /></button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-4">
              <form onSubmit={buscar} className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <label className="col-span-2 block text-xs text-muted sm:col-span-1">País
                    <select value={cuenta} onChange={(e) => { setCuenta(e.target.value); limpiar(); }} disabled={tiendas.length < 2}
                      className="mt-1 w-full rounded-lg border border-line bg-bg px-2.5 py-2 text-sm text-text">
                      {tiendas.map((t) => <option key={t} value={t}>{etiquetaTienda(t)}</option>)}
                    </select>
                  </label>
                  <div className="col-span-2 text-xs text-muted sm:col-span-1">Qué es
                    <div className="mt-1 grid grid-cols-2 rounded-lg border border-line p-0.5">
                      {(["orden", "remision"] as const).map((t) => (
                        <button key={t} type="button" onClick={() => { setTipo(t); limpiar(); }}
                          className={`rounded-md py-1.5 text-sm font-semibold ${tipo === t ? "bg-red/15 text-red" : "text-muted hover:text-text"}`}>
                          {t === "orden" ? "Orden" : "Remisión"}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="flex gap-2">
                  <input ref={campo} value={numero} onChange={(e) => setNumero(e.target.value)} inputMode="numeric" placeholder={`Número de la ${tipo === "orden" ? "orden" : "remisión"}`}
                    className="min-w-0 flex-1 rounded-lg border border-line bg-bg px-3 py-2 text-base text-text sm:text-sm" />
                  <button type="submit" disabled={buscando || !numero.replace(/\D/g, "")}
                    className="rounded-lg border border-line px-4 py-2 text-sm font-semibold hover:bg-tinte/[0.06] disabled:opacity-40">
                    {buscando ? "Buscando…" : "Buscar"}
                  </button>
                </div>
                {buscando && <p className="text-xs text-muted">Consultando en Effi…</p>}
              </form>

              {aviso && <p className={`rounded-lg px-3 py-2 text-sm ${aviso.error ? "bg-red/10 text-red" : "bg-tinte/[0.05]"}`}>{aviso.txt}</p>}
              {encontrados?.length === 0 && <p className="rounded-lg bg-tinte/[0.05] px-3 py-2 text-sm">Effi no tiene una {tipo === "orden" ? "orden" : "remisión"} con ese número en {infoCuenta(cuenta).nombre}.</p>}

              {encontrados && encontrados.length > 1 && (
                <div className="flex flex-wrap gap-1.5 text-xs">
                  <span className="self-center text-muted">Hay {encontrados.length} con ese número:</span>
                  {encontrados.map((x, i) => (
                    <button key={`${x.sucursal}-${x.id}`} onClick={() => { setElegido(i); setConfirmar(false); setResultado(null); }}
                      className={`rounded-full border px-2.5 py-1 ${i === elegido ? "border-red/60 text-red" : "border-line text-muted"}`}>Sucursal {x.sucursal}</button>
                  ))}
                </div>
              )}

              {doc && !resultado && (
                <div className="space-y-3">
                  <div className="card space-y-1.5 p-3 text-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="font-semibold">{doc.tipo === "orden" ? "Orden" : "Remisión"} {doc.id} <span className="font-normal text-muted">· sucursal {doc.sucursal}</span></span>
                      <span className="text-xs text-muted">{doc.fecha ? fechaHora(doc.fecha) : ""}</span>
                    </div>
                    <div>{doc.cliente ?? "Sin cliente"}{doc.telefono ? <span className="text-muted"> · {doc.telefono}</span> : null}</div>
                    <div className="text-muted">{[doc.ciudad, doc.centro].filter(Boolean).join(" · ")}</div>
                    {doc.total != null && <div className="font-semibold">{dinero(doc.total, cuenta)}</div>}
                    {doc.tipo === "orden" && doc.remision && (
                      <div className="text-xs text-muted">Ya pasó a remisión {doc.remision.id}{doc.remision.vigente ? "" : " (anulada)"}: en Effi la orden quedó cerrada sola, así que se anulan su guía y su remisión.</div>
                    )}
                    {doc.guia && (
                      <div className="text-xs text-muted">Guía {doc.guia.numero ?? "sin número"}{doc.guia.transportadora ? ` · ${doc.guia.transportadora}` : ""}{doc.guia.estado ? ` · ${doc.guia.estado}` : ""}{doc.guia.vigente ? "" : " (anulada)"}</div>
                    )}
                  </div>

                  {doc.bloqueo ? (
                    <p className="rounded-lg border border-red/40 bg-red/10 px-3 py-2 text-sm text-red">{doc.bloqueo}</p>
                  ) : (
                    <>
                      <div className="rounded-lg bg-tinte/[0.04] px-3 py-2 text-sm">
                        <div className="text-xs font-semibold text-muted">Se anula en Effi, en este orden:</div>
                        <ol className="mt-1 list-decimal space-y-0.5 pl-5">{doc.pasos.map((p) => <li key={`${p.que}-${p.id}`}>{p.etiqueta}</li>)}</ol>
                      </div>
                      <label className="block text-xs text-muted">Motivo
                        <select value={categoria} onChange={(e) => { setCategoria(e.target.value); setConfirmar(false); }}
                          className="mt-1 w-full rounded-lg border border-line bg-bg px-2.5 py-2 text-sm text-text">
                          <option value="">Escoge el motivo…</option>
                          {MOTIVOS.map((m) => <option key={m} value={m}>{m}</option>)}
                        </select>
                      </label>
                      <label className="block text-xs text-muted">Detalle {categoria === "Otro" ? "(obligatorio)" : "(opcional)"}
                        <textarea value={detalle} onChange={(e) => setDetalle(e.target.value.slice(0, 150))} rows={2}
                          placeholder="Ej.: el cliente pidió cancelar por WhatsApp"
                          className="mt-1 w-full resize-none rounded-lg border border-line bg-bg px-3 py-2 text-base text-text sm:text-sm" />
                      </label>
                      {ec && (
                        <p className="rounded-lg border border-amber/50 bg-amber/10 px-3 py-2 text-sm text-amber">
                          ⚠️ Ecuador: anular en Effi puede descuadrar LucidBot. Hazlo solo si el pedido de verdad no va.
                        </p>
                      )}
                      {!confirmar ? (
                        <button onClick={() => setConfirmar(true)} disabled={!motivoListo}
                          className="w-full rounded-full bg-red px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40">Anular</button>
                      ) : (
                        <div className="rounded-xl border border-red/50 bg-red/10 p-3 text-sm">
                          <p>Se anula en Effi <b>{doc.pasos.map((p) => p.etiqueta).join(" y ")}</b> de {infoCuenta(cuenta).nombre}. No se puede deshacer desde aquí. ¿Seguro?</p>
                          <div className="mt-2.5 flex flex-col-reverse gap-2 sm:flex-row">
                            <button onClick={() => setConfirmar(false)} disabled={anulando} className="rounded-full border border-line px-4 py-2 text-muted hover:text-text">Cancelar</button>
                            <button onClick={anular} disabled={anulando} className="flex-1 rounded-full bg-red px-4 py-2 font-bold text-white disabled:opacity-60">
                              {anulando ? "Anulando en Effi…" : "Sí, anular"}
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {resultado && (
                <div className={`rounded-xl border p-3 text-sm ${resultado.ok ? "border-green/50 bg-green/10" : resultado.estado === "parcial" ? "border-amber/50 bg-amber/10" : "border-red/50 bg-red/10"}`}>
                  <p className="font-semibold">{resultado.ok ? "✅ " : "⚠️ "}{resultado.mensaje}</p>
                  {resultado.pasos?.some((p) => !p.ok) && (
                    <ul className="mt-1.5 space-y-0.5 text-xs">{resultado.pasos.map((p) => <li key={`${p.que}-${p.id}`}>{p.ok ? "✓" : "✗"} {p.etiqueta}{p.mensaje ? `: ${p.mensaje}` : ""}</li>)}</ul>
                  )}
                  <button onClick={() => { setNumero(""); limpiar(); campo.current?.focus(); }} className="mt-2.5 rounded-full border border-line px-3 py-1.5 text-xs font-semibold hover:bg-tinte/[0.06]">Anular otra</button>
                </div>
              )}

              {!!recientes?.length && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-xs font-semibold text-muted">Últimas anulaciones ({recientes.length})</summary>
                  <ul className="mt-2 divide-y divide-line">
                    {recientes.map((r) => {
                      const e = ESTADO[r.estado] ?? ESTADO.error;
                      return (
                        <li key={r.id} className="py-2">
                          <div className="flex items-baseline justify-between gap-2">
                            <span>{infoCuenta(r.cuenta).bandera} {r.tipo === "orden" ? "Orden" : "Remisión"} {r.documento}</span>
                            <span className="text-xs font-semibold" style={{ color: e.color }}>{e.txt}</span>
                          </div>
                          <div className="text-xs text-muted">{r.motivo} · {fechaHora(r.creado_en)}{r.por ? ` · ${r.por}` : ""}</div>
                          {r.estado !== "ok" && r.mensaje && <div className="text-xs text-muted">{r.mensaje}</div>}
                        </li>
                      );
                    })}
                  </ul>
                </details>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
