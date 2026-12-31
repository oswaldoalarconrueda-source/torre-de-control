import Link from "next/link";
import { createClient, exigirSocio } from "@/lib/supabase/server";
import { hoyBogota } from "@/lib/filtros";
import { infoCuenta, ordenCuenta } from "@/lib/paises";
import { kpiUtilidad } from "@/lib/datos";
import { Panel, TablaScroll, Vacio } from "@/components/ui";

// 📈 Utilidad (pedido del dueño, 25-dic-2026): la misma estructura del proyecto anterior para sacar las utilidades y lo que
// se reparten los socios. La moneda principal es el peso colombiano (dueño, 27-dic-2026; antes era el quetzal): reparto, saldos
// y acumulados van en pesos. Por período: utilidad de cada país en pesos, dólares, quetzales y la moneda de cada país con movimiento
// (lempiras, pesos dominicanos, colones; dueño, 30-dic-2026). La moneda propia va en negrita y las
// demás convertidas con la TRM del período), se reparte el 100 % (sin provisión desde el 27-dic-2026; provision_pct
// queda en 0 y sus renglones solo salen si algún período la usa), cuentas T por socio (le corresponde / retirado / saldo) y los dividendos pagados con su plataforma.
// Un período cerrado guarda su base congelada (no cambia aunque los datos se corrijan; la diferencia sale como alerta);
// uno abierto se calcula en vivo con el mismo PyG del Data Experience (kpi_utilidad). Solo dueño y socios.

