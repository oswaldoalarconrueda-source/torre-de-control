import { createClient, exigirModulo } from "@/lib/supabase/server";
import { tieneModulo } from "@/lib/modulos";
import Link from "next/link";
import { hoyBogota, leerFiltros } from "@/lib/filtros";
import { infoCuenta, inicioSociedad, ordenCuenta } from "@/lib/paises";
import { Encabezado } from "@/components/encabezado";
import { HomologarCampanas, type CampanaHomologar } from "@/components/homologar-campanas";
import type { ProductoHistorico } from "@/components/asignar-producto";

// 🏷️ Campañas sin identificar (pedido del dueño, 23-nov-2026): submenú de Productos pero con su propio permiso ('campanas'),
// para dárselo a un empleado que diga de qué producto es cada campaña de Meta que las reglas no reconocen. Solo el
// calendario, las campañas del periodo y las sugerencias por nombre; Productos sigue igual.
export default async function CampanasSinIdentificarPage({ searchParams }: PageProps<"/campanas-sin-identificar">) {
  const u = await exigirModulo("campanas");
  const sp = await searchParams;
  const base = leerFiltros(sp);
  const supabase = await createClient();
  // Solo los países donde la persona tiene este permiso (el dueño: los de la sociedad que está viendo).
  const { data: vis } = await supabase.rpc("app_cuentas_visibles", { p_modulo: "campanas" });
  const permitidas = ((vis as string[] | null) ?? []).sort((a, b) => ordenCuenta(a) - ordenCuenta(b));
  // Desde que empezó la sociedad que se está viendo (A un clic, 1-ago; antes no hay campañas).
  const inicio = inicioSociedad(permitidas);
  const desde = base.desde < inicio ? inicio : base.desde;
  const f = { ...base, desde, hasta: base.hasta < desde ? desde : base.hasta };
  const pedida = f.cuentas?.[0];
  const cuenta = pedida && permitidas.includes(pedida) ? pedida : permitidas.includes("TIENDA_CO") ? "TIENDA_CO" : permitidas[0] ?? "TIENDA_CO";
  const pais = infoCuenta(cuenta);
  const hoy = hoyBogota();
  // Todas las sin identificar (pedido del dueño, 25-dic-2026): el número del menú cuenta todos los países desde el inicio; aquí
  // se ve cuántas hay en cada país y «Ver todas» las junta en una sola vista, sin ir de país en país ni de fecha en fecha.
  const verTodas = sp.todas === "1";
  type Datos = { campanas: CampanaHomologar[]; productos: string[] } | null;
  const cargar = async (c: string, d1: string, d2: string) => {
    const [{ data, error }, { data: hist }] = await Promise.all([
      supabase.rpc("prod_campanas", { p_cuenta: c, p_desde: d1, p_hasta: d2 }),
      supabase.rpc("prod_productos_historicos", { p_cuenta: c }),
    ]);
    const d = data as Datos;
    // Lo que la tienda ha vendido en toda su historia (más vendido primero); si algo falla, los nombres de las reglas.
    const vendidos = (hist as ProductoHistorico[] | null)?.length ? (hist as ProductoHistorico[]) : (d?.productos ?? []).map((producto) => ({ producto, guias: 0 }));
    // «Testeo» siempre disponible (de primera): campañas de prueba que no son de un producto vendido.
    const productos = [{ producto: "Testeo", guias: 0 }, ...vendidos.filter((p) => p.producto.trim().toLowerCase() !== "testeo")];
    return { c, d, error, productos };
  };
  const [actual, ...todo] = await Promise.all([cargar(cuenta, f.desde, f.hasta), ...permitidas.map((c) => cargar(c, inicio, hoy))]);
  const { d, error, productos } = actual;
  const pendientes = todo.map((x) => ({ ...x, sin: (x.d?.campanas ?? []).filter((c) => !c.manual && !c.regla) })).filter((x) => x.sin.length);
  const totalPend = pendientes.reduce((a, x) => a + x.sin.length, 0);
  const qsBase = new URLSearchParams(Object.entries(sp).filter(([, v]) => typeof v === "string") as [string, string][]);
  qsBase.delete("todas");
  const conTodas = new URLSearchParams(qsBase); conTodas.set("todas", "1");

  return (
    <>
      <Encabezado
        titulo="🏷️ Campañas sin identificar"
        subtitulo={`${pais.bandera} ${pais.nombre} · campañas de Meta con gasto en el periodo cuyo producto no se reconoce por el nombre. Elige de qué producto es cada una; Productos lo reparte solo. Gasto en COP, como cobra Meta.`}
        f={{ ...f, cuentas: [cuenta] }}
        inicio={inicio}
        soloCuentas={permitidas}
      />
      {totalPend > 0 && (
        <div className="card mb-3 flex flex-wrap items-center justify-between gap-3 border-amber/40 p-3 sm:p-4">
          <div className="text-sm">
            <span className="font-semibold">{totalPend} {totalPend === 1 ? "campaña sin identificar" : "campañas sin identificar"}</span>
            <span className="text-muted"> en todos los países desde {inicio === "2026-08-01" ? "agosto" : "julio"}: </span>
            {pendientes.map((x, i) => (
              <span key={x.c} className="whitespace-nowrap">{i ? " · " : ""}{infoCuenta(x.c).bandera} {infoCuenta(x.c).nombre} {x.sin.length}</span>
            ))}
          </div>
          {verTodas ? (
            <Link href={`?${qsBase.toString()}`} className="rounded-full border border-line px-3 py-1.5 text-xs font-semibold hover:bg-tinte/5">← Volver al filtro</Link>
          ) : (
            <Link href={`?${conTodas.toString()}`} className="rounded-full bg-amber px-3 py-1.5 text-xs font-bold text-black">Ver las {totalPend}</Link>
          )}
        </div>
      )}
      {verTodas && totalPend > 0 ? (
        <div className="space-y-4">
          {pendientes.map((x) => (
            <section key={x.c}>
              <h2 className="mb-2 font-display text-lg font-semibold">{infoCuenta(x.c).bandera} {infoCuenta(x.c).nombre} · {x.sin.length} sin identificar</h2>
              <HomologarCampanas cuenta={x.c} campanas={x.sin} productos={x.productos} puedeEditar={tieneModulo(u, "campanas")} desde={inicio} hasta={hoy} />
            </section>
          ))}
        </div>
      ) : error || !d ? (
        <p className="text-sm text-red">No se pudieron cargar las campañas: {error?.message ?? "sin datos"}</p>
      ) : (
        <HomologarCampanas cuenta={cuenta} campanas={d.campanas} productos={productos} puedeEditar={tieneModulo(u, "campanas")} desde={f.desde} hasta={f.hasta} />
      )}
    </>
  );
}
