// Atajos que comparten las pruebas de la base.
import { randomUUID } from "node:crypto";
import type { Confirmacion, Pago, Pendiente, Quincena, Registro, Resultado } from "@/lib/datos/tipos";
import { ids, type Base, type Persona } from "./arnes";

export const DIC = "2026-12-30";
export const ENE = "2027-01-14";
export const ENE30 = "2027-01-30";

const centavos = (n: number) => Math.round(n * 100) / 100;
const suma = (n: number[]) => centavos(n.reduce((a, x) => a + x, 0));

/** Lo que le queda libre a una persona, como se calcula en Inicio. */
export const libre = (q: Quincena) =>
  centavos(
    q.ingreso -
      suma(q.pagado.map((p) => p.mi_parte)) -
      suma(q.pendientes.map((p) => p.mi_parte)) -
      suma(q.cuentas.filter((c) => c.estado === "pendiente" && c.acreedor === "otro" && c.tipo !== "devolucion").map((c) => c.monto)),
  );

/** Positivo: me deben. */
export const neto = (q: Quincena) =>
  suma(q.cuentas.filter((c) => c.estado === "pendiente").map((c) => (c.acreedor === "yo" ? c.monto : -c.monto)));

export function acciones(b: () => Base) {
  const ver = (quien: Persona = "lalo", fin = DIC) => b().rpc<Quincena>(quien, "quincena", { p_fin: fin });
  const registrar = (datos: Registro, quien: Persona = "lalo", op: string = randomUUID()) =>
    b().rpc<Resultado>(quien, "registrar", { p_op: op, p_datos: datos });
  const pagar = (datos: Pago, quien: Persona = "lalo", op: string = randomUUID()) =>
    b().rpc<Resultado>(quien, "pagar", { p_op: op, p_datos: datos });
  const confirmar = (datos: Confirmacion, quien: Persona = "lalo", op: string = randomUUID()) =>
    b().rpc<Resultado>(quien, "confirmar_recibido", { p_op: op, p_datos: datos });
  const deshacer = (op: string, quien: Persona = "lalo") => b().rpc(quien, "deshacer", { p_op: op });

  async function pendiente(concepto: string, fin = DIC, quien: Persona = "lalo"): Promise<Pendiente> {
    const p = (await ver(quien, fin)).pendientes.find((x) => x.concepto === concepto);
    if (!p) throw new Error(`No está pendiente: ${concepto}`);
    return p;
  }
  /** Paga algo de la lista. Sin monto, completo. */
  async function pagarEsto(
    concepto: string,
    { monto, falta = false, fin = DIC, quien = "lalo" }: { monto?: number; falta?: boolean; fin?: string; quien?: Persona } = {},
  ) {
    const { tipo, id, cubre, monto: todo } = await pendiente(concepto, fin, quien);
    return pagar({ periodo: fin, pagos: [{ tipo, id, cubre, monto: monto ?? todo, es_total: !falta }] }, quien);
  }
  const credito = async (de: string, paga: string, saldo: number, dueno: string | null = null, tasa = 0) =>
    (
      await b().admin<{ id: string }>(
        `with c as (insert into credits (owner_id, ownership, paid_by, name, principal, annual_rate, term_months, monthly_payment, payment_day, started_at, created_at)
           values ($1, $2, $3, 'Carro', 10000, $4, 10, 1000, 15, '2026-11-01', '2026-11-01') returning id)
         insert into credit_movements (credit_id, kind, amount, effective_date) select id, 'disbursement', $5, '2026-11-01' from c
         returning credit_id as id`,
        [dueno, de, paga, tasa, saldo],
      )
    )[0].id;
  const domiciliar = (id: string, cargo: string | null) =>
    b().admin("update recurring_expenses set card_id = $1, next_charge_date = $2 where id = $3", [ids.bbva, cargo, id]);

  return { ver, registrar, pagar, confirmar, deshacer, pendiente, pagarEsto, credito, domiciliar };
}
