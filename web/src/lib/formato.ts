import { infoCuenta } from "./paises";

const n = (v: unknown) => (v == null || v === "" ? null : Number(v));

export function dinero(v: unknown, cuenta: string, compacto = false) {
  const x = n(v);
  if (x == null || Number.isNaN(x)) return "—";
  const c = infoCuenta(cuenta);
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: c.divisa || "USD",
    currencyDisplay: "narrowSymbol",
    notation: compacto ? "compact" : "standard",
    maximumFractionDigits: compacto ? 1 : c.decimales,
    minimumFractionDigits: compacto ? 0 : c.decimales,
  }).format(x);
}

export const entero = (v: unknown) => {
  const x = n(v);
  return x == null ? "—" : new Intl.NumberFormat("es-CO").format(x);
};

export const pct = (v: unknown, dec = 1) => {
  const x = n(v);
  return x == null ? "—" : `${(x * 100).toFixed(dec).replace(".", ",")} %`;
};

export const dias = (v: unknown) => {
  const x = n(v);
  return x == null ? "—" : `${x.toFixed(1).replace(".", ",")} d`;
};

// Nombres de personas: iniciales en mayúscula y lo demás en minúscula ("ANA maria" → "Ana Maria").
export const nombrePropio = (s: string) => s.trim().toLocaleLowerCase("es").replace(/(^|[\s-])(\p{L})/gu, (_, a: string, b: string) => a + b.toLocaleUpperCase("es"));

export function haceCuanto(iso: string | null | undefined) {
  if (!iso) return "sin datos";
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return "hace segundos";
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  return `hace ${Math.round(s / 86400)} d`;
}

export const fechaHora = (iso: string | null | undefined) =>
  iso
    ? new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso))
    : "—";

// "2026-10-20" → "20 oct"
export const diaCorto = (iso: string | null | undefined) =>
  iso ? new Intl.DateTimeFormat("es-CO", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(`${iso}T12:00:00Z`)).replace(".", "") : "—";

// Nombre corto de la transportadora para las tablas de trabajo (Gintracom → Gintra, Servientrega → Servi).
const TRANS_CORTA: Record<string, string> = {
  GINTRACOM: "Gintra", SERVIENTREGA: "Servi", "INTER RAPIDÍSIMO": "Inter", COORDINADORA: "Coordi",
  "ENVÍA COLVANES": "Envía", "CARGO EXPRESO": "Cargo", LAARCOURIER: "Laar", "RED LOGISTIC": "Red Log",
};
export const transCorta = (t: string | null | undefined) => {
  if (!t) return "—";
  const p = t.trim().split(/\s+/)[0];
  return TRANS_CORTA[t.trim().toUpperCase()] ?? p.charAt(0).toUpperCase() + p.slice(1, 8).toLowerCase();
};

// Cuánto lleva algo, en minutos (desde un día, en días): "45 min", "380 min", "2 d".
// Tiempo desde una hora (regla del dueño, 20-nov): hasta 60 minutos en minutos, desde 1 hora en horas y desde 24 horas en días.
export const minutosDesde = (iso: string | null | undefined, ahora = Date.now()) => {
  if (!iso) return "—";
  const m = Math.max(0, Math.round((ahora - Date.parse(iso)) / 60_000));
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.floor(m / 60)} h`;
  const d = Math.floor(m / 1440);
  return `${d} ${d === 1 ? "día" : "días"}`;
};

// Regla del dueño (28-oct, ajustada 31-oct): en Joalix la segunda plataforma se muestra como "Others", nunca con su nombre real.
// En A un clic cada plataforma va con su nombre (Effi, Dropi, Smart; 22-nov-2026). Con el filtro «Smart» lo que no es Effi es Smart.
// Honduras y El Salvador solo venden por Drop: todo lleva ese nombre (28-dic-2026).
export const nombrePlataforma = (p: string, cuenta?: string, sel?: string) => {
  if (cuenta && infoCuenta(cuenta).soloDrop) return p === "Effi" ? p : "Drop";
  if (p === "Ambas") return "Todo";              // 24-nov-2026: el dueño pidió «Todo · Effi · Others» en todo el Centro de Control
  if (p !== "Dropi") return p;
  if (sel === "smart") return "Smart";
  return cuenta && infoCuenta(cuenta).sociedad === "A un clic" ? "Dropi" : "Others";
};

// Regla del dueño (21-nov): los nombres de centro de costos siempre con inicial mayúscula y lo demás en minúscula
// («VENTAS RECUPERADAS» → «Ventas recuperadas»). En la base, v_guias ya los entrega así (función nombre_centro).
export const nombreCentro = (c: string | null | undefined) => {
  const t = (c ?? "").trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase() : t;
};

// Error de la base para mostrar en pantalla. Cuando la base no responde (reinicio, saturada), Supabase devuelve la página
// HTML de Cloudflare entera («520», «521»…) o un tiempo agotado: se dice qué pasó en vez de mostrar ese código (3-dic-2026).
export const mensajeError = (m: string) =>
  /<!doctype|<html|fetch failed|statement timeout|connection|schema cache|^\s*$/i.test(m)
    ? "La base de datos no respondió. Espera un minuto y vuelve a cargar la página."
    : m;
