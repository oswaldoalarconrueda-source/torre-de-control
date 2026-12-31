import { createClient, exigirSocio, sociedadEnPantalla } from "@/lib/supabase/server";
import { hoyBogota, leerFiltros } from "@/lib/filtros";
import { infoCuenta, ordenCuenta } from "@/lib/paises";
import { dinero } from "@/lib/formato";
import { leerPeriodo, mesLargo, sigMes } from "@/lib/periodo";
import { Panel, TablaScroll, Vacio } from "@/components/ui";
import { BanderasPaises, leerPaises } from "@/components/banderas-paises";
import { SelectorPeriodo } from "@/components/selector-periodo";

// 🧰 Gastos operativos y otros (pedido del dueño, 26-dic-2026): una sola pantalla para lo que cuesta operar (celulares,
// minutos…) y las aplicaciones y servicios que se pagan cada mes (API de WhatsApp, Lucid, OpenAI…). Todos los países de la
// sociedad juntos, con la bandera en cada concepto, y el mismo filtro de meses que Nómina (año, mes o varios meses).
// Sale de app_gastos_mensuales (tipo «operativo» y «apps»), que es lo mismo que resta el PyG. La nómina (gastos
// administrativos) va aparte, en 👷 Nómina. Solo dueño y socios.
const INICIO = "2026-07";
const GRUPOS = [
  { tipo: "operativo", titulo: "🧰 Gastos operativos", porque: "Lo que cuesta operar cada mes: líneas, minutos y demás herramientas del equipo." },
  { tipo: "apps", titulo: "🧾 Aplicaciones y servicios", porque: "Programas que se pagan cada mes para vender y atender: bots de WhatsApp, inteligencia artificial y tienda." },
] as const;

// Para qué sirve cada concepto (se busca por palabra; si no hay, la casilla queda vacía y se puede pedir que se agregue).
const PARA_QUE: [RegExp, string][] = [
  [/taxes?\s*deepseek|impuesto/i, "Impuesto que se cobra sobre la recarga de DeepSeek"],
  [/api\s*meta|whatsapp/i, "API de WhatsApp de Meta: cada mensaje que el bot envía a los clientes"],
  [/lucid/i, "LucidBot / LucidSales: el bot que atiende y cierra ventas por WhatsApp"],
  [/openai|chatgpt/i, "Inteligencia artificial (OpenAI) que usan los bots y el equipo"],
  [/deepseek/i, "Inteligencia artificial (DeepSeek) con la que responden los bots"],
  [/claude|anthropic/i, "Inteligencia artificial (Claude) para el equipo y los reportes"],
  [/ecom\s*magic/i, "Inteligencia artificial para imágenes y creativos de productos"],
  [/shopify/i, "Tienda en línea donde entran los pedidos"],
  [/icomfly/i, "Conecta la tienda con los pedidos de Effi"],
  [/kie ai/i, "Inteligencia artificial para crear imágenes y videos"],
  [/supabase/i, "Base de datos del Centro de Control"],
  [/vercel/i, "Mantiene en línea el Centro de Control"],
  [/trendtrack/i, "Buscar productos y anuncios que están vendiendo"],
  [/canva/i, "Diseño de imágenes y piezas"],
  [/capcut/i, "Edición de videos para los anuncios"],
  [/heygen/i, "Videos con presentadores hechos con inteligencia artificial"],
  [/magnific/i, "Inteligencia artificial para mejorar imágenes"],
  [/windsor/i, "Conecta los datos de publicidad con los reportes"],
  [/google\s*cloud/i, "Servicios de Google en la nube"],
  [/zadarma/i, "Línea telefónica por internet para llamar"],
  [/namecheap|godaddy|dominio/i, "Dirección web (dominio) de la tienda"],
  [/scalboost/i, "Herramientas para tiendas en línea"],
  [/cuota de manejo/i, "Lo que cobra el banco cada mes por tener la tarjeta"],
  [/^intereses/i, "Lo que cobró el banco por pagar la tarjeta después de la fecha"],
  [/comisi[oó]n por retiros/i, "Lo que cobra Effi por cada retiro de la wallet"],
  [/alistamiento/i, "Trabajo extra de la bodega al preparar los pedidos"],
  [/\bsim\b/i, "Recarga de la línea del celular con que se atiende a los clientes"],
  [/celular|minutos|l[ií]nea/i, "Líneas y minutos para llamar y escribir a los clientes"],
];
const paraQue = (c: string) => PARA_QUE.find(([rx]) => rx.test(c))?.[1] ?? null;

