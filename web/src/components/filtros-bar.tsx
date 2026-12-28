"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useTransition } from "react";
import { infoCuenta } from "@/lib/paises";
import type { Rango } from "@/lib/filtros";
import { SelectorFechas } from "./selector-fechas";

export function FiltrosBar({ cuentas, rangos, hoy, desde, hasta, seleccion, conFechas = true, varios = false, minimo }: {
  cuentas: string[]; rangos: Rango[]; hoy: string; desde: string; hasta: string; seleccion: string[] | null; conFechas?: boolean; minimo?: string;
  varios?: boolean;
}) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [pendiente, start] = useTransition();

  // Filtros que dependen del país (transportadora, centro de costos y proveedor del Resumen diario por estados):
  // cada país tiene los suyos, así que al cambiar de país se quitan para no dejar la pantalla en cero.
  const FILTROS_DEL_PAIS = ["t", "cc", "pv"];
  const ir = (cambios: Record<string, string | null>) => {
    const p = new URLSearchParams(sp.toString());
    if ("c" in cambios && (cambios.c ?? null) !== (sp.get("c") ?? null)) FILTROS_DEL_PAIS.forEach((k) => p.delete(k));
    for (const [k, v] of Object.entries(cambios)) (v ? p.set(k, v) : p.delete(k));
    start(() => router.push(`${path}?${p.toString()}`, { scroll: false }));
  };

  // Un solo país a la vez: los países nunca se suman entre sí. Solo Global (varios) deja elegir varios y juntarlos.
  const elegido = seleccion?.[0] ?? cuentas[0];
  // Si el país de la dirección no está entre los que el usuario puede ver, se pasa al primero que sí.
  // Filtro común: si se llega a la pantalla sin país o sin fechas en la dirección (un enlace que no los lleva), se ponen
  // los últimos que se eligieron en cualquier pantalla (los guarda el menú en este navegador).
  useEffect(() => {
    try {
      const g = JSON.parse(localStorage.getItem("centro.filtro-comun") ?? "{}") as Record<string, string>;
      const cambios: Record<string, string> = {};
      if (path.startsWith("/agente")) throw 0; // el Agente abre siempre en Colombia y hoy (pedido del dueño, 5-dic)
      if (conFechas && !sp.get("d") && !sp.get("h") && g.d && g.h) { cambios.d = g.d; cambios.h = g.h; }
      if (!varios && !sp.get("c") && g.c && !g.c.includes(",") && cuentas.includes(g.c)) cambios.c = g.c;
      // El país de la pantalla no es de los que se ven (otra sociedad): va en el mismo cambio, sin pedir la pantalla dos veces.
      else if (!varios && cuentas.length && elegido && !cuentas.includes(elegido)) cambios.c = cuentas[0];
      if (Object.keys(cambios).length) {
        const p = new URLSearchParams(sp.toString());
        for (const [k, v] of Object.entries(cambios)) p.set(k, v);
        router.replace(`${path}?${p.toString()}`, { scroll: false });
        return;
      }
    } catch { /* sin almacenamiento */ }
    if (!varios && cuentas.length && elegido && !cuentas.includes(elegido)) ir({ c: cuentas[0] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elegido, cuentas.join(","), varios]);
  const marcados = seleccion?.length ? seleccion : cuentas;
  const todos = marcados.length === cuentas.length;
  const alternar = (c: string) => {
    const nuevos = marcados.includes(c) ? marcados.filter((x) => x !== c) : [...marcados, c];
    if (!nuevos.length) return; // al menos un país
    ir({ c: nuevos.length === cuentas.length ? null : cuentas.filter((x) => nuevos.includes(x)).join(",") });
  };
  const chip = (on: boolean) =>
    `rounded-full border px-3 py-2 sm:py-1.5 text-xs transition-colors ${on ? "border-blue/50 bg-blue/15 text-text" : "border-line text-muted hover:text-text"}`;
  const paises = varios ? (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Países">
      {cuentas.length > 1 && <button onClick={() => !todos && ir({ c: null })} aria-pressed={todos} className={chip(todos)}>🌎 Todos</button>}
      {cuentas.map((c) => {
        const i = infoCuenta(c);
        const on = marcados.includes(c);
        return (
          <button key={c} onClick={() => alternar(c)} aria-pressed={on} className={chip(on)}>
            {i.bandera} {i.nombre}
          </button>
        );
      })}
    </div>
  ) : (
    <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="País">
      {cuentas.map((c) => {
        const i = infoCuenta(c);
        const on = c === elegido;
        return (
          <button
            key={c}
            role="radio"
            aria-checked={on}
            onClick={() => !on && ir({ c })}
            className={`rounded-full border px-3 py-2 sm:py-1.5 text-xs transition-colors ${on ? "border-blue/50 bg-blue/15 text-text" : "border-line text-muted hover:text-text"}`}
          >
            {i.bandera} {i.nombre}
          </button>
        );
      })}
    </div>
  );

  // Calendario a la izquierda, países a la derecha.
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        {conFechas && <SelectorFechas desde={desde} hasta={hasta} rangos={rangos} hoy={hoy} minimo={minimo} onAplicar={(d, h) => ir({ d, h })} />}
        {pendiente && (
          <span className="flex items-center gap-1.5 rounded-full border border-blue/40 bg-blue/10 px-3 py-1.5 text-xs text-blue-2" role="status">
            <span className="size-3 rounded-full border-2 border-blue-2 border-t-transparent animate-spin" />
            Actualizando…
          </span>
        )}
      </div>
      {paises}
    </div>
  );
}
