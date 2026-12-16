import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

// Decisión de Lalo: la app nueva no enlaza ni menciona a la anterior en ningún lado.
const RAIZ = new URL("../", import.meta.url).pathname;
test.each(["app", "componentes", "lib"])("%s no enlaza ni menciona a la app anterior", (carpeta) => {
  const malos = readdirSync(RAIZ + carpeta, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.(tsx?|css)$/.test(f) && !f.endsWith(".test.ts"))
    .filter((f) => /app[\s_-]*(anterior|vieja)|mi-?cartera|micapital/i.test(readFileSync(`${RAIZ}${carpeta}/${f}`, "utf8")));
  expect(malos).toEqual([]);
});
