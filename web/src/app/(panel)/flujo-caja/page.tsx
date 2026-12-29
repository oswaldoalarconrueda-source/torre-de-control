import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { createClient, exigirSocio } from "@/lib/supabase/server";
import { Vacio } from "@/components/ui";
import { ExplicarRetiro } from "@/components/explicar-retiro";
import { CATEGORIAS_RETIRO } from "@/lib/retiros";

// 💵 Flujo de Caja (pedido del dueño, 25-dic-2026): casi una copia del proyecto anterior. Toda la plata que va entrando
// (retiros de wallet que llegaron a la cuenta principal, en los pesos que de verdad entraron al banco) y toda la que va saliendo
// del negocio (pagos a las tarjetas con que se paga la publicidad y el 4x1000), con el saldo que va quedando y si cada
// movimiento está conciliado. Debajo: resumen por concepto, retiros de wallet que no pasaron por la cuenta principal, movimientos de
// otras sociedades en la misma cuenta y lo que falta identificar. El flujo diario de antes (publicidad vs. wallet) sigue en
// /flujo-caja/diario. Datos: app_flujo_caja (cargado desde la conciliación de la cuenta principal, que no se sube), app_wallet_retiros (cada retiro con su explicación)
// y el 4x1000, que es el 4 por mil de los pagos a las tarjetas (Pagos de publicidad muestra lo que cobró el banco).

type Mov = {
  id: number; sociedad: string | null; cuenta_banco: string; fecha: string; tipo: "INGRESO" | "GASTO"; concepto: string; pais: string | null;
  tarjeta: string | null; observacion: string | null; original: string | null; monto: number; conciliado: boolean; estado: string | null; grupo: string; nota: string | null;
};
type Retiro = { cuenta: string; solicitud: number; fecha: string; valor: number; moneda: string | null; valor_cop: number | null; referencia: string | null; categoria: string; detalle: string | null; fuente: string | null; confirmado: boolean };
type Tarjeta = { tarjeta: string; banco: string; red: string | null };

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MESES_LARGOS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const fecha = (d: string) => `${d.slice(8, 10)}-${MESES[Number(d.slice(5, 7)) - 1]}-${d.slice(0, 4)}`;
const pesos = (v: number, signo = false) => `${v < 0 ? "−" : signo && v > 0 ? "+" : ""}$${Math.round(Math.abs(v)).toLocaleString("es-CO")}`;
const n = (x: unknown) => Number(x) || 0;
const SOCIEDADES = ["Joalix AA Group", "A un clic", "Valka", "Distrilatam"];
const ETIQUETA_SOCIEDAD: Record<string, string> = { "Joalix AA Group": "Joalix Group & AA", "A un clic": "A un clic", Valka: "Valka", Distrilatam: "Distrilatam" };
const BANDERA: Record<string, string> = { DO: "🇩🇴", CO: "🇨🇴", EC: "🇪🇨", GT: "🇬🇹", CR: "🇨🇷", SV: "🇸🇻", HN: "🇭🇳" };
const GRADIENTE: CSSProperties = { background: "linear-gradient(90deg, #f0a35e, #8a94a8 50%, #4a8bf0)" };
const PAIS_CUENTA: Record<string, string> = { TIENDA_CO: "CO", TIENDA_EC: "EC", TIENDA_GT: "GT", AUNCLIC_GT: "GT", VALKA_GT: "GT", AUNCLIC_RD: "DO", DROPI_GT: "GT", DROPI_CO: "CO" };
const enMoneda = (v: number, mo: string | null) => mo === "GTQ" ? `Q${Math.round(v).toLocaleString("es-CO")}` : mo === "USD" ? `US$${v.toLocaleString("es-CO", { maximumFractionDigits: 2 })}` : `$${Math.round(v).toLocaleString("es-CO")}`;
const finDeMes = (mes: string) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);

