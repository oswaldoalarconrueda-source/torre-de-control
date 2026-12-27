import Link from "next/link";
import { mesCorto, urlPeriodo, type Periodo } from "@/lib/periodo";

// Fichas de período: el año agrupa todos sus meses; con «Varios meses» cada mes se marca o se desmarca (☑/☐).
export function SelectorPeriodo({ p, extra }: { p: Periodo; extra?: Record<string, string | null | undefined> }) {
  const chip = (activo: boolean) => `rounded-full border px-3 py-1.5 text-xs font-semibold ${activo ? "border-text bg-text text-bg" : "border-line text-muted hover:text-text"}`;
  return (
    <nav className="mb-4 flex flex-wrap items-center gap-1.5" aria-label="Período">
      {p.años.map((a) => (
        <span key={a} className="contents">
          <Link href={urlPeriodo({ mes: a, extra })} scroll={false} className={`${chip(p.añoCompleto === a)} ring-1 ring-inset ring-line`}>{a}</Link>
          {p.disponibles.filter((m) => m.startsWith(a)).map((m) => {
            const dentro = p.sel.includes(m);
            const otra = dentro ? p.sel.filter((x) => x !== m) : [...p.sel, m].sort();
            const href = p.varios ? urlPeriodo({ mes: (otra.length ? otra : [m]).join(","), varios: true, extra }) : urlPeriodo({ mes: m, extra });
            return (
              <Link key={m} href={href} scroll={false} className={chip(dentro)} aria-pressed={dentro}>
                {p.varios && <span aria-hidden className="mr-1">{dentro ? "☑" : "☐"}</span>}{mesCorto(m)}
              </Link>
            );
          })}
        </span>
      ))}
      <span className="mx-1 h-5 w-px bg-line" aria-hidden />
      {p.varios
        ? <Link href={urlPeriodo({ mes: p.mes, extra })} scroll={false} className={chip(false)}>Un mes</Link>
        : <Link href={urlPeriodo({ mes: p.mes, varios: true, extra })} scroll={false} className={chip(false)}>＋ Varios meses</Link>}
    </nav>
  );
}
