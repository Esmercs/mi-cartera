// Abre la app con datos inventados, para verla y probarla sin tocar las cuentas de verdad:
//   npm run demo        → http://localhost:3100
// Cada vez empieza de cero.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { Proyecto, Quincena, Registro } from "../lib/datos/tipos";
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
  `insert into cards (id, owner_id, ownership, name, card_type, last_four, credit_limit, created_at) values
     ($1, $3, 'lalo', 'Rappi', 'credit', '8120', 15000, '2026-01-10'), ($2, $4, 'ale', 'Nu', 'credit', '5507', 18000, '2026-01-10')`,
  [RAPPI, NU, ids.lalo, ids.ale],
);
await b.admin("update cards set last_four = '4321', credit_limit = 40000 where id = $1", [ids.bbva]);
await b.admin("update recurring_expenses set concept = 'Gimnasio', total_amount = 650 where id = $1", [ids.secreto]);
await b.admin("update recurring_expenses set next_payment_date = '2026-10-20' where concept = 'Luz'");

const cambiar = (quien: Persona, fn: string, datos: object) => b.rpc(quien, fn, { p_op: randomUUID(), p_datos: datos });

/** Paga todo lo de esa quincena y salda las cuentas, como harían ellos. */
async function cerrarQuincena() {
  for (const quien of ["lalo", "ale"] as const) {
    const q = await b.rpc<Quincena>(quien, "quincena", { p_fin: null });
    for (const p of q.pendientes) {
      await cambiar(quien, "pagar", { periodo: q.fin, pagos: [{ tipo: p.tipo, id: p.id, cubre: p.cubre, monto: p.monto, es_total: true }] });
    }
  }
  for (const quien of ["lalo", "ale"] as const) {
    const q = await b.rpc<Quincena>(quien, "quincena", { p_fin: null });
    const neto = q.cuentas
      .filter((c) => c.estado === "pendiente")
      .reduce((a, c) => a + Math.round(c.monto * 100) * (c.acreedor === "yo" ? 1 : -1), 0);
    if (neto > 0) await cambiar(quien, "confirmar_recibido", { periodo: q.fin, neto: neto / 100, lineas: null });
  }
}

type Paso = [dia: string, quien: Persona, registro: Partial<Registro>];
const gastos: Paso[] = [
  ["2026-10-04", "lalo", { monto: 1580, concepto: "Despensa", categoria: "alimentacion", medio: BBVA, de: "dos" }],
  ["2026-10-09", "ale", { monto: 640, concepto: "Gasolina", categoria: "transporte", de: "dos" }],
  ["2026-10-18", "lalo", { monto: 2100, concepto: "Súper", categoria: "alimentacion", medio: BBVA, de: "dos" }],
  ["2026-10-24", "lalo", { monto: 900, concepto: "Teatro", categoria: "diversion", de: "diversion" }],
  ["2026-11-07", "lalo", { monto: 1320, concepto: "Despensa", categoria: "alimentacion", medio: BBVA, de: "dos" }],
  ["2026-11-12", "ale", { monto: 780, concepto: "Dentista", categoria: "salud", medio: { tipo: "credito", card_id: NU }, de: "dos" }],
  ["2026-11-20", "lalo", { monto: 14400, concepto: "Refrigerador", categoria: "hogar", medio: BBVA, de: "dos", como: "a_meses", meses: 12 }],
  ["2026-11-22", "ale", { monto: 1150, concepto: "Cumpleaños", categoria: "diversion", de: "diversion" }],
  ["2026-12-03", "lalo", { monto: 1240, concepto: "Despensa", categoria: "alimentacion", medio: BBVA, de: "dos" }],
  ["2026-12-06", "lalo", { monto: 690, concepto: "Tenis", categoria: "ropa", medio: BBVA, de: "mio" }],
  ["2026-12-09", "lalo", { monto: 385.5, concepto: "Farmacia", categoria: "salud", medio: { tipo: "credito", card_id: RAPPI }, de: "dos" }],
  ["2026-12-11", "ale", { monto: 920, concepto: "Croquetas", categoria: "mascotas", medio: { tipo: "credito", card_id: NU }, de: "dos" }],
  ["2026-12-15", "lalo", { monto: 780, concepto: "Cena de aniversario", categoria: "diversion", de: "diversion" }],
  ["2026-12-15", "ale", { monto: 420, concepto: "Cine", categoria: "diversion", de: "diversion" }],
  ["2026-12-16", "lalo", { monto: 850, concepto: "Súper", categoria: "alimentacion", de: "dos" }],
  ["2026-12-16", "ale", { monto: 260, concepto: "Veterinario", categoria: "mascotas", de: "dos" }],
  ["2026-12-16", "lalo", { monto: 1450, concepto: "Regalo de mamá", medio: BBVA, de: "mio" }],
  // Lo que ya saben que viene.
  ["2026-12-16", "lalo", { monto: 2600, concepto: "Cena de Navidad", categoria: "alimentacion", de: "dos", como: "mas_adelante", fecha_pago: "2026-12-24" }],
  ["2026-12-16", "lalo", { monto: 1800, concepto: "Reyes", de: "dos", como: "mas_adelante", fecha_pago: "2027-01-05" }],
  ["2026-12-16", "lalo", { monto: 750, concepto: "Verificación del coche", categoria: "transporte", de: "mio", como: "mas_adelante", fecha_pago: "2027-01-12" }],
];

