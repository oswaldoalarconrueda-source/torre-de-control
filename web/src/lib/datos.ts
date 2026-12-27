import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { enDemo } from "@/lib/demo-server";

// Consultas de la pestaña Datos compartidas entre bloques: cache() evita repetirlas en la misma petición.

export type Plataforma = "ambas" | "effi" | "dropi" | "smart";

export type Despacho = {
  despachado: { n: number; venta: number; costo: number; costo_estimadas: number; flete: number };
  entregado: { n: number; venta: number; costo: number; costo_estimadas: number; flete: number };
  devoluciones: { n: number; flete_dev: number };
  plataformas: { effi: number; effi_entregadas: number; dropi: number; dropi_entregadas: number };
  fulfillment_wallet: number;
  comision_dropi: number;
  x4: number;
  transportadoras: { nombre: string; envios: number; flete: number }[];
};

// Recargo de la tarjeta sobre lo que cobra Meta (Davivienda, 2 %): es parte de la publicidad del país y del producto
// (decisión del dueño, 27-dic-2026). cop en pesos; monto en la moneda del país.
export type Recargo = { nombre: string; tarjeta: string; cop: number; monto: number; montoDia: number };
type FilaRecargo = { cuenta: string; tarjeta: string; banco: string; pct: number; cop: number; local: number | null; local_dia: number | null };
export const leerRecargos = (filas: FilaRecargo[] | null): Recargo[] => [...new Set((filas ?? []).map((x) => x.tarjeta))].map((t) => {
  const xs = (filas ?? []).filter((x) => x.tarjeta === t);
  const suma = (k: "cop" | "local" | "local_dia") => xs.reduce((a, x) => a + Number(x[k] ?? 0), 0);
  return { nombre: `Recargo ${Number(xs[0].pct)} % ${xs[0].banco}`, tarjeta: t, cop: suma("cop"), monto: suma("local"), montoDia: suma("local_dia") };
});

type Gasto = { total: number; detalle: { mes: string; concepto: string; monto: number }[] };
export type Utilidad = {
  pyg: { plataforma: "Effi" | "Dropi"; concepto: string; monto: number; n: number; excluido: boolean }[];
  pyg_total: number;
  proyeccion: { n: number; total: number; detalle: { plataforma: "Effi" | "Dropi"; n: number; flete_dev_prom: number | null; total: number }[] | null };
  publicidad: {
    fuente: "diaria" | "mensual" | null; total: number | null; cop: number | null; dias: number | null;
    ultimo: string | null; ultimo_cargado: string | null; cuentas: { nombre: string; cop: number; monto: number }[];
    recargos: Recargo[]; // recargo de la tarjeta sobre las compras de Meta: ya va sumado en total
  };
  gastos: { meses: string[]; apps: Gasto; admin: Gasto; operativo: Gasto };
  dropi: { ordenes: number; ultima_orden: string | null; ultima_cartera: string | null };
  utilidad_neta: number;
};

const args = (cuenta: string, desde: string, hasta: string, plataforma: Plataforma) =>
  ({ p_cuenta: cuenta, p_desde: desde, p_hasta: hasta, p_plataforma: plataforma });

export const kpiDespacho = cache(async (cuenta: string, desde: string, hasta: string, plataforma: Plataforma) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("kpi_despacho", args(cuenta, desde, hasta, plataforma));
  return { data: data as Despacho | null, error: error?.message ?? null };
});

export const kpiUtilidad = cache(async (cuenta: string, desde: string, hasta: string, plataforma: Plataforma) => {
  const supabase = await createClient();
  // La demo está congelada: ahí no se suma el recargo.
  const [{ data, error }, rec] = await Promise.all([
    supabase.rpc("kpi_utilidad", args(cuenta, desde, hasta, plataforma)),
    enDemo().then((demo) => (demo ? null : supabase.rpc("publicidad_recargo", { p_cuentas: [cuenta], p_desde: desde, p_hasta: hasta }))),
  ]);
  const u = data as Utilidad | null;
  if (!u) return { data: null, error: error?.message ?? null };
  const recargos = leerRecargos((rec?.data ?? null) as FilaRecargo[] | null);
  const extra = recargos.reduce((a, x) => a + x.monto, 0);
  return {
    data: { ...u, publicidad: { ...u.publicidad, recargos, total: extra ? Number(u.publicidad.total ?? 0) + extra : u.publicidad.total }, utilidad_neta: Number(u.utilidad_neta) - extra },
    error: error?.message ?? rec?.error?.message ?? null,
  };
});

export type Pendientes = {
  inconsistencias: { plataforma: "Effi" | "Dropi"; guia: string | null; fecha: string; transportadora: string | null; venta: number; costo: number; flete: number; flete_dev: number }[];
  proyeccion: { plataforma: "Effi" | "Dropi"; estado: string; n: number; flete_dev_prom: number | null; flete_proyectado: number; fulfillment: number }[];
};

export const kpiPendientes = cache(async (cuenta: string, desde: string, hasta: string, plataforma: Plataforma) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("kpi_pendientes", args(cuenta, desde, hasta, plataforma));
  return { data: data as Pendientes | null, error: error?.message ?? null };
});

// Primer y último día con guías de la tienda (nota al pie de Datos).
export const rangoDatos = cache(async (cuenta: string) => {
  const supabase = await createClient();
  const q = (asc: boolean) => supabase.from("effi_guias").select("fecha_trans").eq("cuenta", cuenta).order("fecha_trans", { ascending: asc }).limit(1).maybeSingle();
  const [a, b] = await Promise.all([q(true), q(false)]);
  return { desde: (a.data?.fecha_trans as string | undefined) ?? null, hasta: (b.data?.fecha_trans as string | undefined) ?? null };
});
