import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { FilaPago } from "@/componentes/fila-pago";
import { ListaPagado } from "@/componentes/lista-pagado";
import { RevisarVencidos } from "@/componentes/revisar-vencidos";
import { enQuincena, SelectorQuincena } from "@/componentes/selector-quincena";
import { leerQuincena } from "@/lib/datos/leer";
import { pesos } from "@/lib/dinero";
import { resumenInicio } from "@/lib/inicio";
import { fraseNeto } from "@/lib/nosotros";

export default async function Inicio({ searchParams }: PageProps<"/">) {
  const q = await leerQuincena((await searchParams).q);
  const { libre, falta, neto, filas } = resumenInicio(q);
  const pareja = q.pareja.nombre;
  const titulo = q.es_actual
    ? libre < 0
      ? "Te falta esta quincena"
      : "Te queda libre esta quincena"
    : q.fin < q.hoy
      ? "Te quedó libre"
      : "Te quedaría libre";

  return (
    <>
      <SelectorQuincena ruta="/" q={q} />

      <p className="mt-8 text-lg text-suave">{titulo}</p>
      <p className="mt-1 text-cifra">{pesos(libre)}</p>

      <Link
        href={enQuincena("/nosotros", q.fin, q.hoy)}
        className="mt-6 flex min-h-14 items-center justify-between gap-3 rounded-xl bg-hundido px-4 text-lg font-medium"
      >
        {fraseNeto(neto, pareja)}
        <ChevronRight aria-hidden className="size-5 text-suave" />
      </Link>

      <section aria-labelledby="toca" className="mt-9">
        <h2 id="toca" className="flex items-baseline justify-between gap-3 text-xl font-semibold">
          Toca pagar {falta > 0 && <span className="mr-7">{pesos(falta)}</span>}
        </h2>
        {filas.length ? (
          <ul className="mt-2 divide-y divide-linea">
            {filas.map((f) => (
              // Con el monto en la clave: si se paga una parte, la línea empieza de nuevo.
              <FilaPago key={`${f.clave}-${f.monto}`} fila={f} periodo={q.fin} pareja={pareja} />
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-suave">No queda nada por pagar en esta quincena.</p>
        )}
      </section>

      <ListaPagado pagado={q.pagado} pareja={pareja} />
      {q.es_actual && <RevisarVencidos yo={q.yo} vencidos={q.pendientes.filter((p) => p.vencido)} />}
    </>
  );
}
