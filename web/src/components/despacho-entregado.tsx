import type { ReactNode } from "react";
import { kpiDespacho, kpiUtilidad, type Plataforma, type Utilidad } from "@/lib/datos";
import type { Filtros } from "@/lib/filtros";
import { diaCorto, dinero, entero, nombrePlataforma } from "@/lib/formato";
import { TARIFA_FULFILLMENT, infoCuenta } from "@/lib/paises";

// Bloque "Despachado vs Entregado" del Dashboard Joalix (pestaña Datos): Effi en vivo + Dropi por archivo.
// Despachado = todo lo montado en el periodo (sin anuladas ni canceladas). Costo = 0 en devoluciones.

export async function DespachoEntregado({ f, plataforma }: { f: Filtros; plataforma: Plataforma }) {
  const cuenta = f.cuentas?.[0] ?? "TIENDA_CO";
  const [{ data: d, error }, ut] = await Promise.all([kpiDespacho(cuenta, f.desde, f.hasta, plataforma), kpiUtilidad(cuenta, f.desde, f.hasta, plataforma)]);
  if (error || !d) return <p className="text-sm text-red">No se pudo calcular despachado vs entregado: {error}</p>;
  const u = ut.data;
  const $ = (v: number) => dinero(v, cuenta);
  const pctDe = (v: number, base: number) => (base ? `${((v / base) * 100).toFixed(1).replace(".", ",")}%` : null);
  const prom = (v: number, n: number) => (n ? $(v / n) : "—");

  const tarifa = TARIFA_FULFILLMENT[cuenta];
  // Effi: tarifa por guía despachada (NaturalFitt GT/EC), 4x1000 (CO) o, en las demás cuentas (p. ej. Valka), el
  // fulfillment que Effi cobra directamente en el wallet. Dropi: su comisión, que se cobra en las entregadas.
  const P = d.plataformas;
  // Nombre de la otra plataforma: «Others» en Joalix; en A un clic Dropi (o Smart con ese filtro).
  const OA = nombrePlataforma("Dropi", cuenta, plataforma);
  const delWallet = tarifa == null && Number(d.fulfillment_wallet ?? 0) !== 0;
  const full = tarifa != null
    ? { total: P.effi * tarifa + d.comision_dropi, label: P.effi ? "Fulfillment" : `Comisión ${OA}` }
    : delWallet
      ? { total: Number(d.fulfillment_wallet) + d.x4 + d.comision_dropi, label: P.effi ? "Fulfillment" : `Comisión ${OA}` }
      : { total: d.x4 + d.comision_dropi, label: P.effi ? "4x1000" : `Comisión ${OA}` };
  const fullSub = [
    P.effi ? (tarifa != null ? `${entero(P.effi)} guías Effi × ${$(tarifa)} por despacho`
      : delWallet ? "Lo que Effi cobró en el wallet por fulfillment (bodegaje, alistamiento, empaque)"
      : "4x1000 cobrado en el wallet sobre el recaudo") : null,
    P.dropi ? `${OA}: comisión ${$(d.comision_dropi)} sobre ${entero(P.dropi_entregadas)} entregadas` : null,
  ].filter(Boolean).join(" · ");
  const D = d.despachado, E = d.entregado;
  const ads = u?.publicidad;
  const hayAds = ads?.total != null;
  const adsSub = !ads?.fuente ? "Sin publicidad cargada para este periodo."
    : ads.fuente === "mensual" ? "Total mensual de Meta (mes sin dato por día)."
    : `Meta · ${entero(ads.dias)} días con gasto, hasta ${diaCorto(ads.ultimo)}${ads.ultimo && ads.ultimo < f.hasta ? " (faltan días por cargar)" : ""}. COP convertido con la TRM del mes.${ads.recargos.map((x) => ` Incluye ${$(x.monto)} de ${x.nombre.toLowerCase().replace("davivienda", "Davivienda")}.`).join("")}`;

  return (
    <section className="space-y-3">
      <Fila titulo="Despachado" detalle="Todo lo montado en el periodo, sin importar su estado (sin anuladas ni canceladas)">
        <Tarjeta titulo="Ventas" valor={entero(D.n)} ayuda={P.effi && P.dropi ? `Effi ${entero(P.effi)} · ${OA} ${entero(P.dropi)}` : undefined} />
        <Tarjeta titulo="Venta total (despachado)" badge={pctDe(D.venta, D.venta)} valor={$(D.venta)} ayuda={`${entero(D.n)} guías despachadas`} pie={prom(D.venta, D.n)} />
        <Tarjeta titulo="Costo mercancía (despachado)" badge={pctDe(D.costo, D.venta)} valor={$(D.costo)}
          ayuda={D.costo_estimadas ? `Incluye ${entero(D.costo_estimadas)} guías aún sin cobro de mercancía (costo estimado por producto). Devoluciones en 0.` : "Devoluciones en 0."}
          pie={prom(D.costo, D.n)} />
        <Tarjeta titulo="Flete (despachado)" badge={pctDe(D.flete, D.venta)} valor={$(D.flete)} pie={prom(D.flete, D.n)} />
        <Tarjeta titulo="Publicidad (sobre despachado)" badge={hayAds ? pctDe(ads!.total!, D.venta) : null} valor={hayAds ? $(ads!.total!) : "—"}
          ayuda={adsSub} pie={hayAds ? prom(ads!.total!, D.n) : "—"} pendiente={!hayAds} />
        <Tarjeta titulo={`${full.label} (despachado)`} badge={pctDe(full.total, D.venta)} valor={$(full.total)}
          ayuda={fullSub} pie={prom(full.total, D.n)} />
      </Fila>

      <Fila titulo="Entregado" detalle="Solo lo entregado al cliente (el wallet manda: si hay recaudo, cuenta como entregada)">
        <Tarjeta titulo="Ventas entregadas" valor={entero(E.n)} ayuda={P.effi_entregadas && P.dropi_entregadas ? `Effi ${entero(P.effi_entregadas)} · ${OA} ${entero(P.dropi_entregadas)}` : undefined} />
        <Tarjeta titulo="Venta total (entregado)" badge={pctDe(E.venta, E.venta)} valor={$(E.venta)} pie={prom(E.venta, E.n)} />
        <Tarjeta titulo="Costo mercancía (entregado)" badge={pctDe(E.costo, E.venta)} valor={$(E.costo)}
          ayuda={E.costo_estimadas ? `${entero(E.costo_estimadas)} entregadas sin cobro de mercancía aún (estimado)` : `Costo real: wallet Effi y precio de proveedor ${OA}`}
          pie={prom(E.costo, E.n)} />
        <Tarjeta titulo="Flete (entregado)" badge={pctDe(E.flete, E.venta)} valor={$(E.flete)} pie={prom(E.flete, E.n)}>
          <div className="mt-2 space-y-0.5">
            {d.transportadoras.map((t) => (
              <div key={t.nombre} title={`${entero(t.envios)} envíos`} className="flex items-baseline gap-1.5 text-[10px] font-mono leading-tight">
                <span className="truncate flex-1 font-semibold">{t.nombre}</span>
                <span className="text-blue-2 shrink-0">{E.n ? Math.round((t.envios / E.n) * 100) : 0}%</span>
                <span className="text-muted shrink-0">{prom(t.flete, t.envios)}</span>
              </div>
            ))}
          </div>
        </Tarjeta>
        <Tarjeta titulo="Publicidad (sobre entregado)" badge={hayAds ? pctDe(ads!.total!, E.venta) : null} valor={hayAds ? $(ads!.total!) : "—"}
          ayuda={hayAds ? `Mismo gasto, repartido sobre ${entero(E.n)} guías entregadas` : adsSub} pie={hayAds ? prom(ads!.total!, E.n) : "—"} pendiente={!hayAds} />
        <Tarjeta titulo={`${full.label} (entregado)`} badge={pctDe(full.total, E.venta)} valor={$(full.total)}
          ayuda={`Mismo valor del despachado, repartido sobre ${entero(E.n)} guías entregadas`}
          pie={prom(full.total, E.n)} />
      </Fila>

      {u ? <UtilidadNeta u={u} ventaTotal={D.venta} cuenta={cuenta}
        cierre={<CierreMes total={D.n} entregadas={E.n} devueltas={d.devoluciones?.n ?? 0} />} />
        : <p className="text-sm text-red">No se pudo calcular la utilidad neta: {ut.error}</p>}
    </section>
  );
}

