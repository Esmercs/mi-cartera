import type { Cuenta, Quincena } from "./datos/tipos";
import { pesos, suma } from "./dinero";

/** Lo que debo de mi dinero. Una devolución no: eso era de la otra persona. */
export const loQueDebo = (cuentas: Cuenta[]) =>
  cuentas.filter((c) => c.acreedor === "otro" && c.estado === "pendiente" && c.tipo !== "devolucion");

export interface ResumenNosotros {
  /** Positivo: me deben. Negativo: debo. */
  neto: number;
  pendientes: Cuenta[];
  proximas: Cuenta[];
  saldadas: Cuenta[];
}

export function resumenNosotros({ cuentas }: Pick<Quincena, "cuentas">): ResumenNosotros {
  const orden = [...cuentas].sort(
    (a, b) => Number(b.acreedor === "yo") - Number(a.acreedor === "yo") || b.monto - a.monto,
  );
  const con = (estado: Cuenta["estado"]) => orden.filter((c) => c.estado === estado);
  const pendientes = con("pendiente");
  return {
    neto: suma(pendientes.map((c) => (c.acreedor === "yo" ? c.monto : -c.monto))),
    pendientes,
    proximas: con("proxima"),
    saldadas: con("saldada"),
  };
}

export function fraseNeto(neto: number, pareja: string): string {
  if (neto === 0) return "Están a mano";
  return neto > 0 ? `${pareja} te debe ${pesos(neto)}` : `Le debes ${pesos(-neto)} a ${pareja}`;
}

/** "Renta", o "Renta, lo paga Ale" si la otra persona pone el dinero. */
export function nombreDeCuenta({ tipo, concepto, acreedor, vence }: Cuenta, pareja: string, hoy: string) {
  // "Devolución de Gas" ya dice qué es.
  if (acreedor === "yo" || tipo === "devolucion") return concepto;
  // Lo que se repite se debe desde que toca, aunque la otra persona todavía no lo haya pagado.
  const yaPaso = tipo === "deuda" && !(vence && vence > hoy);
  return `${concepto}, lo ${yaPaso ? "pagó" : "paga"} ${pareja}`;
}
