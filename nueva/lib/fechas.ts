// Fechas y quincenas. Todo es texto yyyy-MM-dd: así se comparan con < y > y no hay zonas horarias.
// Una quincena se identifica por su último día: el 14, o el penúltimo del mes. Empieza el 15 o el
// último del mes, que es el día en que se paga. Gemelas en la base: quincena_end(), nq.inicio().

const partes = (fecha: string) => fecha.split("-").map(Number) as [number, number, number];
const armar = (a: number, m: number, d: number) => new Date(Date.UTC(a, m - 1, d)).toISOString().slice(0, 10);
const ultimoDia = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).getUTCDate();

const EN_MEXICO = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" });
export const hoyEnMexico = (ahora: Date = new Date()) => EN_MEXICO.format(ahora);

export function finDeQuincena(fecha: string): string {
  const [a, m, d] = partes(fecha);
  if (d <= 14) return armar(a, m, 14);
  if (d < ultimoDia(a, m)) return armar(a, m, ultimoDia(a, m) - 1);
  return armar(a, m + 1, 14);
}

export function inicioDeQuincena(fin: string): string {
  const [a, m, d] = partes(fin);
  return d === 14 ? armar(a, m, 0) : armar(a, m, 15);
}

export function sumarDias(fecha: string, dias: number): string {
  const [a, m, d] = partes(fecha);
  return armar(a, m, d + dias);
}

/** El mismo día, o el último si ese mes es más corto. */
export function sumarMeses(fecha: string, meses: number): string {
  const [a, m, d] = partes(fecha);
  const [a2, m2] = partes(armar(a, m + meses, 1));
  return armar(a2, m2, Math.min(d, ultimoDia(a2, m2)));
}

export function moverQuincena(fin: string, n: number): string {
  let f = fin;
  for (let i = 0; i < Math.abs(n); i++) {
    f = finDeQuincena(n > 0 ? sumarDias(f, 1) : sumarDias(inicioDeQuincena(f), -1));
  }
  return f;
}

const MESES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
]; // prettier-ignore

/** "5 de febrero" */
export function dia(fecha: string): string {
  const [, m, d] = partes(fecha);
  return `${d} de ${MESES[m - 1]}`;
}

/** "noviembre de 2027" */
export function mesYAnio(fecha: string): string {
  const [a, m] = partes(fecha);
  return `${MESES[m - 1]} de ${a}`;
}

/** "15 – 30 de diciembre" */
export function etiquetaQuincena(fin: string): string {
  const inicio = inicioDeQuincena(fin);
  const [, mi, di] = partes(inicio);
  return mi === partes(fin)[1] ? `${di} – ${dia(fin)}` : `${dia(inicio)} – ${dia(fin)}`;
}
