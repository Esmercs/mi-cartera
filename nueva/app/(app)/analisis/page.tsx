import type { Metadata } from "next";
import Link from "next/link";
import { Barra } from "@/componentes/barra";
import { Detalles } from "@/componentes/detalles";
import { analizar, CLAVES, rangoDe, type Estado, type Grupo } from "@/lib/analisis";
import { leerOpciones, ponerAlDia } from "@/lib/datos/leer";
import { llamar } from "@/lib/datos/llamar";
import type { DatosAnalisis } from "@/lib/datos/tipos";
import { pesos } from "@/lib/dinero";
import { mesYAnio } from "@/lib/fechas";

export const metadata: Metadata = { title: "Análisis" };

const COMO_VA: Record<Estado, string> = { bien: "Va bien", cerca: "Se pasa un poco", pasado: "Se pasa" };
const COMO_VAN: Record<Estado, string> = { bien: "Van bien", cerca: "Se pasan un poco", pasado: "Se pasan" };
const mayuscula = (t: string) => t[0].toUpperCase() + t.slice(1);

function Bloque({ g }: { g: Grupo }) {
  const soloDeudas = g.medido !== g.pct;
  return (
    <section aria-label={g.nombre} className="mt-9">
      <h2 className="flex items-baseline justify-between gap-3 text-xl font-semibold">
        {g.nombre} <span className="whitespace-nowrap">{pesos(g.monto)}</span>
      </h2>
      <p className="mb-3 text-suave">
        {g.pct}% de lo que ganas{soloDeudas && `. Las deudas son ${g.medido}%`}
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
  const { grupos, libre, consejos } = analizar(datos, rango.meses);
  const mayor = Math.max(...datos.por_mes.map((m) => m.monto), 1);

  return (
    <>
      <h1 className="text-titulo leading-tight font-semibold">Análisis</h1>
      <p className="mt-1 text-suave">
        Al mes y solo tu parte, contra los {pesos(datos.ingreso)} que ganas.
      </p>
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

      {datos.por_mes.length > 1 && (
        <section aria-labelledby="por-mes" className="mt-11">
          <h2 id="por-mes" className="text-xl font-semibold">
            Lo que salió cada mes
          </h2>
          <ul className="mt-3 flex flex-col gap-3">
            {datos.por_mes.map((m) => (
              <li key={m.mes}>
                <p className="flex justify-between gap-3">
                  <span>{mayuscula(mesYAnio(`${m.mes}-01`))}</span>
                  <span className="whitespace-nowrap">{pesos(m.monto)}</span>
                </p>
                <div aria-hidden className="mt-1 h-2.5 rounded-r-sm bg-tinta" style={{ width: `${(m.monto / mayor) * 100}%` }} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
