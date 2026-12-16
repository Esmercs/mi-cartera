import type { Metadata } from "next";
import { Boton } from "@/componentes/controles";
import { TiraDeDias } from "@/componentes/tira-de-dias";
import { modoDePrueba } from "@/lib/datos/modo";
import { finDeQuincena, hoyEnMexico } from "@/lib/fechas";
import { entrarDePrueba } from "../acciones";
import { Formulario } from "./formulario";

export const metadata: Metadata = { title: "Entrar" };
export const dynamic = "force-dynamic";

export default function Entrar() {
  const hoy = hoyEnMexico();
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-10 px-5 py-12">
      <header>
        <TiraDeDias fin={finDeQuincena(hoy)} hoy={hoy} />
        <h1 className="mt-6 text-titulo leading-none font-semibold">Nuestra Quincena</h1>
        <p className="mt-3 text-suave">Lo que falta por pagar, lo que queda libre y lo que se deben.</p>
      </header>
      <Formulario />
      {modoDePrueba() && (
        <form action={entrarDePrueba} className="border-t border-linea pt-6">
          <p className="text-suave">Estás en modo de prueba, con datos inventados.</p>
          <div className="mt-3 flex gap-3">
            <Boton variante="borde" type="submit" name="quien" value="lalo">
              Ver como Lalo
            </Boton>
            <Boton variante="borde" type="submit" name="quien" value="ale">
              Ver como Ale
            </Boton>
          </div>
        </form>
      )}
    </main>
  );
}
