import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, test } from "vitest";
import type { Movimiento, Opciones, Registro, Resultado } from "@/lib/datos/tipos";
import { crearBase, ids, type Base, type Persona, reglas } from "./arnes";
import { acciones, DIC, ENE } from "./ayudas";
import { registro } from "./casos";

let b: Base;
const { ver, registrar, pagarEsto, confirmar, deshacer } = acciones(() => b);
beforeEach(async () => {
  b = await crearBase();
  return () => b.cerrar();
});

describe("corregir", () => {
  const corregir = (viejo: string, datos: Registro, op: string = randomUUID(), quien: Persona = "lalo") =>
    b.rpc<Resultado>(quien, "corregir", { p_viejo: viejo, p_op: op, p_datos: datos });
  const montos = () => b.admin("select total_amount from card_expenses");

  test("de 850 a 580 deja solo el de 580", async () => {
    const { op } = await registrar(registro());
    const antes = await b.foto();
    await corregir(op, registro({ monto: 580 }));
    expect(await montos()).toEqual([{ total_amount: 580 }]);
    expect(await b.admin("select amount from inter_person_debts")).toEqual([{ amount: 139.2 }]);
    expect(await b.admin("select amount from period_payments")).toEqual([{ amount: 440.8 }]);
    expect(Object.keys(await b.foto())).toEqual(Object.keys(antes));
  });

  test("si el nuevo no es válido, queda el anterior", async () => {
    const { op } = await registrar(registro());
    const antes = await b.foto();
    await expect(corregir(op, registro({ monto: -1 }))).rejects.toThrow(/^NQ_MONTO$/);
    expect(await b.foto()).toEqual(antes);
    expect((await b.rpc<Movimiento[]>("lalo", "movimientos", { p_limite: 10 })).map((m) => m.deshecho)).toEqual([false]);
  });

  test("repetir la corrección no la duplica", async () => {
    const { op } = await registrar(registro());
    const nuevo = randomUUID();
    const datos = registro({ monto: 580 });
    const r = await Promise.all([corregir(op, datos, nuevo), corregir(op, datos, nuevo)]);
    expect(await corregir(op, datos, nuevo)).toEqual(r[0]);
    expect(await montos()).toEqual([{ total_amount: 580 }]);
  });

  test("no se corrige lo de otra persona, un pago, ni algo ya borrado", async () => {
    const { op } = await registrar(registro());
    await expect(corregir(op, registro(), randomUUID(), "ale")).rejects.toThrow(/^NQ_NO_EXISTE$/);
    const pago = await pagarEsto("Renta");
    await expect(corregir(pago.op, registro())).rejects.toThrow(/^NQ_NO_EXISTE$/);
    await deshacer(op);
    await expect(corregir(op, registro())).rejects.toThrow(/^NQ_NO_EXISTE$/);
  });
});

test("movimientos: solo los míos, el último primero, con lo necesario para corregir", async () => {
  await registrar(registro({ concepto: "Pan" }), "ale");
  const uno = await registrar(registro({ fecha: "2026-12-10" }));
  const dos = await pagarEsto("Renta");
  const tres = await confirmar({ periodo: DIC, neto: 1440, lineas: [{ tipo: "fijo", id: ids.renta }] });
  await deshacer(uno.op);
  const lista = await b.rpc<Movimiento[]>("lalo", "movimientos", { p_limite: 10 });
  expect(lista.map((m) => [m.op, m.tipo, m.resumen, m.monto, m.deshecho])).toEqual([
    [tres.op, "confirmar", "Ale te pagó Renta", 1440, false],
    [dos.op, "pagar", "Pagaste Renta", 6000, false],
    [uno.op, "registrar", "Súper", 850, true],
  ]);
  expect(lista[0].registro).toBeNull();
  expect(lista[2].registro).toEqual(registro({ fecha: "2026-12-10" }));
  expect(await b.rpc("lalo", "movimientos", { p_limite: 1 })).toHaveLength(1);
});

test("un registro sin fecha se corrige con el día en que se hizo", async () => {
  await registrar(registro());
  const [m] = await b.rpc<Movimiento[]>("lalo", "movimientos", { p_limite: 1 });
  expect(m.registro).toEqual({ ...registro(), fecha: m.fecha });
});

