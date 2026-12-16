import { describe, expect, test } from "vitest";
import type { Fijo, Registro } from "./datos/tipos";
import { fijo, opciones } from "./ejemplos";
import {
  borradorDe,
  borradorDeFijo,
  borradorNuevo,
  categoriaSugerida,
  deQuienes,
  diaInicial,
  frase,
  normalizar,
  validar,
  validarExtra,
  type Borrador,
} from "./registro";

const HOY = "2026-12-16";
const BBVA = { tipo: "credito", card_id: "bbva" } as const;
const DEBITO = { tipo: "debito", card_id: "debito" } as const;
const EFECTIVO = { tipo: "efectivo", card_id: null } as const;
const registro = (r: Partial<Registro> = {}): Registro => ({
  monto: 850,
  concepto: "Súper",
  categoria: "alimentacion",
  medio: BBVA,
  de: "dos",
  como: "una_vez",
  ...r,
});

describe("la frase dice qué va a pasar", () => {
  const repite = { como: "se_repite", intervalo: "mensual", dia_pago: 15, paga: "yo", medio: EFECTIVO } as const;
  test.each<[string, Partial<Registro>, string]>([
    ["crédito, dos", {}, "Se suma a BBVA. Ale te debe $204, su 24%."],
    ["crédito, mío", { de: "mio" }, "Se suma a BBVA. Solo lo ves tú."],
    ["crédito, otro", { de: "otro" }, "Se suma a BBVA. Ale te debe todo: $850."],
    ["efectivo, dos", { medio: EFECTIVO }, "Sale de tu efectivo. Ale te debe $204, su 24%."],
    ["efectivo, otro", { medio: EFECTIVO, de: "otro" }, "Sale de tu efectivo. Ale te debe todo: $850."],
    ["débito, mío", { medio: DEBITO, de: "mio" }, "Sale de BBVA débito. Solo lo ves tú."],
    ["a meses, dos", { como: "a_meses", meses: 12 }, "Se suma a BBVA en 12 pagos de $70.83. Ale te debe $17 en cada uno."],
    ["a meses, mío", { como: "a_meses", meses: 12, de: "mio" }, "Se suma a BBVA en 12 pagos de $70.83. Solo lo ves tú."],
    ["diversión", { de: "diversion" }, "Se descuenta de Diversión. Quedarían $900 de $4,000."],
    ["diversión de más", { de: "diversion", monto: 2000 }, "Se descuenta de Diversión. Se pasarían por $250."],
    ["se repite", repite, "Se repite cada mes, el 15. Lo pagas tú y Ale te debe $204 cada vez."],
    ["a fin de mes, paga Ale", { ...repite, dia_pago: 30, paga: "otro" }, "Se repite cada fin de mes. Lo paga Ale y tú le debes $646 cada vez."],
    ["cada quincena, cada quien", { ...repite, intervalo: "quincenal", paga: "cada_quien" }, "Se repite cada quincena. Tú pagas $646 y Ale $204."],
    ["cada año, mío", { ...repite, intervalo: "anual", de: "mio", proxima_fecha: "2027-03-10" }, "Se repite cada año, desde el 10 de marzo. Solo lo ves tú."],
    ["cada dos meses", { ...repite, intervalo: "bimestral", proxima_fecha: "2026-12-20" }, "Se repite cada dos meses, desde el 20 de diciembre. Lo pagas tú y Ale te debe $204 cada vez."],
    ["lo cobra la tarjeta", { ...repite, medio: BBVA, fecha_cargo: "2026-12-20" }, "BBVA lo cobra cada mes, desde el 20 de diciembre. Lo pagas tú y Ale te debe $204 cada vez."],
    ["más adelante", { como: "mas_adelante", de: "mio", fecha_pago: "2027-02-05" }, "Aparecerá en la quincena del 31 de enero."],
    ["más adelante, dos", { como: "mas_adelante", fecha_pago: "2027-01-05" }, "Aparecerá en la quincena del 31 de diciembre. Ale te deberá $204, su 24%."],
  ])("%s", (_, r, texto) => expect(frase(registro(r), opciones())).toBe(texto));

  test("para Ale, los nombres y las partes se invierten", () => {
    const o = opciones({ pareja: { id: "lalo", nombre: "Lalo" }, pct_pareja: 76 });
    expect(frase(registro({ medio: EFECTIVO }), o)).toBe("Sale de tu efectivo. Lalo te debe $646, su 76%.");
    expect(frase(registro({ ...repite, paga: "cada_quien" }), o)).toBe(
      "Se repite cada mes, el 15. Tú pagas $204 y Lalo $646.",
    );
  });
});

