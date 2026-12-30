import Link from "next/link";
import { createClient, exigirSocio, sociedadEnPantalla } from "@/lib/supabase/server";
import { hoyBogota, leerFiltros } from "@/lib/filtros";
import { infoCuenta, ordenCuenta } from "@/lib/paises";
import { dinero } from "@/lib/formato";
import { Kpi, Panel, TablaScroll, Vacio } from "@/components/ui";
import { SelectorPeriodo } from "@/components/selector-periodo";
import { leerPeriodo, mesCorto, MESES, sigMes, urlPeriodo } from "@/lib/periodo";

// 👷 Nómina (pedido del dueño, 26-dic-2026): un mes, varios o el año completo (el mes actual por defecto) con TODOS los países de la sociedad
// juntos, cada fila con la bandera del país. Cruza persona por persona lo que se carga al PyG (app_gastos_mensuales, tipo
// «admin», por quincena) con lo que de verdad se pagó por las wallets (retiros explicados como «Nómina» en
// app_wallet_retiros, con el titular de la cuenta que lo recibió según Effi) y marca lo que no cuadra. Solo dueño y socios.
const INICIO = "2026-07";
const BANDERA_WALLET: Record<string, string> = { DROPI_CO: "🇨🇴", DROPI_GT: "🇬🇹" };
const SIMB: Record<string, string> = { USD: "US$", USDT: "USDT", GTQ: "Q", COP: "$", CRC: "₡", HNL: "L", DOP: "RD$" };
const enMoneda = (v: number, mo: string) => `${SIMB[mo] ?? mo} ${v.toLocaleString("es-CO", { maximumFractionDigits: mo === "USD" || mo === "USDT" ? 2 : 0 })}`;
const fechaCorta = (iso: string) => `${Number(iso.slice(8, 10))}-${MESES[Number(iso.slice(5, 7)) - 1].slice(0, 3).toLowerCase()}`;
const sinTilde = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const mismaPersona = (persona: string, beneficiario: string | null) =>
  !!beneficiario && sinTilde(beneficiario).split(" ").includes(sinTilde(persona.split(/[\s(]/)[0]));
// Quién puede cobrar por quién (dueño, 26-dic-2026): Alix y Daniel son hermanos; si el PyG dice Daniel y la plata le
// llegó a Alix, es de Daniel y queda conciliado. Si dice Alix y le llega a Alix, es de Alix.
const COBRA_POR: Record<string, string[]> = { daniel: ["alix"] };
const QUINCENA = /^(.*?)\s*\((\d{1,2})\s*-\s*(\d{1,2})[^)]*\)\s*$/;

type Linea = { cuenta: string; mes: string; concepto: string; monto: number };
type Pago = {
  cuenta: string; solicitud: number; fecha: string; valor: number; moneda: string; valor_cop: number | null;
  beneficiario: string | null; banco_destino: string | null; detalle: string | null; confirmado: boolean; categoria: string;
  valor_recibido: number | null; divisa_recibida: string | null;
};
type Parte = {
  id: number; cuenta: string; persona: string; fecha: string; valor: number; moneda: string; valor_cop: number | null;
  plataforma: string; solicitud: number | null; detalle: string | null;
};
type FilaM = Fila & { mes: string };
type Fila = { linea?: Linea & { persona: string; quincena: string }; pago?: Pago; extra?: Pago[]; estado: "cuadra" | "otra" | "otra_categoria" | "diferencia" | "sin_pago" | "sin_pyg" };

