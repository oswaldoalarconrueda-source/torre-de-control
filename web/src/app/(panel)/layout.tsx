import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createClient, getUsuario } from "@/lib/supabase/server";
import { haceCuanto } from "@/lib/formato";
import { Sidebar } from "@/components/sidebar";
import { SinAcceso } from "@/components/sin-acceso";
import { AgenteFlotante } from "@/components/agente-flotante";
import { AlertaHuella } from "@/components/alerta-huella";
import { AvisoCancelados } from "@/components/aviso-cancelados";
import { AvisoGuiasProveedor } from "@/components/guias-proveedor";
import { AvisoPeticiones } from "@/components/aviso-peticiones";
import { AvisoRetiros } from "@/components/aviso-retiros";
import { AnularEffi } from "@/components/anular-effi";
import { tieneModulo } from "@/lib/modulos";
import { infoCuenta, nombreAgente } from "@/lib/paises";
import { SelectorTema } from "@/components/selector-tema";
import { Latido } from "@/components/latido";
import { SoloLectura } from "@/components/solo-lectura";
import { BorrosoProductos } from "@/components/borroso-productos";
import { cookies } from "next/headers";
import { DEMO_COOKIE } from "@/lib/demo";

export default async function PanelLayout({ children }: LayoutProps<"/">) {
  const supabase = await createClient();
  // En paralelo: quién es el usuario, cuándo fue el último sync y las sociedades que puede ver.
  const [usuario, { data: ultimo }, { data: cuentas }, { data: lista }] = await Promise.all([
    getUsuario(),
    supabase.rpc("app_ultimo_sync"),
    supabase.from("effi_accounts").select("slug,sociedad,tipo"),
    supabase.from("app_sociedades").select("nombre").order("orden"),
  ]);
  if (!usuario) redirect("/login");
  // Recién registrado (espera aprobación), rechazado o desactivado: no entra al panel.
  if (usuario.rol === "pendiente" || usuario.rol === "rechazado" || !usuario.activo) {
    return <SinAcceso motivo={usuario.rol === "pendiente" ? "pendiente" : "sin_acceso"} nombre={usuario.nombre} email={usuario.email} />;
  }
  const sociedades = [...new Set((cuentas ?? []).map((c) => c.sociedad as string))];
  const sociedad = sociedades.join(" · ") || "Sin tiendas asignadas";
  // El dueño escoge qué sociedad mira (todas o una); los demás ven solo la suya.
  const esOwner = usuario.rol === "owner";
  // 🎬 Modo demostración (solo el dueño): septiembre de 2026 y solo lectura.
  const demo = esOwner && (await cookies()).get(DEMO_COOKIE)?.value === "1";
  const [{ data: yo }, { count: porAceptar }, { data: caida }] = esOwner
    ? await Promise.all([
      supabase.from("app_usuarios").select("sociedad_vista").eq("user_id", usuario.id).maybeSingle(),
      // Registros nuevos que esperan que el dueño los acepte (se avisan en "Solo para ti").
      supabase.from("app_usuarios").select("user_id", { count: "exact", head: true }).eq("rol", "pendiente"),
      // Webhooks de Effi caídos (effi_webhooks_vigilar): aviso rojo arriba mientras no vuelvan.
      supabase.from("effi_webhook_incidentes").select("cuentas,desde").is("resuelto_en", null).order("id", { ascending: false }).limit(1).maybeSingle(),
    ])
    : [{ data: null }, { count: 0 }, { data: null }];
  // ValerIA si ve alguna tienda de Joalix; en las demás sociedades, Agente.
  const agente = nombreAgente((cuentas ?? [])[0]?.slug as string ?? "");
  const opciones = esOwner ? (lista ?? []).map((x) => x.nombre as string) : null;

  return (
    <div className="md:flex">
      {!demo && <Latido />}
      <Suspense>
        <Sidebar acceso={usuario} email={usuario.email} sociedad={sociedad} ultimoSync={haceCuanto(ultimo as string | null)}
          agente={agente} sociedades={opciones} vista={(yo?.sociedad_vista as string | null) ?? null} porAceptar={porAceptar ?? 0}
          conProveeduria={(cuentas ?? []).some((c) => c.tipo === "proveeduria")}
          soloProveeduria={!!cuentas?.length && cuentas.every((c) => c.tipo === "proveeduria")} demo={demo} />
      </Suspense>
      {!demo && tieneModulo(usuario, "automatizacion") && <AgenteFlotante esOwner={esOwner} nombre={agente} />}
      {/* Huella del cliente: aviso al hacerse cada guía de Guatemala (solo trae las tiendas que el usuario ve). */}
      {!demo && tieneModulo(usuario, "automatizacion") && <AlertaHuella />}
      {/* Pedido cancelado en icomfly con guía de Effi: pop-up para anularla antes del despacho (25-nov-2026). */}
      {!demo && tieneModulo(usuario, "automatizacion") && <AvisoCancelados />}
      {/* Guías con problema del proveedor que se devolvieron: cobrarle el flete y el CPA (3-dic-2026). */}
      {!demo && tieneModulo(usuario, "dinero") && <AvisoGuiasProveedor />}
      {/* 📮 Bienvenida a Peticiones: una sola vez para cada persona del equipo (5-dic-2026). */}
      {!demo && <Suspense><AvisoPeticiones esOwner={esOwner} /></Suspense>}
      {/* 👤 Retiros de Effi que entran solos: persona nueva en la nómina o adelanto sin socio (28-dic-2026). */}
      {!demo && esOwner && <AvisoRetiros sociedad={(yo?.sociedad_vista as string | null) ?? null} />}
      {/* 🗑 Anular órdenes y remisiones en Effi desde cualquier pantalla (dueño, socios y el módulo «Anular en Effi»). */}
      {!demo && tieneModulo(usuario, "anular") && <AnularEffi />}
      <main className="relative flex-1 min-w-0 px-4 sm:px-6 lg:px-8 pb-24 lg:pb-16 max-w-[1400px]">
        <div className="absolute right-8 top-6 z-30 hidden md:block"><SelectorTema /></div>
        {demo && <div className="-mx-4 sm:-mx-6 lg:-mx-8"><SoloLectura /><BorrosoProductos /></div>}
        {!demo && caida && (
          <div className="mt-4 lg:mt-16 rounded-xl border border-red/50 bg-red/10 px-4 py-3 text-sm">
            <b className="text-red">🚨 Los webhooks de Effi dejaron de llegar</b>
            {" "}({(caida.cuentas as string[]).map((c) => infoCuenta(c).nombre).join(", ")}) desde {haceCuanto(caida.desde as string)}.
            <span className="text-muted"> El Centro de Control sigue al día: la API la está actualizando cada minuto. Conviene avisarle a Effi.</span>
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
