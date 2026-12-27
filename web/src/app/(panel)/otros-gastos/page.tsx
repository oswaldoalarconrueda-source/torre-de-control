import { redirect } from "next/navigation";

// «Otros gastos» se unió con «Gastos operativos» en una sola pantalla (pedido del dueño, 26-dic-2026). Los enlaces viejos
// llegan a la nueva con los mismos filtros.
export default async function OtrosGastosPage({ searchParams }: PageProps<"/otros-gastos">) {
  const sp = await searchParams;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string") q.set(k, v);
  redirect(`/gastos-operativos${q.size ? `?${q}` : ""}`);
}
