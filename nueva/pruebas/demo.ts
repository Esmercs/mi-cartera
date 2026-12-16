// Abre la app con datos inventados, para verla y probarla sin tocar las cuentas de verdad:
//   npm run demo        → http://localhost:3100
// Cada vez empieza de cero.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { Registro } from "../lib/datos/tipos";
import { crearBase, ids, type Persona } from "./base/arnes.ts";

const b = await crearBase({ nombre: "nq_demo" });
const registrar = (quien: Persona, r: Partial<Registro>) =>
  b.rpc(quien, "registrar", {
    p_op: randomUUID(),
    p_datos: { categoria: "otros", medio: { tipo: "efectivo", card_id: null }, como: "una_vez", ...r },
  });
const BBVA = { tipo: "credito", card_id: ids.bbva } as const;
const RAPPI = "c0000000-0000-4000-8000-000000000003";
const NU = "c0000000-0000-4000-8000-000000000004";

await b.admin(
  `insert into cards (id, owner_id, ownership, name, card_type, created_at) values
     ($1, $3, 'lalo', 'Rappi', 'credit', '2026-01-10'), ($2, $4, 'ale', 'Nu', 'credit', '2026-01-10')`,
  [RAPPI, NU, ids.lalo, ids.ale],
);
await b.admin("update recurring_expenses set concept = 'Gimnasio', total_amount = 650 where id = $1", [ids.secreto]);
for (const [dia, quien, r] of [
  ["2026-11-20", "lalo", { monto: 14400, concepto: "Refrigerador", categoria: "hogar", medio: BBVA, de: "dos", como: "a_meses", meses: 12 }],
  ["2026-12-03", "lalo", { monto: 1240, concepto: "Despensa", categoria: "alimentacion", medio: BBVA, de: "dos" }],
  ["2026-12-06", "lalo", { monto: 690, concepto: "Tenis", categoria: "ropa", medio: BBVA, de: "mio" }],
  ["2026-12-09", "lalo", { monto: 385.5, concepto: "Farmacia", categoria: "salud", medio: { tipo: "credito", card_id: RAPPI }, de: "dos" }],
  ["2026-12-11", "ale", { monto: 920, concepto: "Croquetas", categoria: "mascotas", medio: { tipo: "credito", card_id: NU }, de: "dos" }],
  ["2026-12-15", "lalo", { monto: 780, concepto: "Cena de aniversario", categoria: "diversion", de: "diversion" }],
  ["2026-12-15", "ale", { monto: 420, concepto: "Cine", categoria: "diversion", de: "diversion" }],
  ["2026-12-16", "lalo", { monto: 850, concepto: "Súper", categoria: "alimentacion", de: "dos" }],
  ["2026-12-16", "ale", { monto: 260, concepto: "Veterinario", categoria: "mascotas", de: "dos" }],
] as [string, Persona, Partial<Registro>][]) {
  await b.hoy(dia);
  await registrar(quien, r);
}
await b.hoy("2026-12-16");

const app = spawn("npx", ["next", "dev", "--hostname", "localhost", "--port", process.env.PORT ?? "3100"], {
  stdio: "inherit",
  env: { ...process.env, NQ_PRUEBA_DB: b.url },
});
const cerrar = () => app.kill();
process.on("SIGINT", cerrar).on("SIGTERM", cerrar);
app.on("exit", async () => {
  await b.cerrar();
  process.exit();
});