describe("opciones del botón +", () => {
  const opciones = (quien: Persona) => b.rpc<Opciones>(quien, "opciones_registro");

  test("cada quien ve sus tarjetas, a la otra persona y su porcentaje", async () => {
    expect(await opciones("lalo")).toEqual({
      hoy: "2026-12-16",
      tarjetas: [
        { id: ids.bbva, nombre: "BBVA", tipo: "credito" },
        { id: ids.debito, nombre: "BBVA débito", tipo: "debito" },
      ],
      pareja: { id: ids.ale, nombre: "Ale" },
      pct_pareja: 24,
      conceptos: expect.any(Array),
      diversion: { presupuesto: 4000, gastado: 0 },
    });
    expect(await opciones("ale")).toMatchObject({
      tarjetas: [],
      pareja: { id: ids.lalo, nombre: "Lalo" },
      pct_pareja: 76,
    });
  });

  test("los conceptos son míos, sin repetir y con la última categoría", async () => {
    await registrar(registro({ concepto: "Oxxo", categoria: "alimentacion" }));
    await registrar(registro({ concepto: "oxxo", categoria: "otros" }));
    await registrar(registro({ concepto: "Cine", de: "diversion" }));
    await registrar(registro({ concepto: "Regalo", de: "mio" }), "ale");
    const { conceptos } = await opciones("lalo");
    expect(conceptos.slice(0, 2)).toEqual([
      { concepto: "Cine", categoria: "diversion" },
      { concepto: "oxxo", categoria: "otros" },
    ]);
    expect(conceptos.map((c) => c.concepto)).not.toContain("Regalo");
    expect(conceptos.map((c) => c.concepto)).not.toContain("Secreto");
  });
});

test("cambiar mi ingreso cambia el reparto y la quincena actual", async () => {
  await b.rpc("lalo", "guardar_ingreso", { p_mensual: 36000 }); // 60 % / 40 %
  await b.rpc("lalo", "guardar_ingreso", { p_mensual: 36000 });
  const q = await ver("lalo");
  expect(q.ingreso).toBe(18000);
  expect(q.pendientes.find((p) => p.concepto === "Renta")).toMatchObject({ mi_parte: 3600, parte_otro: 2400 });
  expect((await ver("lalo", ENE)).ingreso).toBe(18000);
  expect((await ver("ale")).ingreso).toBe(12000);
  await expect(b.rpc("lalo", "guardar_ingreso", { p_mensual: 0 })).rejects.toThrow(/^NQ_MONTO$/);
});

test("cualquiera cambia el presupuesto de diversión de esta quincena", async () => {
  await b.rpc("ale", "cambiar_presupuesto", { p_monto: 2500 });
  expect((await ver("lalo")).diversion.presupuesto).toBe(2500);
  await expect(b.rpc("ale", "cambiar_presupuesto", { p_monto: -1 })).rejects.toThrow(/^NQ_MONTO$/);
});

describe("regresar", () => {
  const regresar = readFileSync(new URL("../../../supabase/regresar-034.sql", import.meta.url), "utf8");
  const encender = readFileSync(new URL("../../../supabase/encender-034.sql", import.meta.url), "utf8");
  const permisos = (base: Base) =>
    base.admin(
      `select p.oid::regprocedure::text as f, array(select a::text from unnest(p.proacl) a order by 1) as quien from pg_proc p
        where p.pronamespace in ('public'::regnamespace, 'nq'::regnamespace) order by 1`,
    );
  const rapidas = readFileSync(new URL("../../../supabase/migrations/036_reglas_rapidas.sql", import.meta.url), "utf8");
  const NUEVAS = ["projections", "app_operations", "app_config"];
  const politicas = async (base: Base) => (await reglas(base)).filter((r) => !NUEVAS.includes(r.tablename!));
  const alPieDeLaLetra = (base: Base) =>
    base.admin("select tablename, policyname, cmd, roles::text, qual, with_check from pg_policies where schemaname = 'public' order by 1, 2");

  test("deja las reglas de acceso como estaban y conserva los datos", async () => {
    await registrar(registro());
    const antes = await b.foto();
    await b.admin(regresar);
    await b.admin(regresar); // dos veces, por si se corre de más
    const vieja = await crearBase({ hasta: 33 });
    expect(await politicas(b)).toEqual(await politicas(vieja));
    await vieja.cerrar();
    expect(await b.foto()).toEqual(antes);
    await expect(ver("lalo")).rejects.toThrow(/permission denied/);
    // Lalo vuelve a ver todo, como administrador.
    expect(await b.como("lalo", "select id from recurring_expenses where id = $1", [ids.secreto])).toHaveLength(1);
    expect(await b.como("ale", "select concept from recurring_expenses_split")).not.toEqual([]);
  });

  test("y se puede volver a encender, igual que estaba", async () => {
    const antes = { politicas: await alPieDeLaLetra(b), permisos: await permisos(b) };
    await b.admin(regresar);
    expect(await permisos(b)).not.toEqual(antes.permisos);
    for (let i = 0; i < 2; i++) {
      await b.admin(encender);
      await b.admin(rapidas);
    }
    expect({ politicas: await alPieDeLaLetra(b), permisos: await permisos(b) }).toEqual(antes);
    await registrar(registro());
    expect((await ver("ale")).es_actual).toBe(true);
    expect(await b.como("lalo", "select id from recurring_expenses where id = $1", [ids.secreto])).toEqual([]);
  });
});
