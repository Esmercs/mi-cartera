import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

/** Algo que se abre para ver más. */
export function Detalles({ titulo, children, className = "mt-8 border-t border-linea" }: { titulo: string; children: ReactNode; className?: string }) {
  return (
    <details className={`group ${className}`}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 text-lg font-semibold [&::-webkit-details-marker]:hidden">
        {titulo}
        <ChevronDown aria-hidden className="size-5 text-suave transition-transform group-open:rotate-180" />
      </summary>
      {children}
    </details>
  );
}
