"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { createClient } from "@/lib/supabase/client";
import { entero } from "@/lib/formato";
import { infoCuenta } from "@/lib/paises";

// 📝 Pedidos plataformas (antes Data Lucid). Cuadro del mes como la hoja de la empleada, pero con los días hacia abajo y un país por columna. Al dar Enter (o salir
// de la casilla con un número distinto) sale "¿Está segura?" con el país, el día y el número: solo con "Sí" se guarda
// (rpc pedidos_lucid_guardar); con "No" la casilla vuelve a lo que tenía para revisarla. Los días que ya no se pueden
// corregir quedan en solo lectura. Debajo del total del mes va el promedio por día (pedido del dueño, 20-nov-2026): solo los
// días ya cerrados que tienen dato (hoy sigue abierto).
// Joalix Colombia desde noviembre (pedido del dueño, 23-nov-2026) y Ecuador desde diciembre (7-dic-2026): dos columnas, «Lucid» a mano y «Shopify · icomfly», que
// llega sola cada hora (app_pedidos_plataforma) y no se edita. Los totales suman las dos.
type Fila = { cuenta: string; fecha: string; pedidos: number; por: string | null };
type Pendiente = { cuenta: string; fecha: string; nuevo: number | null; antes: number | null; el: HTMLInputElement };
type Columna = { c: string; k: "lucid" | "icomfly" };

