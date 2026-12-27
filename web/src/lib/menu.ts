// Menú lateral: las pestañas del Dashboard Joalix Group (mismo orden, nombre y emoji)
// más las vistas en vivo que ya tiene el Centro de Control.

import type { ModuloId } from "./modulos";

// Cada pantalla pide un módulo (lib/modulos); las de solo dueño no se pueden dar a nadie más.
export type ItemMenu = {
  href: string;
  label: string;
  emoji: string;
  estado: "vivo" | "pronto";
  soloOwner?: boolean;
  soloSocios?: boolean; // solo el dueño y los socios (no empleados ni proveedores, aunque tengan el módulo)
  soloProveeduria?: boolean; // solo si el usuario ve alguna empresa de proveeduría
  noProveeduria?: boolean; // oculto para socios y trabajadores que solo ven proveeduría (el dueño lo ve igual)
  modulo?: ModuloId;
  icono?: string; // imagen en lugar del emoji (p. ej. el logo de Lucid)
  hijos?: ItemMenu[]; // grupo que se abre y se cierra (el grupo sale solo si la persona ve algún hijo)
  nuevo?: boolean; // «Nuevo» naranja intermitente hasta que la persona entra por primera vez
  sangria?: boolean; // grupo cuyas pantallas van un poco a la derecha, como submenú (Productos, pedido del dueño 24-nov-2026)
};

