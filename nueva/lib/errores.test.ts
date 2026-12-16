import { expect, test } from "vitest";
import { mensajeDeError } from "./errores";

const GENERAL = "No se guardó. Vuelve a intentar en unos minutos.";
test.each<[unknown, string]>([
  [new Error("NQ_YA_PAGADO"), "Eso ya estaba pagado. Actualicé la lista."],
  [new Error("NQ_CAMBIO"), "Las cuentas cambiaron mientras las veías. Revísalas y vuelve a intentar."],
  [new Error("NQ_NO_TE_TOCA"), "Solo quien recibe el dinero puede marcarlo."],
  [new Error("NQ_DEPENDE:Pagaste BBVA"), "Primero deshaz este movimiento: Pagaste BBVA."],
  [new Error("NQ_DEPENDE:"), "Esto cambió después por otro lado y ya no se puede deshacer desde aquí."],
  [new Error("NQ_YA_GUARDADO"), "Eso ya se había guardado antes de tu cambio. Revísalo en Movimientos."],
  [new Error("NQ_TARJETA"), "Esa tarjeta no sirve para este gasto. Elige otra."],
  [new Error("NQ_MONTO"), "Revisa el monto."],
  [new Error("NQ_NO_EXISTE"), "Eso ya no está. Actualicé la lista."],
  [new Error("NQ_CON_PAGOS"), "Ya tiene pagos, así que el total no se puede cambiar."],
  [new Error("NQ_CON_ABONOS"), "La otra persona ya abonó aquí. Primero tiene que quitar sus abonos."],
  [
    new Error("NQ_A_MEDIAS"),
    "Tiene un pago a medias, vencido o adelantado. Termínalo o deshazlo antes de cambiar de quién es o quién lo paga.",
  ],
  [new Error("NQ_LO_PAGA_OTRO"), "Solo quien lo paga lo puede cambiar."],
  [new Error("NQ_SIN_ACCESO"), "Tu cuenta todavía no tiene acceso."],
  [{ message: "NQ_CAMBIO", code: "P0001" }, "Las cuentas cambiaron mientras las veías. Revísalas y vuelve a intentar."],
  [new TypeError("Failed to fetch"), "No hay conexión. No se guardó; lo que escribiste sigue aquí."],
  [new TypeError("Load failed"), "No hay conexión. No se guardó; lo que escribiste sigue aquí."],
  [new TypeError("x is not a function"), GENERAL],
  [new Error('relation "x" does not exist'), GENERAL],
  ["algo", GENERAL],
  [null, GENERAL],
])("%s", (e, texto) => expect(mensajeDeError(e)).toBe(texto));
