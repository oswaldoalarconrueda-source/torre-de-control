"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { Bell,
  Banknote, BookOpen, Inbox, Bot, ChartNoAxesColumn, ChevronDown, ChevronLeft, ChevronRight, Coins, CreditCard, Factory, Globe, Hourglass, Mail, Megaphone,
  MessageSquareText, Package, PackageCheck, Radio, Receipt, Timer, RefreshCw, Store, TrendingUp, TriangleAlert, Truck, Upload,
  Tags, UserCog, Wallet, type LucideIcon,
  HandCoins, Calculator, Users, Wrench, ReceiptText,
} from "lucide-react";
import { MENU_EN_VIVO, MENU_JOALIX, MENU_PRONTO, type ItemMenu } from "@/lib/menu";
import { esSocio, tieneModulo, type Acceso } from "@/lib/modulos";
import { ordenCuenta } from "@/lib/paises";
import { DEMO_RUTAS, DEMO_TITULOS } from "@/lib/demo";
import { Logo } from "./ui";
import { Salir } from "./salir";
import { SelectorTema } from "./selector-tema";

const FILTRO_COMUN = "centro.filtro-comun";
const MENU_OCULTO = "centro.menu-oculto";

// Íconos de línea, de un solo color (pedido del dueño, 11-nov-2026: sin emojis de colores a la izquierda del nombre).
const ICONOS: Record<string, LucideIcon> = {
  "/tiempo-empleados": Timer, "/alertas": Bell, "/datos": ChartNoAxesColumn, "/tasa-despacho": PackageCheck, "#logistica": Truck, "/oficina": Store, "/oficina-others": Store, "/novedades": TriangleAlert,
  "/agente": Bot, "/pedidos-lucid": MessageSquareText, "/proveeduria": Factory, "/global": Globe, "/publicidad": Megaphone, "#publicidad": Megaphone, "#gastos": HandCoins, "/gastos": Calculator, "/nomina": Users, "/gastos-operativos": Wrench, "/otros-gastos": ReceiptText,
  "/sin-liquidar": Hourglass, "/peticiones": Inbox, "/agente-admin": Receipt, "/sync": RefreshCw, "/cargas": Upload, "/usuarios": UserCog,
  "/guias": Truck, "/wallet-en-vivo": Wallet, "/dinero": Coins, "/productos": Package, "/flujo-caja": Banknote,
  "#productos": Package, "/campanas-sin-identificar": Tags, "/pagos-publicidad": CreditCard, "/correos": Mail, "/en-vivo": Radio, "/utilidad": TrendingUp, "/glosario": BookOpen,
};
const Icono = ({ href }: { href: string }) => {
  const I = ICONOS[href];
  return I ? <I size={18} strokeWidth={1.6} className="shrink-0" aria-hidden /> : <span className="w-[18px] shrink-0" aria-hidden />;
};
// Título de sección: mayúsculas pequeñas y espaciadas.
const titulo = "px-3 pb-1.5 text-[10px] font-medium uppercase tracking-[0.2em] text-muted/80";

