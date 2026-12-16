import { readFileSync } from "node:fs";
import { afterEach, expect, test } from "vitest";
import { crearBase, type Base } from "./arnes";

let b: Base;
afterEach(async () => b?.cerrar());

test("aplica las 33 migraciones y respeta los permisos", async () => {
  b = await crearBase({ hasta: 33, segunRepo: true });
  expect(await b.como("ale", "select id from profiles where id <> auth.uid()")).toEqual([]);
  expect(
    await b.como("lalo", "select lalo_pct::int, ale_pct::int from get_split_percentages()"),
  ).toEqual([{ lalo_pct: 76, ale_pct: 24 }]);
  await expect(b.como("anon", "select * from recurring_expenses_split")).rejects.toThrow(
    /permission denied/,
  );
});

test("documenta los problemas actuales de acceso", async () => {
  b = await crearBase({ hasta: 33 });
  await expect(
    b.como(
      "ale",
      `insert into recurring_expenses (ownership, concept, total_amount, interval_type)
       values ('shared', 'Agua', 300, 'mensual')`,
    ),
  ).rejects.toThrow(/row-level security/);
  await expect(b.como("ale", "select * from projections")).rejects.toThrow(/does not exist/);
  expect(
    await b.como("lalo", "select id from recurring_expenses where id = $1", [b.ids.secreto]),
  ).toHaveLength(1);
});

test("cada base es independiente y trae el escenario", async () => {
  b = await crearBase({ hasta: 33 });
  const otra = await crearBase({ hasta: 33 });
  try {
    const antes = await b.foto();
    await otra.admin("delete from recurring_expenses");
    expect(await b.foto()).toEqual(antes);
    expect(await b.admin("select concept from recurring_expenses order by concept")).toEqual(
      ["Gas", "Internet", "Luz", "Renta", "Secreto"].map((concept) => ({ concept })),
    );
  } finally {
    await otra.cerrar();
  }
});

test("el inventario del esquema corre y solo lee", async () => {
  b = await crearBase({ hasta: 33 });
  const sql = readFileSync(new URL("../../../supabase/inventario.sql", import.meta.url), "utf8");
  const antes = await b.foto();
  const filas = await b.admin<{ clase: string; nombre: string; detalle: string }>(
    `set transaction read only; ${sql}`,
  ).catch((e) => e);
  expect(filas).not.toBeInstanceOf(Error);
  expect(await b.foto()).toEqual(antes);

  const r = await b.admin<{ clase: string; nombre: string; detalle: string }>(sql);
  const conteos = r.filter((f) => f.clase === "conteo").map((f) => Number(f.detalle));
  expect(conteos).toEqual([0, 0, 0, 0]);
  expect(r.find((f) => f.nombre === "recurring_expenses_split" && f.clase === "tabla")?.detalle).toContain(
    "security_invoker=true",
  );
  expect(r.find((f) => f.clase === "permiso de anon" && f.nombre === "split_percentages")?.detalle).not.toContain(
    "SELECT",
  );
  // Nada personal en el resultado.
  expect(JSON.stringify(r)).not.toMatch(/Secreto|@prueba|Lalo Prueba/);
});
