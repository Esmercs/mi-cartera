import { ChevronDown, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { LineaDeCuenta, YaMePago } from "@/componentes/cuenta";
import { Diversion } from "@/componentes/diversion";
import { enQuincena, SelectorQuincena } from "@/componentes/selector-quincena";
import { leerQuincena } from "@/lib/datos/leer";
import type { Cuenta } from "@/lib/datos/tipos";
import { pesos } from "@/lib/dinero";
import { fraseNeto, nombreDeCuenta, resumenNosotros } from "@/lib/nosotros";

export const metadata: Metadata = { title: "Nosotros" };

function Lista({ cuentas, pareja }: { cuentas: Cuenta[]; pareja: string }) {
  return (
    <ul className="divide-y divide-linea">
      {cuentas.map((c) => (
        <li key={`${c.tipo}-${c.id}`} className="flex justify-between gap-3 py-3">
          <span>{nombreDeCuenta(c, pareja)}</span>
          <span>{pesos(c.acreedor === "yo" ? c.monto : -c.monto)}</span>
        </li>
      ))}
    </ul>
  );
}

export default async function Nosotros({ searchParams }: PageProps<"/nosotros">) {
  const q = await leerQuincena((await searchParams).q);
  const { neto, pendientes, proximas, saldadas } = resumenNosotros(q);
  const pareja = q.pareja.nombre;

  return (
    <>
      <SelectorQuincena ruta="/nosotros" q={q} />

      {neto === 0 ? (
        <p className="mt-10 text-titulo leading-tight font-semibold">Están a mano</p>
      ) : (
        <>
          <p className="mt-8 text-lg text-suave">{neto > 0 ? `${pareja} te debe` : `Le debes a ${pareja}`}</p>
          <p className="mt-1 text-cifra">{pesos(Math.abs(neto))}</p>
        </>
      )}
      {neto < 0 && <p className="mt-4 text-suave">{pareja} lo confirma cuando lo reciba.</p>}
      {neto === 0 && !pendientes.length && (
        <p className="mt-2 text-suave">No hay nada pendiente entre ustedes en esta quincena.</p>
      )}
      {neto >= 0 && pendientes.length > 0 && <YaMePago key={neto} periodo={q.fin} neto={neto} />}

      {q.anteriores && (
        <Link
          href={enQuincena("/nosotros", q.anteriores.fin, q.hoy)}
          className="mt-6 flex min-h-14 items-center justify-between gap-3 rounded-xl bg-hundido px-4 py-3 font-medium"
        >
          De quincenas anteriores: {fraseNeto(q.anteriores.neto, pareja)}
          <ChevronRight aria-hidden className="size-5 shrink-0 text-suave" />
        </Link>
      )}

      {pendientes.length > 0 && (
        <section aria-labelledby="desglose" className="mt-9">
          <h2 id="desglose" className="text-xl font-semibold">
            De dónde sale
          </h2>
          {pendientes.some((c) => c.acreedor === "yo") && pendientes.length > 1 && (
            <p className="mt-1 text-suave">Si {pareja} te pagó solo algo, toca el círculo de esa línea.</p>
          )}
          <ul className="mt-2 divide-y divide-linea">
            {pendientes.map((c) => (
              <LineaDeCuenta key={`${c.tipo}-${c.id}-${c.monto}`} c={c} periodo={q.fin} pareja={pareja} />
            ))}
          </ul>
        </section>
      )}

      {proximas.length > 0 && (
        <section aria-labelledby="proxima" className="mt-9">
          <h2 id="proxima" className="text-xl font-semibold">
            Para la próxima quincena
          </h2>
          <p className="mt-1 text-suave">Se deben cuando toque pagar la tarjeta. Todavía no suman.</p>
          <Lista cuentas={proximas} pareja={pareja} />
        </section>
      )}

      {saldadas.length > 0 && (
        <details className="group mt-8 border-t border-linea">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 text-lg font-semibold [&::-webkit-details-marker]:hidden">
            Ya saldado
            <ChevronDown aria-hidden className="size-5 text-suave transition-transform group-open:rotate-180" />
          </summary>
          <Lista cuentas={saldadas} pareja={pareja} />
          <Link href="/movimientos" className="flex min-h-12 items-center font-medium text-acento underline underline-offset-4">
            Deshacer desde Movimientos
          </Link>
        </details>
      )}

      <Diversion q={q} />
    </>
  );
}
