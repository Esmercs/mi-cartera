// Ensaya la publicación en una copia local de los datos de verdad, antes de tocar la base real:
//   node pruebas/ensayo.ts <respaldo.json>
// Restaura el respaldo (supabase/respaldo.sql), aplica las migraciones 034 y 035, revisa que las
// cuentas no cambien, y prueba el regreso. La copia se borra siempre al terminar.
//
// Solo dice qué coincide y qué no: nunca montos, conceptos ni nombres.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import type { Credito, Quincena, Tarjeta } from "../lib/datos/tipos";
import { finDeQuincena, hoyEnMexico, inicioDeQuincena, moverQuincena, sumarMeses } from "../lib/fechas.ts";
import { crearBase } from "./base/arnes.ts";

const SQL = new URL("../../supabase/", import.meta.url);
const leer = (archivo: string) => readFileSync(new URL(archivo, SQL), "utf8");
const centavos = (n: number) => Math.round(n * 100) / 100 || 0;
const suma = (n: number[]) => centavos(n.reduce((a, x) => a + Number(x), 0));
const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

let fallas = 0;
const revisar = (bien: boolean, que: string, detalle = "") => {
  if (!bien) fallas++;
  console.log(`${bien ? "✓" : "✗"} ${que}${bien || !detalle ? "" : ` (${detalle})`}`);
};
/** El código del error, o el nuestro. El mensaje puede llevar datos. */
const codigo = (e: unknown) => {
  const { code, message } = e as { code?: string; message: string };
  return /^NQ_[A-Z_]+/.exec(message)?.[0] ?? code ?? "error";
};

type Tablas = Record<string, Record<string, unknown>[]>;
const decodificar = (filas: { tabla: string; filas: string }[]): { tablas: Tablas; reglas: Record<string, unknown>[] } => {
  const { reglas = [], ...tablas } = Object.fromEntries(
    filas.map((f) => [f.tabla, JSON.parse(Buffer.from(f.filas, "base64").toString("utf8"))]),
  ) as Tablas;
  return { tablas, reglas };
};

