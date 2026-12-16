import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { AgregarExtra, GastosExtra } from "@/componentes/extras";
import { FilaPago } from "@/componentes/fila-pago";
import { GraficaQuincena } from "@/componentes/grafica-quincena";
import { ListaPagado } from "@/componentes/lista-pagado";
import { Portada } from "@/componentes/portada";
import { RevisarVencidos } from "@/componentes/revisar-vencidos";
import { enQuincena, SelectorQuincena } from "@/componentes/selector-quincena";
import { leerQuincena } from "@/lib/datos/leer";
import { pesos } from "@/lib/dinero";
import { repartir } from "@/lib/grupos";
import { resumenInicio } from "@/lib/inicio";
import { fraseNeto } from "@/lib/nosotros";

export default async function Inicio({ searchParams }: PageProps<"/">) {
  const q = await leerQuincena((await searchParams).q);
  const { libre, falta, neto, filas } = resumenInicio(q);
  const pareja = q.pareja.nombre;
  const titulo = q.es_actual ? (libre < 0 ? "Te falta" : "Te queda libre") : q.fin < q.hoy ? "Te quedó libre" : "Te quedaría libre";

  return (
    <>
      <Portada>
        <SelectorQuincena ruta="/" q={q} />
        {/* Con la quincena en la clave: al cambiar, la gráfica se dibuja de nuevo. */}
        <GraficaQuincena key={q.fin} partes={repartir(q)} ingreso={q.ingreso} libre={libre} titulo={titulo} pareja={pareja} />
      </Portada>

      <div className="grid grid-cols-2 gap-3">
        <Link
          href={enQuincena("/nosotros", q.fin, q.hoy)}
          className="flex min-h-16 items-center justify-between gap-2 rounded-2xl bg-hundido px-4 py-2 text-lg leading-tight font-medium"
        >
          {fraseNeto(neto, pareja)}
          <ChevronRight aria-hidden className="size-5 shrink-0 text-suave" />
        </Link>
        <AgregarExtra fin={q.fin} />
      </div>

      <section aria-labelledby="toca" className="mt-8">
        <h2 id="toca" className="flex items-baseline justify-between gap-3 text-xl font-semibold">
          Toca pagar {falta > 0 && <span className="mr-10.5">{pesos(falta)}</span>}
        </h2>
        {filas.length ? (
          <ul className="mt-1 divide-y divide-linea">
            {filas.map((f) => (
              // Con el monto en la clave: si se paga una parte, la línea empieza de nuevo.
              <FilaPago key={`${f.clave}-${f.monto}`} fila={f} periodo={q.fin} pareja={pareja} />
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-suave">No queda nada por pagar en esta quincena.</p>
        )}
      </section>

      <GastosExtra extras={q.extras} />
      <ListaPagado pagado={q.pagado} pareja={pareja} />
      {q.es_actual && <RevisarVencidos yo={q.yo} vencidos={q.pendientes.filter((p) => p.vencido)} />}
    </>
  );
}
