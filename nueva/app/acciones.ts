"use server";

import { revalidatePath } from "next/cache";
import { llamar } from "@/lib/datos/llamar";
import type { Cierre, Confirmacion, Pago, Registro, Resultado } from "@/lib/datos/tipos";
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

// Estas dos dejan un valor fijo: repetirlas no cambia nada, así que no llevan identificador.
export async function guardarIngresoAccion(mensual: number) {
  return hacer("guardar_ingreso", { p_mensual: mensual });
}
export async function cambiarPresupuestoAccion(monto: number) {
  return hacer("cambiar_presupuesto", { p_monto: monto });
}
