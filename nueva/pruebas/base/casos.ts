// Registros válidos que se usan en varias pruebas.
import type { Registro } from "@/lib/datos/tipos";
import { ids } from "./arnes";

export const BBVA = { tipo: "credito", card_id: ids.bbva } as const;
export const DEBITO = { tipo: "debito", card_id: ids.debito } as const;
export const EFECTIVO = { tipo: "efectivo", card_id: null } as const;

export const registro = (cambios: Partial<Registro> = {}): Registro => ({
  monto: 850,
  concepto: "Súper",
  categoria: "alimentacion",
  medio: EFECTIVO,
  de: "dos",
  como: "una_vez",
  ...cambios,
});

export const CASOS: [string, Registro][] = [
  ["crédito, dos", registro({ medio: BBVA })],
  ["crédito, mío", registro({ medio: BBVA, de: "mio" })],
  ["crédito, otro", registro({ medio: BBVA, de: "otro" })],
  ["efectivo, dos", registro()],
  ["efectivo, otro", registro({ de: "otro" })],
  ["débito, mío", registro({ medio: DEBITO, de: "mio" })],
  ["débito, dos", registro({ medio: DEBITO })],
  ["a 3 meses, dos", registro({ medio: BBVA, como: "a_meses", meses: 3, monto: 1000 })],
  ["a 12 meses, mío", registro({ medio: BBVA, como: "a_meses", meses: 12, de: "mio" })],
  ["diversión", registro({ de: "diversion", concepto: "Cine" })],
  [
    "se repite cada mes con crédito, dos",
    registro({ medio: BBVA, como: "se_repite", intervalo: "mensual", paga: "yo", fecha_cargo: "2026-12-20" }),
  ],
  ["se repite cada mes, mío", registro({ de: "mio", como: "se_repite", intervalo: "mensual", dia_pago: 30 })],
  ["se repite cada quincena, cada quien", registro({ como: "se_repite", intervalo: "quincenal", paga: "cada_quien" })],
  [
    "se repite cada año, paga la otra persona",
    registro({ como: "se_repite", intervalo: "anual", paga: "otro", proxima_fecha: "2027-03-10" }),
  ],
  ["más adelante", registro({ de: "mio", como: "mas_adelante", fecha_pago: "2027-02-05" })],
];
