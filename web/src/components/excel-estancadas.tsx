"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { infoCuenta, nombreConSociedad } from "@/lib/paises";

export type Estancada = { cuenta: string; guia: string | null; estado: string | null; transportadora: string | null; destino: string; ultimo_cambio: string; dias: number; valor_recaudo: number | null };

// Descarga en Excel de las guías estancadas (pedido del equipo, 28-dic-2026), para gestionarlas con el asesor logístico.
// Sale lo mismo que se ve en la tabla, con los filtros de la pantalla. La guía va como texto para que Excel no la cambie.
export function ExcelEstancadas({ guias }: { guias: Estancada[] }) {
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState(false);
  async function descargar() {
    setTrabajando(true);
    setError(false);
    try {
      const { default: writeXlsxFile } = await import("write-excel-file/browser");
      const titulo = (v: string) => ({ value: v, fontWeight: "bold" as const, backgroundColor: "#D9E1F2" });
      const filas = [
        ["Tienda", "Guía", "Estado", "Transportadora", "Destino", "Último cambio", "Días sin moverse", "Recaudo", "Moneda"].map(titulo),
        ...guias.map((g) => [
          { value: nombreConSociedad(g.cuenta).replace(/^\S+\s/, "") }, // sin la bandera (Excel no la dibuja bien)
          { value: g.guia ?? "" }, { value: g.estado ?? "" }, { value: g.transportadora ?? "" }, { value: g.destino ?? "" },
          // Excel no guarda zona horaria: se corre a la hora de Colombia, la misma de la pantalla.
          { value: new Date(Date.parse(g.ultimo_cambio) - 5 * 3600_000), type: Date, format: "dd/mm/yyyy hh:mm" },
          { value: Math.round(Number(g.dias)), type: Number },
          { value: Number(g.valor_recaudo) || 0, type: Number, format: infoCuenta(g.cuenta).decimales ? "#,##0.00" : "#,##0" },
          { value: infoCuenta(g.cuenta).divisa },
        ]),
      ];
      const blob = await writeXlsxFile([{
        data: filas, sheet: "Guías estancadas", stickyRowsCount: 1,
        columns: [{ width: 22 }, { width: 18 }, { width: 26 }, { width: 20 }, { width: 38 }, { width: 18 }, { width: 17 }, { width: 13 }, { width: 9 }],
      }]).toBlob();
      const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(new Date());
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `Guías estancadas - ${hoy}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch {
      setError(true);
    } finally {
      setTrabajando(false);
    }
  }
  return (
    <div className="shrink-0 text-right">
      <button type="button" onClick={descargar} disabled={trabajando}
        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-line px-2.5 py-1.5 text-xs font-semibold hover:bg-tinte/5 disabled:opacity-40">
        <Download className="size-3.5" aria-hidden />{trabajando ? "Armando…" : "Descargar Excel"}
      </button>
      {error && <p role="alert" className="mt-1 text-xs text-red">No se pudo descargar. Intenta otra vez.</p>}
    </div>
  );
}