// Orden del menú: lo del día a día arriba (Data Experience, Logistics, ValerIA/Agente), luego lo en vivo y al final lo
// que todavía no está ("pronto"). Las de solo dueño van en "Solo para ti".
export const MENU_JOALIX: ItemMenu[] = [
  { href: "/datos", label: "Data Experience", emoji: "🛒", estado: "vivo", modulo: "resumen" },
  // Orden del menú (pedido del dueño, 25-dic-2026): Data Experience, Publicidad, Tasa de despacho, Logistics, Agente,
  // Pedidos plataformas, Global y Peticiones.
  // Publicidad con su submenú (pedido del dueño, 25-dic-2026): Productos vive aquí porque es donde se ve cuánto se gana o
  // se pierde por producto con lo que se invierte. «Campañas sin identificar» tiene su propio permiso, para dársela a un
  // empleado sin darle Productos.
  // 💸 Gastos (pedido del dueño, 26-dic-2026): reúne todo lo que resta en el PyG. Publicidad con Productos y Campañas,
  // Nómina (con su propio módulo, mes a mes), gastos operativos y otros gastos. El resumen suma todo eso: es lo mismo que
  // descuenta el PyG de Data Experience. Las pantallas nuevas son solo del dueño y los socios; Productos y Campañas sin
  // identificar conservan su permiso propio (hay empleados que los tienen).
  { href: "#gastos", label: "Gastos", emoji: "💸", estado: "vivo", sangria: true, hijos: [
    { href: "/gastos", label: "Resumen de gastos", emoji: "🧮", estado: "vivo", modulo: "resumen", noProveeduria: true, soloSocios: true },
    // Publicidad con su propio submenú (dueño, 27-dic-2026): Productos y Campañas sin identificar son parte de lo mismo. Son
    // las tres que llevan calendario; Resumen, Nómina y Gastos operativos van por meses.
    { href: "/publicidad", label: "Publicidad", emoji: "📢", estado: "vivo", modulo: "resumen", noProveeduria: true, soloSocios: true, hijos: [
      { href: "/productos", label: "Productos", emoji: "📦", estado: "vivo", modulo: "productos" },
      { href: "/campanas-sin-identificar", label: "Campañas sin identificar", emoji: "🏷️", estado: "vivo", modulo: "campanas" },
    ] },
    { href: "/nomina", label: "Nómina", emoji: "👷", estado: "vivo", modulo: "resumen", noProveeduria: true, soloSocios: true },
    // Operativos y otros gastos van juntos en una sola pantalla (dueño, 26-dic-2026); /otros-gastos lleva a esta.
    { href: "/gastos-operativos", label: "Gastos operativos y otros", emoji: "🧰", estado: "vivo", modulo: "resumen", noProveeduria: true, soloSocios: true },
  ] },
  { href: "/tasa-despacho", label: "Tasa de despacho", emoji: "📦", estado: "vivo", modulo: "resumen", noProveeduria: true },
  // «Logistics» (pedido del dueño, 24-nov-2026; antes «Novedades logística»): se despliega al tocarlo. «Disp. en oficina» es
  // Effi; «Disp. en oficina (Others)» son los pedidos de la otra plataforma, con su número de pendientes. Novedades es solo Effi.
  // Sus pantallas van corridas a la derecha, como submenú (pedido del dueño, 25-nov-2026).
  { href: "#logistica", label: "Logistics", emoji: "🚚", estado: "vivo", sangria: true, hijos: [
    { href: "/oficina", label: "Disp. en oficina", emoji: "🏤", estado: "vivo", modulo: "oficina", noProveeduria: true },
    { href: "/oficina-others", label: "Disp. en oficina (Others)", emoji: "🏤", estado: "vivo", modulo: "oficina", noProveeduria: true },
    { href: "/novedades", label: "Novedades", emoji: "⚠️", estado: "vivo", modulo: "novedades", noProveeduria: true },
    // Transportadoras y ciudades y Guías sin liquidar también van dentro de Logistics (pedido del dueño, 25-dic-2026).
    { href: "/guias", label: "Transportadoras y ciudades", emoji: "🚚", estado: "vivo", modulo: "guias", noProveeduria: true },
    { href: "/sin-liquidar", label: "Guías sin liquidar", emoji: "⏳", estado: "vivo", modulo: "dinero" },
  ] },
  // El nombre lo pone la barra lateral según la sociedad: ValerIA en Joalix, Agente en las demás.
  { href: "/agente", label: "Agente", emoji: "🤖", estado: "vivo", modulo: "automatizacion" },
  { href: "/pedidos-lucid", label: "Pedidos plataformas", emoji: "📝", icono: "/lucid.svg", estado: "vivo", modulo: "pedidos_lucid", noProveeduria: true },
  { href: "/proveeduria", label: "Proveeduría", emoji: "🏭", estado: "vivo", modulo: "proveeduria", soloProveeduria: true },
  { href: "/global", label: "Global", emoji: "🌎", estado: "vivo", modulo: "global" },
  // 📮 Peticiones (pedido del dueño, 5-dic-2026): todos los usuarios activos de todas las sociedades le dejan al dueño sus
  // peticiones y necesidades, en vez de WhatsApp. Sin módulo: lo ve todo el mundo.
  { href: "/peticiones", label: "Peticiones", emoji: "📮", estado: "vivo", nuevo: true },
  { href: "/alertas", label: "Mis alertas", emoji: "🔔", estado: "vivo", soloOwner: true },
  { href: "/tiempo-empleados", label: "Gestión tiempo empleados", emoji: "⏱️", estado: "vivo", soloOwner: true },
  { href: "/agente-admin", label: "Agente admin", emoji: "🧾", estado: "vivo", soloOwner: true },
  { href: "/sync", label: "Estado de los datos", emoji: "🔄", estado: "vivo", soloOwner: true },
  // Del dueño (en «Solo para ti») y de quien tenga el módulo Cargar archivos (en el menú normal).
  { href: "/cargas", label: "Cargar archivos", emoji: "📤", estado: "vivo", soloOwner: true, modulo: "cargas" },
  { href: "/usuarios", label: "Usuarios y permisos", emoji: "👥", estado: "vivo", soloOwner: true },
  // Glosario en «Solo para ti» (pedido del dueño, 25-dic-2026); quien tenga el módulo lo sigue viendo en su menú.
  { href: "/glosario", label: "Glosario", emoji: "📖", estado: "vivo", soloOwner: true, modulo: "glosario" },
];

export const MENU_EN_VIVO: ItemMenu[] = [
  { href: "/wallet-en-vivo", label: "Wallet en vivo", emoji: "🪙", estado: "vivo", modulo: "dinero" },
  { href: "/dinero", label: "Wallet y PyG Effi", emoji: "💰", estado: "vivo", modulo: "dinero", noProveeduria: true },
];

export const MENU_PRONTO: ItemMenu[] = [
  { href: "/pagos-publicidad", label: "Pagos de publicidad", emoji: "💳", estado: "vivo", modulo: "dinero", soloSocios: true },
  { href: "/flujo-caja", label: "Flujo de Caja", emoji: "💵", estado: "vivo", modulo: "dinero", soloSocios: true },
  { href: "/utilidad", label: "Utilidad", emoji: "📈", estado: "vivo", modulo: "productos", soloSocios: true },
];
