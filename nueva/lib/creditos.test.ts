import { expect, test } from "vitest";
import { proyectar } from "./creditos";

test("sin intereses es una división", () => {
  expect(proyectar({ saldo: 6000, tasa: 0, cuota: 1000 })).toEqual({ meses: 6, intereses: 0 });
  expect(proyectar({ saldo: 6001, tasa: 0, cuota: 1000 })).toEqual({ meses: 7, intereses: 0 });
  expect(proyectar({ saldo: 0, tasa: 24, cuota: 1000 })).toEqual({ meses: 0, intereses: 0 });
});
test("con intereses y su IVA, como los cobra la base", () => {
  // Mes 1: 1,000 × 2.32% = 23.20; quedan 523.20. Mes 2: 12.14; quedan 35.34. Mes 3: 0.82.
  expect(proyectar({ saldo: 1000, tasa: 24, cuota: 500 })).toEqual({ meses: 3, intereses: 36.16 });
});
test("si la cuota no cubre los intereses, nunca baja", () => {
  expect(proyectar({ saldo: 100000, tasa: 24, cuota: 2320 })).toBeNull();
  expect(proyectar({ saldo: 100000, tasa: 24, cuota: 0 })).toBeNull();
});
