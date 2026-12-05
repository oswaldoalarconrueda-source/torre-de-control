"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Inbox, X } from "lucide-react";

// 📮 Bienvenida a Peticiones (pedido del dueño, 5-dic-2026): la primera vez que cada persona del equipo entra al Centro de
// Control después del lanzamiento le sale esta ventana explicando qué es el menú y para qué sirve. Sale una sola vez por
// navegador. El dueño no la ve, salvo para revisarla con ?aviso-peticiones=1.
const VISTO = "centro.peticiones-bienvenida";

export function AvisoPeticiones({ esOwner }: { esOwner: boolean }) {
  const path = usePathname();
  const sp = useSearchParams();
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const boton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const vistaPrevia = esOwner && sp.get("aviso-peticiones") === "1";
    if (esOwner && !vistaPrevia) return;
    try {
      if (vistaPrevia || localStorage.getItem(VISTO) !== "1") setAbierto(true);
    } catch { /* sin almacenamiento: no se muestra */ }
  }, [esOwner, sp]);

  useEffect(() => {
    if (!abierto) return;
    boton.current?.focus({ preventScroll: true });
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") cerrar(); };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [abierto]); // eslint-disable-line react-hooks/exhaustive-deps

  function cerrar(ir = false) {
    setAbierto(false);
    try { if (!esOwner) localStorage.setItem(VISTO, "1"); } catch { /* sin almacenamiento */ }
    if (ir && !path.startsWith("/peticiones")) router.push("/peticiones");
  }

  if (!abierto) return null;
  return (
    <div className="fixed inset-0 z-[101] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="peticiones-bienvenida-titulo"
      onClick={(e) => { if (e.target === e.currentTarget) cerrar(); }}>
      <div className="entra relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border bg-panel p-5 shadow-2xl sm:p-6"
        style={{ borderColor: "rgb(255 138 31 / 0.55)", boxShadow: "0 24px 60px -20px rgb(255 138 31 / 0.45)" }}>
        <button type="button" onClick={() => cerrar()} aria-label="Cerrar" className="absolute right-3 top-3 rounded-full p-1.5 text-muted hover:bg-tinte/[0.06] hover:text-text">
          <X size={18} />
        </button>
        <div className="flex items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl" style={{ background: "rgb(255 138 31 / 0.15)", color: "#ff8a1f" }}>
            <Inbox size={22} />
          </span>
          <div>
            <span className="semaforo inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide">Nuevo</span>
            <h2 id="peticiones-bienvenida-titulo" className="font-display text-xl font-semibold leading-tight">📮 Peticiones</h2>
          </div>
        </div>

        <p className="mt-4 text-sm leading-relaxed">
          Desde hoy, todo lo que necesites pedirle al dueño va por aquí, <b>no por WhatsApp</b>. Así nada se pierde en el chat y
          siempre sabes en qué va lo que pediste.
        </p>

        <div className="mt-4 space-y-2 text-sm">
          <div className="font-semibold">¿Qué puedes pedir?</div>
          <ul className="space-y-1.5 text-text/90">
            <li>🛠️ <b>Una herramienta o pantalla</b> que te ayude en tu trabajo.</li>
            <li>✨ <b>Una mejora</b> a algo que ya existe.</li>
            <li>🔁 <b>Un cambio</b>: un compromiso, un horario, una regla o un proceso.</li>
            <li>⚠️ <b>Un problema</b> que te frena o algo que no funciona.</li>
            <li>💬 <b>Cualquier otra necesidad</b> para hacer mejor tu trabajo.</li>
          </ul>
        </div>

        <div className="mt-4 space-y-1.5 rounded-xl bg-tinte/[0.04] p-3 text-sm">
          <div className="font-semibold">¿Cómo funciona?</div>
          <ol className="list-decimal space-y-1 pl-5 text-text/90">
            <li>Entra a <b>Peticiones</b> en el menú (debajo de «Guías sin liquidar»).</li>
            <li>Escoge el tipo, escribe en una frase qué necesitas y, si quieres, cuéntale más. Si es urgente, márcalo.</li>
            <li>Al dueño le llega el aviso al instante.</li>
            <li>Ahí mismo ves cuando la revisa, en qué estado va (En revisión, En proceso, Resuelta) y su respuesta. Cuando te responda, te sale un número naranja en el menú.</li>
          </ol>
        </div>

        <p className="mt-3 text-xs text-muted">🔒 Tus peticiones solo las ves tú y el dueño. Nadie más del equipo puede verlas.</p>

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={() => cerrar()} className="rounded-full border border-line px-4 py-2.5 text-sm font-semibold text-muted hover:text-text">
            Entendido
          </button>
          <button ref={boton} type="button" onClick={() => cerrar(true)}
            className="rounded-full px-5 py-2.5 text-sm font-bold" style={{ background: "#ff8a1f", color: "#1a0d00" }}>
            📮 Hacer una petición
          </button>
        </div>
      </div>
    </div>
  );
}
