import type { Proyecto } from "./datos/tipos";
import { centavos } from "./dinero";

/** Cuánto falta, y cuánto habría que apartar cada mes para llegar a la fecha. */
export function ritmo({ costo, abonado, fecha }: Pick<Proyecto, "costo" | "abonado" | "fecha">, hoy: string) {
  const falta = Math.max(0, centavos(costo - abonado));
  if (!falta || !fecha || fecha <= hoy) return { falta, alMes: null };
  const [a, m, d] = hoy.split("-").map(Number);
  const [a2, m2, d2] = fecha.split("-").map(Number);
  const meses = Math.max(1, (a2 - a) * 12 + m2 - m + (d2 > d ? 1 : 0));
  return { falta, alMes: Math.ceil((falta * 100) / meses) / 100 };
}
