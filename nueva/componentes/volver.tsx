import { ChevronLeft } from "lucide-react";
import Link from "next/link";

export function Volver({ href, a }: { href: string; a: string }) {
  return (
    <Link href={href} aria-label={`Volver a ${a}`} className="-ml-2 flex min-h-11 w-fit items-center gap-1 pr-3 font-medium text-suave">
      <ChevronLeft aria-hidden className="size-5" />
      {a}
    </Link>
  );
}

/** Se quitó, o la dirección no es de algo mío. */
export function YaNoEsta(destino: { href: string; a: string }) {
  return (
    <>
      <Volver {...destino} />
      <p className="mt-8 text-xl font-semibold">Eso ya no está.</p>
      <p className="mt-2 text-suave">Puede que se haya quitado. Si fue sin querer, deshazlo en Movimientos.</p>
    </>
  );
}
