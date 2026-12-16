"use client";

import { CreditCard, House, Menu as Mas, Plus, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const EN_MAS = ["/mas", "/movimientos", "/fijos", "/proyectos", "/analisis"];

const CASILLA =
  "flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl text-menu md:w-full md:flex-none md:flex-row md:justify-start md:gap-3 md:px-4 md:text-base";

function Enlace({ href, nombre, icono: Icono, aqui }: { href: string; nombre: string; icono: LucideIcon; aqui: boolean }) {
  return (
    <Link
      href={href}
      aria-current={aqui ? "page" : undefined}
      className={`${CASILLA} ${aqui ? "font-semibold text-tinta" : "text-suave"}`}
    >
      <span aria-hidden className={`flex h-8 w-14 items-center justify-center rounded-full md:w-10 ${aqui ? "bg-hundido" : ""}`}>
        <Icono className="size-6" strokeWidth={aqui ? 2.2 : 1.8} />
      </span>
      {nombre}
    </Link>
  );
}

export function Menu({ onRegistrar }: { onRegistrar: () => void }) {
  const ruta = usePathname();
  return (
    <nav
      aria-label="Menú"
      className="fixed inset-x-0 bottom-0 z-10 border-t border-linea bg-fondo pb-[env(safe-area-inset-bottom)] md:inset-y-0 md:right-auto md:w-60 md:border-t-0 md:border-r md:p-4"
    >
      <div className="mx-auto flex max-w-lg items-center px-1 py-1 md:flex-col md:gap-1 md:p-0">
        <Enlace href="/" nombre="Inicio" icono={House} aqui={ruta === "/"} />
        <Enlace href="/nosotros" nombre="Nosotros" icono={Users} aqui={ruta.startsWith("/nosotros")} />
        <div className="flex flex-1 justify-center md:order-first md:mb-4 md:w-full md:flex-none">
          <button
            type="button"
            onClick={onRegistrar}
            aria-label="Registrar un gasto"
            className="flex size-14 cursor-pointer items-center justify-center gap-2 rounded-full bg-acento text-sobre-acento active:opacity-80 md:h-12 md:w-full md:rounded-xl"
          >
            <Plus aria-hidden className="size-7 md:size-5" strokeWidth={2.4} />
            <span aria-hidden className="hidden font-semibold md:inline">
              Registrar
            </span>
          </button>
        </div>
        <Enlace href="/tarjetas" nombre="Tarjetas" icono={CreditCard} aqui={ruta.startsWith("/tarjetas")} />
        <Enlace href="/mas" nombre="Más" icono={Mas} aqui={EN_MAS.some((r) => ruta.startsWith(r))} />
      </div>
    </nav>
  );
}