export function Fila({ titulo, detalle, children }: { titulo: string; detalle: string; children: ReactNode }) {
  return (
    <div>
      <div className="flex items-baseline gap-2 mb-2">
        <h2 className="font-display font-semibold">{titulo}</h2>
        <span className="text-xs text-muted">{detalle}</span>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">{children}</div>
    </div>
  );
}

// "ayuda" no se muestra en la tarjeta: queda como texto al pasar el mouse para no alargar los recuadros.
export function Tarjeta({ titulo, valor, badge, ayuda, pie, pendiente, children }: {
  titulo: string; valor: string; badge?: string | null; ayuda?: string; pie?: string; pendiente?: boolean; children?: ReactNode;
}) {
  return (
    <div title={ayuda} className={`card flex min-w-0 flex-col p-3 sm:p-4 border-t-2 ${pendiente ? "border-t-white/15" : "border-t-blue"}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1 sm:flex-nowrap">
        <div className="min-w-0 text-[11px] uppercase tracking-wider sm:tracking-widest font-mono text-muted leading-snug">{titulo}</div>
        {badge && <span className="shrink-0 rounded-full bg-blue/20 text-blue-2 px-2 py-0.5 text-[11px] font-mono font-semibold">{badge}</span>}
      </div>
      {/* Los montos en pesos colombianos son largos: letra un poco menor para que no se corten (en celular, más aún). */}
      <div className={`num font-semibold mt-2 whitespace-nowrap ${valor.length > 13 ? "text-base" : valor.length > 9 ? "text-lg" : "text-2xl"} ${valor.length > 12 ? "sm:text-xl" : "sm:text-2xl"} ${pendiente ? "text-muted" : ""}`}>{valor}</div>
      {children}
      {pie != null && (
        <div className="mt-auto pt-3">
          <div className="border-t border-dashed border-line pt-2 text-[11px] font-mono text-muted">
            Promedio: <span className="text-text font-semibold">{pie}</span>
          </div>
        </div>
      )}
    </div>
  );
}

// "Resumen real: utilidad neta" del Dashboard Joalix: solo el resultado y su % sobre la venta total.
// El desglose (PyG, proyección de pendientes, publicidad y gastos) va en la pestaña 📈 Utilidad.
export function UtilidadNeta({ u, ventaTotal, cuenta, cierre }: { u: Pick<Utilidad, "utilidad_neta">; ventaTotal: number; cuenta: string; cierre?: ReactNode }) {
  const neta = u.utilidad_neta;
  return (
    <div className="card card-glow flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:gap-8 sm:p-5">
      <div className="min-w-0">
        <div className="text-[11px] uppercase tracking-widest font-mono text-green">Resumen real: utilidad neta</div>
        <div className={`num text-3xl sm:text-4xl font-semibold mt-1 ${neta >= 0 ? "text-green" : "text-red"}`}>{dinero(neta, cuenta)}</div>
        <div className="text-sm text-muted mt-1">
          {ventaTotal ? `${((neta / ventaTotal) * 100).toFixed(1).replace(".", ",")}%` : "—"} de utilidad neta real sobre venta total
        </div>
      </div>
      {cierre}
    </div>
  );
}

// Cierre del periodo (pedido del dueño, 25-nov-2026, propuesta B «arco que se llena»): de las guías despachadas en el
// periodo, cuántas ya cerraron (entregadas con su pago en la wallet, o devueltas) y cuántas siguen en camino. Verde con
// 90 % o más, naranja de 80 % a 90 %, rojo por debajo de 80 %.
export function CierreMes({ total, entregadas, devueltas }: { total: number; entregadas: number; devueltas: number }) {
  if (!total) return null;
  const cerradas = Math.min(total, entregadas + devueltas), faltan = total - cerradas;
  const pct = (cerradas / total) * 100;
  const color = pct >= 90 ? "var(--green)" : pct >= 80 ? "var(--naranja)" : "var(--red)";
  // Medio círculo de izquierda a derecha; el arco de color llega hasta el %.
  const R = 78, CX = 100, CY = 96;
  const punto = (p: number) => { const a = Math.PI * (1 - p / 100); return `${(CX + R * Math.cos(a)).toFixed(1)} ${(CY - R * Math.sin(a)).toFixed(1)}`; };
  const arco = (p: number) => `M${punto(0)} A${R} ${R} 0 0 1 ${punto(Math.max(0.5, Math.min(99.9, p)))}`;
  const pctTxt = `${pct.toFixed(1).replace(".", ",")} %`;
  return (
    <div className="flex flex-col items-center gap-3 sm:ml-auto sm:flex-row sm:gap-5"
      title="Guías del periodo que ya cerraron: entregadas con su pago en la wallet, o devueltas. Las que faltan siguen en camino.">
      <div className="w-48 shrink-0 text-center">
        <div className="text-[11px] uppercase tracking-widest font-mono text-muted">Cierre del periodo</div>
        <svg viewBox="0 0 200 110" className="w-full" role="img" aria-label={`Cierre del periodo: ${pctTxt}`}>
          <path d={arco(100)} stroke="color-mix(in srgb, var(--muted) 22%, transparent)" strokeWidth="16" fill="none" strokeLinecap="round" />
          {pct > 0 && <path d={arco(pct)} stroke={color} strokeWidth="16" fill="none" strokeLinecap="round" />}
          <text x="100" y="86" textAnchor="middle" className="num" style={{ fontSize: 26, fontWeight: 600, fill: color }}>{pctTxt}</text>
          <text x="100" y="106" textAnchor="middle" style={{ fontSize: 11, fill: "var(--muted)" }}>{entero(cerradas)} de {entero(total)} guías</text>
        </svg>
      </div>
      <div className="w-full min-w-[12rem] space-y-1 text-sm sm:w-auto">
        <div className="flex justify-between gap-6"><span className="text-muted">Entregadas y pagadas</span><span className="num font-semibold">{entero(entregadas)}</span></div>
        <div className="flex justify-between gap-6"><span className="text-muted">Devueltas</span><span className="num font-semibold">{entero(devueltas)}</span></div>
        <div className="flex justify-between gap-6 border-t border-line pt-1"><span className="text-muted">En camino (faltan)</span>
          <span className="num font-semibold" style={{ color: faltan ? color : undefined }}>{entero(faltan)}</span></div>
      </div>
    </div>
  );
}
