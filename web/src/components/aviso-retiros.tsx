"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { infoCuenta } from "@/lib/paises";

// 👤 Persona nueva en la nómina (pedido del dueño, 28-dic-2026): los retiros de Effi entran solos (retiros_cargar). Si uno
// dice «nómina» y la persona no ha cobrado antes, ya queda cargado y sale este aviso para verificar si sí es nómina.
// También pregunta de qué socio es un adelanto de utilidad cuando la referencia no lo dice. Solo lo ve el dueño, con los
// retiros de la sociedad que está mirando.
type Retiro = {
  cuenta: string; solicitud: number; sociedad: string; fecha: string; valor: number; moneda: string; referencia: string | null;
  categoria: string; beneficiario: string | null; persona_nueva: boolean; valor_recibido: number | null; divisa_recibida: string | null;
};
const SIMB: Record<string, string> = { USD: "US$", COP: "$", GTQ: "Q", CRC: "₡", HNL: "L", DOP: "RD$" };
const enMoneda = (v: number, mo: string) => `${SIMB[mo] ?? mo} ${v.toLocaleString("es-CO", { maximumFractionDigits: mo === "COP" ? 0 : 2 })}`;
const CADA_MS = 5 * 60_000;
const POSPONER_MS = 60 * 60_000;
const CLAVE = "aviso-retiros-pospuesto";

export function AvisoRetiros({ sociedad }: { sociedad: string | null }) {
  const router = useRouter();
  const [lista, setLista] = useState<Retiro[]>([]);
  const [socios, setSocios] = useState<Record<string, string[]>>({});
  const [abierto, setAbierto] = useState(false);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    const sb = createClient();
    let q = sb.from("app_wallet_retiros")
      .select("cuenta, solicitud, sociedad, fecha, valor, moneda, referencia, categoria, beneficiario, persona_nueva, valor_recibido, divisa_recibida")
      .eq("auto", true).or("persona_nueva.eq.true,and(categoria.eq.Adelanto de utilidad,socio.is.null)");
    if (sociedad) q = q.eq("sociedad", sociedad);
    const [{ data }, { data: per }] = await Promise.all([q.order("fecha"), sb.from("app_utilidad_periodos").select("sociedad, reparto")]);
    const s: Record<string, string[]> = {};
    for (const p of per ?? []) s[p.sociedad as string] = [...new Set([...(s[p.sociedad as string] ?? []), ...((p.reparto ?? []) as { socio: string }[]).map((x) => x.socio)])];
    // Un adelanto de una sociedad que todavía no tiene períodos en Utilidad no se pregunta: no hay dónde cargarlo.
    const l = ((data ?? []) as Retiro[]).filter((r) => r.persona_nueva || s[r.sociedad]?.length);
    setSocios(s);
    setLista(l);
    let pospuesto = 0;
    try { pospuesto = Number(sessionStorage.getItem(CLAVE) ?? 0); } catch { /* sin almacenamiento */ }
    setAbierto(l.length > 0 && Date.now() - pospuesto > POSPONER_MS);
  }, [sociedad]);
  useEffect(() => {
    const inicio = setTimeout(cargar, 2500);
    const t = setInterval(cargar, CADA_MS);
    return () => { clearTimeout(inicio); clearInterval(t); };
  }, [cargar]);

  function despues() {
    setAbierto(false);
    try { sessionStorage.setItem(CLAVE, String(Date.now())); } catch { /* sin almacenamiento */ }
  }
  async function responder(r: Retiro, fn: "nomina_persona_responder" | "retiro_asignar_socio", extra: Record<string, unknown>) {
    setOcupado(`${r.cuenta}-${r.solicitud}`);
    setError(null);
    const { error: e } = await createClient().rpc(fn, { p_cuenta: r.cuenta, p_solicitud: r.solicitud, ...extra });
    setOcupado(null);
    if (e) { setError(e.message); return; }
    await cargar();
    router.refresh();
  }

  if (!abierto || !lista.length) return null;
  const boton = "rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-50";
  return (
    <div className="fixed inset-0 z-[101] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="aviso-retiros-titulo">
      <div className="entra relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-amber/60 bg-panel p-5 shadow-2xl sm:p-6">
        <button type="button" onClick={despues} aria-label="Cerrar" className="absolute right-3 top-3 rounded-full p-1.5 text-muted hover:bg-tinte/[0.06] hover:text-text"><X size={18} /></button>
        <h2 id="aviso-retiros-titulo" className="pr-8 font-display text-xl font-semibold leading-tight">💸 Retiros de Effi por verificar</h2>
        <p className="mt-1 text-sm text-muted">Ya están cargados. Solo falta su respuesta.</p>
        <ul className="mt-4 space-y-3">
          {lista.map((r) => {
            const id = `${r.cuenta}-${r.solicitud}`;
            return (
              <li key={id} className="rounded-xl border border-line p-3">
                <div className="text-sm font-semibold">
                  {r.persona_nueva ? <>👤 {r.beneficiario} es una persona nueva. Verificar si sí es nómina.</> : <>¿De qué socio es este adelanto de utilidad?</>}
                </div>
                <div className="mt-1 text-xs text-muted">
                  {infoCuenta(r.cuenta).bandera} {r.fecha.split("-").reverse().join("/")} · <b className="num text-text">{enMoneda(Number(r.valor), r.moneda)}</b>
                  {r.valor_recibido != null && r.divisa_recibida && r.divisa_recibida !== r.moneda && <> · recibió {enMoneda(Number(r.valor_recibido), r.divisa_recibida)}</>}
                  {!r.persona_nueva && r.beneficiario && <> · a {r.beneficiario}</>}
                  <br />Referencia: «{r.referencia ?? "sin referencia"}» · retiro {r.solicitud}
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {r.persona_nueva ? (
                    <>
                      <button disabled={!!ocupado} onClick={() => responder(r, "nomina_persona_responder", { p_es_nomina: true })} className={`${boton} bg-green text-white`}>{ocupado === id ? "Guardando…" : "Sí, es nómina"}</button>
                      <button disabled={!!ocupado} onClick={() => responder(r, "nomina_persona_responder", { p_es_nomina: false })} className={`${boton} border border-line`}>No es nómina</button>
                    </>
                  ) : (socios[r.sociedad] ?? []).map((s) => (
                    <button key={s} disabled={!!ocupado} onClick={() => responder(r, "retiro_asignar_socio", { p_socio: s })} className={`${boton} border border-line`}>{s}</button>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
        {error && <p className="mt-3 text-sm text-red">{error}</p>}
        <button type="button" onClick={despues} className="mt-4 text-xs text-muted underline">Verificar después</button>
      </div>
    </div>
  );
}
