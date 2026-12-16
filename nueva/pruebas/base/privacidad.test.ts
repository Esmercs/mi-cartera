import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { crearBase, ids, type Base } from "./arnes";

const TARJETA_ALE = "c0000000-0000-4000-8000-0000000000a1";
const SIN_DUENO = "c0000000-0000-4000-8000-0000000000a2";

describe("privacidad", () => {
  let b: Base;
  beforeEach(async () => {
    b = await crearBase({ hasta: 34 });
    await b.admin(
      `insert into cards (id, owner_id, ownership, name) values
         ('${TARJETA_ALE}', '${ids.ale}', 'ale', 'Rappi de Ale'),
         ('${SIN_DUENO}', null, 'lalo', 'Vieja sin dueño')`,
    );
    await b.admin(
      `with p as (insert into periods (owner_id, period_date, income)
         values ('${ids.ale}', '2026-12-30', 12000) returning id)
       insert into period_payments (period_id, concept, amount) select id, 'Regalo', 100 from p`,
    );
    return () => b.cerrar();
  });

  test("Lalo ya no lee lo personal de Ale, aunque sea administrador", async () => {
    expect(await b.como("lalo", "select id from recurring_expenses where id = $1", [ids.secreto])).toEqual([]);
    expect(await b.como("lalo", "select id from cards where id = $1", [TARJETA_ALE])).toEqual([]);
    expect(await b.como("lalo", "select id from periods where owner_id = $1", [ids.ale])).toEqual([]);
    expect(await b.como("lalo", "select id from period_payments")).toEqual([]);
    // Y Ale sí lee lo suyo.
    expect(await b.como("ale", "select concept from period_payments")).toEqual([{ concept: "Regalo" }]);
    expect(await b.como("ale", "select id from cards where id = $1", [TARJETA_ALE])).toHaveLength(1);
  });

  // La app anterior deja poner algo a nombre de la otra persona, y guarda como dueño a quien lo capturó.
  describe("algo de Lalo que capturó Ale", () => {
    const CRUZADO = "f0000000-0000-4000-8000-0000000000c1";
    const CREDITO = "d0000000-0000-4000-8000-0000000000c1";
    let completa: Base;
    beforeEach(async () => {
      completa = await crearBase();
      await completa.admin(
        `insert into recurring_expenses (id, owner_id, ownership, concept, total_amount, interval_type, payment_day, next_payment_date, paid_by, created_at)
         values ('${CRUZADO}', '${ids.ale}', 'lalo', 'Gimnasio', 400, 'mensual', 15, '2026-12-15', 'each', '2026-02-01')`,
      );
      await completa.admin(
        `insert into credits (id, owner_id, ownership, paid_by, name, principal, annual_rate, term_months, monthly_payment, payment_day, started_at)
         values ('${CREDITO}', '${ids.ale}', 'lalo', 'each', 'Moto', 5000, 0, 10, 500, 15, '2026-06-01')`,
      );
      return () => completa.cerrar();
    });
    const losFijos = async (quien: "lalo" | "ale") =>
      (await completa.rpc<{ concepto: string }[]>(quien, "fijos")).map((f) => f.concepto);
    const losCreditos = async (quien: "lalo" | "ale") =>
      (await completa.rpc<{ creditos: { nombre: string }[] }>(quien, "tarjetas")).creditos.map((c) => c.nombre);

    test("la tarjeta de Ale con una deuda entre los dos: Lalo ve cuál es, pero la app nueva no se la ofrece", async () => {
      await completa.admin(`insert into cards (id, owner_id, ownership, name) values ('${TARJETA_ALE}', '${ids.ale}', 'ale', 'Rappi de Ale')`);
      const leer = () => completa.como("lalo", "select name from cards where id = $1", [TARJETA_ALE]);
      expect(await leer()).toEqual([]);
      await completa.admin(
        `insert into inter_person_debts (creditor_id, debtor_id, concept, amount, card_id) values ('${ids.ale}', '${ids.lalo}', 'Cena', 50, '${TARJETA_ALE}')`,
      );
      await completa.admin(`update recurring_expenses set card_id = '${TARJETA_ALE}' where concept = 'Renta'`);
      expect(await leer()).toEqual([{ name: "Rappi de Ale" }]);
      expect(await completa.como("lalo", "update cards set name = 'x' where id = $1 returning id", [TARJETA_ALE])).toEqual([]);
      for (const fn of ["opciones_registro", "tarjetas", "fijos", "preparar_quincena"]) {
        expect(JSON.stringify((await completa.rpc("lalo", fn)) ?? null), fn).not.toContain("Rappi de Ale");
      }
      const medio = { tipo: "credito", card_id: TARJETA_ALE };
      await expect(
        completa.rpc("lalo", "registrar", { p_op: randomUUID(), p_datos: { concepto: "Algo", monto: 10, categoria: "otros", de: "mio", como: "una_vez", medio } }),
      ).rejects.toThrow(/^NQ_TARJETA/);
      await expect(completa.rpc("lalo", "quitar", { p_op: randomUUID(), p_datos: { que: "tarjeta", id: TARJETA_ALE } })).rejects.toThrow(/^NQ_/);
    });

    test("lo ve Lalo y no Ale, igual que en Inicio", async () => {
      expect(await losFijos("lalo")).toContain("Gimnasio");
      expect(await losFijos("ale")).not.toContain("Gimnasio");
      expect(await losCreditos("lalo")).toContain("Moto");
      expect(await losCreditos("ale")).not.toContain("Moto");
    });

    test("Lalo puede cambiarlo, quitarlo y deshacerlo", async () => {
      const antes = await completa.foto();
      const op = randomUUID();
      await completa.rpc("lalo", "guardar_fijo", {
        p_op: op,
        p_datos: { id: CRUZADO, concepto: "Gimnasio", monto: 450, categoria: "otros", medio: { tipo: "efectivo", card_id: null }, de: "mio", paga: "cada_quien", intervalo: "mensual", dia_pago: 15, proxima_fecha: null, fecha_cargo: null },
      });
      expect(await completa.admin("select total_amount from recurring_expenses where id = $1", [CRUZADO])).toEqual([{ total_amount: 450 }]);
      await completa.rpc("lalo", "deshacer", { p_op: op });
      const quitar = randomUUID();
      await completa.rpc("lalo", "quitar", { p_op: quitar, p_datos: { que: "fijo", id: CRUZADO } });
      expect(await losFijos("lalo")).not.toContain("Gimnasio");
      await completa.rpc("lalo", "deshacer", { p_op: quitar });
      expect(await completa.foto()).toEqual(antes);
    });
  });

  test("cambiarse el nombre no deja ver lo de la otra persona", async () => {
    await b.como("lalo", "update profiles set display_name = 'Ale' where id = $1", [ids.lalo]);
    expect(await b.admin("select display_name from profiles where id = $1", [ids.lalo])).toEqual([{ display_name: "Ale" }]);
    expect(await b.como("lalo", "select id from recurring_expenses where id = $1", [ids.secreto])).toEqual([]);
    expect(await b.como("lalo", "select id from cards where id = $1", [TARJETA_ALE])).toEqual([]);
    expect((await b.rpc<{ yo: string }>("lalo", "quincena", { p_fin: "2026-12-30" })).yo).toBe("lalo");
    expect(await b.rpc("lalo", "pareja")).toMatchObject({ id: ids.ale });
    // Y si a Ale le cambian el suyo, sigue entrando.
    await b.admin("update profiles set display_name = 'Alejandra' where id = $1", [ids.ale]);
    expect((await b.rpc<{ yo: string }>("ale", "quincena", { p_fin: "2026-12-30" })).yo).toBe("ale");
    expect(await b.rpc("lalo", "pareja")).toEqual({ id: ids.ale, nombre: "Alejandra" });
  });

  test("una deuda la apunta quien la cobra, o quien la debe si es suya y sin pagar", async () => {
    const poner = (quien: "lalo" | "ale", deudor: string, acreedor: string, resto: object = {}) => {
      const fila = { debtor_id: deudor, creditor_id: acreedor, concept: "Algo", amount: 10, created_by: ids[quien], is_paid: false, ...resto };
      return b.como(
        quien,
        `insert into inter_person_debts (debtor_id, creditor_id, concept, amount, created_by, is_paid)
         select debtor_id, creditor_id, concept, amount, created_by, is_paid from jsonb_populate_record(null::inter_person_debts, $1) returning id`,
        [JSON.stringify(fila)],
      );
    };
    const negado = /row-level security/;
    expect(await poner("ale", ids.ale, ids.lalo)).toHaveLength(1);
    await expect(poner("ale", ids.lalo, ids.lalo)).rejects.toThrow(negado);
    await expect(poner("ale", ids.ale, ids.lalo, { created_by: ids.lalo })).rejects.toThrow(negado);
    await expect(poner("ale", ids.ale, ids.lalo, { is_paid: true })).rejects.toThrow(negado);
    // Quitarla, solo la que una misma persona apuntó y mientras no se pague.
    await b.admin("insert into inter_person_debts (debtor_id, creditor_id, concept, amount) values ($1, $2, 'Ajena', 10)", [ids.ale, ids.lalo]);
    expect(await b.como("ale", "delete from inter_person_debts returning concept")).toEqual([{ concept: "Algo" }]);
  });

  test("Lalo tampoco lee los créditos personales de Ale ni los cambia", async () => {
    await b.admin(
      `with c as (insert into credits (owner_id, ownership, name, principal, term_months, monthly_payment)
         values ('${ids.ale}', 'ale', 'Préstamo', 1000, 10, 100) returning id)
       insert into credit_movements (credit_id, kind, amount, effective_date) select id, 'disbursement', 1000, '2026-12-01' from c`,
    );
    expect(await b.como("lalo", "select id from credits")).toEqual([]);
    expect(await b.como("lalo", "select id from credit_movements")).toEqual([]);
    expect(await b.como("lalo", "update credits set name = 'x' returning id")).toEqual([]);
    expect(await b.como("ale", "select id from credit_movements")).toHaveLength(1);
  });

  test("Lalo conserva sus filas sin owner_id", async () => {
    expect(await b.como("lalo", "select name from cards where id = $1", [SIN_DUENO])).toHaveLength(1);
    expect(
      await b.como("lalo", "update cards set name = 'Renombrada' where id = $1 returning id", [SIN_DUENO]),
    ).toHaveLength(1);
    expect(await b.como("ale", "select name from cards where id = $1", [SIN_DUENO])).toEqual([]);
  });

  test("Ale crea y borra un fijo compartido", async () => {
    const [{ id }] = await b.como<{ id: string }>(
      "ale",
      `insert into recurring_expenses (owner_id, ownership, concept, total_amount, interval_type, paid_by)
       values (null, 'shared', 'Agua', 300, 'mensual', 'ale') returning id`,
    );
    expect(await b.como("ale", "delete from recurring_expenses where id = $1 returning id", [id])).toHaveLength(1);
  });

  test("nadie crea un fijo, una tarjeta o un crédito como si lo hubiera capturado la otra persona", async () => {
    // Con Ale como dueña sí se puede, porque la app actual lo permite: app-actual.test.ts.
    for (const dueno of [`'${ids.lalo}'`, "null"]) {
      await expect(
        b.como(
          "ale",
          `insert into recurring_expenses (owner_id, ownership, concept, total_amount, interval_type)
           values (${dueno}, 'lalo', 'Agua', 300, 'mensual')`,
        ),
      ).rejects.toThrow(/row-level security/);
      await expect(
        b.como("ale", `insert into cards (owner_id, ownership, name) values (${dueno}, 'lalo', 'x')`),
      ).rejects.toThrow(/row-level security/);
      await expect(
        b.como(
          "ale",
          `insert into credits (owner_id, ownership, name, principal, term_months, monthly_payment)
           values (${dueno}, 'lalo', 'x', 1, 1, 1)`,
        ),
      ).rejects.toThrow(/row-level security/);
    }
  });

  test("Ale cambia el presupuesto de diversión", async () => {
    await b.admin(
      "insert into fun_budget_periods (period_start, period_end, base_budget) values ('2026-12-15', '2026-12-30', 4000)",
    );
    expect(await b.como("ale", "update fun_budget_periods set base_budget = 3000 returning base_budget")).toEqual([
      { base_budget: 3000 },
    ]);
  });

  test("Proyecciones ya guarda, y es personal", async () => {
    await b.como(
      "lalo",
      `insert into projections (owner_id, concept, amount, projected_date) values ('${ids.lalo}', 'Llantas', 5000, '2027-02-05')`,
    );
    expect(await b.como("lalo", "select concept from projections")).toEqual([{ concept: "Llantas" }]);
    expect(await b.como("ale", "select concept from projections")).toEqual([]);
  });

  test("pareja() da el nombre de la otra persona y nada más", async () => {
    expect(await b.rpc("ale", "pareja")).toEqual({ id: ids.lalo, nombre: "Lalo" });
    expect(await b.rpc("lalo", "pareja")).toEqual({ id: ids.ale, nombre: "Ale" });
  });

  test("sin cuenta aprobada, pareja() no da nada", async () => {
    await b.admin(`update profiles set status = 'pending' where id = '${ids.ale}'`);
    expect(await b.rpc("ale", "pareja")).toBeNull();
  });

  test("nadie escribe a mano un movimiento de tipo confirmar, ni uno de otra persona", async () => {
    const insertar = (dueno: string, tipo: string) =>
      b.como(
        "ale",
        `insert into app_operations (id, owner_id, kind, summary, amount, payload)
         values (gen_random_uuid(), '${dueno}', '${tipo}', '', 0, '{}') returning id`,
      );
    await expect(insertar(ids.ale, "confirmar")).rejects.toThrow(/row-level security/);
    await expect(insertar(ids.lalo, "registrar")).rejects.toThrow(/row-level security/);
    expect(await insertar(ids.ale, "registrar")).toHaveLength(1);
    await expect(b.como("ale", "update app_operations set kind = 'confirmar'")).rejects.toThrow(/row-level security/);

    await b.admin("update app_operations set kind = 'confirmar'");
    expect(await b.como("ale", "update app_operations set effects = '[]' returning id")).toEqual([]);
    expect(await b.como("ale", "delete from app_operations returning id")).toEqual([]);
    expect(await b.como("lalo", "select id from app_operations")).toEqual([]);
  });

  test("la primera quincena de la app nueva se lee, pero no se cambia", async () => {
    expect(await b.como("ale", "select valor from app_config where clave = 'primera_quincena'")).toEqual([
      { valor: "2027-01-14" },
    ]);
    expect(await b.como("ale", "update app_config set valor = '2020-01-14' returning clave")).toEqual([]);
  });

  test("anon sigue sin leer nada y sin error en las tablas que cambiaron", async () => {
    for (const t of ["cards", "recurring_expenses", "periods", "period_payments", "credits", "credit_movements"]) {
      expect(await b.como("anon", `select * from ${t}`), t).toEqual([]);
    }
    for (const t of ["app_operations", "app_config", "projections"]) {
      await expect(b.como("anon", `select * from ${t}`), t).rejects.toThrow(/permission denied/);
    }
  });
});

