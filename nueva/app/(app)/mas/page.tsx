import { ChevronRight, ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { guardarIngresoAccion } from "@/app/acciones";
import { salir } from "@/app/(auth)/acciones";
import { CambiarMonto } from "@/componentes/cambiar-monto";
import { Boton } from "@/componentes/controles";
import { APP_ANTERIOR } from "@/lib/app-anterior";
import { leerQuincena } from "@/lib/datos/leer";
import { pesos } from "@/lib/dinero";

export const metadata: Metadata = { title: "Más" };

const ANTERIORES = [
  ["Gastos fijos", "gastos-fijos"],
  ["Proyectos", "proyectos"],
  ["Análisis", "analisis"],
];
const RENGLON = "flex min-h-14 items-center justify-between gap-3 text-lg";

export default async function Mas() {
  const q = await leerQuincena(undefined);
  return (
    <>
      <h1 className="text-titulo leading-tight font-semibold">Más</h1>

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

      <ul className="mt-8 divide-y divide-linea border-y border-linea">
        <li>
          <Link href="/movimientos" className={RENGLON}>
            Movimientos
            <ChevronRight aria-hidden className="size-5 text-suave" />
          </Link>
        </li>
        {ANTERIORES.map(([nombre, ruta]) => (
          <li key={ruta}>
            <a href={`${APP_ANTERIOR}/${ruta}`} target="_blank" rel="noreferrer" className={RENGLON}>
              <span>
                {nombre} <span className="text-base text-suave">(app anterior)</span>
              </span>
              <ExternalLink aria-hidden className="size-5 text-suave" />
            </a>
          </li>
        ))}
      </ul>

      <form action={salir} className="mt-8 flex items-center justify-between gap-3">
        <p className="text-suave">Entraste como {q.yo === "lalo" ? "Lalo" : "Ale"}</p>
        <Boton variante="borde" type="submit">
          Salir
        </Boton>
      </form>
    </>
  );
}
