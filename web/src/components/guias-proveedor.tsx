"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { dinero, entero } from "@/lib/formato";
import { infoCuenta } from "@/lib/paises";
import { porCobrar, totalCobro, type GuiaProveedor } from "@/lib/guias-proveedor";

// 💸 Cobro al proveedor (pedido del dueño, 3-dic-2026): guías que tuvieron un problema del proveedor. Si una se devuelve, sale
// el aviso en cualquier pantalla (y al celular del dueño) con el flete y el CPA que hay que cobrarle. La lista completa, con
// las que todavía van en camino, está en Guías sin liquidar. Solo la ve quien tiene el módulo de dinero.
const CADA_MS = 5 * 60_000;
const POSPONER_MS = 4 * 3600_000;
const CLAVE = "cobro-proveedor-pospuesto";
const dia = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

function useGuias(inicial: GuiaProveedor[] = []) {
  const [lista, setLista] = useState<GuiaProveedor[]>(inicial);
  const [error, setError] = useState<string | null>(null);
  const cargar = useCallback(async () => {
    const { data, error: e } = await createClient().rpc("guias_proveedor_lista");
    if (!e) setLista((data ?? []) as GuiaProveedor[]);
  }, []);
  const marcar = async (g: GuiaProveedor, cobrada: boolean) => {
    setError(null);
    const { error: e } = await createClient().rpc("guia_proveedor_cobrada", { p_cuenta: g.cuenta, p_guia: g.guia, p_cobrada: cobrada });
    if (e) setError(e.message);
    await cargar();
  };
  return { lista, error, cargar, marcar };
}