describe("reglas de la 034", () => {
  let b: Base;
  beforeAll(async () => {
    b = await crearBase();
  });
  afterAll(() => b.cerrar());

  test("anon no ejecuta ninguna función de la 034", async () => {
    const vieja = await crearBase({ hasta: 33 });
    const anteriores = (
      await vieja.admin<{ f: string }>(
        "select oid::regprocedure::text as f from pg_proc where pronamespace = 'public'::regnamespace",
      )
    ).map((r) => r.f);
    await vieja.cerrar();

    const nuevas = await b.admin<{ f: string; anon: boolean; publico: boolean }>(
      `select p.oid::regprocedure::text as f,
              has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
              exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                       where a.grantee = 0) as publico
         from pg_proc p
        where p.pronamespace in ('public'::regnamespace, 'nq'::regnamespace)
          and not p.oid::regprocedure::text = any($1)`,
      [anteriores],
    );
    expect(nuevas.length).toBeGreaterThan(6);
    expect(nuevas.filter((f) => f.anon || f.publico)).toEqual([]);
  });

  test("las funciones con permisos propios fijan dónde buscan las tablas", async () => {
    expect(
      await b.admin(
        `select proname from pg_proc where pronamespace = 'nq'::regnamespace and prosecdef
           and not coalesce(array_to_string(proconfig, ','), '') like '%search_path=%'`,
      ),
    ).toEqual([]);
  });

  test("las cinco vistas siguen respetando a quien las consulta", async () => {
    expect(
      await b.admin(
        `select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'v'
           and not coalesce(array_to_string(reloptions, ','), '') like '%security_invoker=true%'`,
      ),
    ).toEqual([]);
  });

  test.each([
    ["2026-12-30", "2026-12-15", 15],
    ["2027-01-14", "2026-12-31", 30],
    ["2027-02-27", "2027-02-15", 15],
    ["2027-03-14", "2027-02-28", 30],
  ])("la quincena que termina el %s empieza el %s y se paga el %i", async (fin, inicio, dia) => {
    expect(await b.admin("select nq.inicio($1::date) as i, nq.dia_pago($1::date) as d", [fin])).toEqual([
      { i: inicio, d: dia },
    ]);
  });

  test.each([
    ["2026-12-31", "mensual", "2027-01-31"],
    ["2027-01-31", "mensual", "2027-02-28"],
    ["2026-12-20", "bimestral", "2027-02-20"],
    ["2026-12-20", "trimestral", "2027-03-20"],
    ["2026-12-20", "anual", "2027-12-20"],
    ["2026-12-20", "quincenal", "2027-01-04"],
    ["2026-12-20", "c/15 dias", "2027-01-04"],
    ["2026-12-20", "c/21 dias", "2027-01-10"],
  ])("después de %s, %s: %s", async (fecha, intervalo, siguiente) => {
    expect(await b.admin("select nq.siguiente_fecha($1::date, $2) as f", [fecha, intervalo])).toEqual([
      { f: siguiente },
    ]);
  });

  test("también corre sobre una base armada solo con el repositorio", async () => {
    const otra = await crearBase({ segunRepo: true });
    expect(await otra.rpc("ale", "pareja")).toEqual({ id: ids.lalo, nombre: "Lalo" });
    expect(await otra.como("ale", "select * from projections")).toEqual([]);
    await otra.cerrar();
  });
});
