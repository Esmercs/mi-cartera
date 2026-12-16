// Formas de lo que entra y sale de las funciones de la base (supabase/migrations/034 y 035).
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
  "inversiones",
  "otros",
] as const;
export type Categoria = (typeof CATEGORIAS)[number];
/** Lo que se repite, lo de una vez, lo que se debe (créditos y compras a meses) y lo que se guarda. */
export type GrupoGasto = "fijos" | "gastos" | "deudas" | "ahorro";

export type Intervalo =
  | "quincenal"
  | "mensual"
  | "bimestral"
  | "trimestral"
  | "anual"
  // Estos dos ya no se ofrecen, pero puede haber gastos de antes que los usen.
  | "c/15 dias"
  | "c/21 dias";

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
  categoria: Categoria | null;
  grupo: GrupoGasto;
}

export interface Pagado {
  id: string;
  concepto: string;
  tarjeta: string | null;
  mi_parte: number;
  fecha: string;
  /** El movimiento que lo creó, si lo puedo deshacer. */
  op: string | null;
  /** "antes": se registró antes de esta app. "proyecto": un abono de antes a un proyecto. */
  origen: "yo" | "otro" | "antes" | "proyecto";
  categoria: Categoria | null;
  grupo: GrupoGasto;
}

export interface Cuenta {
  /** "devolucion": lo que la otra persona dio de más. Regresarlo no es un gasto de quien lo debe. */
  tipo: "fijo" | "credito" | "deuda" | "devolucion";
  id: string;
  concepto: string;
  monto: number;
  acreedor: "yo" | "otro";
  estado: "pendiente" | "saldada" | "proxima";
  vence: string | null;
  categoria: Categoria | null;
  grupo: GrupoGasto;
}

/** Algo que no se repite: lo que compré en esa quincena, o lo que apunté para ella. */
export interface Extra {
  id: string;
  concepto: string;
  categoria: Categoria;
  fecha: string;
  monto: number;
  mi_parte: number;
  card_id: string | null;
  tarjeta: string | null;
  /** Cuándo sale el dinero, si todavía no sale. */
  se_paga: string | null;
  meses: number;
  /** El movimiento que lo creó y con qué, para corregirlo. Lo de antes de esta app no lo tiene. */
  op: string | null;
  registro: Registro | null;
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
  extras: Extra[];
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
  tipo: "registrar" | "pagar" | "confirmar" | "cerrar_vencido" | "cambiar";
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

/** Todo lo que se puede quitar. Siempre se puede deshacer. */
export interface Quitar {
  que: "tarjeta" | "fijo" | "credito" | "compra" | "ajuste" | "deuda" | "proyecto" | "abono";
  id: string;
}

export interface Tarjeta {
  /** null: lo que se debe sin tarjeta. */
  id: string | null;
  nombre: string;
  tipo: "credito" | "debito" | "efectivo";
  ultimos: string | null;
  limite: number;
  activa: boolean;
  saldo: number;
  /** Lo que se pide en la quincena de hoy, con lo vencido. */
  toca: number;
  vencido: number;
}

export interface Compra {
  id: string;
  tipo: "compra" | "ajuste";
  concepto: string;
  categoria: Categoria;
  fecha: string;
  card_id: string | null;
  total: number;
  resta: number;
  meses: number;
  /** Cuántos pagos ya se hicieron. */
  pagados: number;
  siguiente: { fin: string; monto: number } | null;
  de: "mio" | "dos" | "otro";
  /** Lo que la otra persona me debe todavía de esta compra. */
  falta_otro: number;
  /** La registró la tarjeta sola, por un gasto que se repite. */
  automatica: boolean;
  /** En una tarjeta de los dos puede haber compras de la otra persona. */
  mia: boolean;
}

export interface TarjetaCompleta extends Tarjeta {
  compras: Compra[];
  /** Deudas con esta tarjeta que no vienen de una compra. */
  sueltas: { id: string; concepto: string; resta: number }[];
  pagadas: Compra[];
}

export interface Credito {
  id: string;
  nombre: string;
  saldo: number;
  mi_saldo: number;
  /** Anual, sin IVA. */
  tasa: number;
  cuota: number;
  mi_cuota: number;
  dia_pago: 15 | 30;
  de: "mio" | "dos";
  paga: "yo" | "otro" | "cada_quien";
}

export interface CreditoCompleto extends Credito {
  movimientos: {
    id: string;
    tipo: "inicial" | "interes" | "abono" | "ajuste";
    monto: number;
    /** Si baja lo que se debe. */
    baja: boolean;
    fecha: string;
    mio: boolean;
  }[];
}

export interface Fijo {
  id: string;
  concepto: string;
  monto: number;
  mi_parte: number;
  categoria: Categoria;
  de: "mio" | "dos";
  paga: "yo" | "otro" | "cada_quien";
  intervalo: Intervalo;
  /** 0: en las dos quincenas. */
  dia_pago: 0 | 15 | 30;
  proxima_fecha: string | null;
  medio: Registro["medio"];
  tarjeta: string | null;
  fecha_cargo: string | null;
  /** No, si lo paga la otra persona. */
  editable: boolean;
}

export interface Proyecto {
  id: string;
  nombre: string;
  costo: number;
  abonado: number;
  fecha: string | null;
  notas: string | null;
  compartido: boolean;
  mio: boolean;
  abonos: {
    id: string;
    monto: number;
    fecha: string;
    nota: string | null;
    comprobante: string | null;
    quien: string;
    mio: boolean;
  }[];
}

export interface DatosAnalisis {
  hoy: string;
  /** Al mes. */
  ingreso: number;
  /** Mi parte de cada compra, en todo el rango. */
  compras: { concepto: string; categoria: Categoria; a_meses: boolean; monto: number }[];
  /** Mi parte de Diversión y mis abonos a proyectos, en todo el rango. */
  diversion: number;
  ahorro: number;
  fijos: Fijo[];
  creditos: Credito[];
  /** Lo que salió de mi dinero cada mes, del más reciente al más viejo. */
  por_mes: { mes: string; monto: number; grupos: Record<GrupoGasto, number> }[];
}

export interface Deuda {
  id: string;
  concepto: string;
  monto: number;
  fecha: string | null;
  cuotas: number | null;
  pagadas: number;
  /** De qué compra viene, si viene de una. */
  compra: { card_id: string | null; tarjeta: string | null } | null;
  /** Si viene de algo apuntado para después, de qué día. */
  futuro: string | null;
}

export interface DatosTarjeta {
  id?: string;
  nombre: string;
  tipo: Tarjeta["tipo"];
  ultimos: string | null;
  limite: number;
}
export interface DatosCompra {
  id: string;
  concepto: string;
  categoria: Categoria;
  total: number;
  card_id: string | null;
  /** Cuándo toca el siguiente pago; los demás se recorren mes a mes. */
  fecha: string | null;
}
export interface DatosCredito {
  id?: string;
  nombre: string;
  saldo: number;
  tasa: number;
  cuota: number;
  dia_pago: 15 | 30;
  de: "mio" | "dos";
  paga?: Credito["paga"];
}
export interface DatosProyecto {
  id?: string;
  nombre: string;
  costo: number;
  fecha: string | null;
  notas: string | null;
  compartido: boolean;
}
export interface DatosAbono {
  id: string;
  monto: number;
  fecha: string;
  nota: string | null;
  comprobante: string | null;
}
export interface DatosDeuda {
  id: string;
  concepto: string;
  monto: number;
  fecha: string | null;
}
