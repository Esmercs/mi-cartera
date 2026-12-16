const SIN_CONEXION = "No hay conexión. No se guardó; lo que escribiste sigue aquí.";
const GENERAL = "No se guardó. Vuelve a intentar en unos minutos.";

// Los que lanza la base (supabase/migrations/034 y 035).
const MENSAJES: Record<string, string> = {
  NQ_YA_PAGADO: "Eso ya estaba pagado. Actualicé la lista.",
  NQ_CAMBIO: "Las cuentas cambiaron mientras las veías. Revísalas y vuelve a intentar.",
  NQ_NO_TE_TOCA: "Solo quien recibe el dinero puede marcarlo.",
  NQ_YA_GUARDADO: "Eso ya se había guardado antes de tu cambio. Revísalo en Movimientos.",
  NQ_TARJETA: "Esa tarjeta no sirve para este gasto. Elige otra.",
  NQ_MONTO: "Revisa el monto.",
  NQ_CONCEPTO: "Escribe en qué fue.",
  NQ_MESES: "Escribe de 2 a 60 meses.",
  NQ_FECHA: "Revisa la fecha.",
  NQ_COMBINACION: "Esa combinación no se puede guardar. Revisa lo que elegiste.",
  NQ_NO_EXISTE: "Eso ya no está. Actualicé la lista.",
  NQ_CON_PAGOS: "Ya tiene pagos, así que el total no se puede cambiar.",
  NQ_CON_ABONOS: "La otra persona ya abonó aquí. Primero tiene que quitar sus abonos.",
  NQ_A_MEDIAS:
    "Tiene un pago a medias, vencido o adelantado. Termínalo o deshazlo antes de cambiar de quién es o quién lo paga.",
  NQ_LO_PAGA_OTRO: "Solo quien lo paga lo puede cambiar.",
  NQ_TASA: "Revisa la tasa.",
  NQ_ULTIMOS: "Los últimos números de la tarjeta son 4.",
  NQ_SIN_ACCESO: "Tu cuenta todavía no tiene acceso.",
};

export function mensajeDeError(e: unknown): string {
  const texto = typeof e === "object" && e && "message" in e ? String(e.message) : "";
  const dep = texto.match(/^NQ_DEPENDE:(.*)$/);
  if (dep) {
    return dep[1]
      ? `Primero deshaz este movimiento: ${dep[1]}.`
      : "Esto cambió después por otro lado y ya no se puede deshacer desde aquí.";
  }
  if (e instanceof TypeError && /fetch|network|load failed/i.test(texto)) return SIN_CONEXION;
  return MENSAJES[texto] ?? GENERAL;
}
