// Lo que cada quien pone siempre suma lo que costó, también cuando algo cambia después.
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, test } from "vitest";
import type { Compra, Resultado } from "@/lib/datos/tipos";
import { crearBase, ids, type Base, type Persona } from "./arnes";
import { acciones, DIC, ENE, ENE30, libre } from "./ayudas";
import { BBVA, registro } from "./casos";

let b: Base;
beforeEach(async () => {
  b = await crearBase();
  return () => b.cerrar();
});
const { ver, registrar, confirmar, deshacer, pagarEsto, credito } = acciones(() => b);

const cambiar = (fn: string, datos: object, quien: Persona = "lalo") =>
  b.rpc<Resultado>(quien, fn, { p_op: randomUUID(), p_datos: datos });
const cuentas = async (concepto: string, fin = DIC, quien: Persona = "lalo") =>
  (await ver(quien, fin)).cuentas.filter((c) => c.concepto === concepto).map((c) => [c.tipo, c.monto, c.acreedor, c.estado]);
/** Quien recibe confirma una línea. */
async function saldar(concepto: string, fin = DIC, quien: Persona = "lalo") {
  const c = (await ver(quien, fin)).cuentas.find((x) => x.concepto === concepto && x.estado === "pendiente")!;
  return confirmar({ periodo: fin, neto: c.monto, lineas: [{ tipo: c.tipo, id: c.id }] }, quien);
}
/** Lo que ha salido del dinero de cada quien, en total. */
async function puso(quien: "lalo" | "ale") {
  const [{ suma }] = await b.admin<{ suma: number }>(
    `select coalesce((select sum(pp.amount) from period_payments pp join periods p on p.id = pp.period_id where p.owner_id = $1), 0)
          + coalesce((select sum(amount) from internal_debt_settlements where payer = $2), 0)
          + coalesce((select sum(amount) from credit_settlements where payer = $2), 0) as suma`,
    [ids[quien], quien],
  );
  return suma;
}

const reyes = registro({ concepto: "Reyes", categoria: "otros", monto: 1000, como: "mas_adelante", fecha_pago: "2027-01-05" });
const llantas = registro({ concepto: "Llantas", monto: 5000, de: "mio", como: "mas_adelante", fecha_pago: "2026-12-20" });
const mesa = registro({ concepto: "Mesa", monto: 1000, medio: BBVA, fecha_pago: "2026-12-16" });
const renta = (cambios: object = {}) =>
  cambiar("guardar_fijo", {
    id: ids.renta, concepto: "Renta", monto: 6000, categoria: "vivienda", medio: { tipo: "efectivo", card_id: null },
    de: "dos", paga: "yo", intervalo: "mensual", dia_pago: 15, ...cambios,
  });
const carro = (id: string, cambios: object = {}) =>
  cambiar("guardar_credito", { id, nombre: "Carro", saldo: 4000, tasa: 0, cuota: 1000, dia_pago: 15, de: "dos", paga: "yo", ...cambios });
async function compra(concepto: string) {
  return (await b.admin<Pick<Compra, "id">>("select id from card_expenses where concept = $1", [concepto]))[0].id;
}