describe("validar", () => {
  const borrador = (b: Partial<Borrador> = {}): Borrador => ({
    ...borradorNuevo({ medio: BBVA, de: "dos" }, HOY),
    monto: "850",
    concepto: "Súper",
    ...b,
  });
  const bien = (b: Partial<Borrador>) => {
    const r = validar(borrador(b), HOY);
    if (!("registro" in r)) throw new Error(`${r.campo}: ${r.mensaje}`);
    return r.registro;
  };
  const mal = (b: Partial<Borrador>) => {
    const r = validar(borrador(b), HOY);
    return "campo" in r ? [r.campo, r.mensaje] : r;
  };

  test("solo manda lo que corresponde a lo elegido", () => {
    expect(bien({ monto: "1,250.50", concepto: " Súper " })).toEqual({
      monto: 1250.5,
      concepto: "Súper",
      categoria: "otros",
      medio: BBVA,
      de: "dos",
      como: "una_vez",
      fecha_pago: "2026-12-31",
      fecha: HOY,
    });
    expect(bien({ medio: EFECTIVO })).not.toHaveProperty("fecha_pago");
    expect(bien({ de: "diversion", medio: BBVA })).toMatchObject({ medio: EFECTIVO, categoria: "diversion" });
    expect(bien({ como: "a_meses", meses: "12" })).toMatchObject({ meses: 12, fecha_pago: "2027-01-16" });
    expect(bien({ como: "se_repite", intervalo: "mensual", paga: "yo", fechaCargo: "2026-12-20" })).toEqual({
      monto: 850,
      concepto: "Súper",
      categoria: "otros",
      medio: BBVA,
      de: "dos",
      como: "se_repite",
      intervalo: "mensual",
      paga: "yo",
      fecha_cargo: "2026-12-20",
      fecha: HOY,
    });
    expect(bien({ como: "se_repite", medio: EFECTIVO, intervalo: "mensual", diaPago: 30, paga: "cada_quien" })).toMatchObject({
      dia_pago: 30,
      paga: "cada_quien",
    });
    expect(bien({ como: "se_repite", medio: EFECTIVO, de: "mio", intervalo: "anual", proximaFecha: "2027-03-10" })).not.toHaveProperty("paga");
  });

  test("dice qué falta y dónde", () => {
    expect(mal({ monto: "" })).toEqual(["monto", "Escribe cuánto fue."]);
    expect(mal({ monto: "12,5" })).toEqual(["monto", "Escribe el monto así: 1,250.50"]);
    expect(mal({ concepto: " " })).toEqual(["concepto", "Escribe en qué fue."]);
    expect(mal({ como: "a_meses", meses: "1" })).toEqual(["meses", "Escribe de 2 a 60 meses."]);
    expect(mal({ como: "a_meses", meses: "" })).toEqual(["meses", "Escribe de 2 a 60 meses."]);
    expect(mal({ como: "mas_adelante", de: "mio", fechaPago: "" })).toEqual(["fechaPago", "Elige la fecha."]);
    expect(mal({ como: "mas_adelante", de: "mio", fechaPago: "2026-12-15" })).toEqual(["fechaPago", "Esa fecha ya pasó. Elige otra."]);
    expect(mal({ como: "se_repite", fechaCargo: "" })).toEqual(["fechaCargo", "Elige qué día la cobra la tarjeta."]);
    expect(mal({ como: "se_repite", medio: EFECTIVO, intervalo: "anual", proximaFecha: "" })).toEqual(["proximaFecha", "Elige la fecha."]);
  });

  test("ida y vuelta: corregir abre con lo mismo que se guardó", () => {
    for (const r of [
      registro({ fecha: HOY, fecha_pago: "2026-12-31" }),
      registro({ fecha: "2026-12-10", como: "a_meses", meses: 6, fecha_pago: "2027-01-10" }),
      registro({ fecha: HOY, como: "se_repite", medio: EFECTIVO, intervalo: "mensual", dia_pago: 30, paga: "otro" }),
      registro({ fecha: HOY, como: "se_repite", intervalo: "anual", paga: "yo", fecha_cargo: "2027-01-03" }),
      registro({ fecha: HOY, de: "mio", como: "mas_adelante", fecha_pago: "2027-02-05" }),
      registro({ fecha: HOY, de: "diversion", medio: EFECTIVO, categoria: "diversion" }),
    ]) {
      expect(validar(borradorDe(r, HOY), HOY)).toEqual({ registro: r });
    }
  });
});