// Une cada línea del PyG con un pago: primero mismo valor y mismo nombre, luego mismo valor (pagado a otra persona, p. ej.
// «Daniel vía Alix») y luego mismo nombre con otro valor. Los pagos del 1 al 5 del mes siguiente cuentan para este mes
// (la segunda quincena a veces se paga días después).
function cruzar(lineas: Linea[], pagos: Pago[], meses: string[]) {
  const usados = new Set<string>();
  const llave = (p: Pago) => `${p.cuenta}-${p.solicitud}`;
  const porMes = new Map<string, Fila[]>();
  for (const m of meses) {
    const desde = `${m}-01`, hasta = `${sigMes(m)}-05`;
    const cand = pagos.filter((p) => p.fecha >= desde && p.fecha <= hasta);
    const filas: Fila[] = [];
    const ls = lineas.filter((l) => l.mes.slice(0, 7) === m).map((l) => {
      const q = l.concepto.match(QUINCENA);
      const persona = (q ? q[1] : l.concepto).trim();
      return { ...l, persona, quincena: q ? `${q[2]}–${q[3]}` : "Mes" };
    });
    const divisa = (c: string) => infoCuenta(c).divisa;
    const nombre = (l: { persona: string }) => sinTilde(l.persona.split(/[\s(]/)[0]);
    const mismoNombre = (l: { persona: string }, p: Pago) => !!p.beneficiario
      && sinTilde(p.beneficiario).split(" ").some((t) => t === nombre(l) || (COBRA_POR[nombre(l)] ?? []).includes(t));
    const libre = (p: Pago, l: Linea) => !usados.has(llave(p)) && p.moneda === divisa(l.cuenta) && p.categoria === "Nómina";
    // Un retiro con otra explicación (p. ej. «Pauta») solo se une si vale lo mismo y la línea del PyG nombra a quien lo
    // recibió («A (reintegro a B)» → retiro a B).
    const otroUso = (l: (typeof ls)[0], p: Pago) => !usados.has(llave(p)) && p.categoria !== "Nómina" && p.moneda === divisa(l.cuenta)
      && Math.abs(p.valor - l.monto) < 0.5 && !!p.beneficiario && sinTilde(l.concepto).includes(sinTilde(p.beneficiario).split(" ")[0]);
    const pend = [...ls];
    const pasos: [(l: (typeof ls)[0], p: Pago) => boolean, Fila["estado"]][] = [
      [(l, p) => Math.abs(p.valor - l.monto) < 0.5 && mismoNombre(l, p), "cuadra"],
      [(l, p) => Math.abs(p.valor - l.monto) < 0.5, "otra"],
      [(l, p) => mismoNombre(l, p), "diferencia"],
    ];
    pasos.forEach(([ok, estado], i) => {
      // Antes de unir por nombre con otro valor: la quincena pagada en dos partes (p. ej. 600.000 + 601.000, o la
      // quincena más una «diferencia de nómina») cuadra si la suma de los pagos de esa persona da el valor del PyG.
      if (i === 2) for (const l of [...pend]) {
        const ps = cand.filter((x) => libre(x, l) && mismoNombre(l, x));
        if (ps.length > 1 && Math.abs(ps.reduce((a, x) => a + x.valor, 0) - l.monto) < 0.5) {
          ps.forEach((x) => usados.add(llave(x)));
          filas.push({ linea: l, pago: ps[0], extra: ps.slice(1), estado: "cuadra" }); pend.splice(pend.indexOf(l), 1);
        }
      }
      for (const l of [...pend]) {
        const p = cand.find((x) => libre(x, l) && ok(l, x));
        if (p) { usados.add(llave(p)); filas.push({ linea: l, pago: p, estado }); pend.splice(pend.indexOf(l), 1); }
      }
    });
    for (const l of [...pend]) {
      const p = cand.find((x) => otroUso(l, x));
      if (p) { usados.add(llave(p)); filas.push({ linea: l, pago: p, estado: "otra_categoria" }); pend.splice(pend.indexOf(l), 1); }
    }
    for (const l of pend) filas.push({ linea: l, estado: "sin_pago" });
    porMes.set(m, filas);
  }
  // Pagos que no cuadraron con nada: se muestran en el mes de su fecha.
  for (const p of pagos) {
    if (usados.has(llave(p)) || p.categoria !== "Nómina") continue;
    porMes.get(p.fecha.slice(0, 7))?.push({ pago: p, estado: "sin_pyg" });
  }
  return porMes;
}

const ESTADO: Record<Fila["estado"], { txt: string; cls: string }> = {
  cuadra: { txt: "Conciliado ✓", cls: "bg-green/15 text-green" },
  otra: { txt: "Cuadra el valor, pagado a otra persona", cls: "bg-amber/15 text-amber" },
  otra_categoria: { txt: "Pagado, pero el retiro no está como nómina", cls: "bg-amber/15 text-amber" },
  diferencia: { txt: "Diferencia de valor", cls: "bg-red/15 text-red" },
  sin_pago: { txt: "Sin pago por wallet", cls: "bg-red/15 text-red" },
  sin_pyg: { txt: "Pagado, no está en el PyG", cls: "bg-amber/15 text-amber" },
};

export default async function NominaPage({ searchParams }: PageProps<"/nomina">) {
  await exigirSocio();
  const sp = await searchParams;
  const f = leerFiltros(sp);
  const hoy = hoyBogota();
  const per = leerPeriodo(sp, INICIO, hoy);
  const { años, sel, varios, unMes, mes, añoCompleto, mesParam } = per;
  const periodo = per.etiqueta;
  const pSel = typeof sp.p === "string" ? sp.p : null;
  const c0 = f.cuentas?.[0] ?? "";
  const url = (o: { mes: string; varios?: boolean; p?: string | null; ancla?: boolean }) =>
    urlPeriodo({ mes: o.mes, varios: o.varios, extra: { c: c0, p: o.p }, ancla: o.ancla ? "persona" : undefined });
  const corto = mesCorto;

  const supabase = await createClient();
  const sociedad = await sociedadEnPantalla(supabase, c0);
  const { data: cs } = await supabase.from("effi_accounts").select("slug").eq("sociedad", sociedad).eq("tipo", "tienda");
  const cuentas = (cs ?? []).map((c) => c.slug as string).sort((a, b) => ordenCuenta(a) - ordenCuenta(b));
  // Se lee desde el mes anterior al primero hasta el 5 del mes siguiente al último (la segunda quincena a veces se
  // paga en los primeros días del mes siguiente).
  const desde = sigMes(sel[0], -1);
  const rango: string[] = [];
  for (let m = desde; m <= mes; m = sigMes(m)) rango.push(m);
  const [{ data: gm, error }, { data: pg }, { data: np }, { data: od }] = await Promise.all([
    supabase.from("app_gastos_mensuales").select("cuenta, mes, concepto, monto").eq("tipo", "admin").in("cuenta", cuentas)
      .gte("mes", `${desde}-01`).lte("mes", `${mes}-01`),
    supabase.from("app_wallet_retiros").select("cuenta, solicitud, fecha, valor, moneda, valor_cop, beneficiario, banco_destino, detalle, confirmado, categoria, valor_recibido, divisa_recibida")
      .eq("sociedad", sociedad).or("categoria.eq.Nómina,beneficiario.not.is.null").gte("fecha", `${desde}-01`).lte("fecha", `${sigMes(mes)}-05`).order("fecha"),
    supabase.from("app_nomina_pagos").select("id, cuenta, persona, fecha, valor, moneda, valor_cop, plataforma, solicitud, detalle")
      .eq("sociedad", sociedad).gte("fecha", `${desde}-01`).lte("fecha", `${sigMes(mes)}-05`).order("fecha").order("id"),
    supabase.from("app_nomina_orden").select("persona, orden").eq("sociedad", sociedad),
  ]);
  const lineas = ((gm ?? []) as Linea[]).map((l) => ({ ...l, monto: Number(l.monto) }));
  // Un retiro que pagó a varias personas entra partido por persona (app_nomina_pagos) y no completo a nombre de quien lo recibió.
  const partes = (np ?? []) as Parte[];
  const partidos = new Set(partes.filter((x) => x.solicitud != null).map((x) => `${x.cuenta}-${x.solicitud}`));
  const pagos: Pago[] = [
    // En A un clic los retiros llegan a la cuenta de un socio, que no es empleado: mientras no se repartan, salen sin su nombre.
    ...((pg ?? []) as Pago[]).filter((p) => !partidos.has(`${p.cuenta}-${p.solicitud}`))
      .map((p) => (sociedad === "A un clic" ? { ...p, beneficiario: "Por repartir entre empleados", banco_destino: null } : p)),
    ...partes.map((x): Pago => ({
      cuenta: x.cuenta, solicitud: -x.id, fecha: x.fecha, valor: x.valor, moneda: x.moneda, valor_cop: x.valor_cop, beneficiario: x.persona,
      banco_destino: null, detalle: [x.plataforma, x.detalle].filter(Boolean).join(" · "), confirmado: true, categoria: "Nómina",
      valor_recibido: null, divisa_recibida: null,
    })),
  ].map((p) => ({ ...p, valor: Number(p.valor) }));
  const porMes = cruzar(lineas, pagos, rango);
  const filas: FilaM[] = sel.flatMap((m) => (porMes.get(m) ?? []).map((x) => ({ ...x, mes: m })))
    .map((x) => (x.estado === "otra" || x.estado === "otra_categoria") && x.pago?.confirmado ? { ...x, estado: "cuadra" as const } : x);
  const delPeriodo = lineas.filter((l) => sel.includes(l.mes.slice(0, 7)));
  const pagosPeriodo = filas.flatMap((x) => (x.pago ? [x.pago, ...(x.extra ?? [])] : []));

  const suma = <T,>(xs: T[], k: (x: T) => string, v: (x: T) => number) =>
    xs.reduce<Record<string, number>>((a, x) => ({ ...a, [k(x)]: (a[k(x)] ?? 0) + v(x) }), {});
  const pygPorPais = suma(delPeriodo, (l) => l.cuenta, (l) => l.monto);
  const pagadoPorMoneda = suma(pagosPeriodo, (p) => p.moneda, (p) => p.valor);
  const recibido = (p: Pago): [number, string] | null => p.valor_recibido != null && p.divisa_recibida
    ? [Number(p.valor_recibido), p.divisa_recibida] : p.valor_cop != null ? [Number(p.valor_cop), "COP"] : null;
  const recibidoPorMoneda = suma(pagosPeriodo.filter((p) => recibido(p)), (p) => recibido(p)![1], (p) => recibido(p)![0]);
  const sinRecibido = pagosPeriodo.filter((p) => !recibido(p)).length;
  const alertas = filas.filter((x) => x.estado !== "cuadra").length;
  const banderaWallet = (c: string) => BANDERA_WALLET[c] ?? infoCuenta(c).bandera;
  const queEs = unMes ? "del mes" : "del período";

  // Con un mes: una columna por quincena (la de la línea del PyG o, si el pago no está en el PyG, la de su fecha).
  // Con varios meses o el año: una columna por mes, y el detalle quincena a quincena se ve al tocar a la persona.
  const ordenQ = (x: FilaM) => {
    const q = x.linea?.quincena;
    if (q) return q === "Mes" ? 3 : q.startsWith("1–") ? 1 : 2;
    const p = x.pago!;
    return p.fecha.slice(0, 7) === x.mes && Number(p.fecha.slice(8, 10)) <= 20 ? 1 : 2;
  };
  const columnaDe = (x: FilaM) => unMes ? (["", "q1", "q2", "mes"][ordenQ(x)]) : x.mes;
  const finDe = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
  const nombreQ = (x: FilaM, conAño = false) => {
    const o = ordenQ(x), m = corto(x.mes).toLowerCase(), a = conAño ? ` ${x.mes.slice(0, 4)}` : "";
    if (/\(prima\)/i.test(x.linea?.persona ?? "")) return `Prima ${m}${a}`;
    return o === 3 ? `Mes completo ${MESES[Number(x.mes.slice(5, 7)) - 1].toLowerCase()}${a}` : o === 1 ? `1–15 ${m}${a}` : `16–${finDe(x.mes)} ${m}${a}`;
  };
  const tituloColumna = (c: string) => !unMes ? `${MESES[Number(c.slice(5, 7)) - 1]}${años.length > 1 ? ` ${c.slice(0, 4)}` : ""}`
    : c === "mes" ? `Mes completo (${MESES[Number(mes.slice(5, 7)) - 1].toLowerCase()})`
    : c === "q1" ? `Quincena 1–15 ${corto(mes).toLowerCase()}` : `Quincena 16–${finDe(mes)} ${corto(mes).toLowerCase()}`;
  const columnas = unMes ? ["q1", "q2", "mes"].filter((c) => filas.some((x) => columnaDe(x) === c)) : sel.filter((m) => filas.some((x) => x.mes === m));
  type Persona = { clave: string; bandera: string; persona: string; beneficiario: string | null; banco: string | null; celdas: Record<string, FilaM[]>;
    items: FilaM[]; pyg: [string, number][]; salio: [string, number][]; recibio: [string, number][] };
  const grupos = new Map<string, Persona>();
  // El dueño puede fijar el orden de los empleados (app_nomina_orden); los demás van después, por nombre.
  const orden = new Map((od ?? []).map((x) => [sinTilde(x.persona), Number(x.orden)]));
  const puesto = (g: Persona) => orden.get(sinTilde(g.persona)) ?? 999;
  const nuevo = (clave: string, bandera: string, persona: string): Persona =>
    ({ clave, bandera, persona, beneficiario: null, banco: null, celdas: {}, items: [], pyg: [], salio: [], recibio: [] });
  for (const x of filas.filter((y) => y.linea)) {
    const k = `${x.linea!.cuenta}|${sinTilde(x.linea!.persona.split(/[\s(]/)[0])}`;
    if (!grupos.has(k)) grupos.set(k, nuevo(k, infoCuenta(x.linea!.cuenta).bandera, x.linea!.persona.split(" (")[0].replace(/^./, (c) => c.toUpperCase())));
    grupos.get(k)!.items.push(x);
  }
  for (const x of filas.filter((y) => !y.linea)) {
    const p = x.pago!;
    const g = [...grupos.values()].find((g) => g.items.some((y) => y.pago?.beneficiario === p.beneficiario) || mismaPersona(g.persona, p.beneficiario));
    if (g) { g.items.push(x); continue; }
    const k = `pago|${p.beneficiario ?? p.solicitud}`;
    if (!grupos.has(k)) grupos.set(k, nuevo(k, banderaWallet(p.cuenta), p.beneficiario ?? "Sin titular"));
    grupos.get(k)!.items.push(x);
  }
  const personas: Persona[] = [...grupos.values()].map((g) => {
    g.items.sort((a, b) => a.mes.localeCompare(b.mes) || ordenQ(a) - ordenQ(b) || (a.pago?.fecha ?? "").localeCompare(b.pago?.fecha ?? ""));
    for (const x of g.items) (g.celdas[columnaDe(x)] ??= []).push(x);
    // El titular es el que tiene el nombre de la persona (Daniel → Daniel Alexander, aunque una quincena la cobre Alix);
    // si ninguno lo tiene, el que más se repite. Si otro recibió algún pago, sale en esa casilla.
    const titulares = g.items.map((x) => x.pago?.beneficiario).filter((b): b is string => !!b);
    const comun = titulares.find((t) => mismaPersona(g.persona, t))
      ?? titulares.sort((a, b) => titulares.filter((t) => t === b).length - titulares.filter((t) => t === a).length)[0] ?? null;
    g.beneficiario = comun;
    g.banco = g.items.find((x) => x.pago?.beneficiario === comun)?.pago?.banco_destino ?? null;
    g.pyg = Object.entries(suma(g.items.filter((x) => x.linea), (x) => x.linea!.cuenta, (x) => x.linea!.monto));
    const ps = g.items.flatMap((x) => (x.pago ? [x.pago, ...(x.extra ?? [])] : []));
    g.salio = Object.entries(suma(ps, (p) => p.moneda, (p) => p.valor));
    g.recibio = Object.entries(suma(ps.filter((p) => recibido(p)), (p) => recibido(p)![1], (p) => recibido(p)![0]));
    return g;
  }).sort((a, b) => puesto(a) - puesto(b) || a.persona.localeCompare(b.persona));
  const elegido = pSel ? personas.find((r) => r.clave === pSel) : undefined;
  const chip = (activo: boolean) => `rounded-full border px-3 py-1.5 text-xs font-semibold ${activo ? "border-text bg-text text-bg" : "border-line text-muted hover:text-text"}`;
  const listaMonedas = (xs: [string, number][]) => xs.map(([mo, v]) => enMoneda(v, mo)).join(" + ");

  return (
    <>
      <div className="pt-8 mb-6">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">👷 Nómina</h1>
        <p className="text-sm text-muted mt-1.5">
          {sociedad ? `${sociedad} · ` : ""}{periodo} · todos los países juntos. Toque a una persona para ver lo que ha ganado quincena a quincena.
        </p>
      </div>
      <SelectorPeriodo p={per} extra={{ c: c0, p: pSel }} />
      {error && <p className="text-sm text-red mb-3">No se pudo leer la nómina: {error.message}</p>}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Kpi etiqueta="Nómina en el PyG" acento
          valor={Object.keys(pygPorPais).length ? Object.entries(pygPorPais).map(([c, v]) => `${infoCuenta(c).bandera} ${dinero(v, c)}`).join(" · ") : "—"}
          nota={Object.keys(pygPorPais).length ? `Lo que resta el PyG de cada país · ${periodo}` : `Sin nómina cargada para ${periodo.toLowerCase()}`} />
        <Kpi etiqueta="Pagada por las wallets" valor={Object.entries(pagadoPorMoneda).map(([mo, v]) => enMoneda(v, mo)).join(" · ") || "—"}
          nota={`${pagosPeriodo.length} pagos${Object.keys(recibidoPorMoneda).length ? ` · recibieron ${Object.entries(recibidoPorMoneda).map(([mo, v]) => enMoneda(v, mo)).join(" + ")}` : ""}${sinRecibido ? ` · ${sinRecibido} sin dato de lo recibido` : ""}`} />
        {/* Estado en colores: verde = todo conciliado; rojo = hay algo por revisar. */}
        <div className={`card p-4 border-2 ${!filas.length ? "" : alertas ? "border-red/60 bg-red/10" : "border-green/60 bg-green/10"}`}>
          <div className="text-xs text-muted">Estado {queEs}</div>
          <div className={`text-2xl sm:text-[1.7rem] font-semibold mt-1.5 leading-none ${!filas.length ? "" : alertas ? "text-red" : "text-green"}`}>
            {!filas.length ? "—" : alertas ? `${alertas} por revisar` : "✓ Conciliado"}
          </div>
          <div className="text-xs text-muted mt-2">
            {alertas ? "Las casillas en rojo o amarillo hay que dejarlas en verde" : filas.length ? "Cada pago cuadra con lo cargado al PyG" : "Sin datos en este período"}
          </div>
        </div>
      </div>

      {/* Historial de una persona, quincena a quincena, en el período elegido. */}
      {elegido && (
        <div id="persona" className="scroll-mt-20">
          <Panel titulo={`${elegido.bandera} ${elegido.beneficiario ?? elegido.persona}`} className="mt-3 border-2 border-text/20"
            detalle={`Lo que ha ganado quincena a quincena · ${periodo}${elegido.banco ? ` · le llega a ${elegido.banco}` : ""}`}
            accion={
              <div className="flex flex-wrap justify-end gap-1.5">
                {años.filter((a) => a !== añoCompleto).map((a) => <Link key={a} href={url({ mes: a, p: elegido.clave, ancla: true })} className={chip(false)}>Ver todo {a}</Link>)}
                <Link href={url({ mes: mesParam, varios, p: null })} scroll={false} className={chip(false)} aria-label="Cerrar el historial">✕ Cerrar</Link>
              </div>
            }>
            <div className="mb-3 grid grid-cols-2 sm:grid-cols-3 gap-2">
              <div className="rounded-lg bg-green/10 border border-green/30 px-3 py-2">
                <div className="text-[11px] text-muted">Salió de la wallet</div>
                <div className="num font-semibold text-lg">{listaMonedas(elegido.salio) || "—"}</div>
              </div>
              <div className="rounded-lg border border-line px-3 py-2">
                <div className="text-[11px] text-muted">Recibió</div>
                <div className="num font-semibold text-lg">{listaMonedas(elegido.recibio) || "—"}</div>
                {(() => {
                  const ps = elegido.items.flatMap((x) => (x.pago ? [x.pago, ...(x.extra ?? [])] : []));
                  const con = ps.filter((p) => recibido(p)).length;
                  return con < ps.length ? <div className="text-[10px] text-muted">Effi da este dato en {con} de {ps.length} pagos (desde mediados de octubre)</div> : null;
                })()}
              </div>
              <div className="rounded-lg border border-line px-3 py-2 col-span-2 sm:col-span-1">
                <div className="text-[11px] text-muted">Quincenas</div>
                <div className="num font-semibold text-lg">{elegido.items.length}
                  <span className={`ml-2 text-xs ${elegido.items.every((x) => x.estado === "cuadra") ? "text-green" : "text-red"}`}>
                    {elegido.items.every((x) => x.estado === "cuadra") ? "✓ todas conciliadas" : `${elegido.items.filter((x) => x.estado !== "cuadra").length} por revisar`}
                  </span>
                </div>
              </div>
            </div>
            <TablaScroll>
              <thead><tr>
                <th className="text-left">Quincena</th>
                <th className="text-right">En el PyG</th>
                <th className="text-right">Salió</th>
                <th className="text-right">Recibió</th>
                <th className="text-left">Pagado el</th>
                <th className="text-left">Estado</th>
              </tr></thead>
              <tbody>
                {elegido.items.map((x, i) => {
                  const ps = x.pago ? [x.pago, ...(x.extra ?? [])] : [];
                  const rec = ps.length ? sumaRecibido(ps, recibido) : null;
                  const otro = x.pago?.beneficiario && x.pago.beneficiario !== elegido.beneficiario ? x.pago.beneficiario.split(" ")[0] : null;
                  return (
                    <tr key={i}>
                      <td className="whitespace-nowrap font-medium">{nombreQ(x, años.length > 1)}</td>
                      <td className="text-right num whitespace-nowrap">{x.linea ? dinero(x.linea.monto, x.linea.cuenta) : "—"}</td>
                      <td className="text-right num whitespace-nowrap font-semibold">{ps.length ? enMoneda(ps.reduce((a, y) => a + y.valor, 0), ps[0].moneda) : "—"}</td>
                      <td className="text-right num whitespace-nowrap text-muted">{rec ? enMoneda(...rec) : "—"}</td>
                      <td className="whitespace-nowrap text-muted">{ps.map((y) => fechaCorta(y.fecha)).join(" + ") || "—"}{otro && <span className="text-amber"> · a {otro}</span>}</td>
                      <td className="whitespace-nowrap"><span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${ESTADO[x.estado].cls}`}>{ESTADO[x.estado].txt}</span></td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-text/30 font-semibold">
                  <td>Total · {periodo}</td>
                  <td className="text-right num whitespace-nowrap">{elegido.pyg.map(([cu, v]) => dinero(v, cu)).join(" · ") || "—"}</td>
                  <td className="text-right num whitespace-nowrap">{listaMonedas(elegido.salio) || "—"}</td>
                  <td className="text-right num whitespace-nowrap">{listaMonedas(elegido.recibio) || "—"}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </TablaScroll>
          </Panel>
        </div>
      )}

      <Panel titulo="Nómina por persona" className="mt-3"
        detalle={unMes
          ? "Lo que salió de la wallet en cada quincena y, debajo, lo que recibió la persona. ✓ verde = conciliado con el PyG. Toque un nombre para ver su historial."
          : "Lo que salió de la wallet en cada mes (las dos quincenas juntas). ✓ verde = todo conciliado. Toque un nombre para verlo quincena a quincena."}>
        {personas.length ? (
          <TablaScroll>
            <thead><tr>
              <th className="text-left">Persona</th>
              {columnas.map((c) => <th key={c} className="text-left">{tituloColumna(c)}</th>)}
              <th className="text-right">Total</th>
            </tr></thead>
            <tbody>
              {personas.map((r) => (
                <tr key={r.clave} className={`align-top ${r.clave === pSel ? "bg-text/5" : ""}`}>
                  <td className="min-w-[9rem] sm:whitespace-nowrap">
                    <Link href={url({ mes: mesParam, varios, p: r.clave === pSel ? null : r.clave, ancla: r.clave !== pSel })}
                      className="font-medium underline decoration-dotted decoration-muted underline-offset-4 hover:decoration-text">
                      {r.bandera} {r.beneficiario ?? r.persona}
                    </Link>
                    {r.banco && <div className="text-[11px] text-muted">{r.banco}</div>}
                  </td>
                  {columnas.map((c) => (
                    <td key={c} className="whitespace-nowrap">
                      {unMes
                        ? (r.celdas[c] ?? []).map((x, k) => <Celda key={k} x={x} titular={r.beneficiario} recibido={x.pago ? sumaRecibido([x.pago, ...(x.extra ?? [])], recibido) : null} mesSinPyg={!delPeriodo.length} />)
                        : r.celdas[c]?.length ? <CeldaMes xs={r.celdas[c]} recibido={recibido} /> : null}
                    </td>
                  ))}
                  <td className="text-right whitespace-nowrap">
                    <div className="num font-semibold">{r.salio.length ? listaMonedas(r.salio) : r.pyg.map(([cu, v]) => dinero(v, cu)).join(" · ")}</div>
                    {r.recibio.length > 0 && <div className="text-[11px] text-muted num">{listaMonedas(r.recibio)}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-text/30 font-semibold">
                <td className="whitespace-nowrap">
                  <div>Total nómina {queEs}</div>
                  <div className="text-[11px] font-normal text-muted">Es lo que se cargó al PyG</div>
                </td>
                {columnas.map((c) => (
                  <td key={c} className="num whitespace-nowrap">
                    {Object.entries(suma(filas.filter((x) => x.linea && columnaDe(x) === c), (x) => x.linea!.cuenta, (x) => x.linea!.monto))
                      .map(([cu, v]) => `${infoCuenta(cu).bandera} ${dinero(v, cu)}`).join(" · ") || "—"}
                  </td>
                ))}
                <td className="text-right num whitespace-nowrap">
                  <div className="text-base">{Object.entries(pygPorPais).map(([cu, v]) => `${infoCuenta(cu).bandera} ${dinero(v, cu)}`).join(" · ") || "—"}</div>
                  <div className={`text-[11px] font-normal ${alertas ? "text-red" : "text-green"}`}>
                    {alertas ? `Salió de la wallet ${Object.entries(pagadoPorMoneda).map(([mo, v]) => enMoneda(v, mo)).join(" + ")}` : "✓ Igual a lo que salió de la wallet"}
                  </div>
                </td>
              </tr>
            </tfoot>
          </TablaScroll>
        ) : <Vacio>No hay nómina en el PyG ni pagos de nómina en {periodo.toLowerCase()}.</Vacio>}
        {unMes && !delPeriodo.length && pagosPeriodo.length > 0 && (
          <p className="text-xs text-amber mt-3">
            {periodo} no tiene nómina cargada en el PyG: los {pagosPeriodo.length} pagos salen como «no está en el PyG» y la utilidad del mes queda sin restar la nómina.
          </p>
        )}
      </Panel>
    </>
  );
}

// Casilla de un mes (vista de varios meses): lo que salió en el mes, ✓ si todas sus quincenas están conciliadas.
function CeldaMes({ xs, recibido }: { xs: Fila[]; recibido: (p: Pago) => [number, string] | null }) {
  const ps = xs.flatMap((x) => (x.pago ? [x.pago, ...(x.extra ?? [])] : []));
  const ok = xs.every((x) => x.estado === "cuadra");
  const rojo = xs.some((x) => x.estado === "diferencia" || x.estado === "sin_pago");
  const porMoneda = ps.reduce<Record<string, number>>((a, p) => ({ ...a, [p.moneda]: (a[p.moneda] ?? 0) + p.valor }), {});
  const rec = ps.length ? sumaRecibido(ps, recibido) : null;
  const salio = Object.entries(porMoneda).map(([mo, v]) => enMoneda(v, mo)).join(" + ");
  const pendientes = xs.filter((x) => x.estado !== "cuadra").length;
  return (
    <div className={`my-0.5 rounded-lg border px-2 py-1 ${ok ? "border-green/40 bg-green/10" : rojo ? "border-red/50 bg-red/10" : "border-amber/50 bg-amber/10"}`}
      title={ps.map((p) => `${enMoneda(p.valor, p.moneda)} el ${fechaCorta(p.fecha)}`).join(" · ")}>
      <div className="flex items-center gap-1.5">
        <span className={`num font-semibold ${ps.length ? "" : "text-muted"}`}>{salio || "—"}</span>
        <span className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold text-white ${ok ? "bg-green" : rojo ? "bg-red" : "bg-amber"}`}>{ok ? "✓" : "!"}</span>
      </div>
      {rec && !(ps.length && rec[1] === ps[0].moneda && Math.abs(rec[0] - ps.reduce((a, p) => a + p.valor, 0)) < 0.01) && <div className="text-[11px] text-muted num">{enMoneda(...rec)}</div>}
      <div className={`text-[10px] ${ok ? "text-muted" : rojo ? "text-red" : "text-amber"}`}>{xs.length} {xs.length === 1 ? "quincena" : "quincenas"}{pendientes ? ` · ${pendientes} por revisar` : ""}</div>
    </div>
  );
}

// Una celda corta: el valor pagado, ✓ si está conciliado y, debajo, lo que recibió la persona. Solo se escribe más
// cuando algo no cuadra (diferencia, sin pago, no está en el PyG o lo cobró otra persona).
function Celda({ x, titular, recibido, mesSinPyg }: { x: Fila; titular: string | null; recibido: [number, string] | null; mesSinPyg: boolean }) {
  const l = x.linea, p = x.pago;
  const todos = p ? [p, ...(x.extra ?? [])] : [];
  const ok = x.estado === "cuadra";
  const valor = p ? enMoneda(todos.reduce((a, y) => a + y.valor, 0), p.moneda) : l ? dinero(l.monto, l.cuenta) : "—";
  const aviso = x.estado === "diferencia" && l && p ? `PyG ${dinero(l.monto, l.cuenta)}`
    : x.estado === "sin_pago" ? "Sin pago" : x.estado === "sin_pyg" && !mesSinPyg ? "No está en el PyG"
    : x.estado === "otra_categoria" && p ? `Retiro como «${p.categoria}»` : null;
  const otro = p?.beneficiario && p.beneficiario !== titular ? p.beneficiario.split(" ")[0] : null;
  return (
    <div className={`my-0.5 rounded-lg border px-2 py-1 ${ok ? "border-green/40 bg-green/10" : x.estado === "otra" || x.estado === "sin_pyg" || x.estado === "otra_categoria" ? "border-amber/50 bg-amber/10" : "border-red/50 bg-red/10"}`} title={p ? todos.map((y) => `${enMoneda(y.valor, y.moneda)} el ${fechaCorta(y.fecha)}`).join(" + ") + `${p.beneficiario ? ` a ${p.beneficiario}` : ""}${p.detalle && !x.extra?.length ? `. ${p.detalle}` : ""}` : undefined}>
      <div className="flex items-center gap-1.5">
        <span className={`num font-semibold ${p ? "" : "text-muted"}`}>{valor}</span>
        <span className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold text-white ${ok ? "bg-green" : x.estado === "otra" || x.estado === "sin_pyg" || x.estado === "otra_categoria" ? "bg-amber" : "bg-red"}`} aria-label={ESTADO[x.estado].txt}>
          {ok ? "✓" : "!"}
        </span>
      </div>
      {/* Lo recibido solo si cambia algo (pesos, USDT): a una cuenta en dólares le llega lo mismo que salió. */}
      {recibido && !(p && recibido[1] === p.moneda && Math.abs(recibido[0] - todos.reduce((a, y) => a + y.valor, 0)) < 0.01) && <div className="text-[11px] text-muted num">{enMoneda(...recibido)}</div>}
      {todos.length > 1 && <div className="text-[10px] text-muted">en {todos.length} pagos</div>}
      {(aviso || otro) && (
        <div className={`text-[11px] ${ok ? "text-muted" : x.estado === "otra" || x.estado === "sin_pyg" ? "text-amber" : "text-red"}`}>
          {[otro && `a ${otro}`, aviso].filter(Boolean).join(" · ")}
        </div>
      )}
    </div>
  );
}

// Lo recibido de varios pagos de la misma quincena, sumado (si todos llegaron en la misma moneda).
function sumaRecibido(ps: Pago[], rec: (p: Pago) => [number, string] | null): [number, string] | null {
  const rs = ps.map(rec);
  if (rs.some((r) => !r) || new Set(rs.map((r) => r![1])).size > 1) return rs.length === 1 ? rs[0] : null;
  return [rs.reduce((a, r) => a + r![0], 0), rs[0]![1]];
}
