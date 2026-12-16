import { Check } from "lucide-react";

/** El círculo que se toca para pagar o confirmar. Lleno y con palomita mientras se guarda. */
export function Circulo({
  nombre,
  marcado,
  onClick,
}: {
  nombre: string;
  marcado: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={marcado}
      aria-label={nombre}
      onClick={onClick}
      className="group -mr-2.5 flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-full"
    >
      <span className="flex size-7 items-center justify-center rounded-full border-2 border-acento text-sobre-acento transition-colors duration-150 group-aria-pressed:bg-acento">
        <Check aria-hidden strokeWidth={3} className="size-4 opacity-0 group-aria-pressed:opacity-100" />
      </span>
    </button>
  );
}
