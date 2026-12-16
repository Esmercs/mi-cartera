// Las personas inventadas de la base de prueba (pruebas/base/escenario.sql).
export const IDS_DE_PRUEBA = {
  lalo: "a0000000-0000-4000-8000-000000000001",
  ale: "a0000000-0000-4000-8000-000000000002",
} as const;
export type PersonaDePrueba = keyof typeof IDS_DE_PRUEBA;
export const COOKIE_DE_PRUEBA = "nq_persona";
export const esPersona = (x: unknown): x is PersonaDePrueba => x === "lalo" || x === "ale";
