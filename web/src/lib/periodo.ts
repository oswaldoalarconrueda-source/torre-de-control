// Período por meses para las pantallas del menú 💸 Gastos (Nómina, Gastos operativos y otros). Pedido del dueño,
// 26-dic-2026: una ficha por año que agrupa todos sus meses, los meses sueltos y «Varios meses» para marcar los que quiera.
// En la URL: mes=2026-09 (un mes), mes=2026-09,2026-10 (varios) o mes=2026 (el año completo); varios=1 deja marcar.
export const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
export const sigMes = (m: string, n = 1) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);
export const mesCorto = (m: string) => MESES[Number(m.slice(5, 7)) - 1].slice(0, 3);
export const mesLargo = (m: string) => MESES[Number(m.slice(5, 7)) - 1];

export type Periodo = {
  disponibles: string[]; años: string[]; sel: string[]; varios: boolean; unMes: boolean; mes: string;
  añoCompleto?: string; mesParam: string; etiqueta: string;
};

export function leerPeriodo(sp: Record<string, string | string[] | undefined>, inicio: string, hoy: string): Periodo {
  const disponibles: string[] = [];
  for (let m = inicio; m <= hoy.slice(0, 7); m = sigMes(m)) disponibles.push(m);
  const años = [...new Set(disponibles.map((m) => m.slice(0, 4)))];
  const param = typeof sp.mes === "string" ? sp.mes : "";
  let sel = /^\d{4}$/.test(param) ? disponibles.filter((m) => m.startsWith(param)) : param.split(",").filter((m) => disponibles.includes(m));
  if (!sel.length) sel = [disponibles.includes(hoy.slice(0, 7)) ? hoy.slice(0, 7) : disponibles[disponibles.length - 1]];
  sel = [...new Set(sel)].sort();
  const mes = sel[sel.length - 1];
  const unMes = sel.length === 1;
  const añoCompleto = años.find((a) => {
    const ms = disponibles.filter((m) => m.startsWith(a));
    return ms.length > 1 && ms.length === sel.length && ms.every((m) => sel.includes(m));
  });
  const etiqueta = unMes ? `${mesLargo(mes)} ${mes.slice(0, 4)}` : añoCompleto ? `Todo ${añoCompleto}`
    : `${sel.map(mesCorto).join(", ")} ${[...new Set(sel.map((m) => m.slice(0, 4)))].join("–")}`;
  return { disponibles, años, sel, varios: sp.varios === "1" || sel.length > 1, unMes, mes, añoCompleto, mesParam: añoCompleto ?? sel.join(","), etiqueta };
}

// Enlace con el período y los demás parámetros de la pantalla (país, persona…).
export function urlPeriodo(o: { mes: string; varios?: boolean; extra?: Record<string, string | null | undefined>; ancla?: string }) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(o.extra ?? {})) if (v) q.set(k, v);
  q.set("mes", o.mes);
  if (o.varios) q.set("varios", "1");
  return `?${q}${o.ancla ? `#${o.ancla}` : ""}`;
}
