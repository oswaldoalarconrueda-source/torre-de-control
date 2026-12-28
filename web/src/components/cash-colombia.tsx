"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { readSheet } from "read-excel-file/browser";
import { ChevronDown, Download, Loader2, Upload } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { dinero, entero } from "@/lib/formato";
import { mesLargo } from "@/lib/periodo";
import { leerExcelEfectivo, type LecturaEfectivo, type MovEfectivo } from "@/lib/excel-efectivo";
import { TablaScroll } from "./ui";

// 💵 Cash Colombia (pedido del dueño, 28-dic-2026; solo Joalix): lo que los clientes pagan por fuera de la plataforma y lo que se paga
// con esa plata. Es un cuadro igual a los demás (saldo, entró y salió); al tocarlo se abre el detalle y desde ahí se baja o se sube el
// Excel de la relación. Esos ingresos y gastos entran al PyG.
const CUENTA = "TIENDA_CO";
type Mov = MovEfectivo & { id: number };
type Soporte = { id: number; nombre: string; saldo_real: number; nota: string | null; subido_en: string };

const $ = (v: number) => dinero(v, CUENTA);
const dia = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const suma = (ms: MovEfectivo[], tipo: MovEfectivo["tipo"], grupo?: string) => ms.filter((m) => m.tipo === tipo && (!grupo || m.grupo === grupo)).reduce((a, m) => a + Number(m.monto), 0);

