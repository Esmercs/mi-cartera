"use client";

import type { ReactNode } from "react";
import { ProveedorDeAvisos } from "./aviso";
import { Menu } from "./menu";

/** Lo que rodea a todas las pantallas. */
export function Marco({ children }: { children: ReactNode }) {
  return (
    <ProveedorDeAvisos>
      <Menu onRegistrar={() => {}} />
      <div className="md:pl-60">
        <main className="mx-auto w-full max-w-xl px-5 pt-[calc(env(safe-area-inset-top)+1rem)] pb-[calc(env(safe-area-inset-bottom)+7rem)] md:pt-10 md:pb-16">
          {children}
        </main>
      </div>
    </ProveedorDeAvisos>
  );
}
