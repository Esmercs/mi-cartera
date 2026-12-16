import { describe, expect, test } from "vitest";
import { cuenta, enBbva, pendiente, quincena } from "./ejemplos";
import { filaDe, repartirPago, resumenInicio } from "./inicio";

describe("resumen de Inicio", () => {
  test("una devolución no baja lo libre: ese dinero era de la otra persona", () => {
    const q = quincena();
    const debo = cuenta({ tipo: "devolucion", concepto: "Devolución de Luz", monto: 48, acreedor: "otro" });
    const r = resumenInicio({ ...q, cuentas: [...q.cuentas, debo] });
    expect(r.libre).toBe(resumenInicio(q).libre);
    expect(r.neto).toBe(resumenInicio(q).neto - 48);
  });

  test("el escenario de cuentas, como Lalo", () => {
    const r = resumenInicio(quincena());
    expect(r).toMatchObject({ libre: 31770, falta: 6700, neto: 1320 });
    expect(r.filas.map((f) => [f.titulo, f.monto, f.parteOtro])).toEqual([
      ["Renta", 6000, 1440],
      ["Internet", 700, 0],
    ]);
  });

  test("lo de la próxima quincena y lo saldado no cuentan", () => {
    const q = quincena({
      cuentas: [
        cuenta({ monto: 50, acreedor: "otro", estado: "proxima" }),
        cuenta({ monto: 70, acreedor: "otro", estado: "saldada" }),
      ],
    });
    expect(resumenInicio(q)).toMatchObject({ neto: 0, libre: 38000 - 646 - 4560 - 700 });
  });

  test("una sola línea por tarjeta de crédito; la de débito no agrupa", () => {
    const debito = { card_id: "debito", tarjeta: "BBVA débito" };
    const { filas } = resumenInicio(
      quincena({
        pendientes: [
          enBbva({ monto: 300 }),
          pendiente({ monto: 100, parte_otro: 24, card_id: "bbva", tarjeta: "BBVA", tarjeta_credito: true }),
          pendiente({ concepto: "Gimnasio", monto: 900, ...debito }),
          pendiente({ concepto: "Seguro", monto: 350, ...debito }),
        ],
      }),
    );
    expect(filas.map((f) => [f.titulo, f.monto, f.parteOtro, f.tarjeta, f.pendientes.length])).toEqual([
      ["Gimnasio", 900, 0, false, 1],
      ["BBVA", 400, 24, true, 2],
      ["Seguro", 350, 0, false, 1],
    ]);
  });

  test("lo vencido va primero, y luego por monto", () => {
    const { filas } = resumenInicio(
      quincena({
        pendientes: [
          pendiente({ concepto: "Grande", monto: 9000 }),
          pendiente({ concepto: "Viejo", monto: 50, vencido: true }),
          enBbva({ monto: 80, vencido: true }),
          enBbva({ monto: 10 }),
        ],
      }),
    );
    expect(filas.map((f) => [f.titulo, f.vencido])).toEqual([
      ["BBVA", true],
      ["Viejo", true],
      ["Grande", false],
    ]);
  });

  test("el mismo fijo vencido y de esta quincena son dos filas distintas", () => {
    const { filas } = resumenInicio(
      quincena({
        pendientes: [
          pendiente({ id: "renta", cubre: "2026-12-14", vencido: true }),
          pendiente({ id: "renta", cubre: "2026-12-30" }),
        ],
      }),
    );
    expect(new Set(filas.map((f) => f.clave)).size).toBe(2);
  });
});

describe("repartir un pago", () => {
  const a = enBbva({ id: "a", monto: 200 });
  const c = enBbva({ id: "c", monto: 300 });
  const fijo = enBbva({ id: "f", tipo: "fijo", variable: true, monto: 100 });
  const [bbva] = resumenInicio(quincena({ pendientes: [fijo, a, c] })).filas;
  const breve = (r: ReturnType<typeof repartirPago>) => [r.pagos.map((p) => [p.id, p.monto, p.es_total]), r.extra];

  test("primero las compras, luego los fijos; a la última le falta", () => {
    expect(breve(repartirPago(bbva, 400, true))).toEqual([
      [
        ["c", 300, true],
        ["a", 100, false],
      ],
      undefined,
    ]);
  });
  test("todo", () => {
    expect(breve(repartirPago(bbva, 600, true))[0]).toEqual([
      ["c", 300, true],
      ["a", 200, true],
      ["f", 100, true],
    ]);
  });
  test("lo que sobra es un abono extra", () => {
    const r = repartirPago(bbva, 650, true);
    expect(r.pagos).toHaveLength(3);
    expect(r.extra).toEqual({ card_id: "bbva", monto: 50 });
  });
  test("lo vencido de la tarjeta se cubre antes", () => {
    const viejo = enBbva({ id: "v", monto: 20, vencido: true, cubre: "2026-12-14", vence: "2026-11-30" });
    const [fila] = resumenInicio(quincena({ pendientes: [c, viejo] })).filas;
    expect(breve(repartirPago(fila, 120, true))[0]).toEqual([
      ["v", 20, true],
      ["c", 100, false],
    ]);
  });
  test("un fijo que costó otra cantidad", () => {
    const luz = filaDe(pendiente({ id: "luz", monto: 500 }));
    expect(breve(repartirPago(luz, 620, true))).toEqual([[["luz", 620, true]], undefined]);
    expect(breve(repartirPago(luz, 200, false))).toEqual([[["luz", 200, false]], undefined]);
  });
  test("también si lo cobra la tarjeta y se paga solo", () => {
    expect(breve(repartirPago(filaDe(fijo), 130, true))).toEqual([[["f", 130, true]], undefined]);
  });
  test("una sola compra pagada de más deja el resto como abono", () => {
    expect(breve(repartirPago(filaDe(a), 250, true))).toEqual([[["a", 200, true]], { card_id: "bbva", monto: 50 }]);
  });
  test("cada pago lleva lo que cubre", () => {
    expect(repartirPago(filaDe(a), 200, true).pagos[0]).toMatchObject({ tipo: "cuota", cubre: "2026-12-30" });
  });
});
