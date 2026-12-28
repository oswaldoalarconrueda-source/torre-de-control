import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { hoyBogota, rangosRapidos, type Filtros } from "@/lib/filtros";
import { ordenCuenta } from "@/lib/paises";
import { FiltrosBar } from "./filtros-bar";

// Título de la pantalla + filtros de país y calendario (solo muestra las cuentas que el usuario puede ver).
// tipos: qué cuentas salen en la barra (los módulos de tiendas solo tiendas; Datos también la proveeduría).
// inicio: primer día que se puede elegir en el calendario (por defecto el inicio de los datos).
// soloCuentas: además, solo estas (p. ej. el Agente: las tiendas que tienen agente; Honduras y El Salvador no).
// soloConGuias (activo en todas las pantallas salvo el Agente): quita los países que no tienen ninguna guía (Effi u Others) en las fechas elegidas,
// p. ej. agosto de 2026 en Joalix: Colombia empezó en septiembre y Costa Rica en octubre, así que no salen.
export async function Encabezado({ titulo, subtitulo, f, conFechas = true, varios = false, tipos = ["tienda"], inicio, soloCuentas, soloConGuias = true }: {
  titulo: string; subtitulo: string; f: Filtros; conFechas?: boolean; varios?: boolean; tipos?: string[]; inicio?: string; soloCuentas?: string[];
  soloConGuias?: boolean;
}) {
  const supabase = await createClient();
  const { data } = await supabase.from("effi_accounts").select("slug").eq("activa", true).in("tipo", tipos).order("slug");
  let cuentas = (data ?? []).map((c) => c.slug as string).filter((c) => !soloCuentas || soloCuentas.includes(c))
    .sort((a, b) => ordenCuenta(a) - ordenCuenta(b));
  // El calendario arranca el primer día con ventas (guías de Effi u órdenes de Others) de los países que se ven,
  // p. ej. Joalix AA Group el 27-jul-2026: antes no hay nada que filtrar. Una pantalla puede fijar su propio inicio.
  // Las dos revisiones (primer día y países con guías) van al mismo tiempo, no una detrás de la otra.
  const buscarInicio = async () => {
    if (inicio || !conFechas || !cuentas.length) return inicio;
    const primeras = await Promise.all(cuentas.flatMap((c) => [
      supabase.from("effi_guias").select("f:fecha_trans").eq("cuenta", c).order("fecha_trans").limit(1).maybeSingle(),
      supabase.from("dropi_ordenes").select("f:fecha").eq("cuenta", c).order("fecha").limit(1).maybeSingle(),
    ]));
    const fechas = primeras.map((r) => (r.data?.f as string | undefined)?.slice(0, 10)).filter((x): x is string => !!x).sort();
    return fechas[0] ?? inicio;
  };
  const buscarVisibles = async () => {
    if (!soloConGuias || !conFechas || cuentas.length <= 1) return cuentas;
    const hasta = `${f.hasta}T23:59:59`;
    const conGuias = await Promise.all(cuentas.map(async (c) => {
      const [e, d] = await Promise.all([
        supabase.from("effi_guias").select("id").eq("cuenta", c).gte("fecha_trans", f.desde).lte("fecha_trans", hasta).limit(1),
        supabase.from("dropi_ordenes").select("id").eq("cuenta", c).gte("fecha", f.desde).lte("fecha", hasta).limit(1),
      ]);
      return (e.data?.length ?? 0) > 0 || (d.data?.length ?? 0) > 0;
    }));
    const visibles = cuentas.filter((_, i) => conGuias[i]);
    // Si en esas fechas ningún país tiene guías, se dejan todos para no quedar sin selector.
    return visibles.length ? visibles : cuentas;
  };
  const [primerDia, visibles] = await Promise.all([buscarInicio(), buscarVisibles()]);
  inicio = primerDia;
  cuentas = visibles;
  const hoy = hoyBogota();
  return (
    <div className="pt-8 mb-6 space-y-4">
      <div>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">{titulo}</h1>
        <p className="text-sm text-muted mt-1.5">{subtitulo}</p>
      </div>
      <Suspense>
        <FiltrosBar cuentas={cuentas} rangos={rangosRapidos(hoy, inicio)} hoy={hoy} minimo={inicio} desde={f.desde} hasta={f.hasta} seleccion={f.cuentas} conFechas={conFechas} varios={varios} />
      </Suspense>
    </div>
  );
}
