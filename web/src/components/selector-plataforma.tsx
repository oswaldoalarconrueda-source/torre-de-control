import Link from "next/link";
import type { Plataforma } from "@/lib/datos";

type SP = Record<string, string | string[] | undefined>;
const OPCIONES: { id: Plataforma; label: string; activo: string }[] = [
  { id: "ambas", label: "Todo", activo: "bg-gradient-to-r from-blue/30 to-amber/30 text-text" },
  { id: "effi", label: "Effi", activo: "bg-blue/25 text-text" },
  { id: "dropi", label: "Others", activo: "bg-amber/25 text-text" },
  { id: "smart", label: "Smart", activo: "bg-green/25 text-text" },
];

// Logo de cada plataforma junto a su nombre (28-dic-2026). «Todo» y «Others» (Joalix) van sin logo.
const LOGOS: Record<string, string[]> = {
  Effi: ["/plataformas/effi.svg"], Dropi: ["/plataformas/dropi.svg"], Drop: ["/plataformas/drop.svg"], Smart: ["/plataformas/smart.png"],
  "Dropi y Drop": ["/plataformas/dropi.svg", "/plataformas/drop.svg"],
};
const ConLogo = ({ nombre }: { nombre: string }) => (
  <span className="inline-flex items-center gap-1.5">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {(LOGOS[nombre] ?? []).map((src) => <img key={src} src={src} alt="" className="size-4 shrink-0 object-contain" />)}
    {nombre}
  </span>
);

export const leerPlataforma = (sp: SP): Plataforma =>
  (sp.pl === "effi" || sp.pl === "dropi" || sp.pl === "smart" ? sp.pl : "ambas");

// Filtro Todo / Effi / Others del Dashboard Joalix (solo en tiendas que venden por las dos plataformas). En A un clic cada
// plataforma va con su nombre (Dropi en vez de Others) y, si la tienda tiene pedidos de Smart Commerce, sale también «Smart».
// En Global con Guatemala y Honduras o El Salvador juntos, la opción suma las dos: «Dropi y Drop» (conDrop).
// En las tiendas que solo venden por Drop (Honduras y El Salvador) no hay nada que escoger: sale únicamente «Drop».
export function SelectorPlataforma({ sp, actual, aUnClic = false, conSmart = false, soloDrop = false, conDrop = false }: { sp: SP; actual: Plataforma; aUnClic?: boolean; conSmart?: boolean; soloDrop?: boolean; conDrop?: boolean }) {
  if (soloDrop) return (
    <div className="flex flex-col items-end gap-1.5 text-xs sm:flex-row sm:items-center sm:gap-2">
      <span className="uppercase tracking-widest font-mono text-muted">Plataforma</span>
      <div className="inline-flex rounded-xl border border-line p-0.5">
        <span className="rounded-lg px-3 py-1 font-semibold bg-amber/25 text-text"><ConLogo nombre="Drop" /></span>
      </div>
    </div>
  );
  const href = (id: Plataforma) => {
    const q = new URLSearchParams();
    Object.entries(sp).forEach(([k, v]) => { if (typeof v === "string" && k !== "pl") q.set(k, v); });
    if (id !== "ambas") q.set("pl", id);
    return `?${q.toString()}`;
  };
  return (
    <div className="flex flex-col items-end gap-1.5 text-xs sm:flex-row sm:items-center sm:gap-2">
      <span className="uppercase tracking-widest font-mono text-muted">Plataforma</span>
      <div className="inline-flex rounded-xl border border-line p-0.5">
        {OPCIONES.filter((o) => o.id !== "smart" || conSmart).map((o) => ({ ...o, label: o.id === "dropi" && aUnClic ? (conDrop ? "Dropi y Drop" : "Dropi") : o.label })).map((o) => (
          <Link key={o.id} href={href(o.id)} scroll={false} aria-current={actual === o.id ? "true" : undefined}
            className={`whitespace-nowrap rounded-lg px-2 py-1 font-semibold sm:px-3 transition-colors ${actual === o.id ? o.activo : "text-muted hover:text-text"}`}>
            <ConLogo nombre={o.label} />
          </Link>
        ))}
      </div>
    </div>
  );
}
