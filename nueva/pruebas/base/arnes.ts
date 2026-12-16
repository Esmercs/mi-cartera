// Bases de datos desechables para las pruebas, siempre en esta computadora.
import { createHash, randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";

export type Persona = "lalo" | "ale" | "anon";

export const ids = {
  lalo: "a0000000-0000-4000-8000-000000000001",
  ale: "a0000000-0000-4000-8000-000000000002",
  bbva: "c0000000-0000-4000-8000-000000000001",
  debito: "c0000000-0000-4000-8000-000000000002",
  renta: "f0000000-0000-4000-8000-000000000001",
  gas: "f0000000-0000-4000-8000-000000000002",
  internet: "f0000000-0000-4000-8000-000000000003",
  luz: "f0000000-0000-4000-8000-000000000004",
  secreto: "f0000000-0000-4000-8000-000000000005",
} as const;

export interface Base {
  url: string;
  ids: typeof ids;
  /** Corre SQL con los permisos de esa persona. */
  como<T = Record<string, unknown>>(quien: Persona, sql: string, args?: unknown[]): Promise<T[]>;
  /** Llama una función de la base igual que lo haría la app. */
  rpc<T = unknown>(quien: Persona, fn: string, args?: Record<string, unknown>): Promise<T>;
  /** Corre SQL sin reglas de acceso. */
  admin<T = Record<string, unknown>>(sql: string, args?: unknown[]): Promise<T[]>;
  /** Fija qué día es hoy. */
  hoy(fecha: string): Promise<void>;
  /** Fija el instante exacto, para probar la zona horaria. */
  ahora(instante: string): Promise<void>;
  /** Todas las tablas, menos el registro de movimientos y las quincenas (se crean solas). */
  foto(): Promise<Record<string, unknown[]>>;
  cerrar(): Promise<void>;
}

/** Las reglas de acceso de una base, sin el "pregúntalo una sola vez" de la 036: lo que de verdad dicen. */
export async function reglas(b: Pick<Base, "admin">): Promise<Record<string, string | null>[]> {
  const sin = (columna: string) =>
    `regexp_replace(replace(${columna}, 'nq.lo_veo(owner_id, ownership)',
       '(is_approved() AND ((owner_id = auth.uid()) OR (ownership = ANY (ARRAY[''shared''::text, nq.yo()]))))'),
       '[(] SELECT ([a-z_.]+[(][)]) AS [a-z_]+[)]', '\\1', 'g') as ${columna}`;
  return b.admin(
    `select tablename, policyname, permissive, cmd, roles::text, ${sin("qual")}, ${sin("with_check")}
       from pg_policies where schemaname in ('public', 'storage') order by 1, 2`,
  );
}

const SERVIDOR = "postgres://localhost:5432";
const HOY = "2026-12-16";
const CANDADO = 734_034;
const ULTIMA_DE_LA_VIEJA = 33;
const MIGRACIONES = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const leer = (nombre: string) => readFileSync(new URL(nombre, import.meta.url), "utf8");

// Las cifras llegan como número y las fechas como texto, igual que por la API de Supabase.
const TIPOS: Record<number, (v: string) => unknown> = {
  20: Number, // bigint
  1700: Number, // numeric
  1082: String, // date
  1114: String, // timestamp
  1184: String, // timestamptz
};
const types: pg.CustomTypesConfig = {
  getTypeParser: ((oid: number, formato?: "text" | "binary") =>
    TIPOS[oid] ?? pg.types.getTypeParser(oid, formato as "text")) as typeof pg.types.getTypeParser,
};

// En una base limpia estas dos fallan al redefinir una vista con otras columnas. La 027 y la
// 031 la vuelven a crear completa, así que el resultado final es el mismo.
const VISTA_CON_OTRAS_COLUMNAS = "42P16";
const CON_VISTA_ROTA = new Set([13, 17]);

async function aplicar(cliente: pg.Client, numero: number, sql: string) {
  if (!CON_VISTA_ROTA.has(numero)) {
    await cliente.query(sql);
    return;
  }
  for (const sentencia of sql.split(/;\s*$/m)) {
    if (!sentencia.trim()) continue;
    try {
      await cliente.query(sentencia);
    } catch (e) {
      if ((e as { code?: string }).code !== VISTA_CON_OTRAS_COLUMNAS) throw e;
    }
  }
}

async function enServidor<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: `${SERVIDOR}/postgres` });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

