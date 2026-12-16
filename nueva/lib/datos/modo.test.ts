import { describe, expect, test } from "vitest";
import { modoDePrueba } from "./modo";

const LOCAL = "postgres://localhost:5432/nq_pantallas";

describe("modo de prueba", () => {
  test("sin la variable, la app usa la base real", () => {
    expect(modoDePrueba({ NODE_ENV: "production", VERCEL: "1" })).toBeNull();
    expect(modoDePrueba({ NODE_ENV: "development" })).toBeNull();
  });

  test.each([LOCAL, "postgres://127.0.0.1:5432/x", "postgres://localhost/x"])("con %s, en esta computadora", (url) =>
    expect(modoDePrueba({ NQ_PRUEBA_DB: url, NODE_ENV: "development" })).toBe(url),
  );

  test.each<[string, Record<string, string>]>([
    ["en Vercel", { NQ_PRUEBA_DB: LOCAL, NODE_ENV: "development", VERCEL: "1" }],
    ["en producción", { NQ_PRUEBA_DB: LOCAL, NODE_ENV: "production" }],
    ["con una base que no es local", { NQ_PRUEBA_DB: "postgres://db.example.com/x", NODE_ENV: "development" }],
    ["con un nombre que solo parece local", { NQ_PRUEBA_DB: "postgres://localhost.example.com/x", NODE_ENV: "development" }],
    ["con la dirección en el usuario", { NQ_PRUEBA_DB: "postgres://localhost:x@example.com/x", NODE_ENV: "development" }],
  ])("%s no arranca", (_, env) => expect(() => modoDePrueba(env)).toThrow("NQ_PRUEBA_DB"));
});