describe("deshacer algo de lo que ya depende otra cosa", () => {
  test("un pago por otra cantidad, cuando la otra persona ya dio su parte", async () => {
    await registrar(reyes);
    const { op } = await pagarEsto("Reyes", { monto: 800, fin: ENE });
    await saldar("Reyes", ENE);
    await expect(deshacer(op)).rejects.toThrow(/^NQ_DEPENDE:Ale te pagó Reyes$/);
  });

  test("el nuevo total de una compra, cuando la otra persona ya dio su parte", async () => {
    await registrar(mesa);
    const { op } = await cambiar("cambiar_compra", { id: await compra("Mesa"), concepto: "Mesa", categoria: "hogar", total: 800, card_id: ids.bbva, fecha: null });
    await saldar("Mesa");
    await expect(deshacer(op)).rejects.toThrow(/^NQ_DEPENDE:Ale te pagó Mesa$/);
  });

  test("el nuevo total de una compra, cuando ya se pagó", async () => {
    await registrar(mesa);
    const { op } = await cambiar("cambiar_compra", { id: await compra("Mesa"), concepto: "Mesa", categoria: "hogar", total: 800, card_id: ids.bbva, fecha: null });
    await pagarEsto("Mesa");
    await expect(deshacer(op)).rejects.toThrow(/^NQ_DEPENDE:Pagaste BBVA$/);
  });

  test("el monto de una deuda que ya se pagó", async () => {
    await b.admin(
      "insert into inter_person_debts (creditor_id, debtor_id, concept, amount, due_date, paid_installments) values ($1, $2, 'Vieja', 500, '2026-12-16', 0)",
      [ids.lalo, ids.ale],
    );
    const [{ id }] = await b.admin<{ id: string }>("select id from inter_person_debts");
    const { op } = await cambiar("cambiar_deuda", { id, concepto: "Vieja", monto: 300, fecha: "2026-12-16" });
    await saldar("Vieja");
    await expect(deshacer(op)).rejects.toThrow(/^NQ_DEPENDE:Ale te pagó Vieja$/);
  });

  test.each(["Renta", "Llantas"])("la primera parte de un pago que ya se completó: %s", async (concepto) => {
    await registrar(llantas);
    const antes = await b.foto();
    const primera = await pagarEsto(concepto, { monto: 3000, falta: true });
    const segunda = await pagarEsto(concepto);
    await expect(deshacer(primera.op)).rejects.toThrow(`NQ_DEPENDE:Pagaste ${concepto}`);
    await deshacer(segunda.op);
    await deshacer(primera.op);
    expect(await b.foto()).toEqual(antes);
  });

  test("el día en que toca, cuando la otra persona ya dio su parte de ese día", async () => {
    const { op } = await renta({ dia_pago: 30 });
    await saldar("Renta", ENE);
    await expect(deshacer(op)).rejects.toThrow(/^NQ_DEPENDE:Ale te pagó Renta$/);
  });

  test("el precio de algo que ya se pagó con ese precio; su nombre sí", async () => {
    const precio = await renta({ monto: 7000 });
    const nombre = await renta({ monto: 7000, concepto: "Depa" });
    await pagarEsto("Depa");
    await deshacer(nombre.op);
    await expect(deshacer(precio.op)).rejects.toThrow(/^NQ_DEPENDE:Pagaste Depa$/);
  });

  test("lo que dio la otra persona, cuando ya se le debe una parte de eso", async () => {
    const { op } = await saldar("Luz");
    await pagarEsto("Luz", { monto: 300 });
    await expect(deshacer(op)).rejects.toThrow(/^NQ_DEPENDE:Pagaste Luz$/);
  });

  test("lo pagado y lo dado de algo que después se quitó o cambió de día", async () => {
    const pago = await pagarEsto("Renta");
    const dado = await saldar("Renta");
    const quita = await cambiar("quitar", { que: "fijo", id: ids.renta });
    await expect(deshacer(pago.op)).rejects.toThrow(/^NQ_DEPENDE:Quitaste Renta$/);
    await expect(deshacer(dado.op)).rejects.toThrow(/^NQ_DEPENDE:Quitaste Renta$/);
    await deshacer(quita.op);
    const dia = await renta({ dia_pago: 30 });
    await expect(deshacer(pago.op)).rejects.toThrow(/^NQ_DEPENDE:Cambiaste Renta$/);
    await expect(deshacer(dado.op)).rejects.toThrow(/^NQ_DEPENDE:Cambiaste Renta$/);
    await deshacer(dia.op);
    await renta({ monto: 7000 });
    await expect(deshacer(dado.op)).rejects.toThrow(/^NQ_DEPENDE:Cambiaste Renta$/);
  });

  test("registrar algo que la otra persona ya pagó, aunque su pago no se vea", async () => {
    const { op } = await registrar(registro({ concepto: "Agua", como: "se_repite", intervalo: "mensual", dia_pago: 15, paga: "otro" }));
    const pago = await pagarEsto("Agua", { quien: "ale" });
    await expect(deshacer(op)).rejects.toThrow(/^NQ_DEPENDE:$/);
    await deshacer(pago.op, "ale");
    await deshacer(op);
  });

  test("el día y el precio juntos, cuando la otra persona ya dio su parte de ese día", async () => {
    const { op } = await renta({ dia_pago: 30, monto: 7000 });
    await saldar("Renta", ENE);
    await expect(deshacer(op)).rejects.toThrow(/^NQ_DEPENDE:Ale te pagó Renta$/);
  });

  test("lo dado de algo que va por fecha, cuando ya se pagó esa vez", async () => {
    const dado = await saldar("Luz");
    const pago = await pagarEsto("Luz");
    await expect(deshacer(dado.op)).rejects.toThrow(/^NQ_DEPENDE:Pagaste Luz$/);
    await deshacer(pago.op);
    await deshacer(dado.op);
  });

  test("un pago a un crédito que después liquidó la otra persona", async () => {
    const id = await credito("shared", "ale", 5000);
    await saldar("Carro", DIC, "ale");
    const pago = await pagarEsto("Carro", { quien: "ale" });
    const abono = await cambiar("abonar_credito", { id, monto: 4000 });
    await expect(deshacer(pago.op, "ale")).rejects.toThrow(/^NQ_DEPENDE:$/);
    await deshacer(abono.op);
    await deshacer(pago.op, "ale");
  });

  test("un pago a un crédito mío que ya se liquidó", async () => {
    await credito("lalo", "lalo", 2000);
    const primero = await pagarEsto("Carro");
    await pagarEsto("Carro", { fin: ENE30 });
    await expect(deshacer(primero.op)).rejects.toThrow(/^NQ_DEPENDE:Pagaste Carro$/);
  });
});

