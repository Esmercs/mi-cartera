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
