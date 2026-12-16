import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import type { Quincena } from "@/lib/datos/tipos";
import { etiquetaQuincena, finDeQuincena, moverQuincena } from "@/lib/fechas";
import { TiraDeDias } from "./tira-de-dias";

const FLECHA = "flex size-12 shrink-0 items-center justify-center rounded-full text-suave";

/** La dirección de una pantalla en esa quincena. La de hoy no se escribe, para que siga siendo la de hoy. */
export const enQuincena = (ruta: string, fin: string, hoy: string) =>
  fin === finDeQuincena(hoy) ? ruta : `${ruta}?q=${fin}`;

export function SelectorQuincena({ ruta, q: { fin, hoy, es_actual } }: { ruta: string; q: Quincena }) {
  return (
    <header>
      <div className="flex items-center justify-between">
        <Link href={enQuincena(ruta, moverQuincena(fin, -1), hoy)} aria-label="Quincena anterior" className={`${FLECHA} -ml-3`}>
          <ChevronLeft aria-hidden className="size-6" />
        </Link>
        <h1 className="text-center text-lg font-semibold">{etiquetaQuincena(fin)}</h1>
        <Link href={enQuincena(ruta, moverQuincena(fin, 1), hoy)} aria-label="Quincena siguiente" className={`${FLECHA} -mr-3`}>
          <ChevronRight aria-hidden className="size-6" />
        </Link>
      </div>
      <div className="mt-2">
        <TiraDeDias fin={fin} hoy={hoy} />
      </div>
      {!es_actual && (
        <p className="mt-2 flex items-center justify-between gap-3 text-suave">
          {fin < hoy ? "Esta quincena ya pasó." : "Esta quincena todavía no empieza."}
          <Link href={ruta} className="flex min-h-11 items-center font-medium text-acento underline underline-offset-4">
            Ir a la de hoy
          </Link>
        </p>
      )}
    </header>
  );
}
