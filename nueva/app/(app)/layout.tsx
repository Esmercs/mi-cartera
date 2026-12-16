import { salir } from "@/app/(auth)/acciones";
import { Boton } from "@/componentes/controles";
import { Marco } from "@/componentes/marco";
import { llamar } from "@/lib/datos/llamar";
import type { Opciones } from "@/lib/datos/tipos";
import { mensajeDeError } from "@/lib/errores";

export default async function Layout({ children }: LayoutProps<"/">) {
  let opciones: Opciones;
  try {
    opciones = await llamar<Opciones>("opciones_registro");
  } catch (e) {
    if (!(e instanceof Error) || e.message !== "NQ_SIN_ACCESO") throw e;
    return (
      <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-start justify-center gap-6 px-5">
        <p className="text-xl font-semibold">{mensajeDeError(e)}</p>
        <form action={salir}>
          <Boton variante="borde" type="submit">
            Salir
          </Boton>
        </form>
      </main>
    );
  }
  return <Marco opciones={opciones}>{children}</Marco>;
}
