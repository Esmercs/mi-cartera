import { expect, test } from "vitest";
import { cuenta, quincena } from "./ejemplos";
import { fraseNeto, nombreDeCuenta, resumenNosotros } from "./nosotros";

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

test.each([
  [1320, "Ale te debe $1,320"],
  [-250.5, "Le debes $250.50 a Ale"],
  [0, "Están a mano"],
])("un neto de %s se lee «%s»", (neto, texto) => expect(fraseNeto(neto, "Ale")).toBe(texto));

test.each([
  ["fijo", "yo", "Gas"],
  ["fijo", "otro", "Gas, lo paga Ale"],
  ["credito", "otro", "Gas, lo paga Ale"],
  ["deuda", "otro", "Gas, lo pagó Ale"],
  ["devolucion", "otro", "Gas"],
] as const)("una cuenta de tipo %s que le toca a %s se lee «%s»", (tipo, acreedor, texto) =>
  expect(nombreDeCuenta(cuenta({ tipo, acreedor, concepto: "Gas" }), "Ale", "2026-12-16")).toBe(texto),
);
test("lo que todavía no llega no se ha pagado", () =>
  expect(nombreDeCuenta(cuenta({ tipo: "deuda", acreedor: "otro", concepto: "Reyes", vence: "2027-01-05" }), "Ale", "2026-12-16")).toBe(
    "Reyes, lo paga Ale",
  ));
