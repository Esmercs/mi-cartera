import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, test } from "vitest";
import type { Quincena, Resultado } from "@/lib/datos/tipos";
import { crearBase, ids, type Base } from "./arnes";
import { acciones, DIC, ENE, ENE30, libre, neto } from "./ayudas";
import { BBVA, registro } from "./casos";

let b: Base;
const { ver, registrar, confirmar, deshacer, pagarEsto, credito } = acciones(() => b);

// El escenario de cuentas: renta y gas, más un súper en efectivo que registró Lalo.
beforeEach(async () => {
  b = await crearBase();
  await b.admin(`update recurring_expenses set is_active = false where id = '${ids.luz}'`);
  await registrar(registro());
  return () => b.cerrar();
});

const todo = (n: number) => ({ periodo: DIC, neto: n, lineas: null });
const linea = (q: Quincena, concepto: string) => {
  const { tipo, id } = q.cuentas.find((c) => c.concepto === concepto)!;
  return { tipo, id };
};
const pendientes = (q: Quincena) => q.cuentas.filter((c) => c.estado === "pendiente").map((c) => c.concepto);

describe("ya me pagó", () => {
  test("el neto es 1,320 a favor de Lalo", async () => {
    expect(neto(await ver("lalo"))).toBe(1320); // 1440 + 204 − 324
    expect(neto(await ver("ale"))).toBe(-1320);
    expect([libre(await ver("lalo")), libre(await ver("ale"))]).toEqual([31770, 9254.68]);
  });

  test("Ale no puede confirmar el neto, porque es quien debe", async () => {
    await expect(confirmar(todo(-1320), "ale")).rejects.toThrow(/^NQ_NO_TE_TOCA$/);
    expect(await b.admin("select id from internal_debt_settlements")).toEqual([]);
  });

  test("saldar todo cubre las dos direcciones y no cambia lo libre de nadie", async () => {
    expect((await confirmar(todo(1320))).resumen).toBe("Ale te pagó");
    const [lalo, ale] = [await ver("lalo"), await ver("ale")];
    expect(pendientes(lalo)).toEqual([]);
    expect(pendientes(ale)).toEqual([]);
    expect([libre(lalo), libre(ale)]).toEqual([31770, 9254.68]);
    expect(
      await b.admin("select payer, amount, period_date, paid_at, paid_by_user_id from internal_debt_settlements order by amount"),
    ).toEqual([
      { payer: "lalo", amount: 324, period_date: DIC, paid_at: "2026-12-16", paid_by_user_id: ids.lalo },
      { payer: "ale", amount: 1440, period_date: DIC, paid_at: "2026-12-16", paid_by_user_id: ids.lalo },
    ]);
    expect(await b.admin("select is_paid, paid_at from inter_person_debts")).toEqual([
      { is_paid: true, paid_at: "2026-12-16" },
    ]);
  });

  test("en Pagado se distingue quién lo registró", async () => {
    await confirmar(todo(1320));
    const ver1 = (q: Quincena) => q.pagado.map((p) => [p.concepto, p.mi_parte, p.origen, p.op !== null]);
    expect(ver1(await ver("ale"))).toEqual(
      expect.arrayContaining([
        ["Renta", 1440, "otro", false],
        ["Pago a Lalo: Súper", 204, "otro", false],
      ]),
    );
    expect(ver1(await ver("lalo"))).toEqual(
      expect.arrayContaining([
        ["Gas", 324, "yo", true],
        ["Súper", 646, "yo", true],
      ]),
    );
  });

  test("Ale sí confirma sola lo que le deben", async () => {
    const q = await ver("ale");
    expect((await confirmar({ periodo: DIC, neto: 324, lineas: [linea(q, "Gas")] }, "ale")).resumen).toBe(
      "Lalo te pagó Gas",
    );
    expect(pendientes(await ver("lalo")).sort()).toEqual(["Renta", "Súper"]);
    await expect(
      confirmar({ periodo: DIC, neto: -1440, lineas: [linea(q, "Renta")] }, "ale"),
    ).rejects.toThrow(/^NQ_NO_TE_TOCA$/);
  });

  test("si están a mano pero con cuentas pendientes, cualquiera las cierra", async () => {
    await b.admin(`update recurring_expenses set total_amount = 1350 where id = '${ids.renta}'`); // Ale debe 324
    await b.admin("delete from inter_person_debts");
    expect(neto(await ver("ale"))).toBe(0);
    expect((await confirmar(todo(0), "ale")).resumen).toBe("Quedaron a mano");
    expect(pendientes(await ver("lalo"))).toEqual([]);
  });

  test("con una cifra vieja no guarda nada", async () => {
    const antes = await b.foto();
    await expect(confirmar(todo(1116))).rejects.toThrow(/^NQ_CAMBIO$/);
    const q = await ver("lalo");
    await expect(confirmar({ periodo: DIC, neto: 1000, lineas: [linea(q, "Renta")] })).rejects.toThrow(/^NQ_CAMBIO$/);
    expect(await b.foto()).toEqual(antes);
  });

  test("ya saldado, la segunda vez avisa que ya estaba", async () => {
    await confirmar(todo(1320));
    await expect(confirmar(todo(1320))).rejects.toThrow(/^NQ_YA_PAGADO$/);
  });

  test("los dos a la vez: una sola liquidación por concepto", async () => {
    const q = await ver("ale");
    const r = await Promise.allSettled([
      confirmar(todo(1320)),
      confirmar(todo(1320)),
      confirmar({ periodo: DIC, neto: 324, lineas: [linea(q, "Gas")] }, "ale"),
    ]);
    const malos = r.filter((x) => x.status === "rejected").map((x) => (x.reason as Error).message);
    expect(malos.every((m) => /^NQ_(CAMBIO|YA_PAGADO)$/.test(m)), malos.join()).toBe(true);
    const porConcepto = await b.admin<{ n: number }>(
      "select count(*) as n from internal_debt_settlements group by recurring_expense_id",
    );
    expect(porConcepto.every((x) => x.n === 1)).toBe(true);
    expect(await b.admin("select id from period_payments where concept like 'Pago a%'")).toHaveLength(
      malos.length === 2 ? 1 : 0,
    );
  });

  test("el mismo toque dos veces cuenta una", async () => {
    const op = randomUUID();
    const r = await Promise.all([confirmar(todo(1320), "lalo", op), confirmar(todo(1320), "lalo", op)]);
    expect(r[0]).toEqual(r[1]);
    expect(await b.admin("select id from period_payments where concept like 'Pago a%'")).toHaveLength(1);
  });

  test("una deuda a 3 meses avanza una cuota y su fecha un mes", async () => {
    await registrar(registro({ medio: BBVA, como: "a_meses", meses: 3, monto: 1000, concepto: "Tele", fecha_pago: "2026-12-31" }));
    const q = await ver("lalo", ENE);
    await confirmar({ periodo: ENE, neto: 80, lineas: [linea(q, "Tele")] });
    expect(
      await b.admin("select paid_installments, is_paid, paid_at, due_date from inter_person_debts where concept = 'Tele'"),
    ).toEqual([{ paid_installments: 1, is_paid: false, paid_at: null, due_date: "2027-01-31" }]);
    for (const fin of [ENE30, "2027-02-27", "2027-03-14"]) {
      const c = (await ver("lalo", fin)).cuentas.find((x) => x.concepto === "Tele" && x.estado === "pendiente");
      if (c) await confirmar({ periodo: fin, neto: 80, lineas: [c] });
    }
    expect(await b.admin("select paid_installments, is_paid from inter_person_debts where concept = 'Tele'")).toEqual([
      { paid_installments: 3, is_paid: true },
    ]);
  });

  test("un crédito de los dos también se salda", async () => {
    await credito("shared", "lalo", 8000);
    await confirmar(todo(1560));
    expect(await b.admin("select payer, amount, period_date from credit_settlements")).toEqual([
      { payer: "ale", amount: 240, period_date: DIC },
    ]);
    expect(pendientes(await ver("ale"))).toEqual([]);
  });

  test("lo de una quincena anterior se salda en esa quincena", async () => {
    await confirmar(todo(1320));
    await b.hoy("2027-02-16");
    expect((await ver("lalo", "2027-02-27")).anteriores).toEqual({ fin: ENE30, neto: 1116 });
    await confirmar({ periodo: ENE30, neto: 1116, lineas: null });
    expect((await ver("lalo", "2027-02-27")).anteriores).toBeNull();
  });

  test("sin sesión o sin aprobar no se confirma", async () => {
    await expect(confirmar(todo(1320), "anon")).rejects.toThrow(/permission denied/);
    await b.admin(`update profiles set status = 'pending' where id = '${ids.lalo}'`);
    await expect(confirmar(todo(1320))).rejects.toThrow(/^NQ_SIN_ACCESO$/);
  });
});

