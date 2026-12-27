import { exigirSocio } from "@/lib/supabase/server";
import { leerFiltros, type SP } from "@/lib/filtros";
import { kpiUtilidad } from "@/lib/datos";
import { dinero } from "@/lib/formato";
import { infoCuenta } from "@/lib/paises";
import { Encabezado } from "./encabezado";
import { TablaGastos } from "./cuadros-datos";

// Pantallas «Gastos operativos» y «Otros gastos» del menú 💸 Gastos (pedido del dueño, 26-dic-2026): el detalle por mes de
// lo que se carga a mano o por Excel (app_gastos_mensuales) y que resta el PyG. Un país a la vez, en su moneda.
export async function GastosTipo({ sp, tipo }: { sp: SP; tipo: "operativo" | "apps" }) {
  await exigirSocio();
  const f = leerFiltros(sp);
  const cuenta = f.cuentas?.[0] ?? "TIENDA_CO";
  const pais = infoCuenta(cuenta);
  const { data: u, error } = await kpiUtilidad(cuenta, f.desde, f.hasta, "ambas");
  const titulo = tipo === "operativo" ? "🧰 Gastos operativos" : "🧾 Otros gastos";
  return (
    <>
      <Encabezado titulo={titulo} f={f}
        subtitulo={`${pais.bandera} ${pais.nombre} · montos en ${pais.divisa}. ${tipo === "operativo"
          ? "Lo que cuesta operar cada mes (celulares, minutos y demás)."
          : "Aplicaciones y servicios que se pagan cada mes (Lucid, API de Meta, OpenAI y demás)."} Se toman los meses completos que toca el calendario y es lo mismo que resta el PyG.`} />
      {error && <p className="text-sm text-red">No se pudieron leer los gastos: {error}</p>}
      {u && <TablaGastos titulo={tipo === "operativo" ? "Gastos operativos por mes" : "Otros gastos por mes"} lineas={u.gastos[tipo].detalle}
        meses={u.gastos.meses} $={(v) => dinero(v, cuenta)} totalLabel={tipo === "operativo" ? "Total gastos operativos" : "Total otros gastos"} />}
    </>
  );
}
