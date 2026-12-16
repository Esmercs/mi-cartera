import type { Cuenta, Quincena } from "./datos/tipos";
import { pesos, suma } from "./dinero";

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
