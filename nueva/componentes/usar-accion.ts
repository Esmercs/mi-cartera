"use client";

import { useRef, useState, useTransition } from "react";
import type { Respuesta } from "@/app/acciones";
import { mensajeDeError } from "@/lib/errores";

/**
 * Guarda algo una sola vez, aunque se toque dos veces o se reintente: el identificador se
 * conserva hasta que el servidor contesta que sí.
 */
export function useAccion<D>(accion: (op: string, datos: D) => Promise<Respuesta>) {
  const op = useRef("");
  const corriendo = useRef(false);
  const [ocupado, empezar] = useTransition();
  const [error, setError] = useState("");

  function correr(datos: D, alTerminar?: (r: Respuesta) => void) {
    if (corriendo.current) return;
    corriendo.current = true;
    op.current ||= crypto.randomUUID();
    setError("");
    empezar(async () => {
      let r: Respuesta;
      try {
        r = await accion(op.current, datos);
      } catch (e) {
        r = { ok: false, mensaje: mensajeDeError(e) };
      }
      corriendo.current = false;
      if (r.ok) op.current = "";
      else setError(r.mensaje);
      alTerminar?.(r);
    });
  }
  return { correr, ocupado, error };
}