/** Arma una vez la base con las migraciones y el escenario; las demás se copian de ella. */
async function plantilla(servidor: pg.Client, hasta: number, segunRepo: boolean): Promise<string> {
  const migraciones = readdirSync(MIGRACIONES)
    .filter((f) => /^\d{3}_.*\.sql$/.test(f) && Number(f.slice(0, 3)) <= hasta)
    .sort()
    .map((f) => ({ archivo: f, sql: readFileSync(MIGRACIONES + f, "utf8") }));
  // La base real difiere un poco del repositorio; lo nuevo se prueba sobre una igual a ella.
  const corte = migraciones.findIndex((m) => Number(m.archivo.slice(0, 3)) > ULTIMA_DE_LA_VIEJA);
  if (!segunRepo) {
    migraciones.splice(corte < 0 ? migraciones.length : corte, 0, {
      archivo: "033_produccion.sql",
      sql: leer("produccion.sql"),
    });
  }
  const previo = leer("supabase-falso.sql");
  const escenario = leer("escenario.sql");
  const huella = createHash("sha256")
    .update(JSON.stringify([HOY, previo, migraciones, escenario]))
    .digest("hex")
    .slice(0, 12);
  const prefijo = `nq_plantilla_${hasta}${segunRepo ? "r" : ""}_`;
  const nombre = prefijo + huella;

  const { rows } = await servidor.query("select datname from pg_database where datname like $1", [
    prefijo.replaceAll("_", "\\_") + "%",
  ]);
  if (rows.some((r) => r.datname === nombre)) return nombre;
  for (const r of rows) await servidor.query(`drop database if exists "${r.datname}" with (force)`);

  const borrador = `${nombre}_b`;
  await servidor.query(`drop database if exists "${borrador}" with (force)`);
  await servidor.query(`create database "${borrador}"`);
  await servidor.query(`alter database "${borrador}" set nq.hoy = '${HOY}'`);
  const c = new pg.Client({ connectionString: `${SERVIDOR}/${borrador}` });
  await c.connect();
  try {
    await c.query(previo);
    for (const m of migraciones) {
      try {
        await aplicar(c, Number(m.archivo.slice(0, 3)), m.sql);
      } catch (e) {
        throw new Error(`${m.archivo}: ${(e as Error).message}`, { cause: e });
      }
    }
    await c.query(escenario);
  } finally {
    await c.end();
  }
  await servidor.query(`alter database "${borrador}" rename to "${nombre}"`);
  return nombre;
}

interface Opciones {
  /** Última migración que se aplica. */
  hasta?: number;
  /** Solo lo que dice el repositorio, sin los ajustes de la base real. */
  segunRepo?: boolean;
  /** Nombre fijo, para la app de las pruebas de pantalla. Reemplaza a la que hubiera. */
  nombre?: `nq_${string}`;
}

export async function crearBase({
  hasta = 999,
  segunRepo = false,
  nombre = `nq_prueba_${randomBytes(6).toString("hex")}`,
}: Opciones = {}): Promise<Base> {
  await enServidor(async (s) => {
    // Un candado, porque varios archivos de prueba corren a la vez.
    await s.query("select pg_advisory_lock($1)", [CANDADO]);
    const origen = await plantilla(s, hasta, segunRepo);
    await s.query(`drop database if exists "${nombre}" with (force)`);
    await s.query(`create database "${nombre}" template "${origen}"`);
    await s.query(`alter database "${nombre}" set nq.hoy = '${HOY}'`);
  });

  const url = `${SERVIDOR}/${nombre}`;
  const pool = new pg.Pool({ connectionString: url, max: 6, types });
  let reloj = { hoy: HOY, ahora: "" };

  async function transaccion<T>(quien: Persona | null, fn: (c: pg.PoolClient) => Promise<T>) {
    const c = await pool.connect();
    try {
      await c.query("begin");
      await c.query(
        "select set_config('nq.hoy', $1, true), set_config('nq.ahora', $2, true), set_config('request.jwt.claim.sub', $3, true)",
        [reloj.hoy, reloj.ahora, quien && quien !== "anon" ? ids[quien] : ""],
      );
      if (quien) await c.query(`set local role ${quien === "anon" ? "anon" : "authenticated"}`);
      const r = await fn(c);
      await c.query("commit");
      return r;
    } catch (e) {
      await c.query("rollback");
      throw e;
    } finally {
      c.release();
    }
  }

  async function fijarReloj(nuevo: typeof reloj) {
    reloj = nuevo;
    // También en la base, para la app que corre en las pruebas de pantalla.
    await pool.query(`alter database "${nombre}" set nq.hoy = '${nuevo.hoy}'`);
    await pool.query(`alter database "${nombre}" set nq.ahora = '${nuevo.ahora}'`);
  }

  return {
    url,
    ids,
    como: (quien, sql, args) => transaccion(quien, async (c) => (await c.query(sql, args)).rows),
    admin: (sql, args) => transaccion(null, async (c) => (await c.query(sql, args)).rows),
    rpc: (quien, fn, args = {}) =>
      transaccion(quien, async (c) => {
        const nombres = Object.keys(args);
        const { rows } = await c.query(
          `select public.${fn}(${nombres.map((n, i) => `${n} => $${i + 1}`).join(", ")}) as r`,
          nombres.map((n) =>
            args[n] !== null && typeof args[n] === "object" ? JSON.stringify(args[n]) : args[n],
          ),
        );
        return rows[0].r;
      }),
    hoy: (fecha) => fijarReloj({ hoy: fecha, ahora: "" }),
    ahora: (instante) => fijarReloj({ hoy: "", ahora: instante }),
    foto: () =>
      transaccion(null, async (c) => {
        const { rows: tablas } = await c.query(
          `select tablename from pg_tables where schemaname = 'public'
             and tablename not in ('app_operations', 'periods') order by 1`,
        );
        const foto: Record<string, unknown[]> = {};
        for (const { tablename } of tablas) {
          const { rows } = await c.query(
            `select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text), '[]') as filas from public."${tablename}" t`,
          );
          foto[tablename] = rows[0].filas;
        }
        return foto;
      }),
    cerrar: async () => {
      await pool.end();
      await enServidor((s) => s.query(`drop database if exists "${nombre}" with (force)`));
    },
  };
}