/** Lo que imprime la CLI trae avisos alrededor del JSON. */
function leerRespaldo(ruta: string): { tabla: string; filas: string }[] {
  const t = readFileSync(ruta, "utf8");
  const dato = JSON.parse(t.slice(t.search(/[[{]/), Math.max(t.lastIndexOf("}"), t.lastIndexOf("]")) + 1));
  return Array.isArray(dato) ? dato : dato.rows;
}

const ruta = process.argv[2];
if (!ruta) throw new Error("Falta el archivo del respaldo.");
const original = leerRespaldo(ruta);
const { tablas, reglas } = decodificar(original);

const b = await crearBase({ hasta: 33 });
await b.ahora(new Date().toISOString());
const numeros: pg.CustomTypesConfig = {
  getTypeParser: ((oid: number, f?: "text") =>
    oid === 1700 || oid === 20 ? Number : oid === 1082 ? String : pg.types.getTypeParser(oid, f)) as typeof pg.types.getTypeParser,
};
const pool = new pg.Pool({ connectionString: b.url, max: 2, types: numeros });

async function como<T>(id: string | null, fn: (c: pg.PoolClient) => Promise<T>, guardar = true): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("set local timezone = 'UTC'");
    await c.query("select set_config('request.jwt.claim.sub', $1, true)", [id ?? ""]);
    if (id) await c.query("set local role authenticated");
    const r = await fn(c);
    await c.query(guardar ? "commit" : "rollback");
    return r;
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
}
const admin = <T = Record<string, unknown>>(sql: string, args: unknown[] = []) =>
  como(null, async (c) => (await c.query(sql, args)).rows as T[]);
const rpc = <T>(id: string, fn: string, args: Record<string, unknown> = {}) =>
  como(id, async (c) => {
    const n = Object.keys(args);
    const { rows } = await c.query(
      `select public.${fn}(${n.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`,
      n.map((k) => (args[k] && typeof args[k] === "object" ? JSON.stringify(args[k]) : args[k])),
    );
    return rows[0].r as T;
  });

// Las cuentas como las saca la app actual. Las mismas de convivencia.test.ts, sin nada de la nueva.
const NETO = `
  with yo as (select lower(display_name) as y, id from profiles where id = auth.uid()),
  fijos as (
    select r.paid_by, r.lalo_amount, r.ale_amount from recurring_expenses_split r
     where r.is_active and r.ownership = 'shared' and r.paid_by in ('lalo', 'ale')
       and ((r.interval_type in ('quincenal', 'mensual') and (r.payment_day in ($3, 0) or r.payment_day is null))
         or (r.interval_type not in ('quincenal', 'mensual') and r.next_payment_date between $1 and $2))
       and not exists (select 1 from internal_debt_settlements s where s.recurring_expense_id = r.id
             and s.period_date = $2 and s.payer = case r.paid_by when 'lalo' then 'ale' else 'lalo' end)),
  creditos as (
    select c.paid_by, c.lalo_payment, c.ale_payment from credits_split c
     where c.is_active and c.ownership = 'shared' and c.paid_by in ('lalo', 'ale') and c.payment_day = $3
       and not exists (select 1 from credit_settlements s where s.credit_id = c.id
             and s.period_date = $2 and s.payer = case c.paid_by when 'lalo' then 'ale' else 'lalo' end)),
  lineas as (
    select case when paid_by = y then 1 else -1 end * case paid_by when 'lalo' then ale_amount else lalo_amount end as m from fijos, yo
    union all select case when paid_by = y then 1 else -1 end * case paid_by when 'lalo' then ale_payment else lalo_payment end from creditos, yo
    union all select case when d.creditor_id = yo.id then 1 else -1 end * d.amount from inter_person_debts d, yo
     where not d.is_paid and (d.due_date is null or d.due_date <= $2) and yo.id in (d.creditor_id, d.debtor_id))
  select coalesce(sum(m), 0) as n from lineas`;
const SALDOS = `
  select k.id,
    (select coalesce(sum(i.amount), 0) from card_expense_installments i join card_expenses e on e.id = i.expense_id
      where not i.is_paid and e.card_id = k.id)
    + (select coalesce(sum(d.amount * coalesce(d.total_installments - coalesce(d.paid_installments, 0), 1)), 0) from inter_person_debts d
        where d.card_id = k.id and d.creditor_id = p.id and not d.is_paid and not exists (select 1 from card_expenses e where e.inter_person_debt_id = d.id)) as n
    from cards k join profiles p on p.id = auth.uid()
   where k.owner_id = p.id or k.ownership in ('shared', lower(p.display_name)) order by k.id`;
const CREDITOS = `
  select c.id, c.balance as n from credits_split c join profiles p on p.id = auth.uid()
   where c.is_active and (c.owner_id = p.id or c.ownership in ('shared', lower(p.display_name))) order by c.id`;

const actual = finDeQuincena(hoyEnMexico());
const QUINCENAS = [-2, -1, 0, 1, 2, 6].map((n) => moverQuincena(actual, n));
type Cuentas = { neto: number[]; saldos: { id: string; n: number }[]; creditos: { id: string; n: number }[] };

const cuentasViejas = (id: string): Promise<Cuentas> =>
  como(id, async (c) => {
    const neto: number[] = [];
    for (const fin of QUINCENAS) {
      const { rows } = await c.query(NETO, [inicioDeQuincena(fin), fin, fin.endsWith("-14") ? 30 : 15]);
      neto.push(centavos(rows[0].n));
    }
    const redondas = (filas: { id: string; n: number }[]) => filas.map((f) => ({ id: f.id, n: centavos(f.n) }));
    return { neto, saldos: redondas((await c.query(SALDOS)).rows), creditos: redondas((await c.query(CREDITOS)).rows) };
  });
const REGLAS = "select tablename, policyname, cmd, roles::text, qual, with_check from pg_policies where schemaname in ('public', 'storage') order by 1, 2";
const leerCopia = async () => decodificar(await admin<{ tabla: string; filas: string }>(leer("respaldo.sql")));
const retrato = async () => (await leerCopia()).tablas;

try {
  // 0. La base real tiene las mismas reglas de acceso que la copia: las que la 034 va a cambiar, y las de los comprobantes.
  const enLaCopia = new Set((await leerCopia()).reglas.map((r) => JSON.stringify(r)));
  const reales = new Set(reglas.map((r) => JSON.stringify(r)));
  const distintas = [...reales].filter((r) => !enLaCopia.has(r)).concat([...enLaCopia].filter((r) => !reales.has(r)));
  revisar(
    distintas.length === 0,
    "Las reglas de acceso son las que esperamos",
    [...new Set(distintas.map((r) => (({ tabla, regla }) => `${tabla}.${regla}`)(JSON.parse(r) as { tabla: string; regla: string })))].join(", "),
  );

  // 1. Restaurar.
  const locales = (await admin<{ t: string }>("select tablename as t from pg_tables where schemaname = 'public' order by 1")).map((r) => r.t);
  revisar(
    igual(Object.keys(tablas).filter((t) => t !== "auth.users").sort(), [...locales].sort()),
    "El respaldo trae las mismas tablas que esperamos",
  );
  revisar((tablas.profiles?.length ?? 0) > 0 && (tablas.recurring_expenses?.length ?? 0) > 0, "El respaldo no está vacío");
  await como(null, async (c) => {
    await c.query("set local session_replication_role = replica");
    await c.query(`truncate auth.users, ${locales.map((t) => `public."${t}"`).join(", ")} cascade`);
    for (const [t, filas] of Object.entries(tablas)) {
      await c.query(
        t === "auth.users"
          ? "insert into auth.users (id) select (x->>'id')::uuid from jsonb_array_elements($1::jsonb) x"
          : `insert into public."${t}" select * from jsonb_populate_recordset(null::public."${t}", $1::jsonb)`,
        [JSON.stringify(filas)],
      );
    }
  });
  const restaurado = await retrato();
  for (const t of Object.keys(tablas)) if (!igual(restaurado[t], tablas[t])) revisar(false, `La tabla ${t} se restauró igual`);
  revisar(igual(restaurado, tablas), "El respaldo se restaura completo e idéntico");

  const personas = await admin<{ id: string; y: string }>(
    "select id, lower(display_name) as y from profiles where status = 'approved' and lower(display_name) in ('lalo', 'ale') order by 2",
  );
  revisar(personas.length === 2, "Están las dos personas");
  const quien = (i: number) => `persona ${i + 1}`;
  const antes = await Promise.all(personas.map((p) => cuentasViejas(p.id)));
  const reglasAntes = (await admin(REGLAS)) as unknown[];

  // 2. Aplicar, como lo hará la publicación.
  for (const m of ["034_app_nueva.sql", "035_app_nueva_completa.sql"]) {
    const t = Date.now();
    await como(null, (c) => c.query(leer(`migrations/${m}`)));
    revisar(true, `Se aplicó ${m} en ${((Date.now() - t) / 1000).toFixed(1)} s`);
  }
  const anotadas = await admin<{ clave: string; valor: string }>("select clave, valor from app_config where clave in ('lalo', 'ale') order by 1");
  revisar(igual(anotadas.map((x) => [x.clave, x.valor]), personas.map((p) => [p.y, p.id])), "Quedó anotado quién es quién");
  const migrado = await retrato();
  for (const [t, filas] of Object.entries(tablas)) {
    // Puede haber columnas nuevas; las de antes no cambian.
    const deAntes = (migrado[t] ?? []).map((f) => Object.fromEntries(Object.keys(filas[0] ?? {}).map((k) => [k, f[k]])));
    const orden = (x: Record<string, unknown>[]) => x.map((f) => JSON.stringify(Object.entries(f).sort())).sort();
    if (!igual(orden(deAntes), orden(filas))) revisar(false, `Los datos de ${t} no cambiaron`);
  }
  revisar(igual(await Promise.all(personas.map((p) => cuentasViejas(p.id))), antes), "La app actual da las mismas cuentas que antes");

  // 3. La nueva contra la actual.
  for (const [i, p] of personas.entries()) {
    const lecturas: [string, Record<string, unknown>?][] = [
      ["preparar_quincena"],
      ["opciones_registro"],
      ["movimientos", { p_limite: 50 }],
      ["fijos"],
      ["proyectos"],
      ["analisis", { p_desde: sumarMeses(`${hoyEnMexico().slice(0, 7)}-01`, -11), p_hasta: hoyEnMexico() }],
    ];
    for (const [fn, args] of lecturas) {
      await rpc(p.id, fn, args).catch((e) => revisar(false, `${fn} abre, ${quien(i)}`, codigo(e)));
    }
    const vieja = await cuentasViejas(p.id);
    for (const [j, fin] of QUINCENAS.entries()) {
      try {
        const q = await rpc<Quincena>(p.id, "quincena", { p_fin: fin });
        const neto = suma(q.cuentas.filter((c) => c.estado === "pendiente").map((c) => (c.acreedor === "yo" ? c.monto : -c.monto)));
        // Antes de la primera quincena de la app nueva, lo que no se saldó se junta aparte.
        if (fin >= actual) revisar(neto === vieja.neto[j], `Lo que se deben coincide, ${quien(i)}, ${fin}`);
        const todo = [...q.pendientes.map((x) => x.grupo), ...q.pagado.map((x) => x.grupo), ...q.cuentas.map((x) => x.grupo)];
        if (!todo.every((g) => ["fijos", "gastos", "deudas", "ahorro"].includes(g))) revisar(false, `Todo tiene grupo, ${quien(i)}, ${fin}`);
      } catch (e) {
        revisar(false, `Abre la quincena, ${quien(i)}, ${fin}`, codigo(e));
      }
    }
    try {
      const t = await rpc<{ tarjetas: Tarjeta[]; creditos: Credito[] }>(p.id, "tarjetas");
      const saldo = new Map(t.tarjetas.map((x) => [x.id, centavos(x.saldo)]));
      revisar(vieja.saldos.every((x) => (saldo.get(x.id) ?? 0) === x.n), `Los saldos de las tarjetas coinciden, ${quien(i)}`);
      const credito = new Map(t.creditos.map((x) => [x.id, centavos(x.saldo)]));
      revisar(vieja.creditos.every((x) => credito.get(x.id) === x.n), `Los saldos de los créditos coinciden, ${quien(i)}`);
      for (const x of t.tarjetas) await rpc(p.id, "tarjeta", { p_id: x.id }).catch((e) => revisar(false, `Abre una tarjeta, ${quien(i)}`, codigo(e)));
      for (const x of t.creditos) await rpc(p.id, "credito", { p_id: x.id }).catch((e) => revisar(false, `Abre un crédito, ${quien(i)}`, codigo(e)));
    } catch (e) {
      revisar(false, `Abre Tarjetas, ${quien(i)}`, codigo(e));
    }
    // Registrar y deshacer deja todo como estaba.
    const base = await retrato();
    const op = randomUUID();
    const datos = { concepto: "Ensayo", monto: 10, categoria: "otros", de: "dos", como: "una_vez", medio: { tipo: "efectivo", card_id: null } };
    try {
      await rpc(p.id, "registrar", { p_op: op, p_datos: datos });
      revisar(!igual(await retrato(), base), `Registrar guarda, ${quien(i)}`);
      await rpc(p.id, "deshacer", { p_op: op });
      const despues = await retrato();
      revisar(
        Object.keys(base).filter((t) => t !== "app_operations").every((t) => igual(despues[t], base[t])),
        `Deshacer deja todo igual, ${quien(i)}`,
      );
    } catch (e) {
      revisar(false, `Registrar y deshacer, ${quien(i)}`, codigo(e));
    }
  }

  // 4. Nadie lee lo personal de la otra persona, tampoco quien administra. Salvo lo que uno mismo capturó a
  // nombre de la otra, y la tarjeta de una deuda entre los dos, que la app actual sí enseña.
  for (const [i, p] of personas.entries()) {
    const otra = personas[1 - i];
    for (const t of ["cards", "credits", "recurring_expenses", "periods", "installment_plans"]) {
      const columnas = (await admin<{ c: string }>("select column_name as c from information_schema.columns where table_schema = 'public' and table_name = $1", [t])).map((x) => x.c);
      const ajeno = !columnas.includes("ownership")
        ? "owner_id = $1"
        : `ownership = $1 and owner_id is distinct from auth.uid()${t === "cards" ? " and not exists (select 1 from inter_person_debts d where d.card_id = cards.id)" : ""}`;
      const n = await como(p.id, async (c) => Number((await c.query(`select count(*) as n from public."${t}" where ${ajeno}`, [columnas.includes("ownership") ? otra.y : otra.id])).rows[0].n));
      if (n > 0) revisar(false, `Lo personal de la otra persona está cerrado en ${t}, ${quien(i)}`);
    }
  }
  revisar(true, "Revisado lo personal de cada quien");

  // 5. Si hiciera falta regresar.
  const conservado = await retrato();
  const viejasAntesDeRegresar = await Promise.all(personas.map((p) => cuentasViejas(p.id)));
  await pool.query(leer("regresar-034.sql"));
  revisar(igual(await retrato(), conservado), "Regresar no borra nada");
  const reglasDespues = ((await admin(REGLAS)) as { tablename: string; policyname: string }[]).filter((r) =>
    (reglasAntes as typeof r[]).some((a) => a.tablename === r.tablename),
  );
  revisar(
    (reglasAntes as { tablename: string; policyname: string }[]).every((a) => reglasDespues.some((r) => igual(r, a))),
    "Regresar deja las reglas de acceso como estaban",
  );
  revisar(igual(await Promise.all(personas.map((p) => cuentasViejas(p.id))), viejasAntesDeRegresar), "Después de regresar, la app actual sigue dando las mismas cuentas");
  await pool.query(leer("encender-034.sql"));
  for (const [i, p] of personas.entries()) {
    await rpc(p.id, "quincena", { p_fin: actual }).then(
      () => revisar(true, `Se puede volver a encender, ${quien(i)}`),
      (e) => revisar(false, `Se puede volver a encender, ${quien(i)}`, codigo(e)),
    );
  }
} catch (e) {
  revisar(false, "El ensayo terminó", codigo(e));
} finally {
  await pool.end();
  await b.cerrar();
  console.log(fallas ? `\n${fallas} cosas no coinciden.` : "\nTodo coincide. La copia ya se borró.");
  process.exitCode = fallas ? 1 : 0;
}
