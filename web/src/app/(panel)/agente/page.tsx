import { createClient, exigirModulo } from "@/lib/supabase/server";
import { hoyBogota, leerFiltros, rangoActivo, rangosRapidos, sumarDias } from "@/lib/filtros";
import { infoCuenta, nombreAgente, ordenCuenta } from "@/lib/paises";
import { Encabezado } from "@/components/encabezado";
import { Agente, type DatosAuto, type FleteRetenido, type Transportes } from "@/components/agente";
import { FabricaAgente, type DatosFabrica } from "@/components/fabrica-agente";
import { HuellaGuias } from "@/components/alerta-huella";
import type { AccionReciente, ConvenioSugerido, ExtraOrden, ParametrosPropuesta } from "@/components/orden-effi";
import { mensajeError } from "@/lib/formato";

// Primer día con órdenes en la vigilancia del agente.
const INICIO_AGENTE = "2026-10-01";

// 🤖 Agente de órdenes de venta, país por país (empieza por Colombia). Por ahora vigila: muestra cada orden con
// su remisión y su guía, y marca lo que falta o no cumple las reglas. Crear en Effi se activa más adelante.
export default async function AgentePage({ searchParams }: PageProps<"/agente">) {
  await exigirModulo("automatizacion");
  const sp = await searchParams;
  // Banderas: solo las tiendas que tienen agente y que la persona puede ver (en A un clic, Guatemala; Honduras y El
  // Salvador van por Drop). Sin país en el link abre Colombia de Joalix (pedido del dueño, 25-nov-2026: las asesoras
  // trabajan ahí). Solo cambia para Joalix: quien no ve TIENDA_CO (A un clic, Valka o el dueño mirando otra sociedad)
  // entra a la primera tienda con agente que sí ve, como antes.
  const { data: conAgente } = await (await createClient()).from("auto_config").select("cuenta");
  const visibles = (conAgente ?? []).map((x) => x.cuenta as string);
  const porDefecto = visibles.includes("TIENDA_CO") ? "TIENDA_CO" : ([...visibles].sort((a, b) => ordenCuenta(a) - ordenCuenta(b))[0] ?? "TIENDA_CO");
  const f = leerFiltros({ ...sp, c: typeof sp.c === "string" ? sp.c : porDefecto });
  const cuenta = f.cuentas?.[0] ?? porDefecto;
  // Calendario: sin fechas en la URL abre en Hoy (pedido del dueño, 5-dic-2026; antes era el mes en curso). Un rango que
  // termina hoy (Hoy, 7 días, Este mes…) es "en vivo": las órdenes del rango más todo lo que sigue pendiente de los 31 días
  // anteriores, para que nada de ayer o antes se quede sin hacer; arriba se cuentan aparte las de hoy y las de días
  // anteriores. Un rango que termina antes de hoy es historial, hasta 7 días (Colombia tiene cientos de órdenes por día).
  const hoy = hoyBogota();
  const hasta = typeof sp.h === "string" ? f.hasta : hoy;
  const desdePedido = typeof sp.d === "string" ? f.desde : hoy;
  const enVivo = hasta >= hoy;
  const desde = enVivo
    ? (desdePedido < sumarDias(hoy, -30) ? sumarDias(hoy, -30) : desdePedido)
    : (desdePedido < sumarDias(hasta, -6) ? sumarDias(hasta, -6) : desdePedido);
  // En vivo siempre se miran 31 días hacia atrás: solo vuelven las órdenes que siguen abiertas (son pocas), no todas.
  const dias = 31;
  const esHoy = enVivo;
  const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const fecha = (iso: string) => `${Number(iso.slice(8, 10))} ${MESES[Number(iso.slice(5, 7)) - 1]}`;
  const nombre = rangoActivo(rangosRapidos(hoy, INICIO_AGENTE), desde, hasta)?.label;
  const rango = esHoy ? null : {
    desde, hasta,
    etiqueta: `${nombre ? `${nombre} · ` : ""}${desde === hasta ? fecha(desde) : `${fecha(desde)} – ${fecha(hasta)}`}${desde !== desdePedido ? " (últimos 7 días del rango)" : ""}`,
  };
  const supabase = await createClient();
  const [{ data: config }, { data, error }, { data: fabrica }, { data: extra }, { data: acciones }, { data: propuesta }, { data: convenios }, { data: retenidos }] = await Promise.all([
    supabase.from("auto_config").select("cuenta,modo,transportes:reglas->transportes").eq("cuenta", cuenta).maybeSingle(),
    supabase.rpc("auto_lista", rango ? { p_cuenta: cuenta, p_dias: 3, p_desde: desde, p_hasta: hasta } : { p_cuenta: cuenta, p_dias: dias, p_solo_abiertas: true }),
    supabase.rpc("auto_fabrica", rango ? { p_cuenta: cuenta, p_desde: desde, p_hasta: hasta } : { p_cuenta: cuenta }),
    // Lista "estilo Effi": historial del cliente y transportadoras de la ciudad de las órdenes abiertas, y los cambios en curso.
    rango ? Promise.resolve({ data: null }) : supabase.rpc("auto_ordenes_extra", { p_cuenta: cuenta, p_dias: dias }),
    supabase.rpc("auto_acciones_recientes", { p_cuenta: cuenta }),
    // Tarifas de la propuesta logística del país (flete estimado cuando no hay guías propias).
    rango ? Promise.resolve({ data: null }) : supabase.rpc("auto_propuesta_flete", { p_cuenta: cuenta }),
    // Órdenes rechazadas por existencias: a qué convenio cambiarlas (o si el artículo está agotado en todos).
    rango ? Promise.resolve({ data: null }) : supabase.rpc("auto_convenio_sugerido", { p_cuenta: cuenta }),
    // Colombia: órdenes que el agente no hizo porque Effi cotizó un flete alto; decide una persona (4-dic).
    rango || cuenta !== "TIENDA_CO" ? Promise.resolve({ data: null }) : supabase.rpc("auto_fletes_retenidos", { p_cuenta: cuenta }),
  ]);
  const pais = infoCuenta(cuenta);
  // Historial: auto_lista ya manda el plan resumido y, pasadas las 300 órdenes que muestra la tabla, solo lo de los contadores.
  const datos = rango && data ? (data as DatosAuto) : data ? {
    // En vivo: las órdenes del rango (en hora del país) y, de antes, solo las que siguen pendientes.
    ...(data as DatosAuto),
    ordenes: (data as DatosAuto).ordenes.filter((o) => !["completa", "anulada", "resuelta"].includes(o.estado) ||
      new Intl.DateTimeFormat("en-CA", { timeZone: pais.zona }).format(new Date(o.fecha)) >= desde),
  } : null;

  return (
    <>
      <Encabezado
        titulo={`🤖 ${nombreAgente(cuenta)}`}
        subtitulo={`${pais.bandera} ${pais.nombre} · cada orden de venta debe pasar a remisión con su convenio y tener guía. Si el cliente empieza con *, va por el centro de costos Recuperado; si empieza con +, por Sin confirmar.`}
        f={{ ...f, desde, hasta }}
        inicio={INICIO_AGENTE}
        soloCuentas={(conAgente ?? []).map((x) => x.cuenta as string)}
        soloConGuias={false}
      />
      {/* "vigilar" = solo se traen sus órdenes y remisiones (para En vivo); el agente de ese país sigue en prueba. */}
      {!config || config.modo === "vigilar" ? (
        <div className="space-y-4">
          {/* Los mismos botones que en Guatemala y Ecuador, en prueba: aquí todavía no se ejecuta nada en Effi. */}
          <div className="card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="relative inline-flex size-3 rounded-full bg-amber" />
              <div>
                <div className="font-semibold">Modo: En prueba</div>
                <div className="text-xs text-muted">El agente de {pais.nombre} todavía no ejecuta nada en Effi.</div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button disabled title="En prueba: todavía no se ejecuta nada en este país"
                className="inline-flex items-center gap-2 rounded-full bg-green/40 px-5 py-2.5 text-sm font-bold text-black/70 cursor-not-allowed">
                ▶ Ejecutar ahora
              </button>
              <button disabled title="En prueba: todavía no se ejecuta nada en este país"
                className="inline-flex items-center gap-2 rounded-full border border-green/30 px-5 py-2.5 text-sm font-bold text-green/60 cursor-not-allowed">
                ▶ Activar automático
              </button>
            </div>
          </div>
          {fabrica && <FabricaAgente d={fabrica as DatosFabrica} periodo={rango?.etiqueta} nombre={nombreAgente(cuenta)} />}
          <div className="card p-10 text-center">
            <div className="text-4xl">{pais.bandera}</div>
            <p className="font-display text-xl font-semibold mt-3">El agente de {pais.nombre} está en prueba</p>
            <p className="text-sm text-muted mt-1">Cuando definamos las reglas de este país, los botones se activan.</p>
          </div>
        </div>
      ) : (
        <>
          {error && <p className="text-sm text-red mb-4">{mensajeError(error.message)}</p>}
          {datos && <Agente key={`${cuenta}-${desde}-${hasta}`} cuenta={cuenta} datos={datos} transportes={(config?.transportes ?? {}) as Transportes}
            fabrica={fabrica as DatosFabrica | null} rango={rango}
            extra={(extra ?? {}) as Record<string, ExtraOrden>} acciones={(acciones ?? {}) as Record<string, AccionReciente>}
            propuesta={(propuesta ?? {}) as Record<string, ParametrosPropuesta>}
            retenidos={((retenidos as { ordenes?: Record<string, FleteRetenido> } | null)?.ordenes ?? {})}
            convenios={(convenios ?? {}) as Record<string, ConvenioSugerido>}
            huella={pais.pais === "GT" && !rango ? <HuellaGuias cuenta={cuenta} zona={pais.zona} /> : null} />}
        </>
      )}
    </>
  );
}
