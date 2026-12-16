// Formas de lo que entra y sale de las funciones de la base (supabase/migrations/034_app_nueva.sql).
// Las fechas son texto yyyy-MM-dd. Una quincena se identifica por su último día.

export const CATEGORIAS = [
  "vivienda",
  "servicios",
  "alimentacion",
  "transporte",
  "suscripciones",
  "salud",
  "mascotas",
  "ropa",
  "hogar",
  "diversion",
  "otros",
] as const;
export type Categoria = (typeof CATEGORIAS)[number];

export type Intervalo = "quincenal" | "mensual" | "bimestral" | "trimestral" | "anual";

export interface Registro {
  monto: number;
  concepto: string;
  categoria: Categoria;
  medio: { tipo: "credito" | "debito" | "efectivo"; card_id: string | null };
  de: "mio" | "dos" | "otro" | "diversion";
  como: "una_vez" | "a_meses" | "se_repite" | "mas_adelante";
  /** Una vez con crédito: cuándo se paga. A meses: el primer pago. Más adelante: la fecha. */
  fecha_pago?: string;
  /** De 2 a 60. */
  meses?: number;
  intervalo?: Intervalo;
  /** Mensual sin tarjeta de crédito. */
  dia_pago?: 15 | 30;
  /** Bimestral, trimestral o anual sin tarjeta de crédito. */
  proxima_fecha?: string;
  /** Se repite y es de los dos. */
  paga?: "yo" | "otro" | "cada_quien";
  /** Se repite con tarjeta de crédito: el próximo día en que la cobra. */
  fecha_cargo?: string;
  /** Día en que pasó. Si falta, hoy. Sirve para que al corregir no cambie de quincena. */
  fecha?: string;
}

export interface Resultado {
  op: string;
  resumen: string;
}

/** Algo que sale de mi cuenta y todavía no pago. */
export interface Pendiente {
  tipo: "cuota" | "fijo" | "credito" | "futuro";
  id: string;
  concepto: string;
  /** La quincena a la que pertenece. */
  cubre: string;
  vence: string;
  vencido: boolean;
  /** Lo que sale de mi cuenta: mi_parte + parte_otro. */
  monto: number;
  mi_parte: number;
  parte_otro: number;
  card_id: string | null;
  tarjeta: string | null;
  tarjeta_credito: boolean;
  /** Puede llegar por otra cantidad: un fijo, su cargo en la tarjeta o algo de más adelante. */
  variable: boolean;
  /** De una compra a meses: "3 de 12". */
  cuota: number | null;
  cuotas: number | null;
}

export interface Pagado {
  id: string;
  concepto: string;
  tarjeta: string | null;
  mi_parte: number;
  fecha: string;
  /** El movimiento que lo creó, si lo puedo deshacer. */
  op: string | null;
  origen: "yo" | "otro" | "anterior";
}

export interface Cuenta {
  tipo: "fijo" | "credito" | "deuda";
  id: string;
  concepto: string;
  monto: number;
  acreedor: "yo" | "otro";
  estado: "pendiente" | "saldada" | "proxima";
}

export interface Quincena {
  hoy: string;
  inicio: string;
  fin: string;
  es_actual: boolean;
  ingreso: number;
  yo: "lalo" | "ale";
  pareja: { id: string; nombre: string };
  pendientes: Pendiente[];
  pagado: Pagado[];
  cuentas: Cuenta[];
  /** Lo que quedó sin saldar antes. Positivo: me deben. `fin` es la quincena más antigua. */
  anteriores: { fin: string; neto: number } | null;
  diversion: {
    presupuesto: number;
    gastado: number;
    gastos: { concepto: string; monto: number; fecha: string; quien: string }[];
  };
}

export interface Pago {
  /** Último día de la quincena que se está viendo. */
  periodo: string;
  pagos: {
    tipo: Pendiente["tipo"];
    id: string;
    cubre: string;
    /** Lo que salió de mi cuenta. */
    monto: number;
    /** "Este fue el total", aunque sea otra cantidad. Si no, queda pendiente lo que falte. */
    es_total: boolean;
  }[];
  /** Lo que se pagó de más a una tarjeta. */
  extra?: { card_id: string; monto: number };
}

export type Cierre = Pick<Pendiente, "tipo" | "id" | "cubre">;

export interface Confirmacion {
  /** Último día de la quincena que se está viendo. */
  periodo: string;
  /** La cantidad que se ve en pantalla. Si ya cambió, no se guarda nada. */
  neto: number;
  /** Solo algunas líneas, o null para saldar todo. */
  lineas: Pick<Cuenta, "tipo" | "id">[] | null;
}

export interface Movimiento {
  op: string;
  tipo: "registrar" | "pagar" | "confirmar" | "cerrar_vencido";
  resumen: string;
  monto: number;
  fecha: string;
  /** Con qué se registró, para corregirlo. Solo en los de tipo "registrar". */
  registro: Registro | null;
  deshecho: boolean;
}

export interface Opciones {
  hoy: string;
  tarjetas: { id: string; nombre: string; tipo: "credito" | "debito" }[];
  pareja: { id: string; nombre: string };
  /** Qué porcentaje de lo compartido le toca a la otra persona. */
  pct_pareja: number;
  /** Lo que ya he escrito antes, lo más reciente primero. */
  conceptos: { concepto: string; categoria: Categoria }[];
  diversion: { presupuesto: number; gastado: number };
}