function Seccion({ titulo, extra, detalle, children }: { titulo: string; extra?: ReactNode; detalle?: ReactNode; children: ReactNode }) {
  return (
    <section className="card relative overflow-hidden p-4 sm:p-5 mb-4">
      <div className="absolute inset-x-0 top-0 h-[3px]" style={GRADIENTE} />
      <h2 className="font-semibold text-base sm:text-lg">{titulo}{extra && <span className="font-normal text-sm text-muted"> — {extra}</span>}</h2>
      {detalle && <div className="text-xs text-muted mt-1">{detalle}</div>}
      <div className="mt-3">{children}</div>
    </section>
  );
}
const Rotulo = ({ children }: { children: ReactNode }) => <div className="font-mono text-[10px] tracking-[0.14em] uppercase text-muted">{children}</div>;
const Pildora = ({ children, tono }: { children: ReactNode; tono?: "verde" | "rojo" | "ambar" | "gris" }) => (
  <span className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wide ${
    tono === "verde" ? "border-green/40 bg-green/10 text-green" : tono === "rojo" ? "border-red/40 bg-red/10 text-red" : tono === "ambar" ? "border-amber/40 bg-amber/10 text-amber" : "border-line text-muted"}`}>{children}</span>
);
// Ficha de la tarjeta como en el proyecto anterior: VISA en azul, Mastercard con sus dos círculos.
function ChipTarjeta({ t, info }: { t: string; info?: Tarjeta }) {
  const red = (info?.red ?? "").toLowerCase();
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-line bg-tinte/[0.04] px-1.5 py-0.5 font-mono text-[10px] font-semibold whitespace-nowrap" title={info?.banco}>
      {red === "visa" ? <i className="font-black not-italic text-[#1a1f71] dark:text-[#8fa2ff] italic">VISA</i>
        : red === "mastercard" ? <span className="relative inline-flex w-4 h-2.5"><span className="absolute left-0 size-2.5 rounded-full bg-[#eb001b]" /><span className="absolute left-1.5 size-2.5 rounded-full bg-[#f79e1b]/90" /></span>
        : null}
      {t}
    </span>
  );
}

export default async function FlujoCajaPage({ searchParams }: PageProps<"/flujo-caja">) {
  const u = await exigirSocio();
  const esDueno = u.rol === "owner";
  const sp = await searchParams;
  const supabase = await createClient();

  const { data: vis } = await supabase.rpc("app_cuentas_visibles", { p_modulo: "resumen" });
  const { data: cuentasData } = await supabase.from("effi_accounts").select("slug, sociedad").in("slug", ((vis as string[] | null) ?? ["-"]));
  const sociedadesVisibles = SOCIEDADES.filter((s) => (cuentasData ?? []).some((c) => c.sociedad === s));
  const sociedad = sociedadesVisibles.includes(String(sp.s)) ? String(sp.s) : sociedadesVisibles[0] ?? "";
  // Las sociedades son independientes (dueño, 28-dic-2026): lo de otras sociedades, lo personal y lo que no tiene sociedad
  // sale únicamente al dueño y cuando mira «Todas las sociedades».
  const mirandoTodas = esDueno && sociedadesVisibles.length > 1;

  const [movR, retR, gmfR, tarjR] = await Promise.all([
    supabase.from("app_flujo_caja").select("*").order("fecha").order("id").limit(5000),
    supabase.from("app_wallet_retiros").select("cuenta, solicitud, fecha, valor, moneda, valor_cop, referencia, categoria, detalle, fuente, confirmado").eq("sociedad", sociedad).order("fecha").limit(3000),
    supabase.from("app_pub_gmf").select("mes, gmf, sociedad").eq("sociedad", sociedad),
    supabase.from("app_pub_tarjetas").select("tarjeta, banco, red"),
  ]);
  const tarjetas = new Map(((tarjR.data ?? []) as Tarjeta[]).map((t) => [t.tarjeta, t]));
  const todos = ((movR.data ?? []) as Mov[]).map((m) => ({ ...m, monto: n(m.monto) }));
  // Últimos dígitos de la cuenta principal (la que más movimientos tiene) y de la personal: salen de la base, no del código.
  const porCuenta = new Map<string, number>();
  for (const m of todos) porCuenta.set(m.cuenta_banco, (porCuenta.get(m.cuenta_banco) ?? 0) + 1);
  const [ctaPrincipal = "principal", ctaPersonal = "personal"] = [...porCuenta.entries()].sort((x, y) => y[1] - x[1]).map(([c]) => c);
  const retiros = ((retR.data ?? []) as Retiro[]).map((r) => ({ ...r, valor: n(r.valor), valor_cop: r.valor_cop == null ? null : n(r.valor_cop) }));

  // 4x1000 que cubre la sociedad: un movimiento por mes. Desde agosto es el 4 por mil COMPLETO de lo que se pagó a las
  // tarjetas (dueño, 28-dic-2026), sin la parte exenta que descuenta el banco; antes, lo que cobró el banco.
  const GMF_DESDE = "2026-08-01";
  const gmfMes = new Map<string, number>();
  for (const g of gmfR.data ?? []) if (String(g.mes) < GMF_DESDE) gmfMes.set(String(g.mes), (gmfMes.get(String(g.mes)) ?? 0) + n(g.gmf));
  for (const m of todos) {
    if (m.grupo !== "flujo" || m.sociedad !== sociedad || m.concepto !== "Pago TDC" || m.fecha < GMF_DESDE) continue;
    const k = `${m.fecha.slice(0, 7)}-01`;
    gmfMes.set(k, (gmfMes.get(k) ?? 0) - m.monto * 0.004);
  }
  const movGmf: Mov[] = [...gmfMes.entries()].map(([mes, v], i) => ({
    id: -1 - i, sociedad, cuenta_banco: ctaPrincipal, fecha: finDeMes(mes), tipo: "GASTO", concepto: "4x1000", pais: null, tarjeta: null,
    observacion: "4 por mil de lo que se pagó a las tarjetas en el mes; lo cubre la sociedad", original: null, monto: -v, conciliado: true, estado: null, grupo: "flujo", nota: null,
  }));

  const propios = [...todos.filter((m) => m.grupo === "flujo" && m.sociedad === sociedad), ...movGmf]
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.concepto === "4x1000" ? 1 : 0) - (b.concepto === "4x1000" ? 1 : 0) || a.id - b.id);
  const meses = [...new Set(propios.map((m) => m.fecha.slice(0, 7)))].sort();
  const mes = meses.includes(String(sp.m)) ? String(sp.m) : "todo";
  const PAISES = [...new Set(propios.map((m) => m.pais).filter(Boolean) as string[])].sort();
  const filtro = ["todo", "tarjetas", ...PAISES].includes(String(sp.f)) ? String(sp.f) : "todo";
  const url = (o: { s?: string; m?: string; f?: string }) => `?s=${encodeURIComponent(o.s ?? sociedad)}&m=${o.m ?? mes}&f=${o.f ?? filtro}`;

  const pasaFiltro = (m: Mov) => filtro === "todo" || (filtro === "tarjetas" ? m.concepto === "Pago TDC" : m.pais === filtro);
  const filtrados = propios.filter(pasaFiltro);
  const antes = mes === "todo" ? [] : filtrados.filter((m) => m.fecha.slice(0, 7) < mes);
  const saldoInicial = antes.reduce((a, m) => a + m.monto, 0);
  const vista = mes === "todo" ? filtrados : filtrados.filter((m) => m.fecha.slice(0, 7) === mes);
  let corrido = saldoInicial;
  const filas = vista.map((m) => ({ ...m, saldo: (corrido += m.monto) }));
  const entro = vista.filter((m) => m.monto > 0).reduce((a, m) => a + m.monto, 0);
  const salio = vista.filter((m) => m.monto < 0).reduce((a, m) => a + m.monto, 0);
  const nConc = vista.filter((m) => m.conciliado).length;

  // Resumen por concepto (de lo que se ve)
  const conceptos = [...new Set(vista.map((m) => m.concepto))].map((c) => {
    const xs = vista.filter((m) => m.concepto === c);
    return { c, n: xs.length, ing: xs.filter((m) => m.monto > 0).reduce((a, m) => a + m.monto, 0), gas: xs.filter((m) => m.monto < 0).reduce((a, m) => a + m.monto, 0) };
  });
  const enMes = <T extends { fecha: string }>(x: T) => mes === "todo" || x.fecha.slice(0, 7) === mes;
  const otras = todos.filter((m) => m.grupo === "flujo" && m.sociedad !== sociedad && enMes(m));
  const retirosVista = retiros.filter(enMes);
  // Retiros de wallet con su explicación (26-dic): por categoría, y lo que falta confirmar primero.
  const porCategoria = CATEGORIAS_RETIRO.map((c) => {
    const xs = retirosVista.filter((r) => r.categoria === c);
    return { c, xs, cop: xs.reduce((a, r) => a + (r.valor_cop ?? 0), 0), sinCop: xs.filter((r) => r.valor_cop == null).length, conf: xs.filter((r) => r.confirmado).length };
  }).filter((g) => g.xs.length).sort((a, b) => (a.c === "Por confirmar" ? -1 : b.c === "Por confirmar" ? 1 : b.cop - a.cop));
  const porConfirmar = retirosVista.filter((r) => r.categoria === "Por confirmar").length;
  const sinConfirmar = retirosVista.filter((r) => !r.confirmado).length;
  const entreCuentas = todos.filter((m) => m.grupo === "entre_cuentas" && enMes(m));
  const personales = todos.filter((m) => m.grupo === "personal" && enMes(m));
  const sinIdentificar = todos.filter((m) => m.grupo === "sin_identificar" && enMes(m));
  const sinIdMeses = [...new Set(sinIdentificar.map((m) => m.fecha.slice(0, 7)))].sort();
  const nombreMes = (m: string) => `${MESES_LARGOS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
  const valor = (v: number) => <span className={`num whitespace-nowrap ${v < 0 ? "text-red" : "text-green"}`}>{pesos(v)}</span>;

  return (
    <>
      <header className="mb-4">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-blue px-3 py-1 font-mono text-[11px] font-bold tracking-[0.14em] uppercase text-white">● {ETIQUETA_SOCIEDAD[sociedad] ?? sociedad}</span>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight mt-3">Flujo de Caja</h1>
        <div className="h-[3px] w-8 rounded mt-2" style={GRADIENTE} />
        <p className="text-sm text-muted mt-2 max-w-3xl">
          Toda la plata que va entrando y toda la que va saliendo del negocio: los retiros de wallet de Effi convertidos a pesos según lo que realmente
          entró al banco (cuenta {ctaPrincipal}) y los pagos a las tarjetas de crédito con que se paga la publicidad, más el 4x1000. Los retiros de Dropi se manejan aparte, en su moneda.
        </p>
      </header>

      {sociedadesVisibles.length > 1 && (
        <div className="flex flex-wrap gap-2 mb-4">
          {sociedadesVisibles.map((s) => (
            <Link key={s} href={url({ s, m: "todo", f: "todo" })} scroll={false} className={`rounded-lg border px-3 py-1.5 font-mono text-xs ${s === sociedad ? "bg-blue text-white border-blue" : "border-line hover:bg-tinte/5"}`}>{ETIQUETA_SOCIEDAD[s] ?? s}</Link>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 min-[440px]:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <div className="card p-4"><Rotulo>Plata que entró</Rotulo><div className="num text-2xl font-semibold text-green mt-1.5">{pesos(entro)}</div><div className="text-xs text-muted mt-1">{vista.filter((m) => m.monto > 0).length} retiros de wallet</div></div>
        <div className="card p-4"><Rotulo>Plata que salió</Rotulo><div className="num text-2xl font-semibold text-red mt-1.5">{pesos(salio)}</div><div className="text-xs text-muted mt-1">pagos de tarjeta y 4x1000</div></div>
        <div className="card p-4"><Rotulo>Saldo neto</Rotulo><div className={`num text-2xl font-semibold mt-1.5 ${corrido < 0 ? "text-red" : ""}`}>{pesos(corrido)}</div><div className="text-xs text-muted mt-1">{mes === "todo" ? `acumulado desde ${meses.length ? nombreMes(meses[0]).toLowerCase() : "el inicio"}; no es utilidad` : `venía ${pesos(saldoInicial)}`}</div></div>
        <div className="card p-4"><Rotulo>Conciliados</Rotulo><div className="num text-2xl font-semibold mt-1.5">{nConc} de {vista.length}</div><div className="text-xs text-muted mt-1">con su respaldo en el banco o en Effi</div></div>
      </div>

      <Seccion titulo="Movimientos en pesos colombianos (COP)"
        detalle={`Retiro Wallet = plata que llegó a la cuenta ${ctaPrincipal} desde la wallet de Effi (en «Original», lo que salió de la wallet). Pago TDC = abono a una tarjeta de crédito, desde la ${ctaPrincipal} o desde la ${ctaPersonal} cuando la cuenta personal pagó por el negocio.`}>
        <div className="flex flex-wrap gap-1.5 rounded-xl bg-[#0d1a1f] p-1.5 mb-2">
          {["todo", ...meses].map((m) => (
            <Link key={m} href={url({ m })} scroll={false} className={`rounded-lg px-3 py-1.5 font-mono text-[11px] font-bold tracking-[0.1em] uppercase ${m === mes ? "bg-white/10 text-white ring-1 ring-white/30" : "text-white/60 hover:text-white"}`}>
              {m === "todo" ? "Todo el acumulado" : nombreMes(m)}
            </Link>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5 rounded-xl bg-[#0d1a1f] p-1.5 mb-3">
          {[["todo", "🌐", "Todo"], ...PAISES.map((p) => [p, BANDERA[p] ?? p, p]), ["tarjetas", "💳", "Pagos de tarjeta"]].map(([k, ico, t]) => (
            <Link key={k} href={url({ f: k })} scroll={false} title={t} className={`rounded-lg px-3 py-1 text-lg ${k === filtro ? "bg-white/10 ring-1 ring-white/30" : "opacity-70 hover:opacity-100"}`}>{ico}</Link>
          ))}
        </div>
        {filas.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-separate border-spacing-y-1 min-w-[880px]">
              <thead>
                <tr className="font-mono text-[10px] tracking-[0.12em] uppercase text-muted text-left">
                  <th className="pl-3 py-1">Fecha</th><th>Tipo</th><th>Concepto</th><th>País</th><th>Observación</th><th></th>
                  <th className="text-right">Original</th><th className="text-right">Valor (COP)</th><th className="text-right">Saldo</th><th className="text-center pr-2">Conciliado</th>
                </tr>
              </thead>
              <tbody>
                {mes !== "todo" && (
                  <tr className="text-muted"><td colSpan={8} className="rounded-l-lg border-l-4 border-line bg-tinte/[0.03] pl-3 py-2 text-xs">Saldo que venía de los meses anteriores</td><td className="bg-tinte/[0.03] text-right num">{pesos(saldoInicial)}</td><td className="rounded-r-lg bg-tinte/[0.03]" /></tr>
                )}
                {filas.map((m) => (
                  <tr key={m.id}>
                    <td className="rounded-l-lg border-l-4 border-blue/40 bg-tinte/[0.03] pl-3 pr-2 py-2 font-mono text-xs font-semibold whitespace-nowrap">{m.concepto === "4x1000" ? `${MESES_LARGOS[Number(m.fecha.slice(5, 7)) - 1]}` : fecha(m.fecha)}</td>
                    <td className="bg-tinte/[0.03] pr-2"><Pildora tono={m.tipo === "INGRESO" ? "verde" : "rojo"}>{m.tipo === "INGRESO" ? "Ingreso" : "Gasto"}</Pildora></td>
                    <td className="bg-tinte/[0.03] pr-2 font-mono text-xs whitespace-nowrap">{m.concepto}</td>
                    <td className="bg-tinte/[0.03] pr-2">{m.pais ? BANDERA[m.pais] ?? m.pais : <span className="text-muted">—</span>}</td>
                    <td className="bg-tinte/[0.03] pr-2 text-xs text-muted max-w-[22rem]">{m.observacion ?? "—"}</td>
                    <td className="bg-tinte/[0.03] pr-2">{m.tarjeta && <ChipTarjeta t={m.tarjeta} info={tarjetas.get(m.tarjeta)} />}</td>
                    <td className="bg-tinte/[0.03] pr-2 text-right font-mono text-xs whitespace-nowrap">{m.original ?? "—"}</td>
                    <td className="bg-tinte/[0.03] pr-2 text-right">{valor(m.monto)}</td>
                    <td className="bg-tinte/[0.03] pr-2 text-right num whitespace-nowrap">{pesos(m.saldo)}</td>
                    <td className="rounded-r-lg bg-tinte/[0.03] text-center pr-2">{m.conciliado ? <span className="inline-flex size-5 items-center justify-center rounded-full bg-green/15 text-green text-[11px]" title={m.estado ?? ""}>✓</span> : <span className="text-muted" title={m.estado ?? ""}>—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-muted mt-2">Saldo neto {mes === "todo" ? "acumulado" : `al cierre de ${nombreMes(mes).toLowerCase()}`} en pesos: <b className="text-[var(--text)]">{pesos(corrido)}</b></p>
          </div>
        ) : <Vacio>No hay movimientos de esta sociedad en el período.</Vacio>}
      </Seccion>

      <Seccion titulo="Resumen por concepto" detalle="Total de ingresos y gastos agrupados por tipo de movimiento, en lo que estás viendo arriba.">
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-separate border-spacing-y-1 min-w-[560px]">
            <thead><tr className="font-mono text-[10px] tracking-[0.12em] uppercase text-muted text-left"><th className="pl-3 py-1">Concepto</th><th className="text-right">Movimientos</th><th className="text-right">Total ingresos</th><th className="text-right">Total gastos</th><th className="text-right pr-3">Neto</th></tr></thead>
            <tbody>
              {conceptos.map((c) => (
                <tr key={c.c}>
                  <td className="rounded-l-lg border-l-4 border-blue/40 bg-tinte/[0.03] pl-3 py-2 font-mono text-xs font-bold">{c.c}</td>
                  <td className="bg-tinte/[0.03] text-right num">{c.n}</td>
                  <td className="bg-tinte/[0.03] text-right num">{c.ing ? pesos(c.ing) : "—"}</td>
                  <td className="bg-tinte/[0.03] text-right num">{c.gas ? pesos(c.gas) : "—"}</td>
                  <td className="rounded-r-lg bg-tinte/[0.03] text-right num font-semibold pr-3">{pesos(c.ing + c.gas)}</td>
                </tr>
              ))}
              <tr><td colSpan={4} className="rounded-l-lg border-t border-[var(--text)] bg-tinte/[0.05] pl-3 py-2 font-mono text-xs font-bold">Saldo neto total</td><td className="rounded-r-lg border-t border-[var(--text)] bg-tinte/[0.05] text-right num font-bold pr-3">{pesos(entro + salio)}</td></tr>
            </tbody>
          </table>
        </div>
      </Seccion>

      <Seccion titulo="Retiros de wallet y Dropi: para qué fue cada uno" extra={`${retirosVista.length} retiros · ${porConfirmar} sin explicación`}
        detalle={`Cada retiro de las wallets de Effi y de la cartera de Dropi con su explicación: pauta (lo que va a pagar las tarjetas de la publicidad), nómina, adelanto de utilidad, traslado entre wallets u otro. Sale de la referencia que se escribió en Effi al pedir el retiro o de la conciliación con la ${ctaPrincipal}; «Propuesta» es una sugerencia que falta confirmar.`}>
        {porCategoria.length ? (
          <>
            <div className="grid grid-cols-1 min-[440px]:grid-cols-2 lg:grid-cols-4 gap-2 mb-3">
              {porCategoria.map((g) => (
                <div key={g.c} className={`rounded-lg border p-3 ${g.c === "Por confirmar" ? "border-amber/50 bg-amber/5" : "border-line"}`}>
                  <Rotulo>{g.c}</Rotulo>
                  <div className="num text-lg font-semibold mt-1">{pesos(g.cop)}</div>
                  <div className="text-[11px] text-muted">{g.xs.length} retiros{g.sinCop ? ` · ${g.sinCop} sin valor en pesos` : ""}{g.c !== "Por confirmar" ? ` · ${g.conf} confirmados` : ""}</div>
                </div>
              ))}
            </div>
            {esDueno && sinConfirmar > 0 && <p className="text-xs text-muted mb-2">{sinConfirmar} retiros sin confirmar: revisa la explicación y dale «✓ Confirmar», o «Cambiar» si es otra cosa.</p>}
            {porCategoria.map((g) => (
              <details key={g.c} open={g.c === "Por confirmar"} className="rounded-lg border border-line mb-2">
                <summary className="cursor-pointer px-3 py-2 text-sm flex flex-wrap gap-x-4 gap-y-1">
                  <b>{g.c}</b><span className="text-muted">{g.xs.length} retiros</span><span className="num">{pesos(g.cop)}</span>
                </summary>
                <div className="overflow-x-auto px-3 pb-2">
                  <table className="w-full text-xs min-w-[760px]">
                    <thead><tr className="font-mono text-[10px] tracking-[0.1em] uppercase text-muted text-left"><th className="py-1 pr-2">Fecha</th><th className="pr-2">País</th><th className="pr-2 text-right">En la wallet</th><th className="pr-2 text-right">En pesos</th><th className="pr-2">Explicación</th><th className="pr-2">Fuente</th>{esDueno && <th></th>}</tr></thead>
                    <tbody>
                      {g.xs.map((r) => (
                        <tr key={`${r.cuenta}-${r.solicitud}`} className="border-t border-line align-top">
                          <td className="py-1.5 pr-2 font-mono whitespace-nowrap">{fecha(r.fecha)}</td>
                          <td className="pr-2 whitespace-nowrap">{BANDERA[PAIS_CUENTA[r.cuenta] ?? ""] ?? r.cuenta}<span className="ml-1 font-mono text-[10px] text-muted">{r.cuenta.startsWith("DROPI") ? "Dropi" : "Effi"}</span></td>
                          <td className="pr-2 text-right num whitespace-nowrap">{enMoneda(r.valor, r.moneda)}</td>
                          <td className="pr-2 text-right num whitespace-nowrap">{r.valor_cop == null ? <span className="text-muted">—</span> : pesos(r.valor_cop)}</td>
                          <td className="pr-2 max-w-[24rem]">{r.detalle ?? "—"}{r.referencia && !(r.detalle ?? "").includes(r.referencia) && <span className="block text-muted">En Effi: «{r.referencia}»</span>}</td>
                          <td className="pr-2"><Pildora tono={r.confirmado ? "verde" : r.categoria === "Por confirmar" ? "ambar" : r.fuente === "Propuesta" ? "ambar" : "gris"}>{r.confirmado ? "Confirmado" : r.fuente ?? "—"}</Pildora></td>
                          {esDueno && <td className="py-1"><ExplicarRetiro cuenta={r.cuenta} solicitud={r.solicitud} categoria={r.categoria} detalle={r.detalle} confirmado={r.confirmado} /></td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            ))}
          </>
        ) : <p className="text-sm text-muted">No hay retiros de wallet de esta sociedad en el período.</p>}
      </Seccion>

      {mirandoTodas && <Seccion titulo={`Movimientos de otras sociedades en la ${ctaPrincipal}`} extra={pesos(otras.reduce((a, m) => a + m.monto, 0))}
        detalle="Salen o entran por la misma cuenta, pero son de otra sociedad (o falta definir de cuál). No suman al saldo de esta sociedad.">
        {otras.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-separate border-spacing-y-1 min-w-[680px]">
              <thead><tr className="font-mono text-[10px] tracking-[0.12em] uppercase text-muted text-left"><th className="pl-3 py-1">Fecha</th><th>Sociedad</th><th>Concepto</th><th>Tarjeta</th><th className="text-right">Monto (COP)</th><th className="text-right pr-3">Estado</th></tr></thead>
              <tbody>
                {otras.map((m) => (
                  <tr key={m.id}>
                    <td className="rounded-l-lg border-l-4 border-line bg-tinte/[0.03] pl-3 py-2 font-mono text-xs font-semibold whitespace-nowrap">{fecha(m.fecha)}</td>
                    <td className="bg-tinte/[0.03]">{m.sociedad ?? <span className="text-amber">Por definir</span>}</td>
                    <td className="bg-tinte/[0.03] font-mono text-xs">{m.concepto}{m.pais ? ` ${BANDERA[m.pais] ?? m.pais}` : ""}</td>
                    <td className="bg-tinte/[0.03]">{m.tarjeta && <ChipTarjeta t={m.tarjeta} info={tarjetas.get(m.tarjeta)} />}</td>
                    <td className="bg-tinte/[0.03] text-right">{valor(m.monto)}</td>
                    <td className="rounded-r-lg bg-tinte/[0.03] text-right pr-3">{m.conciliado ? <Pildora tono="verde">✓ Cuadrado</Pildora> : <Pildora tono="ambar">⏳ {m.sociedad ? "Por verificar" : (m.observacion ?? "Por definir")}</Pildora>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="text-sm text-muted">No hay movimientos de otras sociedades en el período.</p>}
      </Seccion>}

      {mirandoTodas && (entreCuentas.length > 0 || personales.length > 0) && (
        <Seccion titulo={`Solo para ti · traslados con la ${ctaPersonal} y movimientos personales`} detalle={`No suman al flujo de ninguna sociedad. Los traslados son plata que va y viene entre la ${ctaPrincipal} y tu cuenta ${ctaPersonal}; los personales los confirmaste tú.`}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-separate border-spacing-y-1 min-w-[620px]">
              <tbody>
                {[...entreCuentas, ...personales].sort((a, b) => a.fecha.localeCompare(b.fecha)).map((m) => (
                  <tr key={m.id}>
                    <td className="rounded-l-lg border-l-4 border-line bg-tinte/[0.03] pl-3 py-2 font-mono text-xs font-semibold whitespace-nowrap">{fecha(m.fecha)}</td>
                    <td className="bg-tinte/[0.03] font-mono text-xs whitespace-nowrap pr-2">{m.concepto}</td>
                    <td className="bg-tinte/[0.03] text-xs text-muted pr-2">{m.grupo === "entre_cuentas" ? `Misma plata en la ${ctaPersonal} el mismo día` : m.nota ?? m.observacion}</td>
                    <td className="rounded-r-lg bg-tinte/[0.03] text-right pr-3">{valor(m.monto)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Seccion>
      )}

      {mirandoTodas && sinIdentificar.length > 0 && (
        <Seccion titulo="Movimientos sin identificar" extra={`${sinIdentificar.length} movimientos`}
          detalle={`Transferencias, consumos y PSE de la ${ctaPrincipal} que todavía no tienen respaldo. No suman al flujo hasta confirmar qué son.`}>
          {sinIdMeses.map((mm) => {
            const xs = sinIdentificar.filter((m) => m.fecha.slice(0, 7) === mm);
            const ent = xs.filter((m) => m.monto > 0).reduce((a, m) => a + m.monto, 0), sal = xs.filter((m) => m.monto < 0).reduce((a, m) => a + m.monto, 0);
            return (
              <details key={mm} className="rounded-lg border border-line mb-2">
                <summary className="cursor-pointer px-3 py-2 text-sm flex flex-wrap gap-x-4 gap-y-1">
                  <b>{nombreMes(mm)}</b><span className="text-muted">{xs.length} movimientos</span><span className="text-green num">{pesos(ent)}</span><span className="text-red num">{pesos(sal)}</span>
                </summary>
                <div className="overflow-x-auto px-3 pb-2">
                  <table className="w-full text-xs min-w-[520px]">
                    <tbody>
                      {xs.map((m) => (
                        <tr key={m.id} className="border-t border-line">
                          <td className="py-1 pr-2 font-mono whitespace-nowrap">{fecha(m.fecha)}</td>
                          <td className="pr-2 whitespace-nowrap">{m.concepto}</td>
                          <td className="pr-2 text-muted">{m.observacion}</td>
                          <td className="text-right">{valor(m.monto)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            );
          })}
        </Seccion>
      )}

      <Link href="/flujo-caja/diario" className="card flex items-center justify-between gap-3 p-4 mb-4 hover:bg-tinte/5">
        <span><b>Flujo diario: publicidad vs. wallet</b><span className="block text-xs text-muted">Por día y por país: lo que se gastó en publicidad frente a lo que entró a la wallet de Effi.</span></span>
        <span className="text-muted">→</span>
      </Link>
    </>
  );
}
