"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Send } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { mensajeError } from "@/lib/formato";

// 📮 Peticiones (5-dic-2026): formulario para pedirle algo al dueño y, para el dueño, un CRM con estados, conversación y
// cierre. Todo pasa por funciones de la base (peticion_crear, peticion_responder, peticion_visto): cada quien ve lo suyo.

export type Mensaje = { id: number; lado: "autor" | "dueno"; nombre: string | null; texto: string | null; estado_nuevo: string | null; creado_en: string };
export type Peticion = {
  id: number; nombre: string | null; email: string | null; sociedad: string | null; tipo: string; titulo: string; detalle: string | null;
  urgencia: "normal" | "urgente"; estado: string; creado_en: string; actualizado_en: string; cerrado_en: string | null;
  mia: boolean; sin_leer: boolean; mensajes: Mensaje[];
};

const TIPOS: { id: string; nombre: string; emoji: string; ayuda: string }[] = [
  { id: "herramienta", nombre: "Herramienta o pantalla", emoji: "🛠️", ayuda: "Algo nuevo en el Centro de Control que te ayudaría" },
  { id: "mejora", nombre: "Mejora", emoji: "✨", ayuda: "Algo que ya existe y podría funcionar mejor" },
  { id: "cambio", nombre: "Cambio", emoji: "🔁", ayuda: "Un compromiso, un horario, una regla o un proceso" },
  { id: "problema", nombre: "Problema", emoji: "⚠️", ayuda: "Algo no funciona o te frena el trabajo" },
  { id: "otra", nombre: "Otra", emoji: "💬", ayuda: "Cualquier otra necesidad" },
];
const TIPO = Object.fromEntries(TIPOS.map((t) => [t.id, t]));

const ESTADOS: { id: string; nombre: string; color: string }[] = [
  { id: "nueva", nombre: "Nueva", color: "#ff8a1f" },
  { id: "en_revision", nombre: "En revisión", color: "var(--blue-2)" },
  { id: "en_proceso", nombre: "En proceso", color: "var(--amber)" },
  { id: "resuelta", nombre: "Resuelta", color: "var(--green)" },
  { id: "descartada", nombre: "Descartada", color: "var(--muted)" },
];
const ESTADO = Object.fromEntries(ESTADOS.map((e) => [e.id, e]));

const fecha = (iso: string) => new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
const campo = "w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm text-text outline-none focus:border-blue/60";

function Chip({ estado }: { estado: string }) {
  const e = ESTADO[estado] ?? { nombre: estado, color: "var(--muted)" };
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold"
      style={{ borderColor: `color-mix(in srgb, ${e.color} 45%, transparent)`, color: e.color, background: `color-mix(in srgb, ${e.color} 12%, transparent)` }}>
      <span className="size-1.5 rounded-full" style={{ background: e.color }} />{e.nombre}
    </span>
  );
}

