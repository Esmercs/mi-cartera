"use client";

import { useRouter } from "next/navigation";
import { createContext, use, useCallback, useEffect, useState, type ReactNode } from "react";
import type { Fijo, Opciones, Registro } from "@/lib/datos/tipos";
import { ProveedorDeAvisos } from "./aviso";
import { Menu } from "./menu";
import { HojaRegistro } from "./registrar/hoja";

type Pedido = { inicial?: Registro; corrige?: string; fijo?: Fijo; seRepite?: boolean; quincena?: string };
const Contexto = createContext<(p: Pedido) => void>(() => {});
/** Abre la hoja del botón +: vacía, para una quincena, o con un registro o un gasto fijo para cambiarlo. */
export const useRegistrar = () => use(Contexto);

const ContextoOpciones = createContext<Opciones | null>(null);
/** Hoy, mis tarjetas y con quién comparto. */
export const useOpciones = () => use(ContextoOpciones)!;

/** Lo que rodea a todas las pantallas. */
export function Marco({ opciones, children }: { opciones: Opciones; children: ReactNode }) {
  const router = useRouter();
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const registrar = useCallback((p: Pedido) => setPedido(p), []);

  // Instalada, la app se queda abierta días. Al volver a ella se pone al día.
  useEffect(() => {
    const alVolver = () => document.visibilityState === "visible" && router.refresh();
    document.addEventListener("visibilitychange", alVolver);
    return () => document.removeEventListener("visibilitychange", alVolver);
  }, [router]);

  return (
    <ProveedorDeAvisos>
      <ContextoOpciones value={opciones}>
      <Contexto value={registrar}>
        <Menu onRegistrar={() => registrar({})} />
        <div className="md:pl-60">
          <main className="mx-auto w-full max-w-xl px-5 pt-[calc(env(safe-area-inset-top)+1rem)] pb-[calc(env(safe-area-inset-bottom)+7rem)] md:pt-10 md:pb-16">
            {children}
          </main>
        </div>
        {pedido && <HojaRegistro {...pedido} opciones={opciones} onCerrar={() => setPedido(null)} />}
      </Contexto>
      </ContextoOpciones>
    </ProveedorDeAvisos>
  );
}
