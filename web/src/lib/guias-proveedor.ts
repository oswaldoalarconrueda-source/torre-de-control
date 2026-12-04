// Guías con problema del proveedor: si se devuelven, se le cobra el flete y el CPA (guias_proveedor_lista, 3-dic-2026).
export type GuiaProveedor = {
  cuenta: string; guia: string; motivo: string | null; proveedor: string | null; producto: string | null; cliente: string | null;
  ciudad: string | null; transportadora: string | null; orden: number | null; fecha: string | null; valor: number | null;
  est: number | null; estado: string | null; estado_transportadora: string | null; cambio: string | null; vigente: boolean;
  devuelta: boolean; flete: number | null; flete_real: boolean; cpa: number | null; cobrada_en: string | null; cobrada_por: string | null;
};
export const porCobrar = (g: GuiaProveedor) => g.devuelta && !g.cobrada_en;
export const totalCobro = (g: GuiaProveedor) => Number(g.flete ?? 0) + Number(g.cpa ?? 0);
