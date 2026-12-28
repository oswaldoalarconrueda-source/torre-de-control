import { redirect } from "next/navigation";
import { createClient, getUsuario } from "@/lib/supabase/server";
import { Peticiones, type Peticion } from "@/components/peticiones";
import { mensajeError } from "@/lib/formato";

// 📮 Peticiones (pedido del dueño, 5-dic-2026): empleados, socios y proveedores de todas las sociedades le dejan al dueño sus
// peticiones y necesidades (una herramienta o pantalla, un cambio, un problema, una mejora) en vez de escribirle por
// WhatsApp. Al dueño le llega aviso (push y correo) y las atiende como un CRM: estado, conversación y cierre.
export default async function PeticionesPage({ searchParams }: PageProps<"/peticiones">) {
  const u = await getUsuario();
  if (!u) redirect("/login");
  const sp = await searchParams;
  const abierta = typeof sp.p === "string" && Number(sp.p) > 0 ? Number(sp.p) : null;
  // Al dueño le llegan solo las de la sociedad que está mirando (28-dic-2026), más la que abre desde un aviso.
  const { data, error } = await (await createClient()).rpc("peticiones_lista", { p_abierta: abierta });
  const esOwner = u.rol === "owner";
  return (
    <>
      <div className="pt-8 mb-6">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">📮 Peticiones</h1>
        <p className="text-sm text-muted mt-1.5">
          {esOwner
            ? "Lo que te pide el equipo de la sociedad que estás mirando. Cámbiales el estado y respóndeles aquí: les llega la respuesta a su Centro de Control."
            : "¿Necesitas una herramienta, una pantalla, un cambio o tienes un problema? Déjalo aquí y le llega al dueño. Aquí mismo ves su respuesta, sin WhatsApp."}
        </p>
      </div>
      {error && <p className="text-sm text-red mb-4">{mensajeError(error.message)}</p>}
      <Peticiones lista={(data ?? []) as Peticion[]} esOwner={esOwner} abierta={abierta} />
    </>
  );
}
