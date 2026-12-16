import { describe, expect, test } from "vitest";
import { suma } from "./dinero";
import { cuenta, enBbva, pagado, pendiente, quincena } from "./ejemplos";
import { arcos, repartir } from "./grupos";
import { resumenInicio } from "./inicio";

const q = quincena({
  ingreso: 20000,
  pendientes: [
    pendiente({ concepto: "Renta", monto: 6000, mi_parte: 4560, parte_otro: 1440, grupo: "fijos", categoria: "vivienda" }),
    enBbva({ concepto: "Sala", monto: 1000, grupo: "deudas", categoria: "hogar" }),
  ],
  pagado: [
    pagado({ concepto: "Súper", mi_parte: 646, grupo: "gastos", categoria: "alimentacion" }),
    pagado({ concepto: "CETES", mi_parte: 2000, grupo: "ahorro", categoria: "inversiones" }),
  ],
  cuentas: [
    cuenta({ concepto: "Gas", monto: 324, acreedor: "otro", grupo: "fijos", categoria: "servicios" }),
    cuenta({ concepto: "Renta", monto: 1440, acreedor: "yo", grupo: "fijos" }),
    cuenta({ concepto: "Cena", monto: 90, acreedor: "otro", estado: "proxima", grupo: "gastos" }),
  ],
});

describe("a dónde se va el ingreso", () => {
  test("cuatro grupos, siempre en el mismo orden, con solo mi parte", () => {
    expect(repartir(q).map((g) => [g.grupo, g.monto, g.pct])).toEqual([
      ["fijos", 4884, 24],
      ["gastos", 646, 3],
      ["deudas", 1000, 5],
      ["ahorro", 2000, 10],
    ]);
  });

  test("los grupos más lo que queda libre dan el ingreso", () => {
    for (const x of [q, quincena(), quincena({ ingreso: 3000 })]) {
      expect(suma([...repartir(x).map((g) => g.monto), resumenInicio(x).libre])).toBe(x.ingreso);
    }
  });

  test("dice qué hay en cada uno y cómo va, lo más grande primero", () => {
    expect(repartir(q)[0].cosas.map((c) => [c.concepto, c.monto, c.estado])).toEqual([
      ["Renta", 4560, "por_pagar"],
      ["Gas", 324, "se_debe"],
    ]);
    expect(repartir(q)[1].cosas[0]).toMatchObject({ concepto: "Súper", estado: "pagado", categoria: "alimentacion" });
  });

  test("sin ingreso no inventa porcentajes", () => expect(repartir(quincena({ ingreso: 0 }))[0].pct).toBeNull());
  test("una devolución que debo no es un gasto mío", () => {
    const con = { ...q, cuentas: [...q.cuentas, cuenta({ tipo: "devolucion", monto: 48, acreedor: "otro" })] };
    expect(repartir(con)).toEqual(repartir(q));
  });

  test("algo que no llega a 1% no dice 0%", () =>
    expect(repartir(quincena({ ingreso: 100000, pendientes: [], cuentas: [], pagado: [pagado({ mi_parte: 20 })] }))[1].pct).toBe(1));
});

describe("los arcos del anillo", () => {
  test("van uno tras otro y dan la vuelta completa", () => {
    const [a, b, c] = arcos([50, 25, 25], 100);
    expect([a, b, c]).toEqual([{ desde: 0, hasta: 0.5 }, { desde: 0.5, hasta: 0.75 }, { desde: 0.75, hasta: 1 }]);
  });
  test("lo que no tiene nada no se dibuja", () => expect(arcos([0, 10], 100)[0]).toBeNull());
  test("lo muy chico se alcanza a ver, sin pasarse de la vuelta", () => {
    const [a, b] = arcos([0.1, 99.9], 100);
    expect(a!.hasta - a!.desde).toBeCloseTo(0.02);
    expect(b!.hasta).toBeCloseTo(1);
  });
  test("sin total no hay nada que dibujar", () => expect(arcos([0, 0], 0)).toEqual([null, null]));
});
