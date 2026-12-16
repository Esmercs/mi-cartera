const MAXIMO = 9_999_999_999.99; // lo que cabe en las columnas de la base

/** Redondea a centavos. El rodeo por texto evita que 1.005 se vuelva 1.00. */
export function centavos(n: number): number {
  const r = Number(`${Math.round(Number(`${Math.abs(n)}e2`))}e-2`);
  return n < 0 && r > 0 ? -r : r;
}

export const suma = (montos: number[]) => centavos(montos.reduce((a, n) => a + n, 0));

/**
 * Lee un monto como se escribe en México: "1,250.50" o "$850". Devuelve null si no es claro.
 * "12,5" no se adivina: podría ser 12.5 o 125.
 */
export function leerMonto(texto: string): number | null {
  const t = texto.replace(/^\s*\$?\s*/, "").trimEnd();
  if (!/^(\d{1,3}(,\d{3})+|\d*)(\.\d{0,2})?$/.test(t)) return null;
  const n = Number(t.replaceAll(",", ""));
  return n > 0 && n <= MAXIMO ? n : null;
}

/** Como leerMonto, para lo que sí puede ser cero. */
export const leerSaldo = (texto: string) => (/^\s*\$?\s*0+(\.0*)?\s*$/.test(texto) ? 0 : leerMonto(texto));

const ENTEROS = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 0 });
const CON_CENTAVOS = new Intl.NumberFormat("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "$850", "$70.50" o "−$324". Los centavos solo salen cuando hay. */
export function pesos(n: number): string {
  const r = centavos(n);
  const formato = Number.isInteger(r) ? ENTEROS : CON_CENTAVOS;
  return `${r < 0 ? "−" : ""}$${formato.format(Math.abs(r))}`;
}
