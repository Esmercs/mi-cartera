import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { Quincena } from "@/lib/datos/tipos";
import { crearBase, ids, reglas, type Base } from "./arnes";

// En el servidor real cada pregunta de "¿quién eres?" cuesta. Si se hace por cada renglón, con año y
// medio de datos una pantalla tarda segundos. Se cuentan las preguntas, no el tiempo: no depende de la computadora.
const PREGUNTAS = ["is_approved", "is_admin", "yo", "lo_veo", "get_split_percentages"];
const MAXIMO = 400;

let b: Base;
let c: pg.Client;
beforeAll(async () => {
  b = await crearBase();
  await b.admin(readFileSync(new URL("./volumen.sql", import.meta.url), "utf8"));
  await b.admin("analyze");
  c = new pg.Client({ connectionString: b.url });
  await c.connect();
  await c.query("set track_functions = 'all'");
});
afterAll(async () => {
  await c.end();
  await b.cerrar();
});

async function preguntas(quien: "lalo" | "ale", sql: string, args: unknown[] = []) {
  await c.query("select pg_stat_force_next_flush()");
  await c.query("select pg_stat_reset()");
  await c.query("begin");
  await c.query("select set_config('request.jwt.claim.sub', $1, true)", [b.ids[quien]]);
  await c.query("set local role authenticated");
  await c.query(sql, args);
  await c.query("rollback");
  await c.query("select pg_stat_force_next_flush()");
  const { rows } = await c.query("select coalesce(sum(calls), 0)::int as n from pg_stat_user_functions where funcname = any ($1)", [PREGUNTAS]);
  return rows[0].n as number;
}

test("las reglas de acceso dicen exactamente lo mismo que antes de acelerarlas", async () => {
  const antes = await crearBase({ hasta: 35 });
  const lentas = await reglas(antes);
  await antes.cerrar();
  expect(lentas.length).toBeGreaterThan(60);
  expect(await reglas(b)).toEqual(lentas);
});

// La base real tenía estadísticas de unas tablas y de otras no, y con esa mezcla elegía releer todo miles de
// veces: 169,000 bloques y más de dos segundos por pantalla.
test.each(["quincena(null)", "tarjetas()"])("%s no relee las tablas miles de veces, aunque falten estadísticas", async (fn) => {
  const otra = await crearBase();
  const t = new pg.Client({ connectionString: otra.url });
  await t.connect();
  try {
    await t.query(readFileSync(new URL("./volumen.sql", import.meta.url), "utf8"));
    await t.query("delete from pg_statistic where starelid in (select oid from pg_class where relnamespace = 'public'::regnamespace)");
    await t.query("analyze card_expense_installments, card_expenses, period_payments, inter_person_debts, cards, recurring_expenses");
    await t.query("set random_page_cost = 1.1; set work_mem = '2184kB'; set effective_cache_size = 49152; set jit = off");
    await t.query("begin");
    await t.query("select set_config('request.jwt.claim.sub', $1, true)", [ids.lalo]);
    await t.query("set local role authenticated");
    await t.query(`select ${fn}`);
    const { rows } = await t.query(`explain (analyze, buffers, format json) select ${fn}`);
    expect(rows[0]["QUERY PLAN"][0].Plan["Shared Hit Blocks"]).toBeLessThan(15_000);
  } finally {
    await t.end();
    await otra.cerrar();
  }
});

describe.each(["lalo", "ale"] as const)("con muchos datos, la base no pregunta quién eres en cada renglón (%s)", (quien) => {
  test.each([
    ["quincena(null)", MAXIMO],
    ["opciones_registro()", MAXIMO],
    ["tarjetas()", MAXIMO],
    ["fijos()", MAXIMO],
    ["movimientos(50)", MAXIMO],
    ["preparar_quincena()", MAXIMO],
    // Suma las 24 quincenas del año, cada una con su consulta.
    ["analisis('2026-01-01', '2026-12-31')", 800],
  ])("%s", async (fn, maximo) => {
    expect(await preguntas(quien, `select ${fn}`)).toBeLessThan(maximo);
  });

  test("marcar algo vencido como ya pagado", async () => {
    const q = await b.rpc<Quincena>(quien, "quincena", { p_fin: null });
    const p = q.pendientes.find((x) => x.vencido)!;
    const datos = { tipo: p.tipo, id: p.id, cubre: p.cubre };
    expect(await preguntas(quien, "select cerrar_vencido($1, $2)", [randomUUID(), datos])).toBeLessThan(MAXIMO);
  });

  test.each(["cards", "recurring_expenses", "credits", "card_expenses", "card_expense_installments", "period_payments",
    "inter_person_debts", "internal_debt_settlements", "fun_expenses", "installment_plans"])("leer %s, como lo hace la app actual", async (tabla) => {
    expect(await preguntas(quien, `select * from ${tabla}`)).toBeLessThan(20);
  });
});
