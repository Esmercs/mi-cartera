import type { ReactNode } from "react";

/** Lo primero de cada pantalla, de orilla a orilla: dónde estás y el número que importa. */
export function Portada({ children }: { children: ReactNode }) {
  return (
    <div className="portada -mx-5 -mt-[calc(env(safe-area-inset-top)+1rem)] mb-6 rounded-b-4xl px-5 pt-[calc(env(safe-area-inset-top)+0.75rem)] pb-6 md:mx-0 md:mt-0 md:rounded-4xl md:px-8 md:pt-6 md:pb-8">
      {children}
    </div>
  );
}

/** La portada de una pantalla sin quincena. */
export function Titulo({ children, nota }: { children: ReactNode; nota?: ReactNode }) {
  return (
    <>
      <h1 className="mt-2 text-titulo leading-tight font-semibold">{children}</h1>
      {nota && <p className="mt-1 text-suave">{nota}</p>}
    </>
  );
}
