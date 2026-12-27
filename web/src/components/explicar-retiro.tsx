"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { CATEGORIAS_RETIRO } from "@/lib/retiros";

// Para que cada retiro de wallet tenga su explicación (pedido del dueño, 26-dic-2026): el dueño escoge para qué fue
// (pauta, nómina, adelanto de utilidad…), puede escribir el detalle y lo confirma. Guarda en app_wallet_retiros.

export function ExplicarRetiro({ cuenta, solicitud, categoria, detalle, confirmado }: {
  cuenta: string; solicitud: number; categoria: string; detalle: string | null; confirmado: boolean;
}) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [cat, setCat] = useState(categoria);
  const [det, setDet] = useState(detalle ?? "");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar(conf: boolean, c = cat, d = det) {
    setGuardando(true);
    setError(null);
    const { error: e } = await createClient().from("app_wallet_retiros")
      .update({ categoria: c, detalle: d.trim() || null, confirmado: conf && c !== "Por confirmar", fuente: "Confirmado por el dueño", actualizado_en: new Date().toISOString() })
      .eq("cuenta", cuenta).eq("solicitud", solicitud);
    setGuardando(false);
    if (e) { setError(e.message); return; }
    setAbierto(false);
    router.refresh();
  }

  if (!abierto) {
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        {!confirmado && categoria !== "Por confirmar" && (
          <button disabled={guardando} onClick={() => guardar(true, categoria, detalle ?? "")}
            className="rounded-md border border-green/40 bg-green/10 px-2 py-0.5 text-[11px] font-semibold text-green hover:bg-green/20 disabled:opacity-50">✓ Confirmar</button>
        )}
        <button onClick={() => setAbierto(true)} className="rounded-md border border-line px-2 py-0.5 text-[11px] text-muted hover:bg-tinte/5">Cambiar</button>
        {error && <span className="text-[11px] text-red">{error}</span>}
      </span>
    );
  }
  return (
    <span className="flex flex-col gap-1.5 min-w-[14rem]">
      <select value={cat} onChange={(e) => setCat(e.target.value)} className="rounded-md border border-line bg-[var(--bg)] px-2 py-1 text-xs">
        {CATEGORIAS_RETIRO.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
      <input value={det} onChange={(e) => setDet(e.target.value)} placeholder="Detalle (opcional)" className="rounded-md border border-line bg-[var(--bg)] px-2 py-1 text-xs" />
      <span className="flex gap-1.5">
        <button disabled={guardando} onClick={() => guardar(true)} className="rounded-md bg-blue px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50">{guardando ? "Guardando…" : "Guardar y confirmar"}</button>
        <button onClick={() => { setAbierto(false); setCat(categoria); setDet(detalle ?? ""); }} className="rounded-md border border-line px-2 py-1 text-[11px] text-muted">Cancelar</button>
      </span>
      {error && <span className="text-[11px] text-red">{error}</span>}
    </span>
  );
}
