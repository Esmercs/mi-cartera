import type { Metadata } from "next";
import { Barra } from "@/componentes/barra";
import { BotonQuitar } from "@/componentes/formulario";
import { Portada } from "@/componentes/portada";
import { Abonar } from "@/componentes/proyectos/abonar";
import { BotonProyecto } from "@/componentes/proyectos/hoja-proyecto";
import { Volver, YaNoEsta } from "@/componentes/volver";
import { leerOpciones } from "@/lib/datos/leer";
import { llamar } from "@/lib/datos/llamar";
import type { Proyecto } from "@/lib/datos/tipos";
import { pesos } from "@/lib/dinero";
import { dia } from "@/lib/fechas";
import { ritmo } from "@/lib/proyectos";

export const metadata: Metadata = { title: "Proyecto" };
const TODOS = { href: "/proyectos", a: "Proyectos" };

export default async function UnProyecto({ params }: PageProps<"/proyectos/[id]">) {
  const { id } = await params;
  const [proyectos, { hoy }] = await Promise.all([llamar<Proyecto[]>("proyectos"), leerOpciones()]);
  const p = proyectos.find((x) => x.id === id);
  if (!p) return <YaNoEsta {...TODOS} />;

  const { falta, alMes } = ritmo(p, hoy);
  return (
    <>
      <Portada>
        <Volver {...TODOS} />
        <h1 className="mt-1 text-titulo leading-tight font-semibold">{p.nombre}</h1>
        <p className="mt-5 text-lg text-suave">{p.compartido ? "Llevan" : "Llevas"}</p>
        <p className="mt-1 text-cifra">{pesos(p.abonado)}</p>
        <p className="mt-2 mb-4 text-lg">de {pesos(p.costo)}</p>
        <Barra nombre={p.nombre} pct={Math.min(100, Math.floor((p.abonado / p.costo) * 100))} color="bg-ahorro" />
        <p className="mt-4">
          {falta === 0
            ? "Ya está completo."
            : alMes !== null
              ? `Para llegar al ${dia(p.fecha!)} faltan ${pesos(alMes)} al mes.`
              : `Faltan ${pesos(falta)}${p.fecha ? `. La fecha era el ${dia(p.fecha)}` : ""}.`}
        </p>
        {p.notas && <p className="mt-2 text-suave">{p.notas}</p>}
        <div className="mt-5 flex flex-wrap gap-3">
          <Abonar p={p} />
          {p.mio && <BotonProyecto p={p} />}
        </div>
      </Portada>

      <section aria-labelledby="abonos" className="mt-9">
        <h2 id="abonos" className="text-xl font-semibold">
          Abonos
        </h2>
        {p.abonos.length > 0 ? (
          <ul className="mt-2 divide-y divide-linea">
            {p.abonos.map((a) => (
              <li key={a.id} className="py-3">
                <p className="flex justify-between gap-3 text-lg">
                  <span className="font-medium">{a.nota ?? "Abono"}</span>
                  <span className="whitespace-nowrap">{pesos(a.monto)}</span>
                </p>
                <p className="text-suave">
                  {p.compartido && `${a.quien}, `}
                  {dia(a.fecha)}
                </p>
                {(a.comprobante || a.mio) && (
                  <div className="flex items-center gap-6">
                    {a.comprobante && (
                      <a
                        href={`/comprobante/${a.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="flex min-h-11 items-center font-medium text-acento underline decoration-1 underline-offset-4"
                      >
                        Ver el comprobante
                      </a>
                    )}
                    {a.mio && (
                      <BotonQuitar quitar={{ que: "abono", id: a.id }} nombre={`Quitar el abono de ${pesos(a.monto)}`}>
                        Quitar
                      </BotonQuitar>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-suave">Todavía no hay ninguno.</p>
        )}
      </section>
    </>
  );
}
