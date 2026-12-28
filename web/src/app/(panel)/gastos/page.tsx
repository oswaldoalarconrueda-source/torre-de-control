import Link from "next/link";
import { createClient, exigirSocio } from "@/lib/supabase/server";
import { hoyBogota, leerFiltros } from "@/lib/filtros";
import { kpiUtilidad } from "@/lib/datos";
import { dinero } from "@/lib/formato";
import { infoCuenta, ordenCuenta } from "@/lib/paises";
import { leerPeriodo, mesLargo, urlPeriodo } from "@/lib/periodo";
import { Panel, TablaScroll, Vacio } from "@/components/ui";
import { BanderasPaises, leerPaises } from "@/components/banderas-paises";
import { SelectorPeriodo } from "@/components/selector-periodo";

// 🧮 Resumen de gastos (pedido del dueño, 26-dic-2026): publicidad, nómina, gastos operativos y otros gastos, mes por mes.
// La suma es lo mismo que resta el PyG de Data Experience (kpi_utilidad). Solo dueño y socios.
// Desde el 27-dic-2026 (dueño): sin calendario, con el mismo filtro de meses de Nómina y Gastos operativos, y banderas para
// ver todos los países juntos o los que se escojan. Los países no se suman en su moneda: con varios, el total va en pesos (≈).
const INICIO = "2026-07";
const finMes = (mes: string) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);
type Tasa = { fecha: string; usd_cop: number | null; usd_gtq: number | null; usd_crc: number | null; usd_hnl: number | null; usd_dop: number | null };
const COLS = [
  { k: "publicidad", nombre: "Publicidad" },
  { k: "nomina", nombre: "Nómina" },
  { k: "operativos", nombre: "Operativos y otros" },
] as const;
type Gasto = { publicidad: number; nomina: number; operativos: number };
const suma = (g: Gasto) => g.publicidad + g.nomina + g.operativos;
const juntar = (xs: Gasto[]) => xs.reduce<Gasto>((a, x) => ({ publicidad: a.publicidad + x.publicidad, nomina: a.nomina + x.nomina, operativos: a.operativos + x.operativos }), { publicidad: 0, nomina: 0, operativos: 0 });

