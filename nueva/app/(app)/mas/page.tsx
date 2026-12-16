import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { guardarIngresoAccion } from "@/app/acciones";
import { salir } from "@/app/(auth)/acciones";
import { CambiarMonto } from "@/componentes/cambiar-monto";
import { Boton } from "@/componentes/controles";
import { leerQuincena } from "@/lib/datos/leer";
import { pesos } from "@/lib/dinero";

export const metadata: Metadata = { title: "Más" };

const PANTALLAS = [
  ["Gastos fijos", "/fijos", "La renta, la luz y todo lo que se repite"],
  ["Proyectos", "/proyectos", "Para lo que están juntando"],
  ["Análisis", "/analisis", "En qué se va tu dinero"],
  ["Movimientos", "/movimientos", "Lo que hiciste aquí, para corregirlo o deshacerlo"],
];

export default async function Mas() {
  const q = await leerQuincena(undefined);
  return (
    <>
      <h1 className="text-titulo leading-tight font-semibold">Más</h1>

      <ul className="mt-8 divide-y divide-linea border-y border-linea">
        {PANTALLAS.map(([nombre, ruta, que]) => (
          <li key={ruta}>
            <Link href={ruta} aria-describedby={`que-${ruta}`} aria-label={nombre} className="flex min-h-18 items-center gap-3 py-3">
              <span className="flex-1">
                <span className="block text-lg font-medium">{nombre}</span>
                <span id={`que-${ruta}`} className="block text-suave">
                  {que}
                </span>
              </span>
              <ChevronRight aria-hidden className="size-5 shrink-0 text-suave" />
            </Link>
          </li>
        ))}
      </ul>

      <section aria-labelledby="ingreso" className="mt-8">
        <h2 id="ingreso" className="text-xl font-semibold">
          Tu ingreso
        </h2>
        <div className="mt-1 flex items-center justify-between gap-3">
          <p className="text-lg">{pesos(q.ingreso)} por quincena</p>
          <CambiarMonto
            titulo="Cambiar tu ingreso"
            boton="Cambiar"
            etiqueta="¿Cuánto ganas al mes?"
            ayuda="También cambia cuánto le toca a cada quien de lo que comparten."
            actual={q.ingreso * 2}
            accion={guardarIngresoAccion}
            listo="Ingreso al mes"
          />
        </div>
      </section>

      <form action={salir} className="mt-8 flex items-center justify-between gap-3">
        <p className="text-suave">Entraste como {q.yo === "lalo" ? "Lalo" : "Ale"}</p>
        <Boton variante="borde" type="submit">
          Salir
        </Boton>
      </form>
    </>
  );
}