describe("una elección imposible regresa a su valor inicial", () => {
  const b = (x: Partial<Borrador>) => normalizar({ ...borradorNuevo({ medio: BBVA, de: "dos" }, HOY), ...x }, opciones());
  test.each<[string, Partial<Borrador>, Partial<Borrador>]>([
    ["a meses necesita crédito", { como: "a_meses", medio: EFECTIVO }, { como: "una_vez" }],
    ["de Ale no se repite", { como: "se_repite", de: "otro" }, { como: "una_vez" }],
    ["más adelante no puede ser solo de Ale", { como: "mas_adelante", de: "otro" }, { como: "una_vez" }],
    ["diversión es una vez", { como: "a_meses", de: "diversion" }, { como: "una_vez" }],
    ["con mi tarjeta de crédito lo pago yo", { como: "se_repite", paga: "cada_quien" }, { paga: "yo" }],
    ["una tarjeta que ya no está", { medio: { tipo: "credito", card_id: "otra" } }, { medio: EFECTIVO }],
  ])("%s", (_, antes, despues) => expect(b(antes)).toMatchObject(despues));

  test("lo posible no se toca", () => {
    const x = b({ como: "se_repite", medio: EFECTIVO, paga: "cada_quien" });
    expect(x).toMatchObject({ como: "se_repite", paga: "cada_quien" });
  });
});

describe("un gasto extra de la quincena que se está viendo", () => {
  const ENE = "2027-01-14";
  const extra = (b: Partial<Borrador>, fin: string) =>
    validarExtra({ ...borradorNuevo({ medio: EFECTIVO, de: "dos" }, HOY), monto: "500", concepto: "Regalo", ...b }, fin, HOY);

  test.each([
    ["la de hoy", "2026-12-30", HOY],
    ["una que ya pasó", "2026-12-14", "2026-12-14"],
    ["una que no empieza", ENE, "2026-12-31"],
  ])("empieza en un día de %s", (_, fin, dia) => expect(diaInicial(fin, HOY)).toBe(dia));

  test("de quién puede ser depende del día", () => {
    expect(deQuienes("2026-12-16", "2026-12-30", HOY)).toEqual(["dos", "mio", "otro", "diversion"]);
    // Lo que todavía no pasa no se le puede cargar completo a Ale ni descontar de Diversión.
    expect(deQuienes("2026-12-24", "2026-12-30", HOY)).toEqual(["dos", "mio"]);
    // El presupuesto de Diversión es el de la quincena de hoy.
    expect(deQuienes("2026-12-10", "2026-12-14", HOY)).toEqual(["dos", "mio", "otro"]);
  });
  test("de un día que ya pasó es un gasto normal de ese día", () => {
    expect(extra({ fecha: "2026-12-10" }, "2026-12-14")).toMatchObject({ registro: { como: "una_vez", fecha: "2026-12-10" } });
  });
  test("con crédito se paga la quincena siguiente a la de la compra", () => {
    expect(extra({ fecha: "2026-12-10", medio: BBVA }, "2026-12-14")).toMatchObject({
      registro: { fecha: "2026-12-10", fecha_pago: "2026-12-15" },
    });
  });
  test("de un día que no llega queda apuntado para entonces", () => {
    expect(extra({ fecha: "2027-01-05" }, ENE)).toEqual({
      registro: expect.objectContaining({ como: "mas_adelante", de: "dos", fecha: HOY, fecha_pago: "2027-01-05" }),
    });
    expect(extra({ fecha: "2026-12-24" }, "2026-12-30")).toMatchObject({ registro: { como: "mas_adelante", fecha_pago: "2026-12-24" } });
  });
  test.each(["", "2026-12-16", "2027-01-15"])("«%s» no es de esa quincena", (fecha) =>
    expect(extra({ fecha }, ENE)).toEqual({ campo: "fecha", mensaje: "Elige un día del 31 de diciembre al 14 de enero." }),
  );
});

