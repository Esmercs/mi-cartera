"use client";

import { Boton } from "@/componentes/controles";

export default function ErrorDePantalla({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-[70dvh] max-w-sm flex-col items-start justify-center gap-4 px-5">
      <h1 className="text-xl font-semibold">No se pudo abrir esta pantalla.</h1>
      <p className="text-suave">Tus datos están guardados. Revisa tu conexión y vuelve a intentar.</p>
      <Boton onClick={() => reset()}>Volver a intentar</Boton>
    </main>
  );
}