export function CashColombia({ dueno, equivale }: { dueno: boolean; equivale: (v: number) => { texto: string; detalle: string } | null }) {
  const [movs, setMovs] = useState<Mov[] | null>(null);
  const [soporte, setSoporte] = useState<Soporte | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState(false);

  const cargar = useCallback(async () => {
    const s = createClient();
    const [m, p] = await Promise.all([
      s.from("app_efectivo_mov").select("id, fecha, tipo, grupo, concepto, monto").eq("cuenta", CUENTA).order("fecha").order("id"),
      s.from("app_efectivo_soportes").select("id, nombre, saldo_real, nota, subido_en").eq("cuenta", CUENTA).order("id", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (m.error || p.error) return setError("No se pudo leer el efectivo.");
    setError(null); setMovs(m.data as Mov[]); setSoporte(p.data as Soporte | null);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { cargar(); }, [cargar]);

  async function abrirSoporte() {
    if (!soporte) return;
    const { data } = await createClient().from("app_efectivo_soportes").select("archivo").eq("id", soporte.id).maybeSingle();
    if (!data) return setError("No se pudo abrir el Excel.");
    const bytes = Uint8Array.from(atob(data.archivo as string), (c) => c.charCodeAt(0));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    a.download = soporte.nombre;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  if (error) return <p className="text-xs text-amber" role="status">{error}</p>;
  if (!movs || (!movs.length && !dueno)) return null;

  const entro = suma(movs, "ingreso"), salio = suma(movs, "reintegro") + suma(movs, "gasto"), saldo = entro - salio;
  const falta = soporte ? saldo - Number(soporte.saldo_real) : 0;
  const gastos = movs.filter((m) => m.tipo === "gasto");
  const eq = equivale(saldo);
  const meses = [...new Set(movs.map((m) => m.fecha.slice(0, 7)))].sort();
  const filasMes = meses.map((mes, i) => {
    const hasta = movs.filter((m) => m.fecha.slice(0, 7) <= mes), del = movs.filter((m) => m.fecha.slice(0, 7) === mes);
    return { mes, i, entro: suma(del, "ingreso"), devuelto: suma(del, "reintegro"), gasto: suma(del, "gasto"), queda: suma(hasta, "ingreso") - suma(hasta, "reintegro") - suma(hasta, "gasto") };
  });
  const alternar = () => setAbierto((x) => !x);

  return (
    <>
      <div role="button" tabIndex={0} aria-expanded={abierto} aria-label="Cash Colombia: ver el detalle" onClick={alternar}
        onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); alternar(); } }}
        className={`card cursor-pointer p-5 text-left transition-all ${abierto ? "ring-1 ring-blue/50" : "hover:ring-1 hover:ring-line"}`}>
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-sm font-semibold">🇨🇴 Cash Colombia</span>
          <span className="rounded-full border border-line px-2 py-0.5 text-[10px] font-mono text-muted">COP</span>
        </div>
        <div className="mt-3 text-[11px] uppercase tracking-widest font-mono text-muted">Saldo</div>
        <div className="num mt-0.5 text-3xl font-semibold tracking-tight">{$(saldo)}</div>
        <div className="mt-0.5 h-5 text-right text-xs num text-muted" title={eq?.detalle}>{eq?.texto ?? ""}</div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
          <div className="min-w-0"><div className="uppercase tracking-wider font-mono text-muted">Entró</div><div className="num text-sm font-semibold">{$(entro)}</div></div>
          <div className="min-w-0"><div className="uppercase tracking-wider font-mono text-muted">Salió</div><div className="num text-sm font-semibold">{$(salio)}</div></div>
        </div>
        <div className="mt-3 flex items-center justify-between gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1 font-semibold text-blue"><ChevronDown className={`size-3.5 transition-transform ${abierto ? "rotate-180" : ""}`} aria-hidden />{abierto ? "Ocultar detalle" : "Ver detalle"}</span>
          {soporte && (
            <button type="button" title={soporte.nombre} onClick={(e) => { e.stopPropagation(); abrirSoporte(); }} className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 font-semibold hover:bg-tinte/5">
              <Download className="size-3.5" aria-hidden />Excel
            </button>
          )}
        </div>
      </div>

      {abierto && (
        <section className="card col-span-full min-w-0 p-4 sm:p-5" aria-label="Detalle de Cash Colombia">
          <h2 className="font-display font-semibold">Detalle de Cash Colombia</h2>
          {soporte && Math.abs(falta) >= 1 && (
            <p className="mt-1 text-xs text-muted">En la cuenta hay {$(Number(soporte.saldo_real))} y {falta > 0 ? "faltan por reponer" : "sobran"} {$(Math.abs(falta))}.{soporte.nota ? ` ${soporte.nota}.` : ""}</p>
          )}
          {movs.length > 0 && (
            <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[repeat(2,minmax(0,1fr))] [&>*]:min-w-0">
              <TablaScroll>
                <thead><tr><th>Mes</th><th className="!text-right">Entró</th><th className="!text-right">Devuelto a clientes</th><th className="!text-right">Gastos</th><th className="!text-right">Saldo</th></tr></thead>
                <tbody>
                  {filasMes.map((f) => (
                    <tr key={f.mes}><td className="whitespace-nowrap">{mesLargo(f.mes)}</td><td className="num text-right">{$(f.entro)}</td><td className="num text-right">{$(f.devuelto)}</td><td className="num text-right">{$(f.gasto)}</td><td className="num text-right font-semibold">{$(f.queda)}</td></tr>
                  ))}
                </tbody>
              </TablaScroll>
              <ul className="divide-y divide-line text-sm" aria-label={`${entero(gastos.length)} gastos pagados`}>
                {gastos.slice().reverse().map((g) => (
                  <li key={g.id} className="flex items-baseline gap-3 py-2"><span className="num shrink-0 text-xs text-muted">{dia(g.fecha)}</span><span className="min-w-0 flex-1">{g.concepto}</span><span className="num shrink-0 font-semibold">{$(g.monto)}</span></li>
                ))}
              </ul>
            </div>
          )}
          {dueno && <SubirRelacion actual={movs} nota={soporte?.nota ?? ""} onListo={cargar} />}
        </section>
      )}
    </>
  );
}

// Subir la relación: se lee en el navegador, se muestra el resumen y solo se guarda al confirmar.
function SubirRelacion({ actual, nota: notaActual, onListo }: { actual: Mov[]; nota: string; onListo: () => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null);
  const [leido, setLeido] = useState<(LecturaEfectivo & { nombre: string; archivo: string }) | null>(null);
  const [nota, setNota] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState<{ ok: boolean; texto: string } | null>(null);

  async function leer(f?: File) {
    if (!f) return;
    setOcupado(true); setMensaje(null);
    try {
      if (f.size > 2_500_000) throw new Error("El archivo pesa demasiado (máximo 2,5 MB).");
      const lectura = leerExcelEfectivo((await readSheet(f)) as unknown[][]);
      const archivo = await new Promise<string>((ok, mal) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = () => mal(new Error("No se pudo leer el archivo.")); r.readAsDataURL(f); });
      setLeido({ ...lectura, nombre: f.name, archivo }); setNota(notaActual);
    } catch (e) { setMensaje({ ok: false, texto: e instanceof Error ? e.message : String(e) }); }
    finally { setOcupado(false); if (input.current) input.current.value = ""; }
  }
  async function guardar() {
    if (!leido) return;
    setOcupado(true); setMensaje(null);
    const { error } = await createClient().rpc("efectivo_cargar", { p_cuenta: CUENTA, p_nombre: leido.nombre, p_archivo: leido.archivo, p_saldo: leido.saldo, p_nota: nota, p_movs: leido.movs });
    if (error) { setOcupado(false); return setMensaje({ ok: false, texto: `No se guardó: ${error.message}` }); }
    await onListo();
    setOcupado(false); setLeido(null);
    setMensaje({ ok: true, texto: "Guardado. Ya quedó en el PyG de Colombia." });
  }

  const anios = new Set(leido?.movs.map((m) => m.fecha.slice(0, 4)));
  const antes = actual.filter((m) => anios.has(m.fecha.slice(0, 4)));
  const filas = leido ? ([["Pagaron los clientes", "ingreso"], ["Devuelto a clientes", "reintegro"], ["Gastos", "gasto"]] as const).map(([n, t]) => ({ n, antes: suma(antes, t), ahora: suma(leido.movs, t) })) : [];
  const falta = leido ? suma(leido.movs, "ingreso") - suma(leido.movs, "reintegro") - suma(leido.movs, "gasto") + suma(actual.filter((m) => !anios.has(m.fecha.slice(0, 4))), "ingreso")
    - suma(actual.filter((m) => !anios.has(m.fecha.slice(0, 4))), "reintegro") - suma(actual.filter((m) => !anios.has(m.fecha.slice(0, 4))), "gasto") - leido.saldo : 0;

  return (
    <div className="mt-4 border-t border-line pt-3">
      <input ref={input} type="file" accept=".xlsx" className="hidden" aria-label="Excel de la relación de Nequi" onChange={(e) => leer(e.target.files?.[0])} />
      {!leido && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => input.current?.click()} disabled={ocupado} className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs font-semibold hover:bg-tinte/5 disabled:opacity-50">
            {ocupado ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Upload className="size-3.5" aria-hidden />}{ocupado ? "Leyendo…" : "Subir relación actualizada"}
          </button>
          <span className="text-[11px] text-muted">El mismo Excel, con lo nuevo agregado. Reemplaza lo anterior, no lo suma dos veces.</span>
        </div>
      )}
      {mensaje && <p className={`mt-2 text-sm ${mensaje.ok ? "text-green" : "text-red"}`} role={mensaje.ok ? "status" : "alert"}>{mensaje.texto}</p>}
      {leido && (
        <div className="space-y-3">
          <p className="truncate text-sm font-semibold" title={leido.nombre}>📄 {leido.nombre}</p>
          {leido.avisos.map((a) => <p key={a} className="rounded-xl border border-amber/50 bg-amber/10 px-3 py-2 text-sm text-amber">{a}</p>)}
          <TablaScroll>
            <thead><tr><th>Concepto</th><th className="!text-right">Antes</th><th className="!text-right">Con este archivo</th></tr></thead>
            <tbody>{filas.map((f) => <tr key={f.n}><td>{f.n}</td><td className="num text-right text-muted">{$(f.antes)}</td><td className="num text-right font-semibold">{$(f.ahora)}</td></tr>)}
              <tr><td>Hay en la cuenta</td><td /><td className="num text-right font-semibold">{$(leido.saldo)}</td></tr>
              <tr><td>{falta < 0 ? "Sobra sin explicar" : "Falta por reponer"}</td><td /><td className="num text-right font-semibold">{$(Math.abs(falta))}</td></tr>
            </tbody>
          </TablaScroll>
          {Math.abs(falta) >= 1 && (
            <label className="block text-xs text-muted">Quién asume la diferencia
              <input value={nota} onChange={(e) => setNota(e.target.value)} maxLength={160} className="mt-1 block w-full max-w-md rounded-xl border border-line bg-tinte/[0.03] px-3 py-2 text-sm text-text outline-none focus:border-blue/60" />
            </label>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={guardar} disabled={ocupado} className="btn-primary rounded-full px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{ocupado ? "Guardando…" : "Guardar"}</button>
            <button type="button" onClick={() => setLeido(null)} disabled={ocupado} className="rounded-full border border-line px-4 py-2 text-sm font-semibold">Cancelar</button>
          </div>
        </div>
      )}
    </div>
  );
}
