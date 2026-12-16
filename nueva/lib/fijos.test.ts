import { expect, test } from "vitest";
import { alMes, cuandoToca } from "./fijos";
import { fijo } from "./ejemplos";

test.each([
  ["quincenal", 0, 2000],
  ["mensual", 15, 1000],
  ["c/15 dias", 15, 2000],
  ["c/21 dias", 15, 1450],
  ["bimestral", 15, 500],
  ["trimestral", 30, 333.33],
  ["anual", 15, 83.33],
] as const)("%s al mes", (intervalo, dia_pago, total) => {
  expect(alMes(fijo({ intervalo, dia_pago }), 1000)).toBe(total);
});

test.each([
  [fijo({ intervalo: "quincenal", dia_pago: 0 }), "Cada quincena"],
  [fijo({ intervalo: "mensual", dia_pago: 15 }), "Cada mes, el 15"],
  [fijo({ intervalo: "mensual", dia_pago: 30 }), "Cada fin de mes"],
  [fijo({ intervalo: "bimestral", proxima_fecha: "2026-12-20" }), "Cada dos meses, sigue el 20 de diciembre"],
  [fijo({ intervalo: "c/21 dias", proxima_fecha: "2026-12-20" }), "Cada 21 días, sigue el 20 de diciembre"],
  [
    fijo({ intervalo: "mensual", tarjeta: "BBVA", medio: { tipo: "credito", card_id: "b" }, fecha_cargo: "2026-12-28" }),
    "BBVA lo cobra cada mes, sigue el 28 de diciembre",
  ],
])("%#: cuándo toca", (f, texto) => expect(cuandoToca(f)).toBe(texto));
