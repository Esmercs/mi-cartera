// Datos inventados para las pruebas de cálculo. Es el escenario de cuentas del plan:
// hoy 16 de diciembre, como Lalo, con un súper de $850 en efectivo entre los dos.
import type { Credito, Cuenta, DatosAnalisis, Fijo, Opciones, Pagado, Pendiente, Quincena } from "./datos/tipos";

let n = 0;
export const pendiente = (p: Partial<Pendiente> = {}): Pendiente => {
  const monto = p.monto ?? 100;
  return {
    tipo: "fijo",
    id: `p${++n}`,
    concepto: "Algo",
    cubre: "2026-12-30",
    vence: "2026-12-15",
    vencido: false,
    monto,
    mi_parte: monto - (p.parte_otro ?? 0),
    parte_otro: 0,
    card_id: null,
    tarjeta: null,
    tarjeta_credito: false,
    variable: true,
    cuota: null,
    cuotas: null,
    categoria: null,
    grupo: "fijos",
    ...p,
  };
};
export const enBbva = (p: Partial<Pendiente> = {}) =>
  pendiente({ tipo: "cuota", variable: false, card_id: "bbva", tarjeta: "BBVA", tarjeta_credito: true, ...p });

export const cuenta = (c: Partial<Cuenta> = {}): Cuenta => ({
  tipo: "fijo",
  id: `c${++n}`,
  concepto: "Algo",
  monto: 100,
  acreedor: "yo",
  estado: "pendiente",
  vence: "2026-12-15",
  categoria: null,
  grupo: "fijos",
  ...c,
});

export const pagado = (p: Partial<Pagado> = {}): Pagado => ({
  id: `g${++n}`,
  concepto: "Algo",
  tarjeta: null,
  mi_parte: 100,
  fecha: "2026-12-16",
  op: null,
  origen: "yo",
  categoria: null,
  grupo: "gastos",
  ...p,
});

export const quincena = (q: Partial<Quincena> = {}): Quincena => ({
  hoy: "2026-12-16",
  inicio: "2026-12-15",
  fin: "2026-12-30",
  es_actual: true,
  ingreso: 38000,
  yo: "lalo",
  pareja: { id: "ale", nombre: "Ale" },
  pendientes: [
    pendiente({ concepto: "Internet", monto: 700 }),
    pendiente({ concepto: "Renta", monto: 6000, mi_parte: 4560, parte_otro: 1440 }),
  ],
  pagado: [pagado({ concepto: "Súper", mi_parte: 646 })],
  cuentas: [
    cuenta({ concepto: "Renta", monto: 1440 }),
    cuenta({ tipo: "deuda", concepto: "Súper", monto: 204 }),
    cuenta({ concepto: "Gas", monto: 324, acreedor: "otro" }),
  ],
  anteriores: null,
  extras: [],
  diversion: { presupuesto: 4000, gastado: 0, gastos: [] },
  ...q,
});

export const opciones = (o: Partial<Opciones> = {}): Opciones => ({
  hoy: "2026-12-16",
  tarjetas: [
    { id: "bbva", nombre: "BBVA", tipo: "credito" },
    { id: "debito", nombre: "BBVA débito", tipo: "debito" },
  ],
  pareja: { id: "ale", nombre: "Ale" },
  pct_pareja: 24,
  conceptos: [],
  diversion: { presupuesto: 4000, gastado: 2250 },
  ...o,
});

export const fijo = (f: Partial<Fijo> = {}): Fijo => ({
  id: `f${++n}`,
  concepto: "Algo",
  monto: f.mi_parte ?? 100,
  mi_parte: f.monto ?? 100,
  categoria: "otros",
  de: "mio",
  paga: "cada_quien",
  intervalo: "mensual",
  dia_pago: 15,
  proxima_fecha: null,
  medio: { tipo: "efectivo", card_id: null },
  tarjeta: null,
  fecha_cargo: null,
  editable: true,
  ...f,
});

export const credito = (c: Partial<Credito> = {}): Credito => ({
  id: `k${++n}`,
  nombre: "Crédito",
  saldo: 10000,
  mi_saldo: 10000,
  tasa: 0,
  cuota: 1000,
  mi_cuota: 1000,
  dia_pago: 15,
  de: "mio",
  paga: "cada_quien",
  ...c,
});

export const datosAnalisis = (d: Partial<DatosAnalisis> = {}): DatosAnalisis => ({
  hoy: "2026-12-16",
  ingreso: 40000,
  compras: [],
  diversion: 0,
  ahorro: 0,
  fijos: [],
  creditos: [],
  por_mes: [],
  ...d,
});
