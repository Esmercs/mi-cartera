import { describe, expect, test } from "vitest";
import { dia, etiquetaQuincena, finDeQuincena, hoyEnMexico, inicioDeQuincena, moverQuincena, sumarMeses } from "./fechas";

test("hoy es la fecha de la Ciudad de México", () => {
  expect(hoyEnMexico(new Date("2027-01-15T00:30:00Z"))).toBe("2027-01-14");
  expect(hoyEnMexico(new Date("2027-01-15T06:30:00Z"))).toBe("2027-01-15");
});

describe("quincenas", () => {
  test.each([
    ["2026-12-14", "2026-12-14"],
    ["2026-12-15", "2026-12-30"],
    ["2026-12-30", "2026-12-30"],
    ["2026-12-31", "2027-01-14"],
    ["2027-02-27", "2027-02-27"],
    ["2027-02-28", "2027-03-14"],
    ["2028-02-28", "2028-02-28"],
    ["2028-02-29", "2028-03-14"],
  ])("el %s cae en la que termina el %s", (fecha, fin) => expect(finDeQuincena(fecha)).toBe(fin));

  test.each([
    ["2026-12-30", "2026-12-15"],
    ["2027-01-14", "2026-12-31"],
    ["2027-03-14", "2027-02-28"],
  ])("la que termina el %s empieza el %s", (fin, inicio) => expect(inicioDeQuincena(fin)).toBe(inicio));

  test("moverse una o varias", () => {
    expect(moverQuincena("2026-12-30", 1)).toBe("2027-01-14");
    expect(moverQuincena("2026-12-30", -1)).toBe("2026-12-14");
    expect(moverQuincena("2026-12-30", 4)).toBe("2027-02-27");
    expect(moverQuincena("2027-02-27", -4)).toBe("2026-12-30");
    expect(moverQuincena("2026-12-30", 0)).toBe("2026-12-30");
  });

  test("cómo se leen", () => {
    expect(etiquetaQuincena("2026-12-30")).toBe("15 – 30 de diciembre");
    expect(etiquetaQuincena("2027-01-14")).toBe("31 de diciembre – 14 de enero");
  });
});

test("días y meses", () => {
  expect(dia("2027-02-05")).toBe("5 de febrero");
  expect(sumarMeses("2026-12-31", 1)).toBe("2027-01-31");
  expect(sumarMeses("2027-01-31", 1)).toBe("2027-02-28");
});
