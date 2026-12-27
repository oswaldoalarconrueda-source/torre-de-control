import Link from "next/link";
import { infoCuenta } from "@/lib/paises";
import { urlPeriodo, type Periodo } from "@/lib/periodo";

// Banderas para ver todos los países de la sociedad juntos o solo los que se escojan (paises=TIENDA_CO,TIENDA_EC en la URL;
// sin nada, todos). Las usan Resumen de gastos y Gastos operativos y otros (pedido del dueño, 27-dic-2026).
export function leerPaises(sp: Record<string, string | string[] | undefined>, cuentas: string[]) {
  const pedidas = typeof sp.paises === "string" ? sp.paises.split(",") : [];
  const marcadas = cuentas.filter((c) => pedidas.includes(c));
  const ver = marcadas.length ? marcadas : cuentas;
  const todas = ver.length === cuentas.length;
  return { ver, todas, param: todas ? null : ver.join(",") };
}

export function BanderasPaises({ cuentas, ver, todas, per, c, className = "mb-4" }: { cuentas: string[]; ver: string[]; todas: boolean; per: Periodo; c: string; className?: string }) {
  if (cuentas.length < 2) return null;
  const url = (cs: string[]) => urlPeriodo({ mes: per.mesParam, varios: per.varios, extra: { c, paises: cs.length === cuentas.length ? null : cs.join(",") } });
  const chip = (activo: boolean) => `rounded-full border px-3 py-2 sm:py-1.5 text-xs font-semibold ${activo ? "border-blue/50 bg-blue/15 text-text" : "border-line text-muted hover:text-text"}`;
  return (
    <nav className={`flex flex-wrap items-center gap-1.5 ${className}`} aria-label="Países">
      <Link href={url(cuentas)} scroll={false} className={chip(todas)} aria-current={todas ? "true" : undefined}>🌎 Todos</Link>
      {cuentas.map((x) => {
        // Con «Todos», tocar una bandera deja solo ese país; después, cada bandera se suma o se quita.
        const on = !todas && ver.includes(x);
        const otras = todas ? [x] : on ? ver.filter((y) => y !== x) : cuentas.filter((y) => ver.includes(y) || y === x);
        return <Link key={x} href={url(otras.length ? otras : cuentas)} scroll={false} className={chip(on)} aria-current={on ? "true" : undefined}>{infoCuenta(x).bandera} {infoCuenta(x).nombre}</Link>;
      })}
    </nav>
  );
}
