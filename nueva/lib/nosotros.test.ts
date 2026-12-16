import { expect, test } from "vitest";
import { cuenta, quincena } from "./ejemplos";
import { resumenNosotros } from "./nosotros";

test("el neto y su desglose: lo que me deben primero, de mayor a menor", () => {
  const r = resumenNosotros(quincena());
  expect(r.neto).toBe(1320);
  expect(r.pendientes.map((c) => [c.concepto, c.monto, c.acreedor])).toEqual([
    ["Renta", 1440, "yo"],
    ["Súper", 204, "yo"],
    ["Gas", 324, "otro"],
  ]);
});

test("lo próximo y lo saldado van aparte y no suman", () => {
  const r = resumenNosotros(
    quincena({
      cuentas: [cuenta({ estado: "proxima" }), cuenta({ estado: "saldada" }), cuenta({ monto: 30, acreedor: "otro" })],
    }),
  );
  expect(r.neto).toBe(-30);
  expect([r.pendientes.length, r.proximas.length, r.saldadas.length]).toEqual([1, 1, 1]);
});