export default async function GastosPage({ searchParams }: PageProps<"/gastos">) {
  await exigirSocio();
  const sp = await searchParams;
  const c0 = leerFiltros(sp).cuentas?.[0] ?? "";
  const hoy = hoyBogota();
  const per = leerPeriodo(sp, INICIO, hoy);

  const supabase = await createClient();
  const { data: acc } = await supabase.from("effi_accounts").select("sociedad").eq("slug", c0 || "TIENDA_CO").maybeSingle();
  const sociedad = (acc?.sociedad as string | null) ?? "Joalix AA Group";
  const { data: cs } = await supabase.from("effi_accounts").select("slug").eq("sociedad", sociedad).eq("tipo", "tienda").eq("activa", true);
  const cuentas = (cs ?? []).map((c) => c.slug as string).sort((a, b) => ordenCuenta(a) - ordenCuenta(b));

  // Banderas elegidas; sin nada, todas.
  const { ver, todas, param: paisesParam } = leerPaises(sp, cuentas);

  // Un cálculo por país y mes; el mes en curso va hasta hoy.
  const [celdas, { data: trmData }] = await Promise.all([
    Promise.all(ver.flatMap((cuenta) => per.sel.map(async (mes) => {
      const hasta = finMes(mes) > hoy ? hoy : finMes(mes);
      const { data: u, error } = await kpiUtilidad(cuenta, `${mes}-01`, hasta, "ambas");
      return {
        cuenta, mes, error,
        recargo: (u?.publicidad.recargos ?? []).reduce((a, x) => a + x.monto, 0), recargoCop: (u?.publicidad.recargos ?? []).reduce((a, x) => a + x.cop, 0), recargoNombre: u?.publicidad.recargos[0]?.nombre,
        // IVA que Meta cobró aparte del gasto (cuentas «… · IVA 19 %»): ya va dentro de la publicidad, aquí solo se muestra.
        iva: (u?.publicidad.cuentas ?? []).filter((x) => x.nombre.includes("· IVA")).reduce((a, x) => a + Number(x.monto), 0),
        publicidad: Number(u?.publicidad.total ?? 0), nomina: Number(u?.gastos.admin.total ?? 0),
        operativos: Number(u?.gastos.operativo.total ?? 0) + Number(u?.gastos.apps.total ?? 0),
      };
    }))),
    supabase.from("app_trm_dia").select("fecha, usd_cop, usd_gtq, usd_crc, usd_hnl, usd_dop").gte("fecha", `${per.sel[0]}-01`).lte("fecha", finMes(per.mes) > hoy ? hoy : finMes(per.mes)),
  ]);
  const error = celdas.find((x) => x.error)?.error;

  // Pesos (≈): con la tasa promedio de cada mes, para poder sumar países con monedas distintas.
  const enPesos = (x: (typeof celdas)[number]): Gasto => {
    const divisa = infoCuenta(x.cuenta).divisa;
    const dias = ((trmData ?? []) as Tasa[]).filter((t) => t.fecha.startsWith(x.mes));
    const prom = (k: keyof Omit<Tasa, "fecha">) => { const v = dias.map((t) => Number(t[k])).filter((n) => n > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN; };
    const campo = ({ GTQ: "usd_gtq", CRC: "usd_crc", HNL: "usd_hnl", DOP: "usd_dop" } as const)[divisa as "GTQ" | "CRC" | "HNL" | "DOP"];
    const factor = divisa === "COP" ? 1 : prom("usd_cop") / (campo ? prom(campo) : 1);
    // Un mes sin gastos vale cero aunque no haya tasa cargada.
    const pasar = (v: number) => (v ? v * factor : 0);
    return { publicidad: pasar(x.publicidad), nomina: pasar(x.nomina), operativos: pasar(x.operativos) };
  };
  const varios = ver.length > 1;
  const porPais = ver.map((cuenta) => {
    const suyas = celdas.filter((x) => x.cuenta === cuenta);
    return { cuenta, suyas, local: juntar(suyas), pesos: juntar(suyas.map(enPesos)) };
  });
  const recargoCop = celdas.reduce((a, x) => a + x.recargoCop, 0);
  const recargoNombre = celdas.find((x) => x.recargoNombre)?.recargoNombre;
  const totalPesos = juntar(porPais.map((p) => p.pesos));
  const cop = (v: number) => (Number.isFinite(v) ? `≈ ${dinero(v, "TIENDA_CO")}` : "—");
  const base = varios ? totalPesos : porPais[0]?.local ?? juntar([]);
  const parte = (v: number) => (suma(base) ? `${((v / suma(base)) * 100).toFixed(0)} % del total` : "—");

  // Cada tarjeta lleva a su pantalla: Publicidad con país y fechas; Nómina y Operativos con los mismos meses.
  const hasta = finMes(per.mes) > hoy ? hoy : finMes(per.mes);
  const cPub = ver.includes(c0) ? c0 : ver[0] ?? c0;
  const destino = {
    publicidad: `/publicidad?c=${cPub}&d=${per.sel[0]}-01&h=${hasta}`,
    nomina: `/nomina${urlPeriodo({ mes: per.mesParam, varios: per.varios, extra: { c: c0 } })}`,
    operativos: `/gastos-operativos${urlPeriodo({ mes: per.mesParam, varios: per.varios, extra: { c: c0, paises: paisesParam } })}`,
  };
  const tarjetas = [...COLS.map((c) => ({ ...c, href: destino[c.k] as string | null, valor: (g: Gasto) => g[c.k] })), { k: "total", nombre: `Total · ${per.etiqueta}`, href: null, valor: suma }];

  return (
    <>
      <div className="pt-8 mb-6">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">🧮 Resumen de gastos</h1>
        <p className="text-sm text-muted mt-1.5">
          {sociedad} · {per.etiqueta} · todo lo que resta el PyG: publicidad, nómina (gastos administrativos) y operativos y otros, cada país en su moneda.
        </p>
      </div>
      <SelectorPeriodo p={per} extra={{ c: c0, paises: paisesParam }} />
      <BanderasPaises cuentas={cuentas} ver={ver} todas={todas} per={per} c={c0} />
      {error && <p className="text-sm text-red mb-3">No se pudieron leer los gastos: {error}</p>}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {tarjetas.map((t) => {
          const cuerpo = (
            <div className={`card h-full p-4 ${t.href ? "transition-colors hover:border-text/30" : "border-2 border-text/25"}`}>
              <div className="flex items-baseline justify-between gap-2 text-xs text-muted"><span>{t.nombre}</span>{t.href && <span>ver →</span>}</div>
              <div className="mt-1.5 space-y-0.5">
                {porPais.map((p) => (
                  <div key={p.cuenta} className="flex items-baseline justify-between gap-3">
                    <span className="text-sm">{infoCuenta(p.cuenta).bandera} {infoCuenta(p.cuenta).nombre}</span>
                    <span className={`num font-semibold ${t.valor(p.local) ? "" : "text-muted"}`}>{dinero(t.valor(p.local), p.cuenta)}</span>
                  </div>
                ))}
              </div>
              <div className="mt-2 border-t border-line pt-2 flex items-baseline justify-between gap-3 text-xs text-muted">
                <span>{t.href ? parte(t.valor(base)) : "Resta en el PyG"}</span>
                {varios && <span className="num whitespace-nowrap font-semibold text-text">{cop(t.valor(totalPesos))}</span>}
              </div>
              {t.k === "publicidad" && recargoCop > 0 && (
                <div className="mt-1 flex items-baseline justify-between gap-3 text-xs text-amber"><span>Incluye {recargoNombre?.toLowerCase().replace("davivienda", "Davivienda")}</span><span className="num whitespace-nowrap">{dinero(recargoCop, "TIENDA_CO")}</span></div>
              )}
            </div>
          );
          return t.href ? <Link key={t.k} href={t.href} className="block">{cuerpo}</Link> : <div key={t.k}>{cuerpo}</div>;
        })}
      </div>

      {varios && (
        <Panel titulo="Todos los países elegidos, en pesos" detalle="Supuesto (≈): cada mes se pasa a pesos con la tasa promedio de ese mes, solo para poder sumar los países." className="mt-3">
          <TablaScroll>
            <thead><tr><th className="text-left">Mes</th>{COLS.map((c) => <th key={c.k} className="text-right">{c.nombre}</th>)}<th className="text-right">Total</th></tr></thead>
            <tbody>
              {per.sel.map((mes) => {
                const g = juntar(celdas.filter((x) => x.mes === mes).map(enPesos));
                return (
                  <tr key={mes}>
                    <td className="font-medium whitespace-nowrap">{mesLargo(mes)} {mes.slice(0, 4)}</td>
                    {COLS.map((c) => <td key={c.k} className={`text-right num whitespace-nowrap ${g[c.k] ? "" : "text-muted"}`}>{cop(g[c.k])}</td>)}
                    <td className="text-right num whitespace-nowrap font-semibold">{cop(suma(g))}</td>
                  </tr>
                );
              })}
              {!per.unMes && (
                <tr className="font-semibold">
                  <td>Total</td>{COLS.map((c) => <td key={c.k} className="text-right num whitespace-nowrap">{cop(totalPesos[c.k])}</td>)}<td className="text-right num whitespace-nowrap">{cop(suma(totalPesos))}</td>
                </tr>
              )}
            </tbody>
          </TablaScroll>
        </Panel>
      )}

      {porPais.map((p) => {
        const $ = (v: number) => dinero(v, p.cuenta);
        const sinCargar = p.suyas.filter((x) => !x.nomina && !x.operativos && x.publicidad);
        return (
          <Panel key={p.cuenta} titulo={`${infoCuenta(p.cuenta).bandera} ${infoCuenta(p.cuenta).nombre}`} detalle={`Montos en ${infoCuenta(p.cuenta).divisa}, mes completo.`} className="mt-3">
            {suma(p.local) ? (
              <TablaScroll>
                <thead><tr><th className="text-left">Mes</th>{COLS.map((c) => <th key={c.k} className="text-right">{c.nombre}</th>)}<th className="text-right">Total</th></tr></thead>
                <tbody>
                  {p.suyas.map((x) => (
                    <tr key={x.mes}>
                      <td className="font-medium whitespace-nowrap">{mesLargo(x.mes)} {x.mes.slice(0, 4)}</td>
                      {COLS.map((c) => <td key={c.k} className={`text-right num whitespace-nowrap ${x[c.k] ? "" : "text-muted"}`}>{$(x[c.k])}</td>)}
                      <td className="text-right num whitespace-nowrap font-semibold">{$(suma(x))}</td>
                    </tr>
                  ))}
                  {!per.unMes && (
                    <tr className="font-semibold">
                      <td>Total</td>{COLS.map((c) => <td key={c.k} className="text-right num whitespace-nowrap">{$(p.local[c.k])}</td>)}<td className="text-right num whitespace-nowrap">{$(suma(p.local))}</td>
                    </tr>
                  )}
                </tbody>
              </TablaScroll>
            ) : <Vacio>Sin gastos en {per.etiqueta}.</Vacio>}
            {p.suyas.some((x) => x.recargo > 0) && (
              <p className="text-xs text-amber mt-3">La publicidad ya incluye el {recargoNombre?.toLowerCase().replace("davivienda", "Davivienda")}: {p.suyas.filter((x) => x.recargo > 0).map((x) => `${mesLargo(x.mes)} ${$(x.recargo)}`).join(" · ")}.</p>
            )}
            {p.suyas.some((x) => x.iva > 0) && (
              <p className="text-xs text-amber mt-3">
                La publicidad ya incluye el IVA del 19 % que Meta cobró encima del gasto de los anuncios ({$(p.suyas.reduce((a, x) => a + x.iva, 0))}): {p.suyas.filter((x) => x.iva > 0).map((x) => `${mesLargo(x.mes)} ${$(x.iva)}`).join(" · ")}.
              </p>
            )}
            {sinCargar.length > 0 && (
              <p className="text-xs text-amber mt-3">Con publicidad pero sin nómina, operativos ni otros gastos cargados: {sinCargar.map((x) => mesLargo(x.mes)).join(", ")}.</p>
            )}
          </Panel>
        );
      })}
    </>
  );
}
