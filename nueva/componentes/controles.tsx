import { LoaderCircle } from "lucide-react";
import { useId, type ComponentProps } from "react";

const VARIANTES = {
  lleno: "bg-acento text-sobre-acento font-semibold",
  borde: "border border-campo text-tinta font-medium",
  texto: "text-acento font-medium underline decoration-1 underline-offset-4",
};

export function Boton({
  variante = "lleno",
  ocupado = false,
  className = "",
  children,
  ...resto
}: ComponentProps<"button"> & { variante?: keyof typeof VARIANTES; ocupado?: boolean }) {
  return (
    <button
      type="button"
      // No se desactiva: perdería el foco. Quien lo usa ignora el segundo toque.
      aria-disabled={ocupado || undefined}
      className={`min-h-12 cursor-pointer rounded-xl px-5 text-center active:opacity-80 aria-disabled:opacity-70 ${VARIANTES[variante]} ${className}`}
      {...resto}
    >
      {ocupado && <LoaderCircle aria-hidden className="mr-2 inline size-5 align-[-0.25em] motion-safe:animate-spin" />}
      {children}
    </button>
  );
}

export function Campo({
  etiqueta,
  error,
  ayuda,
  className = "",
  ...resto
}: ComponentProps<"input"> & { etiqueta: string; error?: string; ayuda?: string }) {
  const id = useId();
  const nota = error ?? ayuda;
  return (
    <div className={className}>
      <label htmlFor={id} className="block font-medium">
        {etiqueta}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={nota ? `${id}-nota` : undefined}
        className="mt-1.5 block h-12 w-full rounded-xl border border-campo bg-fondo px-3.5 aria-invalid:border-2 aria-invalid:border-alerta"
        {...resto}
      />
      {nota && (
        <p id={`${id}-nota`} className={`mt-1.5 ${error ? "text-alerta" : "text-suave"}`}>
          {nota}
        </p>
      )}
    </div>
  );
}

/** Una opción de un grupo en el que solo se elige una. */
export function Opcion({ children, nota, ...resto }: ComponentProps<"input"> & { nota?: string }) {
  const id = useId();
  return (
    <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-campo px-4 py-2.5 has-checked:border-2 has-checked:border-tinta has-checked:bg-hundido">
      <input
        type="radio"
        aria-labelledby={`${id}-t`}
        aria-describedby={nota ? `${id}-n` : undefined}
        className="size-5 shrink-0 accent-tinta"
        {...resto}
      />
      <span>
        <span id={`${id}-t`} className="font-medium">
          {children}
        </span>
        {nota && (
          <span id={`${id}-n`} className="block text-suave">
            {nota}
          </span>
        )}
      </span>
    </label>
  );
}

/** Una lista desplegable. `enLinea` la deja discreta, junto a su nombre. */
export function Lista<T extends string>({
  etiqueta,
  opciones,
  enLinea = false,
  ...resto
}: ComponentProps<"select"> & { etiqueta: string; opciones: [T, string][]; enLinea?: boolean }) {
  const id = useId();
  return (
    <div className={enLinea ? "mt-1 flex items-center gap-2 text-suave" : ""}>
      <label htmlFor={id} className={enLinea ? "" : "block font-medium"}>
        {etiqueta}
      </label>
      <select
        id={id}
        className={
          enLinea
            ? "field-sizing-content h-11 cursor-pointer bg-fondo font-medium text-tinta underline decoration-campo underline-offset-4"
            : "mt-1.5 block h-12 w-full cursor-pointer rounded-xl border border-campo bg-fondo px-3"
        }
        {...resto}
      >
        {opciones.map(([v, nombre]) => (
          <option key={v} value={v}>
            {nombre}
          </option>
        ))}
      </select>
    </div>
  );
}
