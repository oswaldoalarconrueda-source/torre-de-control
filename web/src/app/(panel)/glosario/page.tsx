import glosario from "@/lib/glosario.json";
import { createClient } from "@/lib/supabase/server";
import { infoCuenta } from "@/lib/paises";
import { GlosarioLista } from "./lista";

// Definiciones tomadas tal cual del Dashboard Joalix Group (constante GLOSARIO). En A un clic la otra plataforma va con su nombre.
export default async function GlosarioPage() {
  const { data: vis } = await (await createClient()).rpc("app_cuentas_visibles", { p_modulo: "resumen" });
  const cuentas = (vis as string[] | null) ?? [];
  const aunclic = cuentas.length > 0 && cuentas.every((c) => infoCuenta(c).sociedad === "A un clic");
  const terminos = (aunclic ? JSON.parse(JSON.stringify(glosario).replaceAll("Others", "Dropi")) : glosario) as { c: string; t: string; d: string; f: string; w: string }[];
  return (
    <div className="pt-8">
      <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">📖 Glosario</h1>
      <p className="text-sm text-muted mt-1.5">Qué significa cada término, cómo se calcula y dónde aparece. Las mismas definiciones de tu dashboard.</p>
      <GlosarioLista terminos={terminos} />
    </div>
  );
}