describe("la otra persona dio su parte antes y costó otra cantidad", () => {
  test("algo apuntado costó menos: se le devuelve, y cada quien acaba con lo suyo", async () => {
    await registrar(reyes);
    await saldar("Reyes", ENE);
    const antes = await b.foto();
    const { op } = await pagarEsto("Reyes", { monto: 500, fin: ENE });
    await deshacer(op);
    expect(await b.foto()).toEqual(antes);

    const sinPagar = libre(await ver("lalo", DIC));
    await pagarEsto("Reyes", { monto: 500, fin: ENE });
    expect(await cuentas("Devolución de Reyes")).toEqual([["devolucion", 120, "otro", "pendiente"]]);
    expect(await cuentas("Devolución de Reyes", DIC, "ale")).toEqual([["devolucion", 120, "yo", "pendiente"]]);
    // Ese dinero nunca fue de Lalo: solo baja su parte, 380.
    expect(libre(await ver("lalo", DIC))).toBe(sinPagar - 380);

    const ale = libre(await ver("ale"));
    await saldar("Devolución de Reyes", DIC, "ale");
    expect(libre(await ver("ale"))).toBe(ale + 120);
    expect(libre(await ver("lalo", DIC))).toBe(sinPagar - 380);
    expect([await puso("lalo"), await puso("ale")]).toEqual([380, 120]);
  });

  test.each([
    [300, "Devolución de Luz", ["devolucion", 48, "otro", "pendiente"], 72],
    [700, "Luz", ["deuda", 48, "yo", "pendiente"], 168],
  ] as const)("algo que se repite llegó de %i", async (monto, concepto, linea, deAle) => {
    await saldar("Luz");
    await pagarEsto("Luz", { monto });
    expect((await cuentas(concepto)).filter((c) => c[3] === "pendiente")).toEqual([linea]);
    await saldar(concepto, DIC, monto < 500 ? "ale" : "lalo");
    expect([await puso("lalo"), await puso("ale")]).toEqual([monto - deAle, deAle]);
  });
});