type Linea = { cuenta: string; mes: string; tipo: "operativo" | "apps"; concepto: string; monto: number };

export default async function GastosOperativosPage({ searchParams }: PageProps<"/gastos-operativos">) {
  await exigirSocio();
  const sp = await searchParams;
  const f = leerFiltros(sp);
  const per = leerPeriodo(sp, INICIO, hoyBogota());
  const c0 = f.cuentas?.[0] ?? "";

  const supabase = await createClient();
  const sociedad = await sociedadEnPantalla(supabase, c0);
  const { data: cs } = await supabase.from("effi_accounts").select("slug").eq("sociedad", sociedad).eq("tipo", "tienda");
  const cuentas = (cs ?? []).map((c) => c.slug as string).sort((a, b) => ordenCuenta(a) - ordenCuenta(b));
  // Banderas elegidas; sin nada, todos los países.
  const { ver, todas, param: paises } = leerPaises(sp, cuentas);
  const { data, error } = await supabase.from("app_gastos_mensuales").select("cuenta, mes, tipo, concepto, monto")
    .in("tipo", ["operativo", "apps"]).in("cuenta", ver).gte("mes", `${per.sel[0]}-01`).lt("mes", `${sigMes(per.mes)}-01`);
  const lineas = ((data ?? []) as Linea[]).map((l) => ({ ...l, mes: l.mes.slice(0, 7), monto: Number(l.monto) })).filter((l) => per.sel.includes(l.mes));

  // Una fila por país + concepto; una columna por mes elegido.
  const columnas = per.sel;
  type Fila = { clave: string; cuenta: string; concepto: string; porMes: Record<string, number>; total: number };
  const filasDe = (tipo: Linea["tipo"]) => {
    const m = new Map<string, Fila>();
    for (const l of lineas.filter((x) => x.tipo === tipo)) {
      const k = `${l.cuenta}|${l.concepto.trim().toLowerCase()}`;
      if (!m.has(k)) m.set(k, { clave: k, cuenta: l.cuenta, concepto: l.concepto.trim(), porMes: {}, total: 0 });
      const fi = m.get(k)!;
      fi.porMes[l.mes] = (fi.porMes[l.mes] ?? 0) + l.monto;
      fi.total += l.monto;
    }
    return [...m.values()].sort((a, b) => ordenCuenta(a.cuenta) - ordenCuenta(b.cuenta) || b.total - a.total);
  };
  const porPais = (xs: { cuenta: string; monto: number }[]) => {
    const t: Record<string, number> = {};
    for (const x of xs) t[x.cuenta] = (t[x.cuenta] ?? 0) + x.monto;
    return Object.entries(t).sort(([a], [b]) => ordenCuenta(a) - ordenCuenta(b));
  };
  const totalTipo = (tipo: Linea["tipo"]) => porPais(lineas.filter((l) => l.tipo === tipo));
  const sinDatos = per.sel.filter((m) => !lineas.some((l) => l.mes === m));

  return (
    <>
      <div className="pt-8 mb-6">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">🧰 Gastos operativos y otros</h1>
        <p className="text-sm text-muted mt-1.5">
          {sociedad ? `${sociedad} · ` : ""}{per.etiqueta} · {todas ? "todos los países juntos" : ver.map((x) => infoCuenta(x).nombre).join(", ")}, cada concepto con su bandera y en su moneda. Es lo mismo que resta el PyG; la nómina (gastos administrativos) está en 👷 Nómina.
        </p>
      </div>
      {/* Meses a la izquierda y banderas a la derecha; en el celular, una fila debajo de la otra. */}
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between lg:gap-4">
        <SelectorPeriodo p={per} extra={{ c: c0, paises }} />
        <BanderasPaises cuentas={cuentas} ver={ver} todas={todas} per={per} c={c0} className="mb-4 lg:shrink-0" />
      </div>
      {error && <p className="text-sm text-red mb-3">No se pudieron leer los gastos: {error.message}</p>}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          { titulo: "Gastos operativos", xs: totalTipo("operativo"), nota: GRUPOS[0].porque, acento: false },
          { titulo: "Aplicaciones y servicios", xs: totalTipo("apps"), nota: GRUPOS[1].porque, acento: false },
          { titulo: `Total · ${per.etiqueta}`, xs: porPais(lineas), nota: "Lo que resta el PyG de cada país por estos gastos", acento: true },
        ].map((k) => (
          <div key={k.titulo} className={`card p-4 ${k.acento ? "border-2 border-text/25" : ""}`}>
            <div className="text-xs text-muted">{k.titulo}</div>
            {k.xs.length ? (
              <div className="mt-1.5 space-y-0.5">
                {k.xs.map(([cu, v]) => (
                  <div key={cu} className="flex items-baseline justify-between gap-3">
                    <span className="text-sm">{infoCuenta(cu).bandera} {infoCuenta(cu).nombre}</span>
                    <span className="num text-lg font-semibold">{dinero(v, cu)}</span>
                  </div>
                ))}
              </div>
            ) : <div className="text-2xl font-semibold mt-1.5">—</div>}
            <div className="text-xs text-muted mt-2">{k.nota}</div>
          </div>
        ))}
      </div>

      {GRUPOS.map((g) => {
        const filas = filasDe(g.tipo);
        return (
          <Panel key={g.tipo} titulo={g.titulo} className="mt-3" detalle={g.porque}>
            {filas.length ? (
              <TablaScroll>
                <thead><tr>
                  <th className="text-left">Concepto</th>
                  <th className="text-left">Para qué sirve</th>
                  {columnas.map((m) => <th key={m} className="text-right">{mesLargo(m)}{per.años.length > 1 ? ` ${m.slice(0, 4)}` : ""}</th>)}
                  {columnas.length > 1 && <th className="text-right">Total</th>}
                </tr></thead>
                <tbody>
                  {filas.map((r) => (
                    <tr key={r.clave}>
                      <td className="whitespace-nowrap font-medium">{infoCuenta(r.cuenta).bandera} {r.concepto}</td>
                      <td className="min-w-[12rem] text-xs text-muted">{paraQue(r.concepto) ?? "—"}</td>
                      {columnas.map((m) => <td key={m} className={`text-right num whitespace-nowrap ${r.porMes[m] ? "" : "text-muted"}`}>{r.porMes[m] ? dinero(r.porMes[m], r.cuenta) : "—"}</td>)}
                      {columnas.length > 1 && <td className="text-right num whitespace-nowrap font-semibold">{dinero(r.total, r.cuenta)}</td>}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  {/* Un total por país (cada uno en su moneda), así las columnas no se ensanchan. */}
                  {totalTipo(g.tipo).map(([cu, v], i) => (
                    <tr key={cu} className={`font-semibold ${i === 0 ? "border-t-2 border-text/30" : ""}`}>
                      <td colSpan={2} className="whitespace-nowrap">Total {infoCuenta(cu).bandera} {infoCuenta(cu).nombre}</td>
                      {columnas.map((m) => {
                        const t = lineas.filter((l) => l.tipo === g.tipo && l.mes === m && l.cuenta === cu).reduce((x, l) => x + l.monto, 0);
                        return <td key={m} className={`text-right num whitespace-nowrap ${t ? "" : "text-muted"}`}>{t ? dinero(t, cu) : "—"}</td>;
                      })}
                      {columnas.length > 1 && <td className="text-right num whitespace-nowrap">{dinero(v, cu)}</td>}
                    </tr>
                  ))}
                </tfoot>
              </TablaScroll>
            ) : <Vacio>No hay {g.titulo.replace(/^\S+\s/, "").toLowerCase()} cargados en {per.etiqueta.toLowerCase()}.</Vacio>}
          </Panel>
        );
      })}
      {sinDatos.length > 0 && (
        <p className="text-xs text-amber mt-3">
          Sin gastos operativos ni aplicaciones cargados{todas ? "" : ` en ${ver.map((x) => infoCuenta(x).nombre).join(", ")}`} para {sinDatos.map((m) => `${mesLargo(m)} ${m.slice(0, 4)}`).join(", ")}: el PyG de esos meses aún no los resta.
        </p>
      )}
    </>
  );
}
