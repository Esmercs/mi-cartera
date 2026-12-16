"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Una hoja que sube desde abajo en el celular y queda al centro en la computadora. */
export function Hoja({
  titulo,
  onCerrar,
  completa = false,
  children,
}: {
  titulo: string;
  onCerrar: () => void;
  /** Ocupa toda la pantalla del celular, para que el teclado no tape nada. */
  completa?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();

  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    d.querySelector<HTMLElement>("[data-foco]")?.focus();
    return () => d.close();
  }, []);

  // Fuera de donde se abrió: dentro de la portada heredaría sus colores.
  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onCerrar();
      }}
      // Un toque fuera la cierra, salvo en la completa: ahí se perdería lo escrito.
      onClick={(e) => !completa && e.target === e.currentTarget && onCerrar()}
      className={`hoja ${completa ? "hoja-completa" : ""}`}
    >
      <div className="px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+1.5rem)]">
        <header className="flex items-center justify-between gap-3">
          <h2 id={id} className="text-xl font-semibold">
            {titulo}
          </h2>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar"
            className="-mr-3 flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-full"
          >
            <X aria-hidden className="size-6" />
          </button>
        </header>
        {children}
      </div>
    </dialog>,
    document.body,
  );
}
