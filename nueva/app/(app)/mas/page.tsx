import { ChartColumn, ChevronRight, History, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { guardarIngresoAccion } from "@/app/acciones";
import { salir } from "@/app/(auth)/acciones";
import { CambiarMonto } from "@/componentes/cambiar-monto";
import { Boton } from "@/componentes/controles";
import { DE_GRUPO, Icono, PROYECTO } from "@/componentes/icono";
import { Portada, Titulo } from "@/componentes/portada";
import { leerQuincena } from "@/lib/datos/leer";
import type { GrupoGasto } from "@/lib/datos/tipos";
import { pesos } from "@/lib/dinero";

export const metadata: Metadata = { title: "Más" };

const PANTALLAS: [string, string, string, LucideIcon, GrupoGasto?][] = [
  ["Gastos fijos", "/fijos", "La renta, la luz y todo lo que se repite", DE_GRUPO.fijos, "fijos"],
  ["Proyectos", "/proyectos", "Para lo que están juntando", PROYECTO, "ahorro"],
  ["Análisis", "/analisis", "En qué se va tu dinero", ChartColumn, "gastos"],
  ["Movimientos", "/movimientos", "Lo que hiciste aquí, para corregirlo o deshacerlo", History],
];

export default async function Mas() {
  const q = await leerQuincena(undefined);
  return (
    <>
      <Portada>
        <Titulo nota={`Entraste como ${q.yo === "lalo" ? "Lalo" : "Ale"}`}>Más</Titulo>
      </Portada>

      <ul className="divide-y divide-linea">
        {PANTALLAS.map(([nombre, ruta, que, dibujo, grupo]) => (
          <li key={ruta}>
            <Link href={ruta} aria-describedby={`que-${ruta}`} aria-label={nombre} className="flex min-h-18 items-center gap-3 py-3">
              <Icono de={dibujo} grupo={grupo} />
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

      <form action={salir} className="mt-8">
        <Boton variante="borde" type="submit">
          Salir
        </Boton>
      </form>
    </>
  );
}