await b.hoy("2026-10-01");
await cambiar("lalo", "guardar_credito", { nombre: "Coche", saldo: 96000, tasa: 13.5, cuota: 3900, dia_pago: 15, de: "dos", paga: "yo" });
await registrar("lalo", { monto: 2500, concepto: "CETES", categoria: "inversiones", de: "mio", como: "se_repite", intervalo: "quincenal" });
await registrar("ale", { monto: 800, concepto: "Fondo de ahorro", categoria: "inversiones", de: "mio", como: "se_repite", intervalo: "quincenal" });
await cambiar("lalo", "guardar_proyecto", { nombre: "Viaje a Oaxaca", costo: 24000, fecha: "2027-07-01", notas: "Vuelos, hotel y comidas", compartido: true });
await cambiar("lalo", "guardar_proyecto", { nombre: "Cámara", costo: 18000, fecha: null, notas: null, compartido: false });
await cambiar("ale", "guardar_proyecto", { nombre: "Curso de cerámica", costo: 5200, fecha: "2027-03-01", notas: null, compartido: false });

const proyecto = async (quien: Persona, nombre: string) =>
  (await b.rpc<Proyecto[]>(quien, "proyectos")).find((p) => p.nombre === nombre)!.id;
const abonos: [dia: string, quien: Persona, nombre: string, monto: number, nota: string | null][] = [
  ["2026-10-31", "lalo", "Viaje a Oaxaca", 2500, null],
  ["2026-10-31", "ale", "Viaje a Oaxaca", 900, null],
  ["2026-11-15", "lalo", "Cámara", 3000, null],
  ["2026-11-30", "lalo", "Viaje a Oaxaca", 2500, "Apartado del hotel"],
  ["2026-11-30", "ale", "Viaje a Oaxaca", 900, null],
  ["2026-12-01", "ale", "Curso de cerámica", 1300, "Inscripción"],
];

const dias = [...new Set([...gastos.map(([d]) => d), ...abonos.map(([d]) => d), "2026-10-14", "2026-10-30", "2026-11-14", "2026-11-29", "2026-12-14"])].sort();
for (const dia of dias) {
  await b.hoy(dia);
  for (const p of ["lalo", "ale"] as const) await b.rpc(p, "preparar_quincena");
  for (const [d, quien, r] of gastos) if (d === dia) await registrar(quien, r);
  for (const [d, quien, nombre, monto, nota] of abonos) {
    if (d === dia) await cambiar(quien, "abonar_proyecto", { id: await proyecto(quien, nombre), monto, fecha: dia, nota, comprobante: null });
  }
  if (["14", "29", "30"].includes(dia.slice(8)) && dia !== "2026-11-30") await cerrarQuincena();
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