describe("créditos de los dos", () => {
  test.each([
    [1200, 288],
    [800, 192],
  ])("pagar %i de una cuota de 1000: a la otra persona le tocan %i", async (monto, deAle) => {
    await credito("shared", "lalo", 5000);
    await pagarEsto("Carro", { monto });
    expect(await cuentas("Carro")).toEqual([["deuda", deAle, "yo", "pendiente"]]);
    await saldar("Carro");
    expect([await puso("lalo"), await puso("ale")]).toEqual([monto - deAle, deAle]);
  });

  test("si ya había dado su parte, solo la diferencia", async () => {
    await credito("shared", "lalo", 5000);
    await saldar("Carro");
    await pagarEsto("Carro", { monto: 1200 });
    expect((await cuentas("Carro")).filter((c) => c[3] === "pendiente")).toEqual([["deuda", 48, "yo", "pendiente"]]);
  });

  test("el último pago en dos partes cuenta completo", async () => {
    await credito("shared", "lalo", 1000);
    await pagarEsto("Carro", { monto: 400, falta: true });
    await pagarEsto("Carro");
    expect(await cuentas("Carro")).toEqual([["deuda", 240, "yo", "pendiente"]]);
  });

  test("al decir que ya no se debe nada, lo de esta quincena no se pierde", async () => {
    const id = await credito("shared", "lalo", 5000);
    await pagarEsto("Carro");
    const antes = await b.foto();
    const { op } = await carro(id, { saldo: 0 });
    expect(await cuentas("Carro")).toEqual([["deuda", 240, "yo", "pendiente"]]);
    await deshacer(op);
    expect(await b.foto()).toEqual(antes);
  });

  test.each(["lalo", "ale"] as const)("lo termina de pagar quien no lo paga cada mes; lo paga %s", async (quien) => {
    const otro = quien === "lalo" ? "ale" : "lalo";
    const suya = quien === "lalo" ? 240 : 760;
    const id = await credito("shared", quien, 5000);
    await pagarEsto("Carro", { quien });
    const antes = await b.foto();
    const { op } = await cambiar("abonar_credito", { id, monto: 4000 }, otro);
    const pendientes = (await cuentas("Carro", DIC, quien)).sort();
    expect(pendientes).toEqual(
      [
        ["deuda", suya, "yo", "pendiente"],
        ["deuda", 4000 - (quien === "lalo" ? 960 : 3040), "otro", "pendiente"],
      ].sort(),
    );
    await deshacer(op, otro);
    expect(await b.foto()).toEqual(antes);
  });

  test("liquidarlo no borra lo que se debe de la quincena en que se estrenó la app", async () => {
    await credito("shared", "lalo", 2000);
    await pagarEsto("Carro");
    await b.hoy("2027-01-20");
    await pagarEsto("Carro", { fin: ENE30 });
    expect((await cuentas("Carro", ENE30)).map((x) => x[1])).toEqual([240, 240]);
  });

  test("si quien lo paga todavía no pagaba esta quincena, nadie se la debe", async () => {
    const id = await credito("shared", "lalo", 5000);
    await cambiar("abonar_credito", { id, monto: 5000 }, "ale");
    expect(await cuentas("Carro")).toEqual([["deuda", 3800, "otro", "pendiente"]]);
  });
});

