import type { Metadata } from "next";
import Link from "next/link";
import { Barra } from "@/componentes/barra";
import { Detalles } from "@/componentes/detalles";
import { CREDITO, dibujoDe, Icono, PROYECTO, TARJETA } from "@/componentes/icono";
import { PorMes } from "@/componentes/por-mes";
import { Portada, Titulo } from "@/componentes/portada";
import { analizar, CLAVES, rangoDe, type Estado, type Grupo, type Renglon } from "@/lib/analisis";
import { leerOpciones, ponerAlDia } from "@/lib/datos/leer";
import { llamar } from "@/lib/datos/llamar";
import type { DatosAnalisis } from "@/lib/datos/tipos";
import { pesos } from "@/lib/dinero";

export const metadata: Metadata = { title: "Análisis" };

const COMO_VA: Record<Estado, string> = { bien: "Va bien", cerca: "Se pasa un poco", pasado: "Se pasa" };
const COMO_VAN: Record<Estado, string> = { bien: "Van bien", cerca: "Se pasan un poco", pasado: "Se pasan" };

const dibujoDeRenglon = (r: Renglon) =>
  r.clave === "a_meses" ? TARJETA : r.clave === "creditos" ? CREDITO : r.clave === "proyectos" ? PROYECTO : dibujoDe(r.clave, r.nombre);

/** De mayor a menor: en qué se va, sin importar de qué grupo sea. */
function EnQueSeVa({ renglones }: { renglones: Renglon[] }) {
  const [mayor] = renglones;
  const lista = (algunos: Renglon[]) => (
    <ul className="flex flex-col gap-4">
      {algunos.map((r) => (
        <li key={r.clave} className="flex items-center gap-3">
          <Icono de={dibujoDeRenglon(r)} />
          <div className="min-w-0 flex-1">
            <p className="flex justify-between gap-3">
              <span className="font-medium">{r.nombre}</span>
              <span className="whitespace-nowrap">{pesos(r.monto)}</span>
            </p>
            <div aria-hidden className="mt-1.5 h-2 rounded-r-full bg-tinta" style={{ width: `${Math.max(1.5, (r.monto / mayor.monto) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
  return (
    <section aria-labelledby="en-que" className="mt-9">
      <h2 id="en-que" className="mb-4 text-xl font-semibold">
        En qué se va
      </h2>
      {lista(renglones.slice(0, 5))}
      {renglones.length > 5 && (
        <Detalles titulo="Ver lo demás" className="mt-2 [&>summary]:min-h-12 [&>summary]:text-base">
          {lista(renglones.slice(5))}
        </Detalles>
      )}
    </section>
  );
}

function Bloque({ g }: { g: Grupo }) {
  const soloDeudas = g.medido !== g.pct;
  return (
    <section aria-label={g.nombre} className="mt-6">
      <h3 className="flex items-baseline justify-between gap-3 text-lg font-semibold">
        {g.nombre} <span className="whitespace-nowrap">{pesos(g.monto)}</span>
      </h3>
      <p className="mb-3 text-suave">
        {g.que} Son {g.pct}% de lo que ganas{soloDeudas && `; las deudas, ${g.medido}%`}.
      </p>
      <Barra nombre={soloDeudas ? "Deudas" : g.nombre} pct={g.medido} tope={g.tope} alerta={g.estado !== "bien"} />
      <p className={`mt-3 ${g.estado === "bien" ? "" : "font-semibold text-alerta"}`}>
        {(soloDeudas ? COMO_VAN : COMO_VA)[g.estado]}: lo recomendado es hasta {g.tope}%.
      </p>
      {g.renglones.length > 0 && (
        <Detalles titulo="Ver de qué" className="[&>summary]:min-h-12 [&>summary]:text-base">
          <ul className="divide-y divide-linea border-t border-linea">
            {g.renglones.map((r) => (
              <li key={r.nombre} className="py-3">
                <p className="flex justify-between gap-3 font-medium">
                  <span>{r.nombre}</span>
                  <span className="whitespace-nowrap">{pesos(r.monto)}</span>
                </p>
                {r.detalle.map((d, i) => (
                  <p key={i} className="flex justify-between gap-3 text-suave">
                    <span>{d.concepto}</span>
                    <span className="whitespace-nowrap">{pesos(d.monto)}</span>
                  </p>
                ))}
              </li>
            ))}
          </ul>
        </Detalles>
      )}
    </section>
  );
}

export default async function Analisis({ searchParams }: PageProps<"/analisis">) {
  await ponerAlDia();
  const { hoy } = await leerOpciones();
  const rango = rangoDe((await searchParams).r, hoy);
  const datos = await llamar<DatosAnalisis>("analisis", { p_desde: rango.desde, p_hasta: rango.hasta });
  const { grupos, renglones, libre, consejos } = analizar(datos, rango.meses);

  return (
    <>
      <Portada>
        <Titulo nota={`Al mes y solo tu parte, contra los ${pesos(datos.ingreso)} que ganas.`}>Análisis</Titulo>
        <nav aria-label="Periodo" className="mt-4 flex flex-wrap gap-2">
          {CLAVES.map((c) => (
            <Link
              key={c}
              href={`/analisis?r=${c}`}
              scroll={false}
              aria-current={c === rango.clave ? "true" : undefined}
              className="flex min-h-11 items-center rounded-full border border-campo px-4 aria-[current]:border-tinta aria-[current]:bg-tinta aria-[current]:font-semibold aria-[current]:text-fondo"
            >
              {rangoDe(c, hoy).nombre}
            </Link>
          ))}
        </nav>

        <p className="mt-7 text-lg text-suave">{libre < 0 ? "Te faltan al mes" : "Te quedan sin comprometer al mes"}</p>
        <p className="mt-1 text-cifra">{pesos(Math.abs(libre))}</p>
      </Portada>

      {datos.por_mes.length > 1 && (
        <section aria-labelledby="por-mes">
          <h2 id="por-mes" className="text-xl font-semibold">
            Lo que salió cada mes
          </h2>
          <PorMes key={rango.clave} meses={datos.por_mes} />
        </section>
      )}

      {renglones.length > 0 && <EnQueSeVa renglones={renglones} />}

      <h2 className="mt-11 text-xl font-semibold">Contra lo recomendado</h2>
      {grupos.map((g) => (
        <Bloque key={g.nombre} g={g} />
      ))}

      {consejos.length > 0 && (
        <section aria-labelledby="consejos" className="mt-11">
          <h2 id="consejos" className="text-xl font-semibold">
            Qué puedes revisar
          </h2>
          <ul className="mt-2 divide-y divide-linea">
            {consejos.map((c) => (
              <li key={c.titulo} className="py-3.5">
                <p className="text-lg font-medium">{c.titulo}</p>
                <p className="mt-0.5 text-suave">{c.detalle}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
