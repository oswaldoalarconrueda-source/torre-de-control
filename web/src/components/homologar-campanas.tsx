"use client";

import { useState } from "react";
import { dinero, entero } from "@/lib/formato";
import { AsignarProducto, AceptarSugeridas, type ProductoHistorico } from "./asignar-producto";
import { MarcaOtroPais } from "./marca-otro-pais";
import { nombrePais } from "@/lib/paises";
import { ExportarExcel, SubirExcel } from "./homologar-excel";

// Lista de campañas con gasto y su producto: a mano (manda), por regla de palabra, o "Sin identificar". El dueño o un
// socio asigna o corrige; al guardar, la pantalla de Productos ya reparte ese gasto en todos los periodos.

export type CampanaHomologar = {
  campana: string; cuentas: string; cop: number; dias: number; desde: string; hasta: string;
  manual: string | null; asignado_por: string | null; regla: string | null; patron: string | null;
  primer_gasto?: string | null; ultimo_gasto?: string | null; // toda la historia, no solo el periodo
  creada?: string | null; inicio?: string | null; fin?: string | null; estado?: string | null; // de la API de Meta
  otros_paises?: string | null; // pauta entregada en otro país que se carga a esta tienda (* rojo)
  en_casa?: boolean; // salió (toda o en parte) en el país de la tienda
  error_pais?: boolean; // salió en Colombia por error: su producto es «Error: se pautó en Colombia», fijo
};

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const fecha = (d?: string | null) => (d ? `${Number(d.slice(8, 10))} ${MESES[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : "–");
const ESTADO: Record<string, { t: string; c: string }> = {
  ACTIVE: { t: "Activa", c: "bg-green/15 text-green" },
  PAUSED: { t: "Pausada", c: "bg-amber/15 text-amber" },
  CAMPAIGN_PAUSED: { t: "Pausada", c: "bg-amber/15 text-amber" },
  ARCHIVED: { t: "Archivada", c: "bg-tinte/5 text-muted" },
  DELETED: { t: "Borrada", c: "bg-red/15 text-red" },
  IN_PROCESS: { t: "En revisión", c: "bg-blue-2/15 text-blue-2" },
  WITH_ISSUES: { t: "Con problemas", c: "bg-red/15 text-red" },
};

// Inicio: el que da Meta (o la creación); si Meta aún no la trae, el primer día con gasto.
function Fechas({ c }: { c: CampanaHomologar }) {
  const inicio = c.inicio ?? c.creada ?? c.primer_gasto;
  const e = c.estado ? ESTADO[c.estado] ?? { t: c.estado, c: "bg-tinte/5 text-muted" } : null;
  return (
    <>
      <td data-l="Inicio" className="num text-left whitespace-nowrap max-md:col-span-2" title={c.inicio || c.creada ? `Meta: creada ${fecha(c.creada)}, inicio ${fecha(c.inicio)}` : "Primer día con gasto (Meta aún no trae la fecha)"}>
        {fecha(inicio)}
      </td>
      <td data-l="Último gasto" className="num text-left whitespace-nowrap max-md:col-span-2" title={c.fin ? `Fin programado en Meta: ${fecha(c.fin)}` : "Último día con gasto en toda la historia"}>
        {fecha(c.ultimo_gasto)}
      </td>
      <td data-l="Estado en Meta" className="text-left max-md:col-span-2">
        {e ? <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${e.c}`}>{e.t}</span> : <span className="text-muted">–</span>}
      </td>
    </>
  );
}

const SIN_PRODUCTO = "Sin identificar";