export function Peticiones({ lista, esOwner, abierta = null }: { lista: Peticion[]; esOwner: boolean; abierta?: number | null }) {
  const router = useRouter();
  const [pendiente, start] = useTransition();
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");

  // Formulario: abierto para el equipo; el dueño lo abre con el botón.
  const [formAbierto, setFormAbierto] = useState(!esOwner);
  const [tipo, setTipo] = useState("herramienta");
  const [titulo, setTitulo] = useState("");
  const [detalle, setDetalle] = useState("");
  const [urgente, setUrgente] = useState(false);
  async function crear() {
    setError(""); setOk("");
    if (titulo.trim().length < 3) { setError("Escribe en una frase qué necesitas."); return; }
    const { error: e } = await createClient().rpc("peticion_crear", { p_tipo: tipo, p_titulo: titulo.trim(), p_detalle: detalle.trim(), p_urgencia: urgente ? "urgente" : "normal" });
    if (e) { setError(mensajeError(e.message)); return; }
    setTitulo(""); setDetalle(""); setUrgente(false);
    setOk(esOwner ? "Petición guardada." : "¡Listo! Tu petición le llegó al dueño. Aquí abajo ves cuando te responda.");
    start(() => router.refresh());
  }

  // CRM del dueño: pestañas por estado (las abiertas primero) y filtro por sociedad.
  const abiertas = (p: Peticion) => p.estado !== "resuelta" && p.estado !== "descartada";
  const [vista, setVista] = useState<string>(esOwner ? "abiertas" : "todas");
  const [sociedad, setSociedad] = useState("");
  const sociedades = useMemo(() => [...new Set(lista.map((p) => p.sociedad ?? "Sin sociedad"))].sort(), [lista]);
  const filtradas = lista.filter((p) =>
    (vista === "todas" || (vista === "abiertas" ? abiertas(p) : p.estado === vista)) &&
    (!sociedad || (p.sociedad ?? "Sin sociedad") === sociedad));
  const cuenta = (id: string) => lista.filter((p) => id === "abiertas" ? abiertas(p) : id === "todas" || p.estado === id).length;
  // Primero las urgentes y las que traen algo nuevo; luego por fecha de movimiento.
  const ordenadas = [...filtradas].sort((a, b) =>
    Number(b.sin_leer) - Number(a.sin_leer) || Number(b.urgencia === "urgente" && abiertas(b)) - Number(a.urgencia === "urgente" && abiertas(a)) ||
    b.actualizado_en.localeCompare(a.actualizado_en));

  const [abiertaId, setAbiertaId] = useState<number | null>(abierta);
  useEffect(() => {
    if (abierta) document.getElementById(`peticion-${abierta}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [abierta]);

  return (
    <div className="space-y-4">
      {/* Nueva petición */}
      {esOwner && !formAbierto ? (
        <button type="button" onClick={() => setFormAbierto(true)} className="rounded-full border border-line px-4 py-2 text-sm font-semibold text-muted hover:text-text">
          + Escribir una petición
        </button>
      ) : (
        <div className="card p-4 sm:p-5 space-y-3">
          <div className="font-display text-lg font-semibold">✍️ Nueva petición</div>
          <div>
            <div className="mb-1.5 text-xs text-muted">¿Qué tipo de petición es?</div>
            <div className="flex flex-wrap gap-2">
              {TIPOS.map((t) => (
                <button key={t.id} type="button" onClick={() => setTipo(t.id)} aria-pressed={tipo === t.id} title={t.ayuda}
                  className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${tipo === t.id ? "border-[#ff8a1f] bg-[#ff8a1f]/15 font-semibold text-text" : "border-line text-muted hover:text-text"}`}>
                  {t.emoji} {t.nombre}
                </button>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-muted">{TIPO[tipo]?.ayuda}</p>
          </div>
          <label className="block text-xs text-muted">¿Qué necesitas? (en una frase)
            <input value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={140} placeholder="Ej.: Una pantalla para ver las devoluciones de mi tienda por día"
              className={`${campo} mt-1`} />
          </label>
          <label className="block text-xs text-muted">Cuéntale más al dueño (opcional): para qué te sirve, cómo lo haces hoy, ejemplos
            <textarea value={detalle} onChange={(e) => setDetalle(e.target.value)} rows={4} maxLength={4000} className={`${campo} mt-1 resize-y`} />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" checked={urgente} onChange={(e) => setUrgente(e.target.checked)} className="size-4 accent-[#ff8a1f]" />
              🚨 Es urgente
            </label>
            <div className="flex items-center gap-2">
              {esOwner && <button type="button" onClick={() => setFormAbierto(false)} className="rounded-full px-3 py-2 text-sm text-muted hover:text-text">Cancelar</button>}
              <button type="button" onClick={crear} disabled={pendiente}
                className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold text-black disabled:opacity-50" style={{ background: "#ff8a1f" }}>
                <Send size={15} /> Enviar al dueño
              </button>
            </div>
          </div>
          {error && <p className="text-sm text-red">{error}</p>}
          {ok && <p className="text-sm text-green">{ok}</p>}
        </div>
      )}

      {/* Lista: el dueño con pestañas por estado y sociedad; el equipo, las suyas. */}
      <div className="card p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="font-display text-lg font-semibold">{esOwner ? "📋 Peticiones del equipo" : "📋 Mis peticiones"}</div>
          {esOwner && sociedades.length > 1 && (
            <select value={sociedad} onChange={(e) => setSociedad(e.target.value)} aria-label="Sociedad"
              className="rounded-full border border-line bg-bg px-3 py-1.5 text-xs text-text">
              <option value="">Todas las sociedades</option>
              {sociedades.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          )}
        </div>
        {esOwner && (
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 md:flex-wrap">
            {[{ id: "abiertas", nombre: "Abiertas", color: "#ff8a1f" }, ...ESTADOS, { id: "todas", nombre: "Todas", color: "var(--text)" }].map((e) => (
              <button key={e.id} type="button" onClick={() => setVista(e.id)} aria-pressed={vista === e.id}
                className={`inline-flex shrink-0 items-center gap-2 rounded-full border py-1.5 pl-3 pr-1.5 text-sm font-semibold ${vista === e.id ? "text-text" : "text-muted hover:text-text"}`}
                style={vista === e.id ? { borderColor: e.color, background: `color-mix(in srgb, ${e.color} 14%, transparent)` } : { borderColor: "var(--line)" }}>
                {e.nombre}
                <span className="num min-w-[1.7rem] rounded-full bg-tinte/[0.08] px-2 py-0.5 text-center text-xs">{cuenta(e.id)}</span>
              </button>
            ))}
          </div>
        )}
        {ordenadas.length === 0 ? (
          <p className="px-1 py-6 text-center text-sm text-muted">
            {lista.length === 0 ? (esOwner ? "Todavía nadie ha dejado peticiones." : "Todavía no has hecho peticiones. Escribe la primera arriba.") : "No hay peticiones en esta vista."}
          </p>
        ) : (
          <ul className="space-y-2">
            {ordenadas.map((p) => (
              <Tarjeta key={p.id} p={p} esOwner={esOwner} abierta={abiertaId === p.id}
                alternar={() => setAbiertaId(abiertaId === p.id ? null : p.id)} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Tarjeta({ p, esOwner, abierta, alternar }: { p: Peticion; esOwner: boolean; abierta: boolean; alternar: () => void }) {
  const router = useRouter();
  const [pendiente, start] = useTransition();
  const [texto, setTexto] = useState("");
  const [error, setError] = useState("");
  const dueno = esOwner && !p.mia; // el dueño atendiendo la petición de otro
  const t = TIPO[p.tipo] ?? TIPO.otra;

  // Al abrirla se marca como vista (apaga el número del menú).
  useEffect(() => {
    if (!abierta || !p.sin_leer) return;
    createClient().rpc("peticion_visto", { p_id: p.id }).then(() => { window.dispatchEvent(new Event("peticiones-cambio")); router.refresh(); });
  }, [abierta, p.sin_leer, p.id, router]);

  async function responder(estado?: string) {
    setError("");
    if (!estado && !texto.trim()) return;
    const { error: e } = await createClient().rpc("peticion_responder", { p_id: p.id, p_texto: texto.trim() || null, p_estado: estado ?? null });
    if (e) { setError(mensajeError(e.message)); return; }
    setTexto("");
    window.dispatchEvent(new Event("peticiones-cambio"));
    start(() => router.refresh());
  }

  return (
    <li id={`peticion-${p.id}`} className="scroll-mt-4 rounded-xl border border-line"
      style={p.sin_leer ? { borderColor: "#ff8a1f", boxShadow: "0 0 0 1px rgb(255 138 31 / 0.35)" } : undefined}>
      <button type="button" onClick={alternar} aria-expanded={abierta} className="flex w-full items-start gap-3 p-3 text-left">
        <span className="mt-0.5 text-lg leading-none" aria-hidden>{t.emoji}</span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold leading-snug">{p.titulo}</span>
            {p.urgencia === "urgente" && <span className="rounded-full bg-red/15 px-2 py-0.5 text-[10px] font-bold uppercase text-red">Urgente</span>}
            {p.sin_leer && <span className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase" style={{ background: "#ff8a1f", color: "#1a0d00" }}>{dueno ? "Nuevo" : "Respuesta nueva"}</span>}
          </span>
          <span className="mt-1 block text-xs text-muted">
            {esOwner && !p.mia ? <>{p.nombre}{p.sociedad ? ` · ${p.sociedad}` : ""} · </> : null}
            {t.nombre} · {fecha(p.creado_en)}{p.mensajes.length ? ` · ${p.mensajes.filter((m) => m.texto).length} mensajes` : ""}
          </span>
        </span>
        <Chip estado={p.estado} />
        <ChevronDown size={16} className={`mt-0.5 shrink-0 text-muted transition-transform ${abierta ? "rotate-180" : ""}`} aria-hidden />
      </button>

      {abierta && (
        <div className="space-y-3 border-t border-line p-3">
          {p.detalle && <p className="whitespace-pre-wrap rounded-lg bg-tinte/[0.04] p-3 text-sm">{p.detalle}</p>}
          {esOwner && !p.mia && p.email && <p className="text-[11px] text-muted">De: {p.nombre} · {p.email}</p>}

          {/* Conversación: el dueño a la derecha, quien pidió a la izquierda; los cambios de estado, en el medio. */}
          {p.mensajes.length > 0 && (
            <div className="space-y-2">
              {p.mensajes.map((m) => {
                const mio = esOwner ? m.lado === "dueno" : m.lado === "autor";
                return (
                  <div key={m.id} className="space-y-1">
                    {m.estado_nuevo && (
                      <div className="text-center text-[11px] text-muted">
                        {m.lado === "dueno" ? "El dueño" : m.nombre} la pasó a <b style={{ color: ESTADO[m.estado_nuevo]?.color }}>{ESTADO[m.estado_nuevo]?.nombre ?? m.estado_nuevo}</b> · {fecha(m.creado_en)}
                      </div>
                    )}
                    {m.texto && (
                      <div className={`flex ${mio ? "justify-end" : "justify-start"}`}>
                        <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${mio ? "rounded-br-sm bg-blue/15" : "rounded-bl-sm bg-tinte/[0.06]"}`}>
                          <div className="mb-0.5 text-[10px] font-semibold text-muted">{m.lado === "dueno" ? "Dueño" : m.nombre} · {fecha(m.creado_en)}</div>
                          <div className="whitespace-pre-wrap">{m.texto}</div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="space-y-2">
            <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={2} maxLength={4000}
              placeholder={dueno ? `Respóndele a ${p.nombre ?? "la persona"}…` : "Escribe un mensaje o agrega algo a tu petición…"}
              className={`${campo} resize-y`} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              {dueno ? (
                <div className="flex flex-wrap gap-1.5">
                  {ESTADOS.filter((e) => e.id !== "nueva" && e.id !== p.estado).map((e) => (
                    <button key={e.id} type="button" onClick={() => responder(e.id)} disabled={pendiente}
                      title={texto.trim() ? `Pasarla a «${e.nombre}» y enviar el mensaje` : `Pasarla a «${e.nombre}»`}
                      className="rounded-full border px-3 py-1 text-xs font-semibold disabled:opacity-50"
                      style={{ borderColor: `color-mix(in srgb, ${e.color} 50%, transparent)`, color: e.color }}>
                      → {e.nombre}
                    </button>
                  ))}
                </div>
              ) : <span />}
              <button type="button" onClick={() => responder()} disabled={pendiente || !texto.trim()}
                className="inline-flex items-center gap-1.5 rounded-full bg-blue px-4 py-1.5 text-sm font-bold text-white disabled:opacity-40">
                <Send size={14} /> Enviar
              </button>
            </div>
            {error && <p className="text-sm text-red">{error}</p>}
          </div>
        </div>
      )}
    </li>
  );
}
