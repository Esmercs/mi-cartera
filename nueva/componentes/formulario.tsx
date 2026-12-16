"use client";

import { useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { quitarAccion, type Respuesta } from "@/app/acciones";
import type { Quitar } from "@/lib/datos/tipos";
import { useAviso } from "./aviso";
import { Boton } from "./controles";
import { useAccion } from "./usar-accion";

/** Un campo que falta o está mal. `leer` lo devuelve en lugar de los datos. */
export interface Falta<B> {
  campo: keyof B & string;
  mensaje: string;
}

/** Lo que se va escribiendo en una hoja corta, todo en texto como está en pantalla. */
export function useFormulario<B extends object>(inicial: B) {
  const [v, setV] = useState(inicial);
  const [falta, setFalta] = useState<Falta<B> | null>(null);
  function cambiar(cambios: Partial<B>) {
    setV((x) => ({ ...x, ...cambios }));
    setFalta(null);
  }
  /** Lo que necesita un <Campo> para ese dato. */
  const campo = <K extends keyof B & string>(k: K) => ({
    "data-campo": k,
    value: v[k] as string,
    error: falta?.campo === k ? falta.mensaje : undefined,
    onChange: (e: ChangeEvent<HTMLInputElement>) => cambiar({ [k]: e.target.value } as unknown as Partial<B>),
  });
  return { v, cambiar, campo, setFalta };
}

export const DINERO = { inputMode: "decimal", autoComplete: "off" } as const;
export const MAL_MONTO = "Escribe el monto así: 1,250.50";

interface Props<B extends object, D> {
  form: ReturnType<typeof useFormulario<B>>;
  leer: () => D | Falta<B>;
  accion: (op: string, datos: D) => Promise<Respuesta>;
  onListo: () => void;
  boton?: string;
  children: ReactNode;
}

/** Revisa, guarda una sola vez, avisa con la opción de deshacer y se cierra. */
export function Formulario<B extends object, D extends object>({ form, leer, accion, onListo, boton = "Guardar", children }: Props<B, D>) {
  const ref = useRef<HTMLFormElement>(null);
  const avisar = useAviso();
  const { correr, ocupado, error } = useAccion(accion);
  function guardar() {
    const r = leer();
    if ("campo" in r && "mensaje" in r) {
      form.setFalta(r);
      ref.current?.querySelector<HTMLElement>(`[data-campo="${r.campo}"]`)?.focus();
      return;
    }
    correr(r as D, (respuesta) => {
      if (!respuesta.ok) return;
      avisar({ texto: respuesta.resumen, deshacer: respuesta.op });
      onListo();
    });
  }
  return (
    <form
      ref={ref}
      noValidate
      className="mt-3 flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        guardar();
      }}
    >
      {children}
      {error && <p role="alert">{error}</p>}
      <Boton type="submit" ocupado={ocupado}>
        {ocupado ? "Guardando…" : boton}
      </Boton>
    </form>
  );
}

/** Quita algo de una vez. No pregunta: el aviso deja deshacerlo. */
export function BotonQuitar({
  quitar,
  children,
  nombre,
  onListo,
  className = "",
}: {
  quitar: Quitar;
  children: ReactNode;
  /** Lo que oye quien usa lector de pantalla, si el texto solo no basta. */
  nombre?: string;
  onListo?: () => void;
  className?: string;
}) {
  const avisar = useAviso();
  const { correr, ocupado } = useAccion(quitarAccion);
  return (
    <button
      type="button"
      aria-label={nombre}
      aria-disabled={ocupado || undefined}
      onClick={() =>
        correr(quitar, (r) => {
          avisar(r.ok ? { texto: r.resumen, deshacer: r.op } : { texto: r.mensaje, error: true });
          if (r.ok) onListo?.();
        })
      }
      className={`min-h-11 cursor-pointer font-medium text-acento underline decoration-1 underline-offset-4 aria-disabled:opacity-70 ${className}`}
    >
      {children}
    </button>
  );
}