export function PedidosLucid({ mes, dias, hoy, cuentas, esOwner, soloLectura = false, filas, conIcomfly = [], auto = [] }: {
  mes: string; dias: number; hoy: string; cuentas: string[]; esOwner: boolean; soloLectura?: boolean; filas: Fila[];
  conIcomfly?: string[]; auto?: { cuenta: string; fecha: string; pedidos: number }[];
}) {
  const columnas: Columna[] = cuentas.flatMap((c) => conIcomfly.includes(c) ? [{ c, k: "lucid" as const }, { c, k: "icomfly" as const }] : [{ c, k: "lucid" as const }]);
  const autoVal = Object.fromEntries(auto.map((f) => [`${f.cuenta}|${f.fecha}`, f.pedidos])) as Record<string, number>;
  const [valores, setValores] = useState<Record<string, number | null>>(() =>
    Object.fromEntries(filas.map((f) => [`${f.cuenta}|${f.fecha}`, f.pedidos])));
  const [estado, setEstado] = useState<Record<string, "guardando" | "ok" | "error">>({});
  const [error, setError] = useState<string | null>(null);
  const limite = new Date(Date.parse(`${hoy}T12:00:00`) - 7 * 86_400_000).toISOString().slice(0, 10);
  const editable = (fecha: string) => !soloLectura && fecha <= hoy && (esOwner || fecha >= limite);
  const fechas = Array.from({ length: dias }, (_, i) => `${mes}-${String(i + 1).padStart(2, "0")}`).filter((f) => f <= hoy).reverse();
  const valor = (col: Columna, f: string) => col.k === "lucid" ? valores[`${col.c}|${f}`] : autoVal[`${col.c}|${f}`];
  const total = (col: Columna) => fechas.reduce((s, f) => s + (valor(col, f) ?? 0), 0);
  const cerrados = fechas.filter((f) => f < hoy);
  const promedio = (vals: (number | null | undefined)[]) => {
    const con = vals.filter((v): v is number => v != null && v > 0);
    return con.length ? Math.round(con.reduce((a, b) => a + b, 0) / con.length) : null;
  };
  const promedioDe = (col: Columna) => promedio(cerrados.map((f) => valor(col, f)));
  const sumaDia = (f: string) => columnas.reduce((s, col) => s + (valor(col, f) ?? 0), 0);
  const promedioTotal = promedio(cerrados.map(sumaDia));

  const [pendiente, setPendiente] = useState<Pendiente | null>(null);
  const diaLargo = (f: string) => new Date(`${f}T12:00:00`).toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long" });

  // Enter o salir de la casilla: si el número cambió, se pregunta antes de guardar.
  function preguntar(cuenta: string, fecha: string, el: HTMLInputElement) {
    if (pendiente) return;
    const limpio = el.value.replace(/\D/g, "");
    const nuevo = limpio === "" ? null : Number(limpio);
    const antes = valores[`${cuenta}|${fecha}`] ?? null;
    if (nuevo === antes) return;
    setPendiente({ cuenta, fecha, nuevo, antes, el });
  }
  function noGuardar() {
    if (!pendiente) return;
    pendiente.el.value = pendiente.antes == null ? "" : String(pendiente.antes);
    pendiente.el.focus();
    setPendiente(null);
  }
  async function confirmar() {
    if (!pendiente) return;
    const p = pendiente;
    setPendiente(null);
    await guardar(p.cuenta, p.fecha, p.nuevo);
  }

  async function guardar(cuenta: string, fecha: string, nuevo: number | null) {
    const clave = `${cuenta}|${fecha}`;
    setEstado((e) => ({ ...e, [clave]: "guardando" })); setError(null);
    const { error: e } = await createClient().rpc("pedidos_lucid_guardar", { p_cuenta: cuenta, p_fecha: fecha, p_pedidos: nuevo });
    if (e) { setEstado((s) => ({ ...s, [clave]: "error" })); setError(e.message); return; }
    setValores((v) => ({ ...v, [clave]: nuevo }));
    setEstado((s) => ({ ...s, [clave]: "ok" }));
  }

  return (
    <div className="card overflow-x-auto p-0">
      {error && <p className="px-4 pt-3 text-sm text-red">{error}</p>}
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-blue/10 text-left text-[11px] uppercase tracking-wider font-semibold">
            <th className="px-4 py-3">Día</th>
            {columnas.map((col) => (
              <th key={`${col.c}-${col.k}`} className="px-4 py-3 text-right">
                {infoCuenta(col.c).bandera} {infoCuenta(col.c).nombre}
                {conIcomfly.includes(col.c) && (
                  <span className="mt-0.5 flex items-center justify-end gap-1 text-[10px] font-medium normal-case tracking-normal text-muted">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {col.k === "lucid" ? <><img src="/lucid.svg" alt="" className="size-3.5" />Lucid · a mano</>
                      // eslint-disable-next-line @next/next/no-img-element
                      : <><img src="/shopify.svg" alt="" className="size-3.5" /><img src="/icomfly.svg" alt="" className="size-3.5" />Shopify · icomfly (automático)</>}
                  </span>
                )}
              </th>
            ))}
            <th className="px-4 py-3 text-right">Total</th>
          </tr>
        </thead>
        <tbody>
          <tr className="font-semibold">
            <td className="px-4 py-2">Total del mes</td>
            {columnas.map((col) => <td key={`${col.c}-${col.k}`} className="px-4 py-2 text-right num">{entero(total(col))}</td>)}
            <td className="px-4 py-2 text-right num">{entero(columnas.reduce((s, col) => s + total(col), 0))}</td>
          </tr>
          <tr className="border-b border-line text-muted" title="Promedio de los días ya cerrados que tienen dato (hoy sigue abierto)">
            <td className="px-4 pb-2 text-xs">Promedio por día</td>
            {columnas.map((col) => { const p = promedioDe(col); return <td key={`${col.c}-${col.k}`} className="px-4 pb-2 text-right num text-xs">{p == null ? "—" : entero(p)}</td>; })}
            <td className="px-4 pb-2 text-right num text-xs font-semibold text-tinte">{promedioTotal == null ? "—" : entero(promedioTotal)}</td>
          </tr>
          {fechas.map((f) => {
            const dia = new Date(`${f}T12:00:00`).toLocaleDateString("es-CO", { weekday: "short", day: "numeric", month: "short" });
            const suma = sumaDia(f);
            return (
              <tr key={f} className={`border-b border-line/50 ${f === hoy ? "bg-tinte/[0.03]" : ""}`}>
                <td className="px-4 py-1.5 whitespace-nowrap capitalize">{dia}{f === hoy && <span className="ml-2 text-[11px] text-muted normal-case">hoy (aún abierto)</span>}</td>
                {columnas.map((col) => {
                  const c = col.c;
                  const clave = `${c}|${f}`;
                  if (col.k === "icomfly") {
                    const a = autoVal[clave];
                    return (
                      <td key={`${c}-icomfly`} className="px-4 py-1.5 text-right" title="Llega solo desde icomfly cada hora">
                        <span className="num">{a == null ? <span className="text-muted">—</span> : entero(a)}</span>
                      </td>
                    );
                  }
                  const v = valores[clave];
                  const st = estado[clave];
                  return (
                    <td key={c} className="px-4 py-1.5 text-right">
                      {editable(f) ? (
                        <input
                          inputMode="numeric"
                          defaultValue={v ?? ""}
                          placeholder="—"
                          onBlur={(e) => preguntar(c, f, e.currentTarget)}
                          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); preguntar(c, f, e.currentTarget); } }}
                          className={`w-24 rounded-lg border bg-bg px-2 py-1 text-right num outline-none focus:border-blue-2 ${st === "error" ? "border-red" : st === "ok" ? "border-green/60" : "border-line"}`}
                          aria-label={`Pedidos de ${infoCuenta(c).nombre} el ${f}`}
                        />
                      ) : (
                        <span className="num">{v == null ? <span className="text-muted">—</span> : entero(v)}</span>
                      )}
                    </td>
                  );
                })}
                <td className="px-4 py-1.5 text-right num text-muted">{suma ? entero(suma) : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* "¿Está segura?": se ve el país, el día y el número antes de guardar. Escape = No. Enter no confirma, para que
          un doble Enter no guarde sin mirar. Va directo en el <body> (portal) para que salga siempre en el centro de la
          pantalla: dentro del cuadro quedaba centrada en la tabla y, en pantallas grandes, fuera de la vista. */}
      {pendiente && createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true"
          onKeyDown={(e) => { if (e.key === "Escape") noGuardar(); }}>
          <div className="card w-full max-w-sm p-5 text-center">
            <div className="text-3xl">🤔</div>
            <div className="mt-2 font-display text-xl font-semibold">¿Está segura?</div>
            <div className="mt-3 text-sm text-muted capitalize">{infoCuenta(pendiente.cuenta).bandera} {infoCuenta(pendiente.cuenta).nombre} · {diaLargo(pendiente.fecha)}</div>
            <div className="mt-1 num text-4xl font-bold">{pendiente.nuevo == null ? "Vacío" : entero(pendiente.nuevo)}</div>
            <div className="text-sm text-muted">{pendiente.nuevo == null ? "se borra el dato de ese día" : "pedidos"}</div>
            {pendiente.antes != null && <div className="mt-2 text-xs text-amber">Antes decía {entero(pendiente.antes)}</div>}
            <div className="mt-5 flex justify-center gap-3">
              <button onClick={confirmar} className="rounded-full bg-green px-6 py-2 font-bold text-black">Sí</button>
              <button onClick={noGuardar} autoFocus className="rounded-full border border-line px-6 py-2 font-semibold hover:bg-tinte/5">No</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
