import type { Metadata } from "next";
import Link from "next/link";
import { FilaMovimiento } from "@/componentes/movimiento";
import { Portada, Titulo } from "@/componentes/portada";
import { llamar } from "@/lib/datos/llamar";
import type { Movimiento } from "@/lib/datos/tipos";

export const metadata: Metadata = { title: "Movimientos" };

const PASO = 50;
const TOPE = 500;

export default async function Movimientos({ searchParams }: PageProps<"/movimientos">) {
  const { ver } = await searchParams;
  const cuantos = Math.min(Math.max(Number(ver) || PASO, PASO), TOPE);
  const lista = await llamar<Movimiento[]>("movimientos", { p_limite: Math.trunc(cuantos) });
  return (
    <>
      <Portada>
        <Titulo nota="Lo que registraste, pagaste, confirmaste o cambiaste.">Movimientos</Titulo>
      </Portada>
      {lista.length ? (
        <ul className="divide-y divide-linea">
          {lista.map((m) => (
            <FilaMovimiento key={m.op} m={m} />
          ))}
        </ul>
      ) : (
        <p className="mt-8">Todavía no hay nada. Lo que registres con el botón + aparece aquí.</p>
      )}
      {lista.length === cuantos && cuantos < TOPE && (
        <Link
          href={`/movimientos?ver=${cuantos + PASO}`}
          scroll={false}
          className="mt-4 flex min-h-12 items-center font-medium text-acento underline underline-offset-4"
        >
          Ver más
        </Link>
      )}
    </>
  );
}
