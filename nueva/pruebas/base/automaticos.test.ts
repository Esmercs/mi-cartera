import { beforeEach, describe, expect, test } from "vitest";
import { crearBase, ids, type Base } from "./arnes";

let b: Base;
beforeEach(async () => {
  b = await crearBase();
  return () => b.cerrar();
});
const preparar = (quien: "lalo" | "ale" = "lalo") => b.rpc(quien, "preparar_quincena");

test("prepara mi quincena y la de diversión, una sola vez", async () => {
  await Promise.all([preparar(), preparar(), preparar("ale")]);
  expect(await b.admin("select owner_id, period_date, income, budget_fijos from periods order by income")).toEqual([
    { owner_id: ids.ale, period_date: "2026-12-30", income: 12000, budget_fijos: 12000 },
    { owner_id: ids.lalo, period_date: "2026-12-30", income: 38000, budget_fijos: 38000 },
  ]);
  expect(await b.admin("select period_start, period_end, base_budget from fun_budget_periods")).toEqual([
    { period_start: "2026-12-15", period_end: "2026-12-30", base_budget: 4000 },
  ]);
});

describe("cargos de la tarjeta", () => {
  const cargos = () =>
    b.admin(
      `select e.owner_id, e.card_id, e.concept, e.total_amount, e.purchase_date, e.months, e.expense_type, e.source, e.source_id,
              i.amount, i.due_period_date, i.is_paid
         from card_expenses e join card_expense_installments i on i.expense_id = e.id order by e.purchase_date`,
    );
  const fecha = async (id: string) =>
    (await b.admin<{ f: string }>("select next_charge_date as f from recurring_expenses where id = $1", [id]))[0].f;
  const domiciliar = (id: string, dia: string) =>
    b.admin("update recurring_expenses set card_id = $1, next_charge_date = $2 where id = $3", [ids.bbva, dia, id]);

  test("al llegar el día crea el cargo y recorre la fecha", async () => {
    await domiciliar(ids.internet, "2026-12-16");
    await preparar();
    expect(await cargos()).toEqual([
      {
        owner_id: ids.lalo,
        card_id: ids.bbva,
        concept: "Internet",
        total_amount: 700,
        purchase_date: "2026-12-16",
        months: 1,
        expense_type: "compra",
        source: "recurring-2026-12-16",
        source_id: ids.internet,
        amount: 700,
        due_period_date: "2026-12-30",
        is_paid: false,
      },
    ]);
    expect(await fecha(ids.internet)).toBe("2027-01-16");
  });

  test("antes de ese día no hace nada", async () => {
    await domiciliar(ids.internet, "2026-12-17");
    await preparar();
    expect(await cargos()).toEqual([]);
  });

  test("dos veces, o a la vez, crea un solo cargo", async () => {
    await domiciliar(ids.internet, "2026-12-16");
    await Promise.all([preparar(), preparar(), preparar()]);
    await preparar();
    expect(await cargos()).toHaveLength(1);
    expect(await fecha(ids.internet)).toBe("2027-01-16");
  });

  test("si la app vieja ya lo creó, no lo duplica y corrige la fecha", async () => {
    await domiciliar(ids.internet, "2026-12-16");
    await b.admin(
      `with e as (insert into card_expenses (owner_id, card_id, concept, total_amount, purchase_date, source, source_id)
         values ('${ids.lalo}', '${ids.bbva}', 'Internet', 700, '2026-12-16', 'recurring-2026-12-16', '${ids.internet}') returning id)
       insert into card_expense_installments (expense_id, number, amount, due_period_date) select id, 1, 700, '2026-12-30' from e`,
    );
    await preparar();
    expect(await cargos()).toHaveLength(1);
    expect(await fecha(ids.internet)).toBe("2027-01-16");
  });

  test("se pone al corriente, con tope de 12", async () => {
    await domiciliar(ids.internet, "2025-01-10");
    await preparar();
    expect(await cargos()).toHaveLength(12);
    expect(await fecha(ids.internet)).toBe("2026-01-10");
  });

  test("uno de los dos lo crea quien lo paga, no la otra persona", async () => {
    await domiciliar(ids.renta, "2026-12-16");
    await preparar("ale");
    expect(await cargos()).toEqual([]);
    await preparar("lalo");
    expect(await cargos()).toMatchObject([{ owner_id: ids.lalo, concept: "Renta" }]);
  });

  test("uno desactivado no se cobra", async () => {
    await domiciliar(ids.internet, "2026-12-16");
    await b.admin("update recurring_expenses set is_active = false");
    await preparar();
    expect(await cargos()).toEqual([]);
  });
});

describe("intereses", () => {
  const credito = async (tasa: number, inicio: string, movimientos: [string, number, string][] = []) => {
    const [{ id }] = await b.admin<{ id: string }>(
      `insert into credits (owner_id, ownership, name, principal, annual_rate, term_months, monthly_payment, started_at)
       values ('${ids.lalo}', 'lalo', 'Préstamo', 10000, $1, 12, 1000, $2) returning id`,
      [tasa, inicio],
    );
    for (const [kind, amount, dia] of [["disbursement", 10000, inicio] as [string, number, string], ...movimientos]) {
      await b.admin("insert into credit_movements (credit_id, kind, amount, effective_date) values ($1, $2, $3, $4)", [
        id,
        kind,
        amount,
        dia,
      ]);
    }
    return id;
  };
  const intereses = () =>
    b.admin(
      "select amount, effective_date, accrual_month, created_by from credit_movements where kind = 'interest' order by accrual_month",
    );

  test("10,000 al 24 % sin abonos: 232.00 el primer mes, con IVA", async () => {
    await credito(24, "2026-11-20");
    await preparar();
    expect(await intereses()).toEqual([
      { amount: 232, effective_date: "2026-12-31", accrual_month: "2026-12-01", created_by: null },
    ]);
  });

  test("usa el saldo con que abre cada mes, y los meses se encadenan", async () => {
    await credito(24, "2026-10-05", [["payment", 1000, "2026-11-15"]]);
    await Promise.all([preparar(), preparar()]);
    await preparar();
    expect((await intereses()).map((i) => i.amount)).toEqual([232, 214.18]); // (10000 − 1000 + 232) × 2.32 %
  });

  test("sin tasa, o ya liquidado, no genera nada", async () => {
    await credito(0, "2026-10-05");
    await credito(24, "2026-10-05", [["payment", 10000, "2026-10-20"]]);
    await preparar();
    expect(await intereses()).toEqual([]);
  });
});
