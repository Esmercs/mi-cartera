import { describe, expect, test } from "vitest";
import { analizar, rangoDe } from "./analisis";
import { credito, datosAnalisis, fijo } from "./ejemplos";

describe("rangos", () => {
  test.each([
    ["1", "2026-12-01", "2026-12-31", 1],
    ["anterior", "2026-11-01", "2026-11-30", 1],
    ["3", "2026-10-01", "2026-12-31", 3],
    ["6", "2026-07-01", "2026-12-31", 6],
    ["12", "2026-01-01", "2026-12-31", 12],
  ])("%s", (r, desde, hasta, meses) => expect(rangoDe(r, "2026-12-16")).toMatchObject({ clave: r, desde, hasta, meses }));
  test("el mes pasado de enero es de otro año", () =>
    expect(rangoDe("anterior", "2027-01-31")).toMatchObject({ desde: "2026-12-01", hasta: "2026-12-31" }));
  test("uno que no existe abre tres meses", () => expect(rangoDe("hola", "2026-12-16").clave).toBe("3"));
});

const compra = (concepto: string, categoria: "alimentacion" | "ropa" | "diversion", monto: number, a_meses = false) => ({
  concepto,
  categoria,
  monto,
  a_meses,
});

test("reparte lo de cada mes en tres grupos que se comparan con lo recomendado", () => {
  const r = analizar(
    datosAnalisis({
      ingreso: 40000,
      fijos: [
        fijo({ concepto: "Renta", categoria: "vivienda", monto: 16000, mi_parte: 12000, de: "dos" }),
        fijo({ concepto: "Netflix", categoria: "suscripciones", monto: 300, mi_parte: 300 }),
      ],
      compras: [compra("Súper", "alimentacion", 9000), compra("Tenis", "ropa", 3000), compra("Refri", "alimentacion", 6000, true)],
      diversion: 3000,
      ahorro: 6000,
      creditos: [credito({ nombre: "Carro", mi_cuota: 1500 })],
    }),
    3,
  );
  const [necesario, gustos, ahorro] = r.grupos;
  expect([necesario.monto, necesario.pct, necesario.tope, necesario.estado]).toEqual([15000, 37.5, 50, "bien"]);
  expect(necesario.renglones.map((x) => [x.nombre, x.monto])).toEqual([["Vivienda", 12000], ["Alimentación", 3000]]);
  expect([gustos.monto, gustos.tope]).toEqual([2300, 30]);
  expect(ahorro.renglones.map((x) => [x.nombre, x.monto])).toEqual([
    ["Compras a meses", 2000],
    ["Créditos", 1500],
    ["Proyectos", 2000],
  ]);
  expect([ahorro.monto, ahorro.pct, ahorro.medido]).toEqual([5500, 13.8, 8.8]);
  // Los proyectos no son un compromiso: ese dinero es suyo.
  expect(r.libre).toBe(40000 - 15000 - 2300 - 3500);
});

test("el fijo de Diversión y lo gastado son el mismo dinero: cuenta el mayor", () => {
  const con = (diversion: number) =>
    analizar(datosAnalisis({ fijos: [fijo({ categoria: "diversion", mi_parte: 1000 })], diversion }), 1).grupos[1].monto;
  expect([con(400), con(1500)]).toEqual([1000, 1500]);
});

test.each([
  [20000, "bien"],
  [20001, "cerca"],
  [23000, "cerca"],
  [23001, "pasado"],
])("$%d de $40,000 en lo necesario: %s", (mi_parte, estado) =>
  expect(analizar(datosAnalisis({ ingreso: 40000, fijos: [fijo({ categoria: "vivienda", mi_parte })] }), 1).grupos[0].estado).toBe(estado),
);

test("los consejos dicen qué revisar, lo más grave primero", () => {
  const r = analizar(
    datosAnalisis({
      ingreso: 10000,
      fijos: [fijo({ concepto: "Renta", categoria: "vivienda", mi_parte: 7000 })],
      compras: [compra("Tele", "alimentacion", 2500, true)],
      ahorro: 600,
    }),
    1,
  );
  expect(r.consejos.map((c) => c.titulo)).toEqual([
    "Lo necesario se lleva 70% de lo que ganas",
    "Las compras a meses se llevan 25% de lo que ganas",
    "Casi todo lo que ganas ya está comprometido",
    "Ahorras 6% de lo que ganas",
  ]);
  expect(r.consejos[0].detalle).toBe("Lo recomendado es hasta 50%, que son $5,000 al mes. Lo que más pesa: Renta ($7,000).");
});

test("invertir es ahorrar: no es un gusto ni una deuda", () => {
  const r = analizar(
    datosAnalisis({
      ingreso: 10000,
      fijos: [fijo({ concepto: "Fondo", categoria: "inversiones", mi_parte: 600 })],
      compras: [{ concepto: "CETES", categoria: "inversiones", monto: 500, a_meses: false }],
    }),
    1,
  );
  expect(r.grupos.map((g) => g.monto)).toEqual([0, 0, 1100]);
  expect(r.grupos[2].renglones.map((x) => [x.nombre, x.monto])).toEqual([["Ahorro e inversión", 1100]]);
  expect(r.grupos[2].medido).toBe(0);
  expect(r.libre).toBe(10000);
  expect(r.consejos).toEqual([]);
});

test("en qué se va: todas las categorías, de mayor a menor", () => {
  const r = analizar(
    datosAnalisis({
      ingreso: 10000,
      fijos: [fijo({ concepto: "Renta", categoria: "vivienda", mi_parte: 3000 })],
      compras: [compra("Súper", "alimentacion", 900), compra("Refri", "alimentacion", 1200, true)],
      ahorro: 400,
    }),
    1,
  );
  expect(r.renglones.map((x) => [x.nombre, x.monto])).toEqual([
    ["Vivienda", 3000],
    ["Compras a meses", 1200],
    ["Alimentación", 900],
    ["Proyectos", 400],
  ]);
});

test("sin ingreso no divide entre cero ni da consejos", () => {
  const r = analizar(datosAnalisis({ ingreso: 0, fijos: [fijo({ categoria: "vivienda", mi_parte: 7000 })] }), 1);
  expect(r.grupos[0].pct).toBe(0);
  expect(r.consejos).toEqual([]);
});