describe("categoría sugerida", () => {
  const conocidos = [
    { concepto: "Súper", categoria: "hogar" },
    { concepto: "Gasolina", categoria: "otros" },
  ] as const;
  test.each([
    ["Super", "hogar"],
    ["  SÚPER ", "hogar"],
    ["gasolina", "otros"],
  ])("«%s», ya conocido", (c, cat) => expect(categoriaSugerida(c, [...conocidos])).toBe(cat));
  test.each([
    ["Super", "alimentacion"],
    ["Gasolina", "transporte"],
    ["Gas", "servicios"],
    ["Netflix", "suscripciones"],
    ["Renta", "vivienda"],
    ["Croquetas", "mascotas"],
    ["CETES", "inversiones"],
    ["Fondo de ahorro", "inversiones"],
    ["Jabón", "hogar"],
    ["Tenis", "ropa"],
    ["Dentista", "salud"],
    ["Cosa rara", "otros"],
    ["", "otros"],
  ])("«%s», por palabras", (c, cat) => expect(categoriaSugerida(c, [])).toBe(cat));
});

describe("cambiar un gasto fijo", () => {
  const de = (f: Partial<Fijo>) => borradorDeFijo(fijo({ concepto: "Luz", ...f }), HOY);
  test("trae todo lo que ya tenía", () => {
    expect(de({ monto: 500, de: "dos", paga: "otro", intervalo: "bimestral", proxima_fecha: "2026-12-20" })).toMatchObject({
      monto: "500", concepto: "Luz", como: "se_repite", de: "dos", paga: "otro", intervalo: "bimestral", proximaFecha: "2026-12-20",
    });
    expect(de({ dia_pago: 30 })).toMatchObject({ intervalo: "mensual", diaPago: 30 });
  });
  test("acepta una fecha que ya pasó solo si es la que tenía", () => {
    const f = fijo({ intervalo: "c/21 dias", proxima_fecha: "2026-12-02" });
    expect(validar(borradorDeFijo(f, HOY), HOY, f)).toMatchObject({ registro: { intervalo: "c/21 dias", proxima_fecha: "2026-12-02" } });
    expect(validar({ ...borradorDeFijo(f, HOY), proximaFecha: "2026-12-01" }, HOY, f)).toMatchObject({ campo: "proximaFecha" });
  });
  test("con una tarjeta que no tenía fecha de cobro, la fecha no es obligatoria", () => {
    const f = fijo({ medio: { tipo: "credito", card_id: "bbva" }, tarjeta: "BBVA", dia_pago: 30 });
    const r = validar(borradorDeFijo(f, HOY), HOY, f);
    expect(r).toMatchObject({ registro: { dia_pago: 30, medio: { card_id: "bbva" } } });
    expect(validar({ ...borradorDeFijo(f, HOY), medio: { tipo: "credito", card_id: "otra" } }, HOY, f)).toMatchObject({ campo: "fechaCargo" });
  });
});
