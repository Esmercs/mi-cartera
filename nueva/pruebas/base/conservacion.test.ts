// Acciones al azar de las dos personas. Al final se paga y se salda todo, y cada quien tiene que haber puesto
// justo lo que le tocaba. Para correr más: SEMILLAS=1-200 PASOS=40 npx vitest run pruebas/base/conservacion.test.ts
import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import type { Compra, Credito, Cuenta, Fijo, Registro, Resultado } from "@/lib/datos/tipos";
import { repartir } from "@/lib/grupos";
import { resumenInicio } from "@/lib/inicio";
import { crearBase, ids } from "./arnes";
import { acciones, DIC, ENE, ENE30 } from "./ayudas";
import { BBVA, registro } from "./casos";

const QUINCENAS = [DIC, ENE, ENE30];
const DOS = ["lalo", "ale"] as const;
type Quien = (typeof DOS)[number];
const centavos = (n: number) => Math.round(n * 100) / 100;

/** Números al azar que se pueden repetir: la misma semilla da siempre lo mismo. */
function azar(semilla: number) {
  let s = semilla;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function corrida(semilla: number, pasos: number) {
  const b = await crearBase();
  const { ver, registrar, confirmar, deshacer, pagar, credito } = acciones(() => b);
  const r = azar(semilla);
  const uno = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const historia: string[] = [];
  const hechos: { op: string; quien: Quien; que: string }[] = [];

  async function intentar(que: string, quien: Quien, fn: () => Promise<Resultado>) {
    try {
      const { op } = await fn();
      historia.push(`${quien}: ${que}`);
      hechos.push({ op, quien, que });
    } catch (e) {
      const { message } = e as Error;
      historia.push(`${quien}: ${que} → ${message}`);
      if (!/^NQ_/.test(message)) throw e;
    }
  }
  const cambiar = (fn: string, quien: Quien, datos: object) => b.rpc<Resultado>(quien, fn, { p_op: randomUUID(), p_datos: datos });

  const jugadas: Record<string, (quien: Quien, n: number) => Promise<void>> = {
    async registrar(quien, n) {
      const monto = centavos(50 + r() * 2000);
      const como = uno(["una_vez", "mas_adelante", "se_repite", "se_repite", ...(quien === "lalo" ? ["a_meses", "credito"] : [])]);
      const datos: Partial<Registro> =
        como === "mas_adelante"
          ? { como, fecha_pago: uno(["2026-12-20", "2027-01-05"]), de: uno(["dos", "dos", "mio"]) }
          : como === "se_repite"
            ? uno<Partial<Registro>>([
                { como, intervalo: "mensual", dia_pago: 15, paga: uno(["yo", "otro", "cada_quien"]) },
                { como, intervalo: "quincenal", paga: "yo" },
                { como, intervalo: "bimestral", proxima_fecha: "2026-12-22", paga: uno(["yo", "otro"]) },
                ...(quien === "lalo" ? [{ como, intervalo: "mensual", medio: BBVA, fecha_cargo: "2026-12-16", paga: "yo" } as const] : []),
              ])
            : como === "a_meses"
              ? { como, medio: BBVA, meses: 2, fecha_pago: "2026-12-16", de: uno(["dos", "otro"]) }
              : { como: "una_vez", ...(como === "credito" && { medio: BBVA }), de: uno(["dos", "mio", "otro"]) };
      await intentar(`registrar ${n} ${JSON.stringify(datos)} ${monto}`, quien, () => registrar(registro({ concepto: `${como} ${n}`, monto, ...datos }), quien));
    },
    async pagar(quien) {
      const fin = uno(QUINCENAS);
      const p = uno((await ver(quien, fin)).pendientes);
      if (!p) return;
      const [parte, es_total] = uno([[1, true], [1, true], [0.6, false], [0.8, true], [1.2, true]] as const);
      const monto = centavos(p.monto * parte);
      await intentar(`pagar ${p.tipo} ${p.concepto} ${monto} de ${p.monto}, total ${es_total} (${fin})`, quien, () =>
        pagar({ periodo: fin, pagos: [{ tipo: p.tipo, id: p.id, cubre: p.cubre, monto, es_total }] }, quien),
      );
    },
    async saldar(quien) {
      const fin = uno(QUINCENAS);
      const c = uno((await ver(quien, fin)).cuentas.filter((x) => x.acreedor === "yo" && x.estado === "pendiente"));
      if (c) await intentar(`saldar ${c.tipo} ${c.concepto} ${c.monto} (${fin})`, quien, () => confirmarUna(c, fin, quien));
    },
    async deshacer(quien) {
      const h = uno(hechos.filter((x) => x.quien === quien));
      if (h) await intentar(`DESHACER ${h.que}`, quien, async () => (await deshacer(h.op, quien), { op: h.op, resumen: "" }));
    },
    async fijo(quien) {
      const f = uno((await b.rpc<Fijo[]>(quien, "fijos")).filter((x) => x.editable));
      if (!f) return;
      if (r() < 0.2) return intentar(`quitar fijo ${f.concepto}`, quien, () => cambiar("quitar", quien, { que: "fijo", id: f.id }));
      const datos = {
        id: f.id, concepto: f.concepto, categoria: "otros", monto: f.monto, medio: f.medio, de: f.de, paga: f.paga, intervalo: f.intervalo,
        dia_pago: f.dia_pago || undefined, proxima_fecha: f.proxima_fecha ?? undefined, fecha_cargo: f.fecha_cargo ?? undefined,
        ...uno<object>([
          { monto: centavos(f.monto * (0.4 + r())) },
          { monto: centavos(f.monto * (0.4 + r())) },
          { dia_pago: f.dia_pago === 15 ? 30 : 15 },
          { de: "mio" },
          { de: "dos", paga: uno(["yo", "otro", "cada_quien"]) },
        ]),
      };
      await intentar(`cambiar fijo ${f.concepto} ${JSON.stringify(datos)}`, quien, () => cambiar("guardar_fijo", quien, datos));
    },
    async credito(quien) {
      const c = uno((await b.rpc<{ creditos: Credito[] }>(quien, "tarjetas")).creditos);
      if (!c) return;
      if (r() < 0.4) return intentar("abonar", quien, () => cambiar("abonar_credito", quien, { id: c.id, monto: uno([700, 1500, c.saldo]) }));
      if (r() < 0.2) return intentar("quitar crédito", quien, () => cambiar("quitar", quien, { que: "credito", id: c.id }));
      const datos = {
        id: c.id, nombre: c.nombre, saldo: c.saldo, tasa: c.tasa, cuota: c.cuota, dia_pago: c.dia_pago, de: c.de, paga: c.paga,
        ...uno<object>([{ cuota: centavos(400 + r() * 1200) }, { saldo: 0 }, { de: "dos", paga: uno(["yo", "otro", "cada_quien"]) }, { de: "mio" }]),
      };
      await intentar(`cambiar crédito ${JSON.stringify(datos)}`, quien, () => cambiar("guardar_credito", quien, datos));
    },
    async compra() {
      const t = await b.rpc<{ compras: Compra[] }>("lalo", "tarjeta", { p_id: ids.bbva });
      const c = uno(t.compras.filter((x) => x.tipo === "compra"));
      if (!c) return;
      if (r() < 0.5) return intentar(`quitar compra ${c.concepto}`, "lalo", () => cambiar("quitar", "lalo", { que: "compra", id: c.id }));
      const total = centavos(c.total * (0.5 + r()));
      await intentar(`cambiar compra ${c.concepto} a ${total}`, "lalo", () =>
        cambiar("cambiar_compra", "lalo", { id: c.id, concepto: c.concepto, categoria: "otros", total, card_id: ids.bbva, fecha: null }),
      );
    },
  };
  const confirmarUna = (c: Cuenta, fin: string, quien: Quien) =>
    confirmar({ periodo: fin, neto: c.monto, lineas: [{ tipo: c.tipo, id: c.id }] }, quien);

  async function cuadraLaGrafica() {
    for (const quien of DOS) {
      for (const fin of QUINCENAS) {
        const q = await ver(quien, fin);
        const total = repartir(q).reduce((a, g) => a + g.monto, resumenInicio(q).libre);
        expect(centavos(total), `semilla ${semilla}: gráfica de ${quien} en ${fin}`).toBe(q.ingreso);
      }
    }
  }

  try {
    await credito("shared", uno(["lalo", "ale", "each"]), 5000);
    const pasaEl = r() < 0.5 ? Math.floor(pasos * 0.6) : Infinity;
    for (let n = 0; n < pasos; n++) {
      if (n === pasaEl) {
        const dia = uno(["2027-01-03", "2027-01-20"]);
        await b.hoy(dia);
        historia.push(`── ${dia} ──`);
      }
      const siempre = ["registrar", "registrar", "pagar", "pagar", "pagar", "saldar", "saldar", "compra", "deshacer", "deshacer"];
      // Al cambiar algo que nadie marcó como pagado en su quincena, la app lo da por pagado: aquí no cuadraría.
      await jugadas[uno(n < pasaEl ? [...siempre, "fijo", "credito"] : siempre)](uno(DOS), n);
      if (r() < 0.3) for (const quien of DOS) await b.rpc(quien, "preparar_quincena");
    }
    await cuadraLaGrafica();

    for (const fin of QUINCENAS) {
      for (const quien of DOS) {
        for (const p of (await ver(quien, fin)).pendientes) {
          await pagar({ periodo: fin, pagos: [{ tipo: p.tipo, id: p.id, cubre: p.cubre, monto: p.monto, es_total: true }] }, quien);
        }
      }
    }
    for (let vuelta = 0; vuelta < 3; vuelta++) {
      for (const fin of QUINCENAS) {
        for (const quien of DOS) {
          for (const c of (await ver(quien, fin)).cuentas) {
            if (c.acreedor === "yo" && c.estado === "pendiente") await confirmarUna(c, fin, quien);
          }
        }
      }
    }
    await cuadraLaGrafica();

    // Lo que salió en cada movimiento, y cuánto de eso le toca a quien no lo pagó.
    const tocaba: Record<Quien, number> = { lalo: 0, ale: 0 };
    const movimientos = await b.admin<{ quien: Quien; salio: number; pct: number }>(`
      select lower(u.display_name) as quien, o.amount as salio, coalesce(
               (select case when e.is_shared then e.shared_pct when f.ownership = 'shared' and f.paid_by <> 'each' then p.pct else 0 end
                  from card_expense_installments i join card_expenses e on e.id = i.expense_id
                  left join recurring_expenses f on f.id = e.source_id and e.source like 'recurring-%' where i.id = x.id),
               (select case when ownership = 'shared' and paid_by <> 'each' then p.pct else 0 end from recurring_expenses where id = x.id),
               (select case when ownership = 'shared' and paid_by <> 'each' then p.pct else 0 end from credits where id = x.id),
               (select coalesce(shared_pct, 0) from projections where id = x.id),
               case o.payload ->> 'de' when 'otro' then 100 when 'dos' then p.pct else 0 end) as pct
        from app_operations o join profiles u on u.id = o.owner_id
        cross join lateral (select case lower(u.display_name) when 'lalo' then 24 else 76 end as pct) p
        cross join lateral (select coalesce(o.payload -> 'pagos' -> 0 ->> 'id', case when o.summary like 'Abonaste a%' then o.payload ->> 'id' end)::uuid as id) x
       where o.undone_at is null
         and (o.kind = 'pagar' or o.summary like 'Abonaste a%'
              or (o.kind = 'registrar' and o.payload ->> 'como' = 'una_vez' and o.payload -> 'medio' ->> 'tipo' <> 'credito'))`);
    for (const { quien, salio, pct } of movimientos) {
      tocaba[quien] += salio * (1 - pct / 100);
      tocaba[quien === "lalo" ? "ale" : "lalo"] += (salio * pct) / 100;
    }
    for (const quien of DOS) {
      const [{ puso }] = await b.admin<{ puso: number }>(
        `select coalesce((select sum(pp.amount) from period_payments pp join periods p on p.id = pp.period_id where p.owner_id = $1), 0)
              + coalesce((select sum(amount) from internal_debt_settlements where payer = $2), 0)
              + coalesce((select sum(amount) from credit_settlements where payer = $2), 0) as puso`,
        [ids[quien], quien],
      );
      // Cada reparto puede redondear un centavo.
      const aviso = `semilla ${semilla}: ${quien} puso ${puso} y le tocaban ${centavos(tocaba[quien])}\n${historia.join("\n")}`;
      expect(Math.abs(puso - tocaba[quien]), aviso).toBeLessThan(0.25);
    }
  } catch (e) {
    (e as Error).message += `\nsemilla ${semilla}\n${historia.join("\n")}`;
    throw e;
  } finally {
    await b.cerrar();
  }
}

const [desde, hasta] = (process.env.SEMILLAS ?? "1-12").split("-").map(Number);
const semillas = Array.from({ length: hasta - desde + 1 }, (_, i) => desde + i);
test.concurrent.each(semillas)("semilla %i", (s) => corrida(s, Number(process.env.PASOS ?? 22)), 120_000);
