import type { Pago, Pendiente, Quincena } from "./datos/tipos";
import { centavos, suma } from "./dinero";
import { resumenNosotros } from "./nosotros";

/** Una línea de "Toca pagar": algo suelto, o todo lo que vence en una tarjeta de crédito. */
export interface Fila {
  clave: string;
  titulo: string;
  /** Lo que sale de mi cuenta. */
  monto: number;
  /** De eso, lo que le toca a la otra persona. */
  parteOtro: number;
  vencido: boolean;
  tarjeta: boolean;
  pendientes: Pendiente[];
}

const claveDe = (p: Pendiente) => `${p.tipo}-${p.id}-${p.cubre}`;

function armarFila(clave: string, titulo: string, tarjeta: boolean, pendientes: Pendiente[]): Fila {
  return {
    clave,
    titulo,
    monto: suma(pendientes.map((p) => p.monto)),
    parteOtro: suma(pendientes.map((p) => p.parte_otro)),
    vencido: pendientes.some((p) => p.vencido),
    tarjeta,
    pendientes,
  };
}

/** Una sola cosa, aunque sea de una tarjeta. */
export const filaDe = (p: Pendiente) => armarFila(claveDe(p), p.concepto, false, [p]);

export function resumenInicio(q: Quincena) {
  const porTarjeta = new Map<string, Pendiente[]>();
  const filas: Fila[] = [];
  for (const p of q.pendientes) {
    if (p.tarjeta_credito && p.card_id) porTarjeta.set(p.card_id, [...(porTarjeta.get(p.card_id) ?? []), p]);
    else filas.push(filaDe(p));
  }
  for (const [id, pendientes] of porTarjeta) {
    filas.push(armarFila(`tarjeta-${id}`, pendientes[0].tarjeta ?? "Tarjeta", true, pendientes));
  }
  filas.sort((a, b) => Number(b.vencido) - Number(a.vencido) || b.monto - a.monto || a.titulo.localeCompare(b.titulo));

  const { neto, pendientes: cuentas } = resumenNosotros(q);
  return {
    /** Ingreso − lo mío ya pagado − lo mío por pagar − lo que le debo a la otra persona. */
    libre: centavos(
      q.ingreso -
        suma(q.pagado.map((p) => p.mi_parte)) -
        suma(q.pendientes.map((p) => p.mi_parte)) -
        suma(cuentas.filter((c) => c.acreedor === "otro").map((c) => c.monto)),
    ),
    /** Todo lo que falta que salga de mi cuenta. */
    falta: suma(q.pendientes.map((p) => p.monto)),
    neto,
    filas,
  };
}

/**
 * Reparte lo que se pagó entre lo que hay en la línea.
 *   Una sola cosa que puede llegar por otra cantidad: ese es su pago, y `esTotal` dice si quedó cerrada.
 *   Lo demás: primero lo vencido, luego las compras y al final los fijos. Lo que sobre en una tarjeta
 *   es un abono extra.
 */
export function repartirPago(fila: Fila, monto: number, esTotal: boolean): Pick<Pago, "pagos" | "extra"> {
  const pago = (p: Pendiente, m: number, total: boolean) => ({
    tipo: p.tipo,
    id: p.id,
    cubre: p.cubre,
    monto: m,
    es_total: total,
  });
  const [unico] = fila.pendientes;
  if (fila.pendientes.length === 1 && (unico.variable || !unico.card_id)) {
    return { pagos: [pago(unico, monto, esTotal || monto >= unico.monto)] };
  }

  const orden = [...fila.pendientes].sort(
    (a, b) =>
      Number(b.vencido) - Number(a.vencido) ||
      Number(a.variable) - Number(b.variable) ||
      b.monto - a.monto,
  );
  const pagos: Pago["pagos"] = [];
  let queda = monto;
  for (const p of orden) {
    if (queda <= 0) break;
    const m = Math.min(queda, p.monto);
    pagos.push(pago(p, m, m === p.monto));
    queda = centavos(queda - m);
  }
  return queda > 0 && unico.card_id ? { pagos, extra: { card_id: unico.card_id, monto: queda } } : { pagos };
}