function Fila({ g, marcar }: { g: GuiaProveedor; marcar: (g: GuiaProveedor, cobrada: boolean) => Promise<void> }) {
  const [confirmar, setConfirmar] = useState(false);
  const [ocupada, setOcupada] = useState(false);
  const cobrar = porCobrar(g);
  const guardar = async (v: boolean) => { setConfirmar(false); setOcupada(true); await marcar(g, v); setOcupada(false); };
  const estado = g.cobrada_en ? `✅ Cobrada el ${dia(g.cobrada_en)}` : cobrar ? "🔴 Devuelta: cobrar" : !g.vigente ? "Anulada" : g.est === 4 ? "🟢 Entregada: no se cobra" : `👀 ${g.estado ?? "Sin estado"}`;
  return (
    <li className={`rounded-xl border p-3 ${cobrar ? "border-red/40 bg-red/5" : "border-line"}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 sm:flex-nowrap">
        <div className="min-w-0">
          <div className="text-sm font-semibold">{infoCuenta(g.cuenta).bandera} <span className="font-mono">{g.guia}</span> · {g.transportadora ?? "—"}</div>
          <div className="text-xs text-muted">{g.cliente ?? "—"} · {g.ciudad ?? "—"}{g.orden ? ` · orden ${g.orden}` : ""}{g.fecha ? ` del ${dia(g.fecha)}` : ""}</div>
          <div className="text-xs text-muted">{g.producto ?? "—"} · proveedor <b className="text-text">{g.proveedor ?? "—"}</b></div>
          <div className={`mt-1 text-xs font-semibold ${cobrar ? "text-red" : "text-text"}`}>{estado}</div>
        </div>
        <div className="ml-auto text-right sm:max-w-[11rem] sm:shrink-0">
          <div className="text-[11px] text-muted">{g.cobrada_en ? "Se cobró" : cobrar ? "Cobrar" : "Si se devuelve"}</div>
          <div className={`num text-base font-bold ${cobrar ? "text-red" : ""}`}>{dinero(totalCobro(g), g.cuenta)}</div>
          <div className="text-[11px] text-muted">
            flete {dinero(g.flete, g.cuenta)}{cobrar && !g.flete_real ? " (por confirmar en la wallet)" : ""} + CPA {g.cpa == null ? "sin dato" : dinero(g.cpa, g.cuenta)}
          </div>
        </div>
      </div>
      {(cobrar || g.cobrada_en) && (
        <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
          {ocupada ? <span className="text-xs text-muted">Guardando…</span> : confirmar ? (
            <>
              <span className="text-xs text-muted">¿Ya le cobraste {dinero(totalCobro(g), g.cuenta)} al proveedor?</span>
              <button type="button" onClick={() => guardar(true)} className="rounded-full bg-green px-3 py-1.5 text-xs font-bold text-black">Sí, ya se cobró</button>
              <button type="button" onClick={() => setConfirmar(false)} className="rounded-full border border-line px-3 py-1.5 text-xs font-semibold text-muted hover:text-text">No</button>
            </>
          ) : g.cobrada_en ? (
            <button type="button" onClick={() => guardar(false)} className="text-xs text-muted underline hover:text-text">Deshacer</button>
          ) : (
            <button type="button" onClick={() => setConfirmar(true)} className="rounded-full border border-green/50 bg-green/10 px-3 py-1.5 text-xs font-semibold text-green hover:bg-green/20">Ya se cobró</button>
          )}
        </div>
      )}
    </li>
  );
}

const suma = (l: GuiaProveedor[]) => l.reduce((a, g) => a + totalCobro(g), 0);

// Lista completa, en Guías sin liquidar.
export function GuiasProveedorPanel({ inicial }: { inicial: GuiaProveedor[] }) {
  const { lista, error, marcar } = useGuias(inicial);
  if (!lista.length) return null;
  const cobrar = lista.filter(porCobrar);
  return (
    <section id="cobro-proveedor" className="card mb-3 scroll-mt-4 p-4 sm:p-5 space-y-3">
      <div>
        <h2 className="font-display text-lg font-semibold">💸 Cobro al proveedor</h2>
        <p className="text-xs text-muted">
          {entero(lista.length)} guías con problema del proveedor. Si una se devuelve, se le cobra el flete y el CPA real del día del pedido, y sale el aviso.
        </p>
        <p className={`mt-1 text-sm font-semibold ${cobrar.length ? "text-red" : "text-green"}`}>
          {cobrar.length ? `${entero(cobrar.length)} por cobrar: ${dinero(suma(cobrar), cobrar[0].cuenta)}` : "Ninguna por cobrar por ahora."}
        </p>
      </div>
      {error && <p className="text-sm text-red">{error}</p>}
      <ul className="grid gap-2 lg:grid-cols-2">{lista.map((g) => <Fila key={g.cuenta + g.guia} g={g} marcar={marcar} />)}</ul>
    </section>
  );
}

// Aviso en cualquier pantalla: solo cuando hay guías devueltas sin cobrar.
export function AvisoGuiasProveedor() {
  const { lista, error, cargar, marcar } = useGuias();
  const [abierto, setAbierto] = useState(false);
  useEffect(() => {
    const inicio = setTimeout(cargar, 4000);
    const t = setInterval(() => { if (!document.hidden) cargar(); }, CADA_MS);
    return () => { clearTimeout(inicio); clearInterval(t); };
  }, [cargar]);
  const cobrar = lista.filter(porCobrar);
  const hay = cobrar.length;
  useEffect(() => {
    let pospuesto = 0;
    try { pospuesto = Number(localStorage.getItem(CLAVE) ?? 0); } catch { /* sin almacenamiento */ }
    if (hay && Date.now() - pospuesto > POSPONER_MS) setAbierto(true);
  }, [hay]);
  const posponer = () => {
    try { localStorage.setItem(CLAVE, String(Date.now())); } catch { /* sin almacenamiento */ }
    setAbierto(false);
  };
  if (!hay) return null;
  return !abierto ? (
    <button type="button" onClick={() => setAbierto(true)}
      className="fixed bottom-48 right-4 z-40 inline-flex items-center gap-2 rounded-full border border-red/60 bg-panel px-3 py-2 text-xs font-semibold text-red shadow-lg md:bottom-36">
      <span className="pulso size-2 rounded-full bg-red" /> {hay} por cobrar al proveedor
    </button>
  ) : (
    <div className="fixed inset-0 z-[94] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="cobro-proveedor-titulo">
      <div className="card w-full max-w-2xl max-h-[88vh] overflow-y-auto p-4 sm:p-5 space-y-3">
        <div className="flex items-start gap-3">
          <span className="text-2xl" aria-hidden>💸</span>
          <div className="min-w-0 flex-1">
            <h2 id="cobro-proveedor-titulo" className="font-display text-lg font-semibold">
              Cobrar {dinero(suma(cobrar), cobrar[0].cuenta)} al proveedor
            </h2>
            <p className="text-xs text-muted">{hay === 1 ? "Se devolvió 1 guía" : `Se devolvieron ${hay} guías`} con problema del proveedor: hay que cobrarle el flete y el CPA.</p>
          </div>
          <button type="button" onClick={posponer} aria-label="Cerrar el aviso" className="rounded-full p-1 text-muted hover:text-text"><X size={18} /></button>
        </div>
        {error && <p className="text-sm text-red">{error}</p>}
        <ul className="space-y-2">{cobrar.map((g) => <Fila key={g.cuenta + g.guia} g={g} marcar={marcar} />)}</ul>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link href="/sin-liquidar#cobro-proveedor" onClick={posponer} className="text-sm font-semibold text-blue-2 hover:underline">Ver todas las guías</Link>
          <button type="button" onClick={posponer} className="rounded-full border border-line px-4 py-2 text-sm font-semibold text-muted hover:text-text">Ver después (4 h)</button>
        </div>
      </div>
    </div>
  );
}
