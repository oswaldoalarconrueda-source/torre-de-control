// Lee el Excel de la relación de Nequi (Efectivo Colombia): arriba lo que entró por mes, los reintegros a clientes y el saldo actual;
// abajo la tabla FECHA · NOMBRE · VALOR con los gastos. El archivo se sigue llenando y se vuelve a subir completo.

export type MovEfectivo = { fecha: string; tipo: "ingreso" | "reintegro" | "gasto"; grupo?: "apps" | "operativo"; concepto: string; monto: number };
export type LecturaEfectivo = { movs: MovEfectivo[]; saldo: number; avisos: string[] };

const limpio = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
const normal = (v: unknown) => limpio(v).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const APPS = /extension|semaforo|herramienta|trendtrack|dominio|shopify|chat ?gpt|openai|icomfly|lucid|ads ?power|dropi|landing/;

// Errores de digitación que se repiten en el archivo: se corrigen para que el gasto se lea bien en el PyG.
const CORREGIR: [RegExp, string][] = [
  [/trentra?n?d/gi, "Trendtrack"], [/herranienta/gi, "herramienta"], [/\brecara\b/gi, "recarga"], [/extension/gi, "extensión"], [/semaforo/gi, "Semáforo"],
  [/reparacion/gi, "Reparación"], [/icomfly/gi, "Icomfly"], [/chat gpt/gi, "ChatGPT"], [/ads power/gi, "AdsPower"], [/\s*\/\s*/g, " / "],
];
const legible = (v: unknown) => {
  const t = CORREGIR.reduce((s, [rx, x]) => s.replace(rx, x), limpio(v));
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const dia = (v: unknown) => {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  const m = limpio(v).match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
};

export function leerExcelEfectivo(filas: unknown[][]): LecturaEfectivo {
  const iCab = filas.findIndex((r) => { const c = r.map(normal); return c.includes("fecha") && c.includes("valor"); });
  if (iCab < 0) throw new Error("No encuentro la tabla de gastos (FECHA · NOMBRE · VALOR). ¿Es la relación de Nequi?");
  const cab = filas[iCab].map(normal);
  const iFecha = cab.indexOf("fecha"), iValor = cab.indexOf("valor"), iNombre = cab.findIndex((c) => c === "nombre" || c === "concepto");
  const avisos: string[] = [];

  const gastos: MovEfectivo[] = [];
  filas.slice(iCab + 1).forEach((r, i) => {
    const nombre = legible(r[iNombre]), monto = r[iValor], fecha = dia(r[iFecha]);
    if (!nombre && !fecha) return; // fila vacía o la suma del final
    if (typeof monto !== "number" || monto <= 0 || !fecha || !nombre) {
      if (typeof monto === "number" || fecha) avisos.push(`Fila ${iCab + i + 2}: le falta la fecha, el nombre o el valor. No se cargó.`);
      return;
    }
    gastos.push({ fecha, tipo: "gasto", grupo: APPS.test(normal(nombre)) ? "apps" : "operativo", concepto: nombre, monto });
  });
  if (!gastos.length) throw new Error("La tabla de gastos no trae filas con fecha y valor.");
  const fechas = gastos.map((g) => g.fecha).sort();

  // Los meses no traen año: el primero toma el del primer gasto y los demás siguen el orden de la lista.
  let anio = Number(fechas[0].slice(0, 4)), anterior = -1, saldo: number | null = null, totalIngresos: number | null = null, totalGastos: number | null = null, reintegros = 0;
  const ingresos: MovEfectivo[] = [];
  for (const r of filas.slice(0, iCab)) {
    const numero = r.find((c): c is number => typeof c === "number");
    const texto = normal(r.find((c) => typeof c === "string" && limpio(c)));
    if (numero == null) continue;
    const mes = MESES.findIndex((m) => texto.startsWith(m));
    if (mes >= 0) {
      const escrito = texto.match(/20\d\d/);
      if (escrito) anio = Number(escrito[0]); else if (mes < anterior) anio++;
      anterior = mes;
      if (numero > 0) ingresos.push({ fecha: `${anio}-${String(mes + 1).padStart(2, "0")}-01`, tipo: "ingreso", concepto: "Pagos de clientes", monto: numero });
    } else if (texto.startsWith("reintegro")) reintegros += numero;
    else if (texto.startsWith("saldo actual")) saldo = numero;
    else if (texto.startsWith("total ingresos")) totalIngresos = numero;
    else if (texto.startsWith("gastos")) totalGastos = numero;
  }
  if (!ingresos.length) throw new Error("No encuentro lo que entró por mes (por ejemplo «OCTUBRE»).");
  if (saldo == null) throw new Error("No encuentro el «Saldo actual Nequi».");
  // Los reintegros vienen en un solo total, sin fecha: van al último mes con ingresos.
  const movs = [...ingresos, ...(reintegros > 0 ? [{ fecha: ingresos.at(-1)!.fecha, tipo: "reintegro" as const, concepto: "Reintegros a clientes", monto: reintegros }] : []), ...gastos];
  const suma = (t: MovEfectivo["tipo"]) => movs.filter((m) => m.tipo === t).reduce((a, m) => a + m.monto, 0);
  if (totalIngresos != null && Math.abs(totalIngresos - (suma("ingreso") - suma("reintegro"))) > 1) avisos.push("El total de ingresos del archivo no coincide con la suma de los meses menos los reintegros.");
  if (totalGastos != null && Math.abs(totalGastos - suma("gasto")) > 1) avisos.push("El total de gastos del archivo no coincide con la suma de la tabla.");
  return { movs, saldo, avisos };
}
