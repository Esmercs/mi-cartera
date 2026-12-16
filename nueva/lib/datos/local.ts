import "server-only";
import pg from "pg";
import { IDS_DE_PRUEBA, type PersonaDePrueba } from "./personas";

/** Llama una función de la base de prueba con los permisos de esa persona, como lo haría Supabase. */
export async function llamarLocal<T>(
  url: string,
  quien: PersonaDePrueba | undefined,
  fn: string,
  args: Record<string, unknown>,
): Promise<T> {
  // Una conexión por llamada: así cada una toma la fecha que fijó la prueba.
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("select set_config('request.jwt.claim.sub', $1, true)", [quien ? IDS_DE_PRUEBA[quien] : ""]);
    await c.query(`set local role ${quien ? "authenticated" : "anon"}`);
    const nombres = Object.keys(args);
    const { rows } = await c.query(
      `select public.${fn}(${nombres.map((n, i) => `${n} => $${i + 1}`).join(", ")}) as r`,
      nombres.map((n) => (typeof args[n] === "object" && args[n] ? JSON.stringify(args[n]) : args[n])),
    );
    await c.query("commit");
    return rows[0].r as T;
  } finally {
    await c.end();
  }
}