function Filtro({ valor, cambiar, texto }: { valor: string; cambiar: (v: string) => void; texto: string }) {
  return (
    <input value={valor} onChange={(e) => cambiar(e.target.value)} placeholder={texto} aria-label={texto.replace("…", "")}
      className="w-full min-w-[9rem] rounded-lg border border-line bg-panel px-2 py-1 text-sm font-normal normal-case tracking-normal" />
  );
}
const normal = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function HomologarCampanas({ cuenta, campanas, productos, puedeEditar, desde, hasta }: {
  cuenta: string; campanas: CampanaHomologar[]; productos: ProductoHistorico[]; puedeEditar: boolean; desde: string; hasta: string;
}) {
  const [vista, setVista] = useState<"sin" | "todas">("sin");
  // Filtros para revisar: campaña (texto, sin importar tildes), cuenta publicitaria y producto asignado.
  const [fCampana, setFCampana] = useState("");
  const [fCuenta, setFCuenta] = useState("");
  const [fProducto, setFProducto] = useState("");

  const productoDe = (c: CampanaHomologar) => c.manual ?? c.regla ?? SIN_PRODUCTO;
  const sinId = campanas.filter((c) => !c.manual && !c.regla);
  const total = campanas.reduce((s, c) => s + c.cop, 0);
  const nCampanas = new Set(campanas.map((c) => c.campana)).size; // una campaña puede venir en dos filas (su país y Colombia)
  const totalSin = sinId.reduce((s, c) => s + c.cop, 0);
  // Cada filtro: todas las palabras escritas tienen que estar en el texto de esa columna.
  const coincide = (texto: string, filtro: string) => normal(filtro).split(/\s+/).filter(Boolean).every((w) => normal(texto).includes(w));
  const filtrando = !!(fCampana.trim() || fCuenta.trim() || fProducto.trim());
  // Al filtrar por producto se busca entre todas las campañas (si no, solo saldrían las sin identificar).
  const base = vista === "sin" && !fProducto.trim() ? sinId : campanas;
  const lista = base.filter((c) => coincide(c.campana, fCampana) && coincide(c.cuentas, fCuenta) && coincide(productoDe(c), fProducto));
  const totalLista = lista.reduce((s, c) => s + c.cop, 0);
  // Pauta entregada en otro país (pedido del dueño, 25-nov-2026): va aparte, al final, con el gasto por país, para que se
  // vea que no es de esta tienda (p. ej. campañas de A un clic que salieron en Colombia y se cargan a Honduras).
  // Se ve siempre, también en «Sin identificar» (28-dic-2026): así las filas suman lo mismo que el total de arriba.
  const esFuera = (c: CampanaHomologar) => !!c.otros_paises && !c.en_casa;
  const propias = lista.filter((c) => !esFuera(c));
  const fuera = campanas.filter((c) => esFuera(c) && coincide(c.campana, fCampana) && coincide(c.cuentas, fCuenta) && coincide(productoDe(c), fProducto));
  const nombresPais = (p: string) => [...new Set(p.split(","))].map(nombrePais).join(" y ");
  const porPais = [...fuera.reduce((m, c) => m.set(nombresPais(c.otros_paises!), (m.get(nombresPais(c.otros_paises!)) ?? 0) + c.cop), new Map<string, number>())]
    .sort((a, b) => b[1] - a[1]);
  const totalFuera = campanas.filter(esFuera).reduce((s, c) => s + c.cop, 0);

  const fila = (c: CampanaHomologar) => {
              const actual = c.manual ?? c.regla;
              return (
                <tr key={`${c.campana}|${c.error_pais ? 1 : 0}`}>
                  <td data-l="Campaña" className="text-left max-w-[26rem] whitespace-normal break-words font-medium max-md:col-span-6">{c.campana}<MarcaOtroPais paises={c.otros_paises} /></td>
                  <td data-l="Cuenta" className="text-left text-muted max-w-[10rem] truncate max-md:col-span-6" title={c.cuentas}>{c.cuentas}</td>
                  <td data-l="Gasto (COP)" className="num text-right max-md:col-span-4 max-md:text-left">{dinero(c.cop, "TIENDA_CO")}</td>
                  <td data-l="Días" className="num text-right max-md:col-span-2 max-md:text-left">{c.dias}</td>
                  <Fechas c={c} />
                  <td data-l="Producto" className="text-left max-md:col-span-6">
                    {actual ? (
                      <span>
                        {actual}{" "}
                        <span className={`ml-1 rounded-full px-1.5 py-0.5 text-[10px] ${c.manual ? "bg-blue-2/15 text-blue-2" : "bg-tinte/5 text-muted"}`} title={c.manual ? `Asignado por ${c.asignado_por ?? "—"}` : `Regla: ${c.patron}`}>
                          {c.error_pais ? "por el país" : c.manual ? "a mano" : "regla"}
                        </span>
                      </span>
                    ) : <i className="text-amber">Sin identificar</i>}
                  </td>
                  {puedeEditar && (
                    <td data-l="Asignar" className="text-left max-md:col-span-6">
                      {c.error_pais ? <span className="text-muted">–</span> : <AsignarProducto cuenta={cuenta} campana={c.campana} productos={productos} actual={actual} quitar={!!c.manual} />}
                    </td>
                  )}
                </tr>
              );
  };

  return (
    <section className="card p-4 sm:p-5 min-w-0">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold">Campañas del periodo</h2>
          <p className="text-xs text-muted mt-0.5">
            {entero(nCampanas)} campañas · {dinero(total, "TIENDA_CO")} · sin identificar: {entero(sinId.length)} ({dinero(totalSin, "TIENDA_CO")}
            {total > 0 ? `, ${((totalSin / total) * 100).toFixed(1).replace(".", ",")} %` : ""})
            {totalFuera > 0 && <> · <span className="text-red">{dinero(totalFuera, "TIENDA_CO")} en otros países (abajo)</span></>}
          </p>
        </div>
        <div className="flex gap-1 rounded-full border border-line p-0.5 text-sm">
          {(["sin", "todas"] as const).map((v) => (
            <button key={v} onClick={() => setVista(v)} className={`rounded-full px-3 py-1 ${vista === v ? "bg-blue-2 text-white" : "text-muted"}`}>
              {v === "sin" ? `Sin identificar (${sinId.length})` : `Todas (${nCampanas})`}
            </button>
          ))}
        </div>
      </header>
      {/* Excel para homologar con un socio: se exporta lo que se está viendo (con filtros) y se sube llenado para revisar. */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <ExportarExcel cuenta={cuenta} campanas={lista} productos={productos} desde={desde} hasta={hasta} />
        {puedeEditar && <SubirExcel cuenta={cuenta} campanas={campanas} productos={productos} />}
      </div>
      {/* En celular la tabla va en fichas (sin encabezado): los filtros van aquí arriba. */}
      <div className="mt-3 grid gap-2 text-sm md:hidden">
        <Filtro valor={fCampana} cambiar={setFCampana} texto="Buscar campaña…" />
        <Filtro valor={fCuenta} cambiar={setFCuenta} texto="Buscar cuenta…" />
        <Filtro valor={fProducto} cambiar={setFProducto} texto="Buscar producto…" />
      </div>
      {filtrando && (
        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted">
          <span>{entero(lista.length)} campaña{lista.length === 1 ? "" : "s"} · {dinero(totalLista, "TIENDA_CO")}</span>
          <button type="button" onClick={() => { setFCampana(""); setFCuenta(""); setFProducto(""); }} className="text-blue-2 hover:underline">Limpiar filtros</button>
        </div>
      )}
      {!puedeEditar && <p className="mt-2 text-xs text-muted">Solo el dueño o un socio pueden asignar productos.</p>}
      {puedeEditar && sinId.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
          <span>Las verdes son sugerencias por el nombre de la campaña (clic para aceptarlas); las amarillas, parecidos parciales para revisar.</span>
          <AceptarSugeridas cuenta={cuenta} campanas={sinId.map((c) => c.campana)} productos={productos} />
        </div>
      )}

      <div className="fichas-caja mt-3 overflow-x-auto -mx-4 sm:-mx-5 max-md:mx-0 md:px-5">
        <table className="tabla fichas w-full min-w-max text-sm">
          <thead>
            <tr><th className="text-left">Campaña</th><th className="text-left">Cuenta</th><th className="text-right">Gasto (COP)</th><th className="text-right">Días</th><th className="text-left">Inicio</th><th className="text-left">Último gasto</th><th className="text-left">Estado en Meta</th><th className="text-left">Producto</th>{puedeEditar && <th className="text-left">Asignar</th>}</tr>
            <tr>
              <th className="text-left font-normal"><Filtro valor={fCampana} cambiar={setFCampana} texto="Buscar campaña…" /></th>
              <th className="text-left font-normal"><Filtro valor={fCuenta} cambiar={setFCuenta} texto="Buscar cuenta…" /></th>
              <th colSpan={5} />
              <th className="text-left font-normal"><Filtro valor={fProducto} cambiar={setFProducto} texto="Buscar producto…" /></th>
              {puedeEditar && <th />}
            </tr>
          </thead>
          <tbody>
            {propias.map(fila)}
            {propias.length === 0 && <tr><td colSpan={puedeEditar ? 9 : 8} className="text-center text-muted">{filtrando ? "Ninguna campaña coincide con los filtros." : vista === "sin" ? "✓ Todas las campañas del periodo tienen producto." : "Sin campañas con gasto en el periodo."}</td></tr>}
          </tbody>
        </table>
      </div>

      {fuera.length > 0 && (
        <div className="mt-5 rounded-xl border border-red/40 bg-red/5 p-3 sm:p-4">
          <h3 className="font-display text-sm font-semibold text-red">🌎 Gasto en otros países · {entero(fuera.length)} campaña{fuera.length === 1 ? "" : "s"} · {dinero(fuera.reduce((s, c) => s + c.cop, 0), "TIENDA_CO")}</h3>
          <p className="mt-0.5 text-xs text-muted">Campañas que salieron en un país donde esta sociedad no tiene tienda; el gasto se carga a esta tienda, pero sus ventas no pueden estar aquí. Lo que salió en Colombia va al producto «Error: se pautó en Colombia»; si la campaña también salió en su país, esa parte sigue en su producto.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {porPais.map(([pais, cop]) => (
              <span key={pais} className="rounded-full border border-red/40 bg-panel px-3 py-1 text-xs font-semibold">
                {pais}: <span className="num text-red">{dinero(cop, "TIENDA_CO")}</span>
              </span>
            ))}
          </div>
          <div className="fichas-caja mt-3 overflow-x-auto max-md:mx-0">
            <table className="tabla fichas w-full min-w-max text-sm">
              <thead>
                <tr><th className="text-left">Campaña</th><th className="text-left">Cuenta</th><th className="text-right">Gasto (COP)</th><th className="text-right">Días</th><th className="text-left">Inicio</th><th className="text-left">Último gasto</th><th className="text-left">Estado en Meta</th><th className="text-left">Producto</th>{puedeEditar && <th className="text-left">Asignar</th>}</tr>
              </thead>
              <tbody>{fuera.map(fila)}</tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