describe("cambiar el precio de algo que se repite", () => {
  test.each([
    [7000, "Renta", ["deuda", 240, "yo", "pendiente"]],
    [5000, "Devolución de Renta", ["devolucion", 240, "otro", "pendiente"]],
  ] as const)("la otra persona ya había dado su parte y ahora cuesta %i", async (monto, concepto, linea) => {
    await saldar("Renta");
    await renta({ monto });
    await pagarEsto("Renta");
    expect((await cuentas(concepto)).filter((c) => c[3] === "pendiente")).toEqual([linea]);
  });

  test("lo que ya se pagó de una quincena que viene conserva su precio", async () => {
    await pagarEsto("Renta", { fin: ENE30 });
    await renta({ monto: 6500 });
    expect(await cuentas("Renta", ENE30)).toEqual([["deuda", 1440, "yo", "pendiente"]]);
  });

  test("bajó a menos de lo que ya se había abonado", async () => {
    await pagarEsto("Renta", { monto: 4000, falta: true });
    await renta({ monto: 3000 });
    expect((await ver()).pendientes.filter((p) => p.concepto === "Renta")).toEqual([]);
    expect(await cuentas("Renta")).toEqual([["deuda", 960, "yo", "pendiente"]]);
  });

  test("si se quita o cambia de día, lo que dio por adelantado se le devuelve", async () => {
    await saldar("Renta");
    await renta({ dia_pago: 30 });
    expect(await cuentas("Devolución de Renta")).toEqual([["devolucion", 1440, "otro", "pendiente"]]);
    await saldar("Luz");
    await cambiar("quitar", { que: "fijo", id: ids.luz });
    expect(await cuentas("Devolución de Luz")).toEqual([["devolucion", 120, "otro", "pendiente"]]);
  });
});

describe("cambiar de quién es, quién lo paga o qué día toca", () => {
  test("el día, cuando ya se pagó y la otra persona ya dio su parte: no se le devuelve", async () => {
    await pagarEsto("Renta");
    await saldar("Renta");
    const antes = await b.foto();
    const { op } = await renta({ dia_pago: 30 });
    expect(await cuentas("Devolución de Renta")).toEqual([]);
    expect((await ver("lalo", ENE)).pendientes.filter((p) => p.concepto === "Renta")).toHaveLength(1);
    await cambiar("quitar", { que: "fijo", id: (await b.rpc<{ id: string; concepto: string }[]>("lalo", "fijos")).find((f) => f.concepto === "Renta")!.id });
    expect(await cuentas("Devolución de Renta")).toEqual([]);
    expect([await puso("lalo"), await puso("ale")]).toEqual([4560, 1440]);
    await expect(deshacer(op)).rejects.toThrow(/^NQ_DEPENDE:Quitaste Renta$/);
    await b.rpc("lalo", "deshacer", { p_op: (await b.admin<{ id: string }>("select id from app_operations where summary = 'Quitaste Renta'"))[0].id });
    await deshacer(op);
    expect(await b.foto()).toEqual(antes);
  });

  test("el día, cuando ya se pagó: después se quita con un pago a medias del día nuevo", async () => {
    await pagarEsto("Renta");
    await renta({ dia_pago: 30 });
    await pagarEsto("Renta", { monto: 3000, falta: true, fin: ENE });
    await cambiar("quitar", { que: "fijo", id: (await b.rpc<{ id: string; concepto: string }[]>("lalo", "fijos")).find((f) => f.concepto === "Renta")!.id });
    expect((await cuentas("Renta", ENE)).map((x) => x[1]).sort()).toEqual([1440, 720]);
  });

  test("de los dos a mío: la otra persona conserva lo que ya dio", async () => {
    await pagarEsto("Renta");
    await saldar("Renta");
    const ale = await ver("ale");
    const antes = await b.foto();
    const { op } = await renta({ de: "mio" });
    const despues = await ver("ale");
    expect(despues.pagado).toEqual(ale.pagado);
    expect(libre(despues)).toBe(libre(ale));
    // La quincena de hoy ya estaba pagada: lo nuevo empieza en la siguiente.
    expect((await ver()).pendientes.filter((p) => p.concepto === "Renta")).toEqual([]);
    expect((await ver("lalo", ENE30)).pendientes.filter((p) => p.concepto === "Renta").map((p) => [p.monto, p.mi_parte])).toEqual([[6000, 6000]]);
    await deshacer(op);
    expect(await b.foto()).toEqual(antes);
  });

  test("un crédito de los dos a mío", async () => {
    const id = await credito("shared", "lalo", 5000);
    await pagarEsto("Carro");
    await saldar("Carro");
    const ale = await ver("ale");
    await carro(id, { de: "mio" });
    const despues = await ver("ale");
    expect(despues.pagado).toEqual(ale.pagado);
    expect(libre(despues)).toBe(libre(ale));
    const { creditos } = await b.rpc<{ creditos: { nombre: string; saldo: number; de: string }[] }>("lalo", "tarjetas");
    expect(creditos).toMatchObject([{ nombre: "Carro", saldo: 4000, de: "mio" }]);
    expect((await ver()).pendientes.filter((p) => p.concepto === "Carro")).toEqual([]);
  });

  test("ahora lo paga la otra persona: no se le pide lo que ya se pagó", async () => {
    await pagarEsto("Renta");
    await renta({ paga: "otro" });
    expect((await ver("ale")).pendientes.filter((p) => p.concepto === "Renta")).toEqual([]);
    expect(await cuentas("Renta")).toEqual([["deuda", 1440, "yo", "pendiente"]]);
    expect((await ver("ale", ENE30)).pendientes.find((p) => p.concepto === "Renta")).toMatchObject({ monto: 6000, mi_parte: 1440 });
  });

  test("si nadie la ha pagado, vale desde esta quincena", async () => {
    await renta({ paga: "cada_quien" });
    expect((await ver()).pendientes.find((p) => p.concepto === "Renta")).toMatchObject({ monto: 4560 });
    expect((await ver("ale")).pendientes.find((p) => p.concepto === "Renta")).toMatchObject({ monto: 1440 });
    expect(await cuentas("Renta")).toEqual([]);
  });

  test("con un pago a medias, vencido o adelantado, primero hay que terminarlo", async () => {
    const parte = await pagarEsto("Renta", { monto: 1000, falta: true });
    await expect(renta({ de: "mio" })).rejects.toThrow(/^NQ_A_MEDIAS$/);
    await deshacer(parte.op);
    const adelanto = await pagarEsto("Renta", { fin: ENE30 });
    await expect(renta({ de: "mio" })).rejects.toThrow(/^NQ_A_MEDIAS$/);
    await deshacer(adelanto.op);
    await b.hoy("2027-02-16");
    await expect(renta({ de: "mio" })).rejects.toThrow(/^NQ_A_MEDIAS$/);
  });
});

