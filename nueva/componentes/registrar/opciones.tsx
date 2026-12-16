"use client";

import { useId } from "react";

/** Un grupo de fichas en el que se elige una. Si solo hay una opción, no pregunta. */
export function Fichas<T extends string>({
  titulo,
  valor,
  opciones,
  onElegir,
}: {
  titulo: string;
  valor: T;
  opciones: [T, string][];
  onElegir: (valor: T) => void;
}) {
  const grupo = useId();
  if (opciones.length < 2) return null;
  return (
    <fieldset>
      <legend className="font-medium">{titulo}</legend>
      <div className="mt-2 flex flex-wrap gap-x-1.5 gap-y-2">
        {opciones.map(([v, nombre]) => (
          <label
            key={v}
            className="relative flex min-h-11 items-center rounded-full border border-campo px-3 has-checked:border-tinta has-checked:bg-tinta has-checked:font-semibold has-checked:text-fondo has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-acento"
          >
            <input
              type="radio"
              name={grupo}
              checked={v === valor}
              onChange={() => onElegir(v)}
              className="absolute inset-0 size-full cursor-pointer appearance-none rounded-full outline-none"
            />
            {nombre}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
