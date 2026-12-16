import type { Viewport } from "next";
import { salir } from "@/app/(auth)/acciones";
import { Boton } from "@/componentes/controles";
import { Marco } from "@/componentes/marco";
import { leerOpciones } from "@/lib/datos/leer";
import type { Opciones } from "@/lib/datos/tipos";
import { mensajeDeError } from "@/lib/errores";

// La barra del teléfono sigue el color de la portada.
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#15332a" },
    { media: "(prefers-color-scheme: dark)", color: "#17332a" },
  ],
};

export default async function Layout({ children }: LayoutProps<"/">) {
  let opciones: Opciones;
  try {
    opciones = await leerOpciones();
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
