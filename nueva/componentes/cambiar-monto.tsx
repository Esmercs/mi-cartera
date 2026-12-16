"use client";

import { useState } from "react";
import type { Respuesta } from "@/app/acciones";
import { leerMonto, pesos } from "@/lib/dinero";
import { useAviso } from "./aviso";
import { Boton, Campo } from "./controles";
import { Hoja } from "./hoja";
import { useAccion } from "./usar-accion";

interface Props {
  /** Qué dice el botón que lo abre, y la hoja. */
  titulo: string;
  boton: string;
  etiqueta: string;
  ayuda: string;
  actual: number;
  accion: (monto: number) => Promise<Respuesta>;
  listo: string;
}

/** Un solo número que se puede cambiar: el ingreso o el presupuesto de Diversión. */
export function CambiarMonto({ titulo, boton, etiqueta, ayuda, actual, accion, listo }: Props) {
  const avisar = useAviso();
  const [abierta, setAbierta] = useState(false);
  const [texto, setTexto] = useState("");
  const [falta, setFalta] = useState("");
  const { correr, ocupado, error } = useAccion((_, monto: number) => accion(monto));

  function guardar() {
    const monto = leerMonto(texto);
    if (monto === null) return setFalta("Escribe el monto así: 1,250.50");
    correr(monto, (r) => {
      if (!r.ok) return;
      avisar({ texto: `${listo}: ${pesos(monto)}` });
      setAbierta(false);
    });
  }
  return (
    <>
      <Boton
        variante="borde"
        aria-label={titulo}
        onClick={() => {
          setTexto(String(actual));
          setFalta("");
          setAbierta(true);
        }}
      >
        {boton}
      </Boton>
      {abierta && (
        <Hoja titulo={titulo} onCerrar={() => setAbierta(false)}>
          <form
            noValidate
            className="mt-2 flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              guardar();
            }}
          >
            <Campo
              etiqueta={etiqueta}
              ayuda={ayuda}
              data-foco
              inputMode="decimal"
              autoComplete="off"
              value={texto}
              error={falta || undefined}
              onFocus={(e) => e.target.select()}
              onChange={(e) => {
                setTexto(e.target.value);
                setFalta("");
              }}
            />
            {error && <p role="alert">{error}</p>}
            <Boton type="submit" ocupado={ocupado}>
              {ocupado ? "Guardando…" : "Guardar"}
            </Boton>
          </form>
        </Hoja>
      )}
    </>
  );
}