export function Sidebar({ acceso, email, ultimoSync, sociedad, sociedades, vista, agente, porAceptar = 0, conProveeduria = false, soloProveeduria = false, demo = false }: {
  acceso: Acceso; email: string; ultimoSync: string; sociedad: string; sociedades: string[] | null; vista: string | null;
  agente: string; // cómo se llama el ítem del agente: ValerIA en Joalix, Agente en las demás sociedades
  porAceptar?: number; // registros nuevos esperando que el dueño los acepte
  conProveeduria?: boolean; // ve alguna empresa de proveeduría (Distrilatam)
  soloProveeduria?: boolean; // solo ve empresas de proveeduría: no le salen los módulos de tiendas que no necesita
  demo?: boolean; // 🎬 modo demostración: solo las pantallas de la demostración
}) {
  const esOwner = acceso.rol === "owner";
  const path = usePathname();
  const sp = useSearchParams();
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [grupos, setGrupos] = useState<Record<string, boolean>>({}); // grupos que la persona abrió o cerró a mano
  // Ocultar el menú en computador para ganar espacio; se recuerda en este navegador.
  const [oculto, setOculto] = useState(false);
  useEffect(() => { try { setOculto(localStorage.getItem(MENU_OCULTO) === "1"); } catch { /* sin almacenamiento */ } }, []);
  const ocultar = (v: boolean) => {
    setOculto(v);
    try { localStorage.setItem(MENU_OCULTO, v ? "1" : "0"); } catch { /* sin almacenamiento */ }
  };
  const [cambiando, start] = useTransition();
  const [nuevaVista, setNuevaVista] = useState<string | null>(null); // la que se escogió, mientras llega la pantalla
  const enCambio = useRef(false);
  // Dueño: qué sociedad mira. Se guarda en su usuario y la base filtra todo por esa sociedad; el país elegido se suelta
  // porque puede ser de otra sociedad. Desde el 28-dic-2026 la pantalla se pide UNA sola vez y ya con el primer país de la
  // sociedad nueva y las fechas del filtro común (antes se pedía hasta tres veces y podía quedar en un país ajeno).
  async function verSociedad(s: string) {
    // 🎬 "Demo" entra al modo demostración; desde la demostración, escoger una sociedad sale de ella y la deja puesta.
    if (s === "__demo") { window.location.href = "/demo"; return; }
    if (demo) { window.location.href = `/demo/salir?ver=${encodeURIComponent(s)}`; return; }
    if (enCambio.current) return;
    enCambio.current = true;
    setNuevaVista(s);
    setAbierto(false); // en el celular el menú se guarda, para ver que ya está cambiando
    const supabase = createClient();
    const { error } = await supabase.rpc("app_ver_sociedad", { p_sociedad: s || null });
    if (error) { enCambio.current = false; setNuevaVista(null); return; }
    const { data: suyas } = await supabase.from("effi_accounts").select("slug,tipo").eq("activa", true);
    const orden = (suyas ?? []).map((x) => ({ slug: x.slug as string, tienda: x.tipo === "tienda" }))
      .sort((a, b) => Number(b.tienda) - Number(a.tienda) || ordenCuenta(a.slug) - ordenCuenta(b.slug));
    const p = new URLSearchParams();
    // Global junta los países y el Agente abre siempre en hoy: no llevan el filtro común.
    if (path !== "/global" && orden[0]) p.set("c", orden[0].slug);
    // El país guardado puede ser de otra sociedad: se suelta y se quedan solo las fechas.
    try {
      const g = JSON.parse(localStorage.getItem(FILTRO_COMUN) ?? "{}"); delete g.c;
      if (path !== "/agente" && g.d && g.h) { p.set("d", g.d); p.set("h", g.h); }
      localStorage.setItem(FILTRO_COMUN, JSON.stringify(g)); setFiltroGuardado(g);
    } catch { /* sin almacenamiento */ }
    // Se cambia la dirección sin pedir nada y se recarga una vez (menú y pantalla juntos).
    window.history.replaceState(null, "", p.size ? `${path}?${p}` : path);
    start(() => router.refresh());
  }
  // Cuando ya se dibujó la sociedad escogida, se quita el aviso.
  useEffect(() => {
    if (nuevaVista !== null && !cambiando && (vista ?? "") === nuevaVista) { enCambio.current = false; setNuevaVista(null); }
  }, [nuevaVista, cambiando, vista]);
  // Si algo falla en el camino (se cayó el internet), el aviso no se queda pegado.
  useEffect(() => {
    if (nuevaVista === null) return;
    const t = setTimeout(() => { enCambio.current = false; setNuevaVista(null); }, 20_000);
    return () => clearTimeout(t);
  }, [nuevaVista]);
  // Filtro común (país y fechas): el último que se eligió en cualquier pantalla se recuerda en este navegador y el menú lo
  // lleva a todas las pestañas, aunque se pase por una pantalla que no lo usa (pedido del dueño, 25-dic-2026).
  const [filtroGuardado, setFiltroGuardado] = useState<Record<string, string>>({});
  useEffect(() => {
    try {
      const g = JSON.parse(localStorage.getItem(FILTRO_COMUN) ?? "{}") as Record<string, string>;
      let cambio = false;
      for (const k of ["c", "d", "h"]) { const v = sp.get(k); if (v && g[k] !== v) { g[k] = v; cambio = true; } }
      if (cambio) localStorage.setItem(FILTRO_COMUN, JSON.stringify(g));
      setFiltroGuardado(g);
    } catch { /* sin almacenamiento */ }
  }, [sp]);
  const qsParams = new URLSearchParams(sp.toString());
  for (const k of ["c", "d", "h"]) if (!qsParams.get(k) && filtroGuardado[k]) qsParams.set(k, filtroGuardado[k]);
  const qs = qsParams.toString() ? `?${qsParams.toString()}` : "";

  // La sociedad que se mira se guarda en el usuario (una para todas sus pestañas y equipos). La barra lateral no se
  // vuelve a dibujar al navegar: si se cambió en otra pestaña, aquí seguiría diciendo la vieja mientras la página ya
  // trae la otra. Al cambiar de página o volver a la pestaña se revisa y, si no coincide, se recarga.
  useEffect(() => {
    if (!sociedades) return;
    let vivo = true;
    async function revisar() {
      const supabase = createClient();
      const { data: s } = await supabase.auth.getSession();
      const uid = s.session?.user.id;
      if (!uid) return;
      const { data } = await supabase.from("app_usuarios").select("sociedad_vista").eq("user_id", uid).maybeSingle();
      if (vivo && !enCambio.current && data && ((data.sociedad_vista as string | null) ?? null) !== (vista ?? null)) router.refresh();
    }
    revisar();
    const alVolver = () => { if (document.visibilityState === "visible") revisar(); };
    document.addEventListener("visibilitychange", alVolver);
    window.addEventListener("focus", alVolver);
    return () => { vivo = false; document.removeEventListener("visibilitychange", alVolver); window.removeEventListener("focus", alVolver); };
  }, [path, vista, sociedades, router]);

  useEffect(() => setAbierto(false), [path]);
  // Guías y pedidos en oficina que falta gestionar hoy (pedido del dueño, 24-nov-2026): el número sale al lado de
  // «Disp. en oficina Effi» y de «Disp. en oficina (Others)» y, con Logistics cerrado, al lado de Logistics.
  // Se revisa al cambiar de pantalla y cada 2 minutos.
  const [porGestionar, setPorGestionar] = useState<{ effi: number; others: number }>({ effi: 0, others: 0 });
  const conOficina = !demo && tieneModulo(acceso, "oficina");
  useEffect(() => {
    if (!conOficina) return;
    let vivo = true;
    const contar = async () => {
      const { data } = await createClient().rpc("oficina_pendientes_menu");
      if (vivo && data) setPorGestionar({ effi: Number((data as { effi?: number }).effi ?? 0), others: Number((data as { others?: number }).others ?? 0) });
    };
    contar();
    const t = setInterval(contar, 120_000);
    return () => { vivo = false; clearInterval(t); };
  }, [path, conOficina, vista]);
  // Campañas sin identificar desde el inicio del negocio (pedido del dueño, 24-nov-2026): número rojo al lado del submenú.
  const [campanasSin, setCampanasSin] = useState(0);
  const conCampanas = !demo && (tieneModulo(acceso, "campanas") || tieneModulo(acceso, "productos"));
  useEffect(() => {
    if (!conCampanas) return;
    let vivo = true;
    const contar = async () => {
      const { data } = await createClient().rpc("prod_campanas_sin_identificar");
      if (vivo && data != null) setCampanasSin(Number(data));
    };
    contar();
    const t = setInterval(contar, 300_000);
    return () => { vivo = false; clearInterval(t); };
  }, [path, conCampanas, vista]);
  // 📮 Peticiones: al dueño, las que traen algo nuevo; a los demás, las que el dueño les respondió. Y el «Nuevo» naranja
  // intermitente hasta que la persona entra por primera vez (se recuerda en este navegador).
  const [peticiones, setPeticiones] = useState(0);
  const [peticionesVistas, setPeticionesVistas] = useState(true);
  useEffect(() => {
    try {
      if (path.startsWith("/peticiones")) localStorage.setItem("centro.peticiones-visto", "1");
      setPeticionesVistas(localStorage.getItem("centro.peticiones-visto") === "1");
    } catch { /* sin almacenamiento */ }
    if (demo || !acceso.activo) return;
    let vivo = true;
    const contar = async () => {
      const { data } = await createClient().rpc("peticiones_menu");
      if (vivo && data != null) setPeticiones(Number(data));
    };
    contar();
    const t = setInterval(contar, 120_000);
    // La pantalla de Peticiones avisa cuando se abre o se responde una, para apagar el número al instante.
    window.addEventListener("peticiones-cambio", contar);
    return () => { vivo = false; clearInterval(t); window.removeEventListener("peticiones-cambio", contar); };
  }, [path, demo, acceso.activo, vista]);
  const numero = (href: string) => (href === "/oficina" ? porGestionar.effi : href === "/oficina-others" ? porGestionar.others
    : href === "/campanas-sin-identificar" ? campanasSin : 0);
  const Contador = ({ n, activo = false, titulo = "Pendientes por gestionar" }: { n: number; activo?: boolean; titulo?: string }) => n > 0
    ? <span title={titulo} className={`text-[10px] font-bold rounded-full px-1.5 py-0.5 num ${activo ? "bg-bg text-text" : "bg-red text-white"}`}>{n.toLocaleString("es-CO")}</span>
    : null;
  // Con el menú abierto en celular, la pantalla de atrás no se mueve.
  useEffect(() => {
    if (!abierto) return;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = ""; };
  }, [abierto]);

  const visible = (it: ItemMenu) => {
    // «Solo dueño» con módulo (Cargar archivos): también lo ve quien tenga ese módulo.
    if (it.soloOwner && !esOwner && !(it.modulo && tieneModulo(acceso, it.modulo))) return false;
    if (it.soloSocios && !esSocio(acceso)) return false;
    if (it.soloProveeduria && !conProveeduria) return false;
    if (it.noProveeduria && soloProveeduria && !esOwner) return false;
    return !it.modulo || tieneModulo(acceso, it.modulo);
  };

  // En A un clic la otra plataforma va con su nombre; «Others» es solo de Joalix.
  const rotulo = (t: string) => (sociedad === "A un clic" ? t.replace("Others", "Dropi") : t);

  const item = (it: ItemMenu, sangria: boolean | "doble" = false) => {
    if (!visible(it)) return null;
    const activo = path === it.href || path.startsWith(`${it.href}/`);
    return (
      <Link
        key={it.href}
        // El Agente abre siempre limpio, sin el país ni las fechas de la página de donde se viene: Colombia y hoy (pedido
        // del dueño, 5-dic-2026).
        href={it.href === "/agente" ? it.href : `${it.href}${qs}`}
        aria-current={activo ? "page" : undefined}
        className={`group flex items-center gap-3 rounded-lg py-2 max-lg:py-2.5 pr-3 text-sm transition-colors ${sangria === "doble" ? "pl-[52px]" : sangria ? "pl-8" : "pl-3"} ${
          activo ? "bg-text text-bg font-medium shadow-sm" : "text-text/80 hover:text-text hover:bg-tinte/[0.05]"
        }`}
      >
        <Icono href={it.href} />
        <span className="min-w-0 flex-1 leading-snug">
          {it.href === "/agente" ? agente : rotulo(it.label)}
          {/* «Effi» en letra cursiva, como en sus redes (pedido del dueño, 24-nov-2026). */}
          {it.href === "/oficina" && !demo && <span className="ml-1 text-[17px] leading-none" style={{ fontFamily: "'Brush Script MT', 'Segoe Script', 'Snell Roundhand', cursive" }}>Effi</span>}
        </span>
        {it.estado === "pronto" && <span className={`text-[10px] rounded-md px-1.5 py-0.5 ${activo ? "bg-bg/20" : "bg-tinte/[0.06] text-muted"}`}>pronto</span>}
        {it.nuevo && !peticionesVistas && <span className="semaforo text-[10px] font-bold uppercase tracking-wide rounded-full px-1.5 py-0.5">Nuevo</span>}
        {it.href === "/peticiones" && peticiones > 0 && (
          <span title={esOwner ? "Peticiones con algo nuevo para ti" : "Respuestas del dueño a tus peticiones"}
            className="text-[10px] font-bold rounded-full px-1.5 py-0.5 num" style={{ background: "#ff8a1f", color: "#1a0d00" }}>{peticiones}</span>
        )}
        {it.href === "/usuarios" && porAceptar > 0 && <span className="text-[10px] font-bold rounded-full bg-amber px-1.5 py-0.5 text-black">{porAceptar}</span>}
        <Contador n={numero(it.href)} activo={activo} titulo={it.href === "/campanas-sin-identificar" ? "Campañas con gasto desde el inicio que no tienen producto" : "En oficina y sin gestionar hoy (sin llamada hoy, sin compromiso de retiro pendiente)"} />
      </Link>
    );
  };

  const estaEn = (it: ItemMenu): boolean => path === it.href || path.startsWith(`${it.href}/`) || (it.hijos ?? []).some(estaEn);

  // Pantalla con submenú dentro de un grupo (Publicidad → Productos y Campañas sin identificar, dueño, 27-dic-2026): el
  // nombre abre la pantalla y la flecha abre o cierra el submenú. Se abre solo al entrar a cualquiera de ellas. A quien no
  // ve Publicidad pero sí Productos o Campañas, el nombre solo le abre el submenú.
  const subgrupo = (it: ItemMenu) => {
    const hijos = (it.hijos ?? []).filter(visible);
    if (!hijos.length) return item(it, true);
    const desplegado = grupos[it.href] ?? estaEn(it);
    const pendientes = hijos.reduce((a, h) => a + numero(h.href), 0);
    const alternar = () => setGrupos((g) => ({ ...g, [it.href]: !desplegado }));
    const flecha = <ChevronDown size={14} className={`shrink-0 transition-transform ${desplegado ? "rotate-180" : ""}`} aria-hidden />;
    return (
      <div key={it.href} className="space-y-0.5">
        {visible(it) ? (
          <div className="flex items-center gap-0.5">
            <div className="min-w-0 flex-1">{item(it, true)}</div>
            <button type="button" onClick={alternar} aria-expanded={desplegado} aria-label={`${desplegado ? "Cerrar" : "Abrir"} el submenú de ${it.label}`}
              className="flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2.5 text-muted hover:bg-tinte/[0.05] hover:text-text">
              {!desplegado && <Contador n={pendientes} />}{flecha}
            </button>
          </div>
        ) : (
          <button type="button" onClick={alternar} aria-expanded={desplegado}
            className="flex w-full items-center gap-3 rounded-lg py-2 max-lg:py-2.5 pl-8 pr-3 text-left text-sm text-text/80 transition-colors hover:bg-tinte/[0.05] hover:text-text">
            <Icono href={it.href} /><span className="flex-1 truncate">{it.label}</span>{!desplegado && <Contador n={pendientes} />}{flecha}
          </button>
        )}
        {desplegado && hijos.map((h) => item(h, "doble"))}
      </div>
    );
  };

  // Grupo plegable (Logistics, Productos): se ve como cualquier otro ítem del menú y al tocarlo despliega sus pantallas,
  // un poco a la derecha cuando el grupo lleva «sangria» (Logistics y Productos, 25-nov-2026). Cerrado, salvo que se esté en una
  // de sus pantallas; con el grupo cerrado, el número de pendientes de sus pantallas sale al lado del grupo.
  const grupo = (it: ItemMenu) => {
    // Un hijo con submenú (Publicidad) sale si la persona ve la pantalla o alguna de las de adentro.
    const hijos = (it.hijos ?? []).filter((h) => visible(h) || (h.hijos ?? []).some(visible));
    if (!hijos.length) return null;
    const dentro = hijos.some(estaEn);
    const desplegado = grupos[it.href] ?? dentro;
    const pendientes = hijos.reduce((a, h) => a + numero(h.href) + (h.hijos ?? []).filter(visible).reduce((x, n) => x + numero(n.href), 0), 0);
    return (
      <div key={it.href} className="space-y-0.5">
        <button type="button" onClick={() => setGrupos((g) => ({ ...g, [it.href]: !desplegado }))} aria-expanded={desplegado}
          className={`flex w-full items-center gap-3 rounded-lg py-2 max-lg:py-2.5 px-3 text-left text-sm transition-colors hover:bg-tinte/[0.05] hover:text-text ${dentro ? "text-text font-medium" : "text-text/80"}`}>
          <Icono href={it.href} />
          <span className="flex-1 truncate">{it.label}</span>
          {!desplegado && <Contador n={pendientes} />}
          <ChevronDown size={14} className={`shrink-0 text-muted transition-transform ${desplegado ? "rotate-180" : ""}`} aria-hidden />
        </button>
        {desplegado && hijos.map((h) => (h.hijos ? subgrupo(h) : item(h, !!it.sangria)))}
      </div>
    );
  };

  const contenido = (
    <>
      <div className="flex items-center gap-2.5 px-3 pt-5 pb-4">
        <Link href="/inicio" aria-label="Ir a la primera pantalla" className="shrink-0"><Logo /></Link>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1">
            <Link href="/inicio" className="min-w-0 truncate font-display font-semibold tracking-tight leading-tight">Centro de Control</Link>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5">
            {sociedades ? (
              <select value={demo ? "__demo" : nuevaVista ?? vista ?? ""} onChange={(e) => verSociedad(e.target.value)} disabled={nuevaVista !== null}
                aria-label="Qué sociedad ver"
                className="-ml-1 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1 py-0.5 text-[11px] text-muted hover:border-line hover:text-text focus:border-line">
                <option value="" className="bg-bg text-text">Todas las sociedades</option>
                {sociedades.map((s) => <option key={s} value={s} className="bg-bg text-text">{s}</option>)}
                <option value="__demo" className="bg-bg text-text">🎬 Demo</option>
              </select>
            ) : (
              <div className="min-w-0 flex-1 text-[11px] text-muted truncate">{sociedad}</div>
            )}
            {tieneModulo(acceso, "guias") && <Link href="/en-vivo" title="Ver la operación en vivo"
              className={`shrink-0 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                path.startsWith("/en-vivo") ? "border-red/60 bg-red/15 text-text" : "border-red/40 text-red hover:bg-red/10"
              }`}>
              <span className="pulso size-1.5 rounded-full bg-red shadow-[0_0_8px_var(--red)]" />
              En vivo
            </Link>}
          </div>
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto px-2 space-y-5">
        {/* 🎬 Modo demostración: las pantallas que se muestran, en orden, y los correos que se envían. */}
        {demo ? (
          <div className="space-y-0.5">
            <div className={`${titulo} !text-amber/90`}>Demostración · septiembre</div>
            {DEMO_RUTAS.map((href) => {
              const todos = [...MENU_JOALIX.flatMap((it) => [it, ...(it.hijos ?? []).flatMap((h) => [h, ...(h.hijos ?? [])])]), ...MENU_EN_VIVO, ...MENU_PRONTO.flatMap((it) => [it, ...(it.hijos ?? [])])];
              const it = todos.find((x) => x.href === href) ?? { href, label: DEMO_TITULOS[href] ?? href, emoji: "", estado: "vivo" as const };
              return item({ ...it, soloOwner: false, soloSocios: false });
            })}
          </div>
        ) : (<>
        <div className="space-y-0.5">{MENU_JOALIX.filter((it) => !it.soloOwner || (!esOwner && it.modulo)).map((it) => (it.hijos ? grupo(it) : item(it)))}</div>
        {MENU_EN_VIVO.some((it) => !it.modulo || tieneModulo(acceso, it.modulo)) && (
          <div>
            <div className={titulo}>En vivo</div>
            <div className="space-y-0.5">{MENU_EN_VIVO.map((it) => item(it))}</div>
          </div>
        )}
        <div className="space-y-0.5">{MENU_PRONTO.map((it) => (it.hijos ? grupo(it) : item(it)))}</div>
        {/* Usuario maestro: lo que nadie más puede ver, sin importar la sociedad. */}
        {esOwner && (
          <div className="border-t border-line pt-4">
            <div className={`${titulo} !text-amber/90`}>Solo para ti</div>
            {/* Alguien se registró y espera que el dueño le diga qué puede ver. */}
            {porAceptar > 0 && (
              <Link href="/usuarios" className="mx-2 mb-1.5 flex items-center gap-2 rounded-lg border border-amber/40 bg-amber/15 px-2.5 py-2 text-xs font-semibold text-amber hover:bg-amber/25">
                <span className="pulso size-1.5 rounded-full bg-amber shadow-[0_0_8px_var(--amber)]" />
                {porAceptar === 1 ? "1 registro por aceptar" : `${porAceptar} registros por aceptar`}
              </Link>
            )}
            <div className="space-y-0.5">{MENU_JOALIX.filter((it) => it.soloOwner).map((it) => item(it))}</div>
          </div>
        )}
        </>)}
      </nav>
      <div className="border-t border-line p-3 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs text-muted" title="Última sincronización con Effi">
          <span className="pulso size-1.5 rounded-full bg-green shadow-[0_0_8px_var(--green)]" />
          Effi {ultimoSync}
        </span>
        <Salir email={email} />
      </div>
    </>
  );

  return (
    <>
      {/* Mientras llega la sociedad escogida se tapa la pantalla, para no leer cifras de la anterior bajo el nombre nuevo. */}
      {nuevaVista !== null && (
        <div role="status" className={`fixed inset-0 z-[35] flex items-start justify-center bg-bg/75 pt-[30vh] backdrop-blur-sm ${oculto ? "" : "md:left-60"}`}>
          <span className="flex items-center gap-2.5 rounded-full border border-line bg-panel px-5 py-3 text-sm font-semibold shadow-lg">
            <span className="size-4 rounded-full border-2 border-blue-2 border-t-transparent animate-spin" aria-hidden />
            Abriendo {nuevaVista || "todas las sociedades"}…
          </span>
        </div>
      )}
      {/* Celular: barra superior con el nombre y el tema; el menú se saca con el botón flotante del medio. */}
      <div className="md:hidden sticky top-0 z-30 flex items-center justify-between px-4 py-3 border-b border-line bg-bg/85 backdrop-blur">
        <div className="flex items-center gap-2">
          <Logo />
          <span className="font-display font-semibold tracking-tight">Centro de Control</span>
        </div>
        <SelectorTema compacto />
      </div>
      {abierto && (
        <div className="md:hidden fixed inset-0 z-40 flex">
          <div className="w-72 max-w-[85vw] h-full flex flex-col bg-panel border-r border-line">{contenido}</div>
          <button className="flex-1 bg-black/50" onClick={() => setAbierto(false)} aria-label="Cerrar menú" />
        </div>
      )}

      {/* Computador y tableta: el menú queda siempre a la vista (pedido del dueño, 12-nov-2026); se oculta o se saca con el
          botón flotante pegado a su borde, a media altura, y se recuerda en este navegador. */}
      {!oculto && (
        <aside className="hidden md:flex sticky top-0 h-dvh w-60 shrink-0 flex-col border-r border-line bg-panel/60 backdrop-blur">
          {contenido}
        </aside>
      )}
      <button type="button" onClick={() => ocultar(!oculto)} title={oculto ? "Mostrar el menú" : "Ocultar el menú"}
        aria-label={oculto ? "Mostrar el menú" : "Ocultar el menú"} aria-expanded={!oculto}
        className={`fixed top-1/2 z-40 hidden -translate-y-1/2 items-center justify-center rounded-r-xl border border-l-0 border-line bg-panel py-3 pl-0.5 pr-1 text-muted shadow-lg hover:text-text md:inline-flex ${oculto ? "left-0" : "left-60"}`}>
        {oculto ? <ChevronRight size={16} aria-hidden /> : <ChevronLeft size={16} aria-hidden />}
      </button>
      {/* Celular: el mismo botón a media altura saca el menú encima de la pantalla y lo vuelve a guardar. */}
      <button type="button" onClick={() => setAbierto(!abierto)} title={abierto ? "Cerrar el menú" : "Abrir el menú"}
        aria-label={abierto ? "Cerrar el menú" : "Abrir el menú"} aria-expanded={abierto}
        style={abierto ? { left: "min(18rem, 85vw)" } : undefined}
        className="fixed left-0 top-1/2 z-50 inline-flex -translate-y-1/2 items-center justify-center rounded-r-xl border border-l-0 border-line bg-panel py-3 pl-0.5 pr-1 text-muted shadow-lg hover:text-text md:hidden">
        {abierto ? <ChevronLeft size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
      </button>
    </>
  );
}