type Socio = { socio: string; pct: number; asignado: number | null; nota: string | null };
type Periodo = {
  id: number; sociedad: string; nombre: string; desde: string; hasta: string; cerrado: boolean;
  base: Record<string, number> | null; usd_cop: number | null; usd_gtq: number | null; provision_pct: number;
  reparto: Socio[]; nota: string | null;
};
type Prestamo = { id: number; acreedor: string; fecha: string; tipo: "prestamo" | "abono" | "descuento"; concepto: string; monto: number };
type Dividendo = { id: number; periodo_id: number | null; fecha: string; socio: string; concepto: string; plataforma: string | null; moneda: string; monto: number };
type Trm = { usd_cop: number; usd_gtq: number; usd_crc: number; usd_hnl: number; usd_dop: number };

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const fecha = (d: string) => `${d.slice(8, 10)}-${MESES[Number(d.slice(5, 7)) - 1]}-${d.slice(0, 4)}`;
const SIMBOLO: Record<string, string> = { GTQ: "Q", USD: "$", COP: "$", CRC: "₡", HNL: "L", DOP: "RD$" };
const plata = (v: number, div: string) => {
  const dec = div === "USD" ? 2 : 0;
  const n = Math.abs(v).toLocaleString("es-CO", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  return `${v < 0 ? "−" : ""}${SIMBOLO[div] ?? div} ${n}`;
};
/** Pérdidas y saldos en contra en rojo, en todas las sociedades (dueño, 31-dic-2026). `si` es el color cuando no hay pérdida. */
const rojo = (v: number, si = "") => (v < -0.5 ? "text-red" : si);
const NOMBRE_MONEDA: Record<string, string> = { GTQ: "quetzales", COP: "pesos colombianos", USD: "dólares" };
const NOMBRE_COLUMNA: Record<string, string> = { COP: "Pesos (COP)", USD: "Dólares (USD)", GTQ: "Quetzales (GTQ)", HNL: "Lempiras (HNL)", DOP: "Pesos dominicanos (DOP)", CRC: "Colones (CRC)" };
/** Siempre salen estas tres; se suman las monedas propias de los países que tuvieron movimiento en el período. */
const BASE_COLUMNAS = ["COP", "USD", "GTQ"];
const MONEDAS = [...BASE_COLUMNAS, "HNL", "DOP", "CRC"];
// La nómina y casi todas las aplicaciones se cargan en un solo país por sociedad, así que lo que falta se mira en la sociedad
// completa, no país por país. Valka no tiene nómina desde el 16-ago-2026.
const SIN_NOMINA_DESDE: Record<string, string> = { Valka: "2026-08-16" };
/** Moneda principal: en ella se reparte, se lleva el saldo de cada socio y se acumula. */
const PRINCIPAL = "COP" as const;
// Regla del dueño (27-dic-2026): él paga la pauta con sus tarjetas y el banco le cobra el 4x1000 al sacar esa plata. La sociedad
// lo cubre completo: 0,4 % de toda la pauta, desde agosto de 2026 (no lo que el banco haya cobrado en cada pago). Desde el
// 28-dic-2026 también el de las aplicaciones, que se pagan con las mismas tarjetas, en su propio renglón.
const GMF_PAUTA = 0.004;
const GMF_DESDE = "2026-08-01";
// Como en el proyecto anterior: Guatemala, Ecuador y Colombia (en el orden en que empezaron a vender), luego Costa Rica.
const ORDEN_UTILIDAD = ["TIENDA_GT", "TIENDA_EC", "TIENDA_CO", "TIENDA_CR"];

export default async function UtilidadPage({ searchParams }: PageProps<"/utilidad">) {
  await exigirSocio();
  const sp = await searchParams;
  const supabase = await createClient();
  const hoy = hoyBogota();

  // La sociedad que se está viendo: la de las tiendas visibles.
  const { data: vis } = await supabase.rpc("app_cuentas_visibles", { p_modulo: "resumen" });
  const visibles = (vis as string[] | null) ?? [];
  const { data: cuentasData } = await supabase.from("effi_accounts").select("slug, sociedad, divisa").in("slug", visibles.length ? visibles : ["-"]);
  const sociedades = [...new Set((cuentasData ?? []).map((c) => c.sociedad as string))];
  const sociedad = sociedades.includes("Joalix AA Group") ? "Joalix AA Group" : sociedades[0];
  const cuentas = (cuentasData ?? []).filter((c) => c.sociedad === sociedad).map((c) => c.slug as string)
    .sort((a, b) => (ORDEN_UTILIDAD.indexOf(a) + 1 || 99) - (ORDEN_UTILIDAD.indexOf(b) + 1 || 99) || ordenCuenta(a) - ordenCuenta(b));

  const [{ data: perData }, { data: divData }, { data: extraData }, { data: prestamoData }] = await Promise.all([
    supabase.from("app_utilidad_periodos").select("*").eq("sociedad", sociedad ?? "-").order("desde"),
    supabase.from("app_dividendos").select("id, periodo_id, fecha, socio, concepto, plataforma, moneda, monto").eq("sociedad", sociedad ?? "-").order("fecha"),
    // Cobros de Meta sin cuenta publicitaria que cubre la sociedad («Error Meta», 27-dic-2026).
    supabase.from("app_pub_extras").select("tarjeta, mes, concepto, nota, cobros, monto").eq("sociedad", sociedad ?? "-").order("mes"),
    // Lo que un socio le prestó a la sociedad y lo que se le ha abonado (dueño, 31-dic-2026).
    supabase.from("app_prestamos").select("id, acreedor, fecha, tipo, concepto, monto").eq("sociedad", sociedad ?? "-").order("fecha").order("id"),
  ]);
  const periodos = ((perData ?? []) as Periodo[]).map((p) => ({ ...p, provision_pct: Number(p.provision_pct) }));
  // El «4x1000 a favor» va siempre de último en su período (dueño, 30-dic-2026).
  const alFinal = (d: Dividendo) => Number(d.concepto === "4x1000 a favor");
  const dividendos = ((divData ?? []) as Dividendo[]).map((d) => ({ ...d, monto: Number(d.monto) }))
    .sort((a, b) => alFinal(a) - alFinal(b) || a.fecha.localeCompare(b.fecha) || a.id - b.id);

  const encabezado = (
    <header className="mb-5">
      <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">📈 Utilidad</h1>
      <p className="text-sm text-muted mt-1.5">
        Reparto entre socios · moneda principal: peso colombiano. Utilidad de cada país en su moneda, en pesos, en dólares y en quetzales (la moneda propia en negrita; las demás son un
        supuesto con la TRM del período). Se reparte el 100 %: cuentas T por socio con lo que le corresponde, lo que ya retiró y el saldo.
      </p>
    </header>
  );
  if (!periodos.length) return <>{encabezado}<Vacio>Esta sociedad todavía no tiene períodos de utilidad.</Vacio></>;

  const pedido = Number(sp.p);
  const periodo = periodos.find((p) => p.id === pedido) ?? periodos[0];

  // Todos los períodos se calculan en vivo con el PyG del Centro de Control (kpi_utilidad), también los ya repartidos
  // (decisión del dueño, 25-dic-2026: julio + agosto con el cálculo nuevo, no con la base del proyecto anterior). Lo que
  // se retiró de más o de menos en cada reparto no se corrige: se va acumulando en el saldo de cada socio.
  const [{ data: trmData }, { data: cierreData }] = await Promise.all([
    supabase.from("app_trm_dia").select("fecha, usd_cop, usd_gtq, usd_crc, usd_hnl, usd_dop").gte("fecha", periodos[0].desde).lte("fecha", hoy),
    // Pedidos despachados y pedidos ya terminados en plata, por mes (dueño, 30-dic-2026).
    supabase.rpc("utilidad_cierre", { p_cuentas: cuentas, p_desde: periodos[0].desde, p_hasta: hoy }),
  ]);
  const cierreMes = Object.entries((cierreData as Record<string, { total: number; cerrados: number }> | null) ?? {});
  // Hacia abajo y con dos decimales: solo dice 100 % cuando de verdad no falta ningún pedido.
  const cierrePct = (desde: string, hasta: string) => {
    const xs = cierreMes.filter(([m]) => m >= desde.slice(0, 7) && m <= hasta.slice(0, 7)).map(([, v]) => v);
    const total = xs.reduce((a, x) => a + x.total, 0);
    return total ? Math.floor((xs.reduce((a, x) => a + x.cerrados, 0) * 10000) / total) / 100 : null;
  };
  // Los retiros en otra moneda pasan a pesos con la tasa del día en que salieron (decisión del dueño, 27-dic-2026), no con
  // el promedio del período. Salen de wallets en su propia moneda, así que Effi no les aplica ninguna tasa de cambio.
  const tasaDelDia = (f: string, div: string) => {
    const x = (trmData ?? []).filter((t) => t.fecha <= f && Number(t.usd_gtq) > 0).reduce<NonNullable<typeof trmData>[number] | null>((a, t) => (!a || t.fecha > a.fecha ? t : a), null);
    const porUsd: Record<string, number> = x ? { USD: 1, COP: Number(x.usd_cop), GTQ: Number(x.usd_gtq), CRC: Number(x.usd_crc), HNL: Number(x.usd_hnl), DOP: Number(x.usd_dop) } : {};
    return div === PRINCIPAL ? 1 : porUsd[PRINCIPAL] / porUsd[div]; // pesos por cada unidad de esa moneda
  };
  const retiroCop = (d: Dividendo) => d.monto * tasaDelDia(d.fecha, d.moneda);
  const calcular = async (per: Periodo) => {
    const hastaReal = per.hasta > hoy ? hoy : per.hasta;
    // TRM del período: la guardada (si se fijó una) o el promedio diario del período.
    const dias = (trmData ?? []).filter((r) => r.fecha >= per.desde && r.fecha <= hastaReal);
    const prom = (k: keyof Trm) => {
      const v = dias.map((r) => Number(r[k])).filter((x) => x > 0);
      return v.length ? v.reduce((x, y) => x + y, 0) / v.length : 0;
    };
    const trm: Trm = { usd_cop: Number(per.usd_cop) || prom("usd_cop"), usd_gtq: Number(per.usd_gtq) || prom("usd_gtq"), usd_crc: prom("usd_crc"), usd_hnl: prom("usd_hnl"), usd_dop: prom("usd_dop") };
    const porUsd: Record<string, number> = { USD: 1, COP: trm.usd_cop, GTQ: trm.usd_gtq, CRC: trm.usd_crc, HNL: trm.usd_hnl, DOP: trm.usd_dop };
    const convertir = (v: number, de: string, a: string) => (porUsd[de] && porUsd[a] ? (v / porUsd[de]) * porUsd[a] : NaN);
    const [vivos, pautaR] = await Promise.all([
      Promise.all(cuentas.map((c) => kpiUtilidad(c, per.desde, per.hasta, "ambas"))),
      supabase.from("app_publicidad_diaria").select("monto_cop").in("cuenta", cuentas.length ? cuentas : ["-"])
        .gte("fecha", per.desde > GMF_DESDE ? per.desde : GMF_DESDE).lte("fecha", hastaReal),
    ]);
    const filas = cuentas.map((c, i) => {
      const info = infoCuenta(c);
      const k = vivos[i].data;
      const valor = Number(k?.utilidad_neta ?? 0) || null;
      return { c, info, valor, error: vivos[i].error };
    });
    const hayGasto = (tipo: "admin" | "operativo" | "apps") => vivos.some((v) => Number(v.data?.gastos[tipo].total ?? 0) !== 0);
    const nominaAplica = !(SIN_NOMINA_DESDE[per.sociedad] && per.desde >= SIN_NOMINA_DESDE[per.sociedad]);
    const faltaGastos = filas.some((f) => f.valor !== null) && !filas.some((f) => f.error)
      ? [nominaAplica && !hayGasto("admin") && "nómina", !hayGasto("operativo") && "gastos operativos", !hayGasto("apps") && "aplicaciones"].filter(Boolean) as string[] : [];
    const conValor = filas.filter((f) => f.valor !== null);
    const pautaCop = (pautaR.data ?? []).reduce((x, g) => x + Number(g.monto_cop), 0);
    const gmfCop = Math.round(pautaCop * GMF_PAUTA);
    // Solo las pagadas con tarjeta: las que salieron de la relación de efectivo no pasan por el banco del dueño.
    const appsCop = filas.reduce((x, f, i) => x + (vivos[i].data?.gastos.apps.detalle ?? [])
      .filter((g) => g.mes >= GMF_DESDE.slice(0, 7) && !/\(efectivo\)$/.test(g.concepto)).reduce((y, g) => y + convertir(Number(g.monto), f.info.divisa, "COP"), 0), 0);
    const gmfAppsCop = Math.round(appsCop * GMF_PAUTA) || 0;
    // El recargo de la tarjeta (Davivienda, 2 %) ya viene restado: es parte de la publicidad de cada país (dueño, 27-dic-2026).
    const recs = vivos.flatMap((v) => v.data?.publicidad.recargos ?? []);
    const recargos = [...new Set(recs.map((x) => x.tarjeta))].map((t) => {
      const xs = recs.filter((x) => x.tarjeta === t);
      return { tarjeta: t, nombre: xs[0].nombre, cop: xs.reduce((a, x) => a + x.cop, 0) };
    });
    const exs = (extraData ?? []).filter((x) => x.mes >= per.desde && x.mes <= per.hasta);
    const extras = [...new Set(exs.map((x) => String(x.concepto)))].map((concepto) => {
      const xs = exs.filter((x) => x.concepto === concepto);
      return { concepto, nota: xs[0].nota as string | null, tarjetas: [...new Set(xs.map((x) => String(x.tarjeta)))], cobros: xs.reduce((a, x) => a + Number(x.cobros), 0), cop: xs.reduce((a, x) => a + Number(x.monto), 0) };
    });
    const costosPautaCop = gmfCop + gmfAppsCop + extras.reduce((a, x) => a + x.cop, 0);
    const gmf = Object.fromEntries(MONEDAS.map((d) => [d, convertir(gmfCop, "COP", d)])) as Record<string, number>;
    const tot = Object.fromEntries(MONEDAS.map((d) => [d, conValor.reduce((x, f) => x + convertir(f.valor!, f.info.divisa, d), 0) - (costosPautaCop ? convertir(costosPautaCop, "COP", d) : 0)])) as Record<string, number>;
    const factorProv = per.provision_pct / 100;
    // Cuentas T por socio, en la moneda principal.
    const divs = dividendos.filter((d) => d.periodo_id === per.id);
    const aRepartir = tot[PRINCIPAL] * (1 - factorProv);
    const socios = per.reparto.map((s) => {
      const pagos = divs.filter((d) => d.socio === s.socio);
      const retirado = pagos.reduce((x, d) => x + retiroCop(d), 0);
      const corresponde = aRepartir * (Number(s.pct) / 100);
      return { ...s, pagos, retirado, corresponde, saldo: corresponde - retirado };
    });
    return { per, trm, convertir, filas, faltaGastos, tot, pautaCop, gmfCop, gmf, appsCop, gmfAppsCop, recargos, extras, factorProv, divs, aRepartir, socios, pagado: divs.reduce((x, d) => x + retiroCop(d), 0) };
  };
  const calculos = await Promise.all(periodos.map(calcular));
  const actual = calculos.find((x) => x.per.id === periodo.id)!;
  const { trm, filas, tot, factorProv, socios } = actual;
  // Un país sin movimiento en el período no sale en la lista (dueño, 30-dic-2026). Si falló el cálculo sí sale, para que se note.
  const conMovimiento = filas.filter((f) => f.valor !== null || f.error);
  const visiblesPeriodo = conMovimiento.length ? conMovimiento : filas;
  const columnas = MONEDAS.filter((d) => BASE_COLUMNAS.includes(d) || filas.some((f) => f.valor !== null && f.info.divisa === d));
  const divPeriodo = actual.divs;
  // Saldo acumulado de cada socio hasta el período elegido (incluido) y en total.
  const nombresSocios = [...new Set(periodos.flatMap((p) => p.reparto.map((s) => s.socio)))];
  const acumulado = (hasta: string) => Object.fromEntries(nombresSocios.map((n) => {
    const xs = calculos.filter((x) => x.per.desde <= hasta).flatMap((x) => x.socios.filter((s) => s.socio === n));
    const corresponde = xs.reduce((a, s) => a + s.corresponde, 0), retirado = xs.reduce((a, s) => a + s.retirado, 0);
    return [n, { corresponde, retirado, saldo: corresponde - retirado }];
  }));
  const acumPeriodo = acumulado(periodo.desde);
  const acumTotal = acumulado("9999-12-31");
  const totalPagado = calculos.reduce((a, x) => a + x.pagado, 0);

  // Préstamos a la sociedad: son una deuda aparte, no tocan la utilidad ni el reparto.
  const prestamos = ((prestamoData ?? []) as Prestamo[]).map((x) => ({ ...x, monto: Number(x.monto) }));
  const sumaPrestamo = (t: Prestamo["tipo"]) => prestamos.filter((x) => x.tipo === t).reduce((a, x) => a + x.monto, 0);
  const saldoPrestamo = sumaPrestamo("prestamo") - sumaPrestamo("abono") - sumaPrestamo("descuento");
  const saldosPrestamo = prestamos.reduce<number[]>((a, x) => [...a, (a.at(-1) ?? 0) + (x.tipo === "prestamo" ? x.monto : -x.monto)], []);
  const acreedores = [...new Set(prestamos.map((x) => x.acreedor))].join(" y ");
  const ganado = calculos.filter((x) => x.aRepartir > 0).reduce((a, x) => a + x.aRepartir, 0);
  const perdido = calculos.filter((x) => x.aRepartir < 0).reduce((a, x) => a + x.aRepartir, 0);

  const tasaTexto = (d: Dividendo) => `$ ${tasaDelDia(d.fecha, d.moneda).toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const celda = (v: number, div: string, propia: boolean, resultado = false) => (
    <td key={div} className={`num whitespace-nowrap ${propia ? "font-semibold" : ""} ${resultado ? rojo(v, propia ? "" : "text-muted") : propia ? "" : "text-muted"}`}>{propia ? "" : "≈ "}{plata(v, div)}</td>
  );
  const trmTexto = `US$1 = $ ${trm.usd_cop.toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} COP · US$1 = Q ${trm.usd_gtq.toLocaleString("es-CO", { maximumFractionDigits: 4 })}${([["HNL", trm.usd_hnl], ["DOP", trm.usd_dop], ["CRC", trm.usd_crc]] as const).filter(([d, v]) => v && columnas.includes(d)).map(([d, v]) => ` · US$1 = ${SIMBOLO[d]} ${v.toLocaleString("es-CO", { maximumFractionDigits: 2 })}`).join("")}`;

  return (
    <>
      {encabezado}

      {/* Cuentas claras (dueño, 31-dic-2026): utilidad, socios y préstamo en un solo vistazo, para explicárselo al socio. */}
      {prestamos.length > 0 && (
        <Panel titulo={`Cuentas de ${sociedad} · desde ${periodos[0].nombre.toLowerCase()} hasta hoy`} detalle="Todo en pesos colombianos. La utilidad, lo de cada socio y el préstamo son tres cuentas distintas: el préstamo es una deuda de la sociedad, no resta en la utilidad ni es parte del reparto." className="mb-3">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <Cuenta titulo="1. Utilidades y pérdidas" total="Resultado" valor={ganado + perdido}
              filas={[["Meses con utilidad", ganado], ["Meses con pérdida", perdido]]} />
            <div className="rounded-lg border border-line p-3 text-sm min-w-0">
              <h3 className="font-semibold mb-2">2. Cuentas de los socios</h3>
              {nombresSocios.map((n) => {
                const a = acumTotal[n];
                return (
                  <div key={n} className="border-t border-line py-1.5">
                    <div className="flex justify-between gap-3 text-xs"><span className="text-muted">{n}: le corresponde</span><span className={`num whitespace-nowrap ${rojo(a.corresponde)}`}>{plata(a.corresponde, PRINCIPAL)}</span></div>
                    <div className="flex justify-between gap-3 text-xs"><span className="text-muted">Ya retiró</span><span className="num whitespace-nowrap">{plata(a.retirado, PRINCIPAL)}</span></div>
                    <div className="flex justify-between gap-3 font-semibold"><span>{a.saldo < -0.5 ? "Retiró de más" : "Le queda"}</span><span className={`num whitespace-nowrap ${rojo(a.saldo)}`}>{plata(Math.abs(a.saldo), PRINCIPAL)}</span></div>
                  </div>
                );
              })}
            </div>
            <Cuenta titulo={`3. Préstamo de ${acreedores}`} total={`${sociedad} le debe a ${acreedores}`} valor={saldoPrestamo}
              filas={[...prestamos.filter((x) => x.tipo === "prestamo").map((x): [string, number] => [`Prestó el ${fecha(x.fecha)}`, x.monto]), ["Abonos recibidos", -sumaPrestamo("abono")], ["Descuentos", -sumaPrestamo("descuento")]]} />
          </div>
          <h3 className="font-semibold text-sm mt-4 mb-1">Movimientos del préstamo</h3>
          <TablaScroll>
            <thead><tr><th className="text-left">Fecha</th><th className="text-left">Concepto</th><th className="text-right">Prestó</th><th className="text-right">Abonó</th><th className="text-right">Saldo</th></tr></thead>
            <tbody>
              {prestamos.map((x, i) => (
                <tr key={x.id}>
                  <td className="whitespace-nowrap">{fecha(x.fecha)}</td><td className="min-w-40 whitespace-normal">{x.concepto}</td>
                  <td className="num whitespace-nowrap">{x.tipo === "prestamo" ? plata(x.monto, PRINCIPAL) : "—"}</td>
                  <td className="num whitespace-nowrap">{x.tipo === "prestamo" ? "—" : plata(x.monto, PRINCIPAL)}</td>
                  <td className="num whitespace-nowrap font-semibold">{plata(saldosPrestamo[i], PRINCIPAL)}</td>
                </tr>
              ))}
            </tbody>
          </TablaScroll>
        </Panel>
      )}

      {/* Períodos */}
      <div className="flex flex-wrap gap-2 mb-4">
        {periodos.map((p) => (
          <Link key={p.id} href={`?p=${p.id}`} scroll={false}
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${p.id === periodo.id ? "bg-blue text-white border-blue" : "border-line hover:bg-tinte/5"}`}>
            {p.cerrado ? "🔒 " : ""}{p.nombre}
          </Link>
        ))}
      </div>

      <Panel
        titulo={`${periodo.nombre} — utilidad por país`}
        detalle={periodo.cerrado ? "Período ya repartido: se recalcula en vivo con el Centro de Control; lo que se retiró de más o de menos queda en el saldo acumulado de cada socio." : `Período abierto: se recalcula en vivo cada vez que entran guías y movimientos${periodo.hasta > hoy ? ` (corte a hoy, ${fecha(hoy)})` : ""}.`}
        className="mb-3"
      >
        <TablaScroll>
          <thead>
            <tr><th className="text-left">País</th>{columnas.map((d) => <th key={d} className="text-right">{NOMBRE_COLUMNA[d]}</th>)}</tr>
          </thead>
          <tbody>
            {visiblesPeriodo.map((f) => (
              <tr key={f.c}>
                <td className="whitespace-nowrap">
                  {f.info.bandera} {f.info.nombre}
                  {f.valor !== null && !BASE_COLUMNAS.includes(f.info.divisa) && <span className={`sm:hidden block text-xs font-semibold ${rojo(f.valor)}`}>({plata(f.valor, f.info.divisa)})</span>}
                  {f.valor === null && <span className="sm:ml-1.5 max-sm:block max-sm:whitespace-normal text-xs text-muted">sin ventas en el período</span>}
                </td>
                {f.valor === null
                  ? columnas.map((d) => <td key={d} className="num text-muted">—</td>)
                  : columnas.map((d) => celda(actual.convertir(f.valor!, f.info.divisa, d), d, f.info.divisa === d, true))}
              </tr>
            ))}
            {actual.gmfCop > 0 && (
              <tr>
                <td className="max-sm:whitespace-normal max-sm:min-w-32 max-sm:max-w-40">
                  <Link href={`/pagos-publicidad?p=${periodo.desde.slice(5, 7) === "07" ? "jul-ago" : periodo.desde.slice(0, 7)}`} className="underline-offset-2 hover:underline">4x1000 de la pauta</Link>
                  <span className="sm:ml-1.5 max-sm:block max-sm:whitespace-normal text-xs text-muted">0,4 % de {plata(actual.pautaCop, "COP")} COP; lo cubre la sociedad</span>
                </td>
                {columnas.map((d) => celda(-actual.gmf[d], d, d === "COP"))}
              </tr>
            )}
            {actual.gmfAppsCop > 0 && (
              <tr>
                <td className="max-sm:whitespace-normal max-sm:min-w-32 max-sm:max-w-40">
                  4x1000 de las aplicaciones
                  <span className="sm:ml-1.5 max-sm:block max-sm:whitespace-normal text-xs text-muted">0,4 % de {plata(actual.appsCop, "COP")} COP; lo cubre la sociedad</span>
                </td>
                {columnas.map((d) => celda(-actual.convertir(actual.gmfAppsCop, "COP", d), d, d === "COP"))}
              </tr>
            )}
            {actual.extras.map((x) => (
              <tr key={x.concepto}>
                <td className="max-sm:whitespace-normal max-sm:min-w-32 max-sm:max-w-40">
                  <Link href={`/pagos-publicidad?p=${periodo.desde.slice(5, 7) === "07" ? "jul-ago" : periodo.desde.slice(0, 7)}`} className="underline-offset-2 hover:underline">{x.concepto}</Link>
                  <span className="sm:ml-1.5 max-sm:block max-sm:whitespace-normal text-xs text-muted">{x.tarjetas.map((t) => `····${t}`).join(" y ")}, {x.cobros} {x.cobros === 1 ? "cobro" : "cobros"}{x.nota ? `; ${x.nota}` : ""}</span>
                </td>
                {columnas.map((d) => celda(-actual.convertir(x.cop, "COP", d), d, d === "COP"))}
              </tr>
            ))}
            <tr className="font-semibold border-t border-line">
              <td className="max-sm:whitespace-normal max-sm:max-w-40">Utilidad total (100 %)</td>
              {columnas.map((d) => <td key={d} className={`num whitespace-nowrap ${rojo(tot[d])}`}>≈ {plata(tot[d], d)}</td>)}
            </tr>
            {periodo.provision_pct > 0 && <tr className="text-muted">
              <td>Provisión {periodo.provision_pct} % — imprevistos (no se reparte)</td>
              {columnas.map((d) => <td key={d} className="num whitespace-nowrap">{plata(-tot[d] * factorProv, d)}</td>)}
            </tr>}
            <tr className="font-semibold">
              <td>A repartir ({100 - periodo.provision_pct} %)</td>
              {columnas.map((d) => <td key={d} className={`num whitespace-nowrap ${rojo(tot[d], "text-green")}`}>≈ {plata(tot[d] * (1 - factorProv), d)}</td>)}
            </tr>
          </tbody>
        </TablaScroll>
        <p className="text-xs text-muted mt-3">
          En negrita va la cifra real (la moneda propia de cada país). Las cifras con ≈ son un supuesto: se convierten con la TRM {periodo.usd_cop ? "fijada para el período" : "promedio del período"}: {trmTexto}.
          {periodo.nota ? ` ${periodo.nota}` : ""}
        </p>
        {actual.recargos.length > 0 && (
          <p className="text-xs text-muted mt-2">
            La utilidad de cada país ya tiene restado en su publicidad: {actual.recargos.map((x) => `${x.nombre.toLowerCase().replace("davivienda", "Davivienda")} (····${x.tarjeta}), ${plata(x.cop, "COP")} COP`).join(" · ")}.
          </p>
        )}
        {filas.some((f) => f.error) && <p className="text-xs text-red mt-2">No se pudo calcular: {filas.filter((f) => f.error).map((f) => f.info.nombre).join(", ")}.</p>}
        {actual.faltaGastos.length > 0 && (
          <p className="text-xs text-amber mt-2">
            En este período todavía no se ha cargado: {actual.faltaGastos.join(", ")}. Cuando se cargue, la utilidad va a bajar.
          </p>
        )}
      </Panel>

      {/* Cuentas T por socio */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
        {socios.map((s) => (
          <section key={s.socio} className="card p-4 sm:p-5 min-w-0">
            <h2 className="font-display text-base font-semibold tracking-tight text-center uppercase">{s.socio}</h2>
            <p className="text-center text-xs text-muted mb-3">{s.pct} % de lo que se reparte{periodo.cerrado ? " · ya repartido" : " · estimado en vivo"}</p>
            <div className="grid grid-cols-2 border-t border-line text-sm">
              <div className="border-r border-line p-2">
                <div className="text-center text-xs font-semibold text-muted mb-2">DEBE · retirado</div>
                {s.pagos.length ? s.pagos.map((d) => (
                  <div key={d.id} className="flex flex-wrap justify-between gap-x-2 text-xs py-0.5"><span className="text-muted whitespace-nowrap">{fecha(d.fecha)}</span><span className="num whitespace-nowrap ml-auto">{plata(d.monto, d.moneda)}</span></div>
                )) : <div className="text-center text-xs text-muted">—</div>}
              </div>
              <div className="p-2">
                <div className="text-center text-xs font-semibold text-muted mb-2">HABER · le corresponde</div>
                <div className="flex flex-wrap justify-between gap-x-2 text-xs py-0.5"><span className="text-muted">Utilidad {periodo.nombre.toLowerCase()}</span><span className={`num whitespace-nowrap ml-auto ${rojo(s.corresponde)}`}>{plata(s.corresponde, PRINCIPAL)}</span></div>
              </div>
            </div>
            <div className="flex justify-between gap-3 border-t border-line pt-2 mt-1 text-sm font-semibold">
              <span>{s.saldo > 0.5 ? "Saldo por retirar" : s.saldo < -0.5 ? (s.corresponde < 0 ? (s.retirado > 0 ? "Retiros + su parte de la pérdida" : "Su parte de la pérdida") : "Retirado de más") : "Saldo"}</span>
              <span className={`whitespace-nowrap ${s.saldo < -0.5 ? "text-red" : ""}`}>{plata(Math.abs(s.saldo) < 0.5 ? 0 : s.saldo, PRINCIPAL)}</span>
            </div>
            {s.nota && <p className="text-xs text-muted mt-1">{s.nota}</p>}
            {/* Paso a paso (pedido del dueño, 27-dic-2026): de dónde sale el saldo cuando hay retiros en varias monedas. */}
            <div className="mt-3 rounded-lg border border-line bg-tinte/[0.03] px-3 py-2 text-xs">
              <div className="font-semibold mb-1">Cómo se llega a este saldo</div>
              <div className="flex justify-between gap-3 py-1">
                <span className="text-muted min-w-0">Le corresponde: {s.pct} % de <span className={rojo(actual.aRepartir)}>{plata(actual.aRepartir, PRINCIPAL)}</span></span>
                <span className={`num whitespace-nowrap ${rojo(s.corresponde)}`}>{plata(s.corresponde, PRINCIPAL)}</span>
              </div>
              {[...new Set(s.pagos.filter((d) => !alFinal(d)).map((d) => d.moneda))].map((m) => {
                const xs = s.pagos.filter((d) => d.moneda === m && !alFinal(d));
                return (
                  <div key={m} className="flex justify-between gap-3 py-1 border-t border-dashed border-line">
                    <span className="text-muted min-w-0">
                      Retiró en {NOMBRE_MONEDA[m] ?? m}: {xs.length} {xs.length === 1 ? "pago" : "pagos"}
                      {m !== PRINCIPAL && xs.map((d) => (
                        <span key={d.id} className="block mt-0.5">{fecha(d.fecha)}: <span className="num text-[var(--text)]">{plata(d.monto, m)} × {tasaTexto(d)} = {plata(retiroCop(d), PRINCIPAL)}</span></span>
                      ))}
                    </span>
                    <span className="num whitespace-nowrap">− {plata(xs.reduce((a, d) => a + retiroCop(d), 0), PRINCIPAL)}</span>
                  </div>
                );
              })}
              {/* El 4x1000 que se le reconoce al socio no es un retiro: va en su propio renglón, sumando a su favor. */}
              {s.pagos.filter((d) => alFinal(d)).map((d) => (
                <div key={d.id} className="flex justify-between gap-3 py-1 border-t border-dashed border-line">
                  <span className="text-muted min-w-0">{d.concepto}</span>
                  <span className="num whitespace-nowrap">+ {plata(-retiroCop(d), PRINCIPAL)}</span>
                </div>
              ))}
              {s.pagos.some((d) => d.moneda !== PRINCIPAL) && <div className="pb-1 text-muted">Tasa del día de cada retiro: cuántos pesos valía Q 1 o US$ 1.</div>}
              {!s.pagos.some((d) => !alFinal(d)) && <div className="py-1 border-t border-dashed border-line text-muted">No ha retirado nada de este período.</div>}
              <div className="flex justify-between gap-3 py-1 border-t border-line font-semibold">
                <span>{s.saldo < -0.5 ? (s.corresponde < 0 ? "Queda en contra" : "Retiró de más") : "Le queda"}</span>
                <span className="text-right"><span className={`num whitespace-nowrap ${rojo(s.saldo)}`}>{plata(Math.abs(s.saldo) < 0.5 ? 0 : s.saldo, PRINCIPAL)}</span><span className="block num font-normal text-muted">≈ {plata((Math.abs(s.saldo) < 0.5 ? 0 : s.saldo) / tasaDelDia(hoy, "GTQ"), "GTQ")} a la tasa de hoy</span></span>
              </div>
            </div>
            {acumPeriodo[s.socio] && periodos[0].id !== periodo.id && (
              <div className="flex justify-between gap-3 border-t border-line pt-2 mt-2 text-xs">
                <span className="text-muted">Saldo acumulado desde {periodos[0].nombre.toLowerCase()} hasta este período</span>
                <span className={`num whitespace-nowrap font-semibold ${acumPeriodo[s.socio].saldo < -0.5 ? "text-red" : ""}`}>{plata(acumPeriodo[s.socio].saldo, PRINCIPAL)}</span>
              </div>
            )}
          </section>
        ))}
      </div>

      {/* Dividendos del período */}
      <Panel titulo={`Dividendos pagados · ${periodo.nombre}`} detalle="Cada pago en su moneda y cuánto valía en pesos con la tasa del día en que salió. La columna Plataforma dice de qué wallet salió." className="mb-3">
        {divPeriodo.length ? (
          <TablaScroll>
            <thead><tr><th className="text-left">Fecha</th><th className="text-left">Concepto</th><th className="text-left">Socio</th><th className="text-left">Plataforma</th><th className="text-right">Monto</th><th className="text-right">En pesos</th></tr></thead>
            <tbody>
              {divPeriodo.map((d) => (
                <tr key={d.id}>
                  <td className="whitespace-nowrap">{fecha(d.fecha)}</td><td>{d.concepto}</td><td className="whitespace-nowrap">{d.socio}</td>
                  <td>{d.plataforma && <span className="rounded bg-tinte/10 px-1.5 py-0.5 text-[11px] font-semibold">{d.plataforma}</span>}</td>
                  <td className="num whitespace-nowrap">{plata(d.monto, d.moneda)}</td>
                  <td className="num whitespace-nowrap">{plata(retiroCop(d), PRINCIPAL)}{d.moneda !== PRINCIPAL && <span className="block text-[11px] text-muted">a {tasaTexto(d)} por {SIMBOLO[d.moneda] ?? d.moneda} 1</span>}</td>
                </tr>
              ))}
              <tr className="font-semibold border-t border-line"><td colSpan={5}>Total pagado</td><td className="num whitespace-nowrap">{divPeriodo.some((d) => d.moneda !== PRINCIPAL) ? "≈ " : ""}{plata(actual.pagado, PRINCIPAL)}</td></tr>
            </tbody>
          </TablaScroll>
        ) : <Vacio>Todavía no hay dividendos pagados de este período.</Vacio>}
      </Panel>

      {/* Todos los períodos: lo acumulado */}
      <Panel titulo="Todos los períodos · acumulado" detalle="En pesos colombianos. Por período: lo que se reparte, lo que le corresponde a cada socio y lo que ha retirado. El saldo se va acumulando de un período a otro. Toca un período para ver su detalle.">
        <TablaScroll>
          <thead>
            <tr>
              <th className="text-left">Período</th><th className="text-right">A repartir</th>
              {nombresSocios.map((n) => <th key={n} className="text-right">{n}<br /><span className="font-normal">le corresponde / retirado</span></th>)}
              <th className="text-right">Mes<br /><span className="font-normal">cerrado</span></th>
            </tr>
          </thead>
          <tbody>
            {calculos.map((x) => (
              <tr key={x.per.id} className={x.per.id === periodo.id ? "bg-tinte/5" : ""}>
                <td className="whitespace-nowrap"><Link href={`?p=${x.per.id}`} scroll={false} className="underline-offset-2 hover:underline">{x.per.cerrado ? "🔒 " : ""}{x.per.nombre}</Link></td>
                <td className={`num whitespace-nowrap ${rojo(x.aRepartir)}`}>{plata(x.aRepartir, PRINCIPAL)}</td>
                {nombresSocios.map((n) => {
                  const so = x.socios.find((s) => s.socio === n);
                  return <td key={n} className="num whitespace-nowrap">{so ? <><span className={rojo(so.corresponde)}>{plata(so.corresponde, PRINCIPAL)}</span> <span className="text-muted">/ {so.retirado ? plata(so.retirado, PRINCIPAL) : "—"}</span></> : "—"}</td>;
                })}
                <Cierre pct={cierrePct(x.per.desde, x.per.hasta)} enCurso={x.per.hasta >= hoy} />
              </tr>
            ))}
            <tr className="font-semibold border-t border-line">
              <td>Total</td>
              <td className={`num whitespace-nowrap ${rojo(calculos.reduce((a, x) => a + x.aRepartir, 0))}`}>{plata(calculos.reduce((a, x) => a + x.aRepartir, 0), PRINCIPAL)}</td>
              {nombresSocios.map((n) => <td key={n} className="num whitespace-nowrap"><span className={rojo(acumTotal[n].corresponde)}>{plata(acumTotal[n].corresponde, PRINCIPAL)}</span> <span className="text-muted">/ {plata(acumTotal[n].retirado, PRINCIPAL)}</span></td>)}
              <Cierre pct={cierrePct(periodos[0].desde, hoy)} />
            </tr>
            <tr className="font-semibold">
              <td colSpan={2}>Saldo acumulado por retirar</td>
              {nombresSocios.map((n) => <td key={n} className={`num whitespace-nowrap ${acumTotal[n].saldo < -0.5 ? "text-red" : "text-green"}`}>{plata(acumTotal[n].saldo, PRINCIPAL)}</td>)}
              <td />
            </tr>
          </tbody>
        </TablaScroll>
        <p className="text-xs text-muted mt-3">Total dividendos pagados: {plata(totalPagado, PRINCIPAL)}. Los períodos abiertos son un estimado en vivo: cambian cuando entran guías, movimientos y gastos. «Mes cerrado» es la parte de los pedidos despachados que ya terminó en plata: entregados y pagados, o devueltos con el flete ya descontado.</p>
      </Panel>
    </>
  );
}