describe("quitar una compra", () => {
  const quitar = async (concepto: string) => cambiar("quitar", { que: "compra", id: await compra(concepto) });
  const tele = registro({ concepto: "Tele", monto: 3000, medio: BBVA, como: "a_meses", meses: 3, fecha_pago: "2026-12-16" });

  test("con un pago a medias: solo se debe la parte de lo pagado", async () => {
    await registrar(tele);
    await pagarEsto("Tele", { monto: 200, falta: true });
    const antes = await b.foto();
    const { op } = await quitar("Tele");
    expect(await cuentas("Tele")).toEqual([["deuda", 48, "yo", "pendiente"]]);
    await deshacer(op);
    expect(await b.foto()).toEqual(antes);
  });

  test("que la otra persona ya había pagado: se le devuelve", async () => {
    await registrar(mesa);
    await saldar("Mesa");
    const antes = await b.foto();
    const { op } = await quitar("Mesa");
    expect(await cuentas("Devolución de Mesa")).toEqual([["devolucion", 240, "otro", "pendiente"]]);
    await deshacer(op);
    expect(await b.foto()).toEqual(antes);
  });

  test("a meses, cuando la otra persona lleva más pagos que la tarjeta", async () => {
    await registrar(tele);
    await saldar("Tele");
    await saldar("Tele", ENE30);
    await pagarEsto("Tele");
    await quitar("Tele");
    expect(await cuentas("Devolución de Tele")).toEqual([["devolucion", 240, "otro", "pendiente"]]);
    expect(await puso("ale")).toBe(480);
  });

  test("a meses, cuando debe un pago completo y otro a medias", async () => {
    await registrar(tele);
    await saldar("Tele");
    await pagarEsto("Tele");
    await pagarEsto("Tele", { monto: 500, falta: true, fin: ENE30 });
    await quitar("Tele");
    expect(await cuentas("Tele", ENE30)).toEqual([["deuda", 120, "yo", "pendiente"]]);
  });
});

