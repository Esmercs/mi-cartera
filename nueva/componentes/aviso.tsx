"use client";

import { createContext, use, useCallback, useEffect, useState, type ReactNode } from "react";
import { deshacerAccion } from "@/app/acciones";
import { useAccion } from "./usar-accion";

interface Mensaje {
  texto: string;
  /** El movimiento que se puede deshacer. */
  deshacer?: string;
  error?: boolean;
}
const Contexto = createContext<(m: Mensaje) => void>(() => {});
export const useAviso = () => use(Contexto);

/** Deshace un movimiento y avisa cómo quedó. */
export function useDeshacer() {
  const avisar = useAviso();
  const { correr, ocupado } = useAccion((_, op: string) => deshacerAccion(op));
  const deshacer = (op: string) =>
    correr(op, (r) => avisar(r.ok ? { texto: "Listo, quedó como estaba." } : { texto: r.mensaje, error: true }));
  return { deshacer, ocupado };
}

const VISIBLE = 8_000;

function Contenido({ mensaje }: { mensaje: Mensaje }) {
  const { deshacer, ocupado } = useDeshacer();
  return (
    <div className="pointer-events-auto flex min-h-14 w-full max-w-md items-center justify-between gap-3 rounded-xl bg-tinta py-2 pr-2 pl-4 text-fondo">
      <span>{mensaje.texto}</span>
      {mensaje.deshacer && (
        <button
          type="button"
          aria-disabled={ocupado || undefined}
          onClick={() => deshacer(mensaje.deshacer!)}
          className="min-h-11 shrink-0 cursor-pointer rounded-lg px-3 font-semibold underline decoration-1 underline-offset-4 focus-visible:outline-fondo"
        >
          Deshacer
        </button>
      )}
    </div>
  );
}

export function ProveedorDeAvisos({ children }: { children: ReactNode }) {
  const [actual, setActual] = useState<(Mensaje & { n: number }) | null>(null);
  const avisar = useCallback((m: Mensaje) => setActual((a) => ({ ...m, n: (a?.n ?? 0) + 1 })), []);

  useEffect(() => {
    if (!actual) return;
    const t = setTimeout(() => setActual(null), VISIBLE);
    return () => clearTimeout(t);
  }, [actual]);

  const contenido = actual && <Contenido key={actual.n} mensaje={actual} />;
  const lugar =
    "pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+5rem)] z-20 flex justify-center px-4 md:bottom-6 md:pl-64";
  return (
    <Contexto value={avisar}>
      {children}
      {/* Las dos zonas existen siempre: un lector de pantalla solo anuncia lo que cambia dentro. */}
      <div role="status" className={lugar}>
        {!actual?.error && contenido}
      </div>
      <div role="alert" className={lugar}>
        {actual?.error && contenido}
      </div>
    </Contexto>
  );
}