/** Una de las cuentas del resumen: sus renglones y el total. */
function Cuenta({ titulo, filas, total, valor }: { titulo: string; filas: [string, number][]; total: string; valor: number }) {
  return (
    <div className="rounded-lg border border-line p-3 text-sm min-w-0">
      <h3 className="font-semibold mb-2">{titulo}</h3>
      {filas.filter(([, v]) => v).map(([t, v]) => (
        <div key={t} className="flex justify-between gap-3 border-t border-line py-1.5 text-xs"><span className="text-muted">{t}</span><span className="num whitespace-nowrap">{plata(v, PRINCIPAL)}</span></div>
      ))}
      <div className="flex justify-between gap-3 border-t border-line pt-1.5 font-semibold"><span>{total}</span><span className={`num whitespace-nowrap ${rojo(valor)}`}>{plata(valor, PRINCIPAL)}</span></div>
    </div>
  );
}

/** Qué parte de los pedidos del período ya está cerrada. */
function Cierre({ pct, enCurso }: { pct: number | null; enCurso?: boolean }) {
  if (pct === null) return <td className="num">—</td>;
  const lleno = pct >= 95;
  return (
    <td className="num whitespace-nowrap">
      <span className={`font-semibold ${lleno ? "text-green" : "text-amber"}`}>{pct.toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %</span>
      {enCurso && <span className="block text-xs font-normal text-muted">mes en curso</span>}
    </td>
  );
}
