import { expect, test } from "vitest";
import { ritmo } from "./proyectos";

const p = (abonado: number, fecha: string | null) => ({ costo: 20000, abonado, fecha });
test.each([
  [p(0, "2027-06-01"), { falta: 20000, alMes: 3333.34 }], // seis pagos: de diciembre a mayo
  [p(5000, "2026-12-31"), { falta: 15000, alMes: 15000 }],
  [p(5000, "2026-12-01"), { falta: 15000, alMes: null }], // ya pasó
  [p(5000, null), { falta: 15000, alMes: null }],
  [p(20000, "2027-06-01"), { falta: 0, alMes: null }],
  [p(21000, null), { falta: 0, alMes: null }],
])("%#", (proyecto, r) => expect(ritmo(proyecto, "2026-12-16")).toEqual(r));
