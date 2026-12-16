import type { Metadata } from "next";
import { BotonProyecto } from "@/componentes/proyectos/hoja-proyecto";
import { ListaProyectos } from "@/componentes/proyectos/lista";
import { llamar } from "@/lib/datos/llamar";
import type { Proyecto } from "@/lib/datos/tipos";

export const metadata: Metadata = { title: "Proyectos" };

export default async function Proyectos() {
  const proyectos = await llamar<Proyecto[]>("proyectos");
  return (
    <>
      <h1 className="text-titulo leading-tight font-semibold">Proyectos</h1>
      {proyectos.length > 0 ? (
        <ListaProyectos proyectos={proyectos} />
      ) : (
        <p className="mt-4">Aquí van las cosas para las que quieren juntar dinero.</p>
      )}
      <div className="mt-6">
        <BotonProyecto />
      </div>
    </>
  );
}
