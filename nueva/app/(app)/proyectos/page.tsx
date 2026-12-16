import type { Metadata } from "next";
import { BotonProyecto } from "@/componentes/proyectos/hoja-proyecto";
import { Portada, Titulo } from "@/componentes/portada";
import { ListaProyectos } from "@/componentes/proyectos/lista";
import { llamar } from "@/lib/datos/llamar";
import type { Proyecto } from "@/lib/datos/tipos";

export const metadata: Metadata = { title: "Proyectos" };

export default async function Proyectos() {
  const proyectos = await llamar<Proyecto[]>("proyectos");
  return (
    <>
      <Portada>
        <Titulo nota="Las cosas para las que están juntando dinero.">Proyectos</Titulo>
      </Portada>
      {proyectos.length > 0 ? (
        <ListaProyectos proyectos={proyectos} />
      ) : (
        <p>Agrega el primero: unas vacaciones, un mueble, un fondo para imprevistos.</p>
      )}
      <div className="mt-6">
        <BotonProyecto />
      </div>
    </>
  );
}