describe("deshacer lo confirmado", () => {
  test("deja la base idéntica", async () => {
    await credito("shared", "lalo", 8000);
    const antes = await b.foto();
    const { op } = await confirmar(todo(1560));
    expect(await b.foto()).not.toEqual(antes);
    await deshacer(op);
    expect(await b.foto()).toEqual(antes);
    await deshacer(op);
    expect(await b.foto()).toEqual(antes);
  });

  test("solo quien lo confirmó", async () => {
    const { op } = await confirmar(todo(1320));
    const antes = await b.foto();
    await expect(deshacer(op, "ale")).rejects.toThrow(/^NQ_NO_EXISTE$/);
    expect(await b.foto()).toEqual(antes);
  });

  test("la función que lo hace por dentro tampoco deja que lo haga alguien más", async () => {
    const { op } = await confirmar(todo(1320));
    await expect(b.como("ale", "select nq.deshacer_confirmacion($1)", [op])).rejects.toThrow(/^NQ_NO_EXISTE$/);
    const compra = await registrar(registro({ concepto: "Pan" }), "ale");
    await expect(b.como("ale", "select nq.deshacer_confirmacion($1)", [compra.op])).rejects.toThrow(/^NQ_NO_EXISTE$/);
  });

  test("una compra cuya deuda ya se pagó no se borra sin deshacer eso primero", async () => {
    await confirmar(todo(1320));
    const [{ id }] = await b.admin<{ id: string }>("select id from app_operations where kind = 'registrar'");
    await expect(deshacer(id)).rejects.toThrow(/^NQ_DEPENDE:Ale te pagó$/);
  });
});

test("pagar por otra cantidad después de saldar: solo se debe la diferencia", async () => {
  await confirmar(todo(1320));
  await pagarEsto("Renta", { monto: 6500 }); // a Ale le tocan 1,560; ya dio 1,440
  expect(neto(await ver("lalo"))).toBe(120);
});

test("corregir y volver a saldar", async () => {
  const { op } = await confirmar(todo(1320));
  await deshacer(op);
  const r: Resultado = await confirmar(todo(1320));
  expect(r.resumen).toBe("Ale te pagó");
});
