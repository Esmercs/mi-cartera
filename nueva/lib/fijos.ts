import type { Fijo, Intervalo } from "./datos/tipos";
import { centavos } from "./dinero";
import { dia } from "./fechas";

export const CADA: Record<Intervalo, string> = {
  quincenal: "cada quincena",
  mensual: "cada mes",
  bimestral: "cada dos meses",
  trimestral: "cada tres meses",
  anual: "cada año",
  "c/15 dias": "cada 15 días",
  "c/21 dias": "cada 21 días",
};
const VECES_AL_MES: Record<Intervalo, number> = {
  quincenal: 2,
  mensual: 1,
  bimestral: 1 / 2,
  trimestral: 1 / 3,
  anual: 1 / 12,
  "c/15 dias": 2,
  "c/21 dias": 1.45,
};
const mayuscula = (t: string) => t[0].toUpperCase() + t.slice(1);

/** Cuánto es al mes algo que se paga cada tanto. */
export const alMes = ({ intervalo }: Pick<Fijo, "intervalo">, monto: number) => centavos(monto * VECES_AL_MES[intervalo]);

export function cuandoToca(f: Fijo): string {
  if (f.fecha_cargo) return `${f.tarjeta} lo cobra ${CADA[f.intervalo]}, sigue el ${dia(f.fecha_cargo)}`;
  if (f.intervalo === "mensual") return f.dia_pago === 30 ? "Cada fin de mes" : "Cada mes, el 15";
  return mayuscula(CADA[f.intervalo]) + (f.proxima_fecha ? `, sigue el ${dia(f.proxima_fecha)}` : "");
}