describe("lo automático y lo que se paga en partes", () => {
  const netflix = registro({ concepto: "Netflix", monto: 199, medio: BBVA, de: "mio", como: "se_repite", intervalo: "mensual", fecha_cargo: "2026-12-16" });

  test("deshacer algo que la tarjeta cobra hoy quita también su cargo, si no se ha pagado", async () => {
    await b.rpc("lalo", "preparar_quincena");
    const antes = await b.foto();
    const { op } = await registrar(netflix);
    await b.rpc("lalo", "preparar_quincena");
    await b.rpc("lalo", "corregir", { p_viejo: op, p_op: randomUUID(), p_datos: { ...netflix, monto: 299 } });
    await b.rpc("lalo", "preparar_quincena");
    expect(await b.admin("select total_amount from card_expenses")).toEqual([{ total_amount: 299 }]);
    const [{ id }] = await b.admin<{ id: string }>("select id from app_operations where summary = 'Netflix' and undone_at is null");
    await deshacer(id);
    expect(await b.foto()).toEqual(antes);
  });

  test("de los dos: si el cargo llegó por otra cantidad o no llegó, su parte cambia igual", async () => {
    await registrar({ ...netflix, monto: 200, de: "dos", paga: "yo" });
    await b.rpc("lalo", "preparar_quincena");
    const antes = await b.foto();
    expect(await cuentas("Netflix")).toEqual([["fijo", 48, "yo", "pendiente"]]);

    const id = await compra("Netflix");
    const cambio = await cambiar("cambiar_compra", { id, concepto: "Netflix", categoria: "otros", total: 300, card_id: ids.bbva, fecha: null });
    expect(await cuentas("Netflix")).toEqual([["deuda", 72, "yo", "pendiente"]]);
    await deshacer(cambio.op);
    const quita = await cambiar("quitar", { que: "compra", id });
    expect(await cuentas("Netflix")).toEqual([]);
    await deshacer(quita.op);
    expect(await b.foto()).toEqual(antes);
  });

  test("con su cargo ya pagado, primero se deshace el pago", async () => {
    const { op } = await registrar(netflix);
    await b.rpc("lalo", "preparar_quincena");
    await pagarEsto("Netflix");
    await expect(deshacer(op)).rejects.toThrow(/^NQ_DEPENDE:Pagaste BBVA$/);
  });

  test("algo apuntado que se pagó en dos partes cuenta completo", async () => {
    await registrar({ ...llantas, monto: 1000, categoria: "transporte" });
    await pagarEsto("Llantas", { monto: 400, falta: true });
    const extras = async () => (await ver()).extras.map((x) => [x.concepto, x.monto, x.mi_parte]);
    expect(await extras()).toEqual([["Llantas", 1000, 1000]]);
    await pagarEsto("Llantas");
    expect(await extras()).toEqual([["Llantas", 1000, 1000]]);
    const { compras } = await b.rpc<{ compras: { monto: number }[] }>("lalo", "analisis", { p_desde: "2026-12-01", p_hasta: "2026-12-31" });
    expect(compras.map((c) => c.monto)).toEqual([1000]);
  });

  test("algo apuntado de los dos que se pagó en la app vieja cuenta solo mi parte", async () => {
    await registrar({ ...reyes, fecha_pago: "2026-12-20" });
    await b.rpc("lalo", "preparar_quincena");
    const antes = libre(await ver());
    const [p] = await b.como<{ id: string }>("lalo", "select id from periods where period_date = $1", [DIC]);
    // Lo que hace components/dashboard/mark-projection-paid-button.tsx
    await b.como("lalo", "update projections set is_paid = true, paid_at = '2026-12-20'");
    await b.como(
      "lalo",
      "insert into period_payments (period_id, concept, amount, payment_type, paid_at) values ($1, 'Reyes', 1000, 'fijo', '2026-12-20')",
      [p.id],
    );
    expect((await ver()).pagado.map((x) => [x.concepto, x.mi_parte])).toEqual([["Reyes", 760]]);
    expect(libre(await ver())).toBe(antes);
  });
});
