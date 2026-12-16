"use server";

import { revalidatePath } from "next/cache";
import { llamar } from "@/lib/datos/llamar";
import { prepararSubida } from "@/lib/datos/comprobantes";
import type {
  Cierre,
  Confirmacion,
  DatosAbono,
  DatosCompra,
  DatosCredito,
  DatosDeuda,
  DatosProyecto,
  DatosTarjeta,
  Pago,
  Quitar,
  Registro,
  Resultado,
} from "@/lib/datos/tipos";
import { mensajeDeError } from "@/lib/errores";

export type Respuesta = { ok: true; op: string; resumen: string } | { ok: false; mensaje: string };

// Quién puede hacer qué, y si los datos tienen sentido, lo decide la base.
async function hacer(fn: string, args: Record<string, unknown>): Promise<Respuesta> {
  let respuesta: Respuesta;
  try {
    const r = await llamar<Partial<Resultado> | null>(fn, args);
    respuesta = { ok: true, op: r?.op ?? "", resumen: r?.resumen ?? "" };
  } catch (e) {
    if (!(e instanceof Error && e.message.startsWith("NQ_"))) console.error(fn, e);
    respuesta = { ok: false, mensaje: mensajeDeError(e) };
  }
  // También al fallar: casi siempre es porque algo cambió desde que se abrió la pantalla.
  revalidatePath("/", "layout");
  return respuesta;
}

export async function pagarAccion(op: string, datos: Pago) {
  return hacer("pagar", { p_op: op, p_datos: datos });
}
export async function cerrarVencidoAccion(op: string, datos: Cierre) {
  return hacer("cerrar_vencido", { p_op: op, p_datos: datos });
}
export async function confirmarAccion(op: string, datos: Confirmacion) {
  return hacer("confirmar_recibido", { p_op: op, p_datos: datos });
}
export async function registrarAccion(op: string, datos: Registro) {
  return hacer("registrar", { p_op: op, p_datos: datos });
}
export async function corregirAccion(viejo: string, op: string, datos: Registro) {
  return hacer("corregir", { p_viejo: viejo, p_op: op, p_datos: datos });
}
export async function deshacerAccion(op: string) {
  return hacer("deshacer", { p_op: op });
}

// ── Cambiar lo que ya existe. Todo deja un movimiento que se puede deshacer ──
const cambiar = (fn: string, op: string, datos: object) => hacer(fn, { p_op: op, p_datos: datos });

export async function quitarAccion(op: string, datos: Quitar) {
  return cambiar("quitar", op, datos);
}
export async function guardarTarjetaAccion(op: string, datos: DatosTarjeta) {
  return cambiar("guardar_tarjeta", op, datos);
}
export async function ajustarSaldoAccion(op: string, datos: { id: string; saldo: number }) {
  return cambiar("ajustar_saldo", op, datos);
}
export async function cambiarCompraAccion(op: string, datos: DatosCompra) {
  return cambiar("cambiar_compra", op, datos);
}
export async function guardarCreditoAccion(op: string, datos: DatosCredito) {
  return cambiar("guardar_credito", op, datos);
}
export async function abonarCreditoAccion(op: string, datos: { id: string; monto: number }) {
  return cambiar("abonar_credito", op, datos);
}
export async function guardarFijoAccion(op: string, datos: Registro & { id: string }) {
  return cambiar("guardar_fijo", op, datos);
}
export async function guardarProyectoAccion(op: string, datos: DatosProyecto) {
  return cambiar("guardar_proyecto", op, datos);
}
export async function abonarProyectoAccion(op: string, datos: DatosAbono) {
  return cambiar("abonar_proyecto", op, datos);
}
export async function cambiarDeudaAccion(op: string, datos: DatosDeuda) {
  return cambiar("cambiar_deuda", op, datos);
}

/** A dónde mandar el archivo. Va directo del teléfono al almacén, sin pasar por aquí. */
export async function prepararComprobanteAccion(tipo: string) {
  try {
    return await prepararSubida(tipo);
  } catch (e) {
    console.error("comprobante", e);
    return null;
  }
}

// Estas dos dejan un valor fijo: repetirlas no cambia nada, así que no llevan identificador.
export async function guardarIngresoAccion(mensual: number) {
  return hacer("guardar_ingreso", { p_mensual: mensual });
}
export async function cambiarPresupuestoAccion(monto: number) {
  return hacer("cambiar_presupuesto", { p_monto: monto });
}
