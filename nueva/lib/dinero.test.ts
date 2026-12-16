import { expect, test } from "vitest";
import { centavos, leerMonto, leerSaldo, pesos, suma } from "./dinero";

test.each([
  ["850", 850],
  ["1,250.50", 1250.5],
  ["$ 850", 850],
  [" 1250.5 ", 1250.5],
  ["12,345,678.90", 12345678.9],
  ["0.50", 0.5],
  [".5", 0.5],
  ["850.", 850],
  ["12,5", null],
  ["1,25", null],
  ["1250,50", null],
  ["0", null],
  ["-5", null],
  ["1.234", null],
  ["", null],
  ["abc", null],
  ["1e5", null],
  ["99999999999", null],
])("leer «%s»", (texto, monto) => expect(leerMonto(texto)).toBe(monto));

test("escribir pesos", () => {
  expect(pesos(850)).toBe("$850");
  expect(pesos(70.5)).toBe("$70.50");
  expect(pesos(-324)).toBe("−$324");
  expect(pesos(31770)).toBe("$31,770");
  expect(pesos(0)).toBe("$0");
  expect(pesos(-0.001)).toBe("$0");
});

test("sumar sin arrastrar decimales", () => {
  expect(suma([0.1, 0.2])).toBe(0.3);
  expect(centavos(1.005)).toBe(1.01);
  expect(centavos(-1.005)).toBe(-1.01);
});

test.each([["0", 0], ["$0.00", 0], ["1,250.5", 1250.5], ["", null], ["-5", null], ["x", null]])("un saldo puede ser cero: %s", (t, n) =>
  expect(leerSaldo(t)).toBe(n),
);
