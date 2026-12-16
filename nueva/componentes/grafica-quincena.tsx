"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import type { GrupoGasto } from "@/lib/datos/tipos";
import { pesos, suma } from "@/lib/dinero";
import { arcos, NOMBRES_GRUPO, type Cosa, type ParteDelIngreso } from "@/lib/grupos";
import { DE_GRUPO, dibujoDe, FONDO } from "./icono";

const LADO = 220;
const RADIO = 97;
const GRUESO = 22;
const ESQUINA = 4;
const HUECO = 3;
const RELLENO: Record<GrupoGasto, string> = {
  fijos: "fill-fijos stroke-fijos",
  gastos: "fill-gastos stroke-gastos",
  deudas: "fill-deudas stroke-deudas",
  ahorro: "fill-ahorro stroke-ahorro",
};

/** Un pedazo de anillo. Se dibuja más chico y el trazo, del mismo color, lo completa con esquinas redondas. */
function pedazo({ desde, hasta }: { desde: number; hasta: number }): string {
  const punto = (radio: number, vuelta: number, lado: 1 | -1) => {
    const angulo = vuelta * 2 * Math.PI + (lado * (HUECO / 2 + ESQUINA)) / radio - Math.PI / 2;
    return `${(LADO / 2 + radio * Math.cos(angulo)).toFixed(2)} ${(LADO / 2 + radio * Math.sin(angulo)).toFixed(2)}`;
  };
  const fuera = RADIO + GRUESO / 2 - ESQUINA;
  const dentro = RADIO - GRUESO / 2 + ESQUINA;
  const largo = hasta - desde > 0.5 ? 1 : 0;
  return `M${punto(fuera, desde, 1)}A${fuera} ${fuera} 0 ${largo} 1 ${punto(fuera, hasta, -1)}L${punto(dentro, hasta, -1)}A${dentro} ${dentro} 0 ${largo} 0 ${punto(dentro, desde, 1)}Z`;
}

interface Props {
  partes: ParteDelIngreso[];
  ingreso: number;
  libre: number;
  /** Qué es el número del centro. */
  titulo: string;
  pareja: string;
}

/** A dónde se va el ingreso de la quincena. Tocar un grupo lo resalta y dice qué hay en él. */
export function GraficaQuincena({ partes, ingreso, libre, titulo, pareja }: Props) {
  const mascara = useId();
  const [elegido, setElegido] = useState<GrupoGasto | null>(null);
  const [senalado, setSenalado] = useState<GrupoGasto | null>(null);
  const visto = partes.find((p) => p.grupo === (senalado ?? elegido));

  // Si se gasta más de lo que se gana, el anillo entero es lo que se gasta.
  const montos = partes.map((p) => p.monto);
  const pedazos = arcos([...montos, Math.max(libre, 0)], Math.max(ingreso, suma(montos)));
  const resto = pedazos.at(-1);
  const elegir = (g: GrupoGasto) => setElegido(elegido === g ? null : g);

  const centro = visto ? pesos(visto.monto) : pesos(libre);
  return (
    <>
      <div className="relative mx-auto mt-4 aspect-square w-full max-w-68">
        <svg
          viewBox={`0 0 ${LADO} ${LADO}`}
          role="img"
          aria-label={`De ${pesos(ingreso)} que ganas: ${partes.map((p) => `${NOMBRES_GRUPO[p.grupo]}, ${pesos(p.monto)}`).join("; ")}. ${titulo}: ${pesos(libre)}.`}
          className="size-full"
        >
          <mask id={mascara}>
            <circle
              cx={LADO / 2}
              cy={LADO / 2}
              r={RADIO}
              pathLength={100}
              fill="none"
              stroke="white"
              strokeWidth={GRUESO + 4}
              transform={`rotate(-90 ${LADO / 2} ${LADO / 2})`}
              className="trazo"
            />
          </mask>
          <g mask={`url(#${mascara})`} strokeWidth={ESQUINA * 2} strokeLinejoin="round">
            {resto && <path d={pedazo(resto)} className="fill-linea stroke-linea" />}
            {partes.map(
              ({ grupo }, i) =>
                pedazos[i] && (
                  <path
                    key={grupo}
                    d={pedazo(pedazos[i])}
                    onClick={() => elegir(grupo)}
                    onPointerEnter={(e) => e.pointerType === "mouse" && setSenalado(grupo)}
                    onPointerLeave={() => setSenalado(null)}
                    className={`cursor-pointer transition-opacity duration-200 ${RELLENO[grupo]} ${visto && visto.grupo !== grupo ? "opacity-30" : ""}`}
                  />
                ),
            )}
          </g>
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-12 text-center">
          <p className="text-balance text-suave">{visto ? NOMBRES_GRUPO[visto.grupo] : titulo}</p>
          {/* Se encoge para que quepa en el hueco. */}
          <p className="mt-1 text-cifra whitespace-nowrap" style={{ fontSize: `min(3rem, ${22 / centro.length}rem)` }}>
            {centro}
          </p>
          <p className="mt-1.5 text-suave">
            {visto && visto.pct !== null ? `${visto.pct}% de ${pesos(ingreso)}` : `de ${pesos(ingreso)}`}
          </p>
        </div>
      </div>

      <ul aria-label="A dónde se va" className="mt-4 divide-y divide-linea">
        {partes.map((p) => (
          <Renglon
            key={p.grupo}
            p={p}
            pareja={pareja}
            abierto={elegido === p.grupo}
            onClick={() => elegir(p.grupo)}
            onSenalar={(si) => setSenalado(si ? p.grupo : null)}
          />
        ))}
      </ul>
    </>
  );
}

function Renglon({
  p: { grupo, monto, pct, cosas },
  pareja,
  abierto,
  onClick,
  onSenalar,
}: {
  p: ParteDelIngreso;
  pareja: string;
  abierto: boolean;
  onClick: () => void;
  onSenalar: (si: boolean) => void;
}) {
  const Dibujo = DE_GRUPO[grupo];
  const estado: Record<Cosa["estado"], string> = { pagado: "Pagado", por_pagar: "Por pagar", se_debe: `Se lo debes a ${pareja}` };
  return (
    <li>
      <button
        type="button"
        aria-expanded={abierto}
        onClick={onClick}
        onPointerEnter={(e) => e.pointerType === "mouse" && onSenalar(true)}
        onPointerLeave={() => onSenalar(false)}
        className="flex min-h-13 w-full cursor-pointer items-center gap-3 py-1.5 text-left"
      >
        <span aria-hidden className={`flex size-8 shrink-0 items-center justify-center rounded-lg text-fondo ${FONDO[grupo]}`}>
          <Dibujo className="size-4.5" strokeWidth={2.2} />
        </span>
        <span className="min-w-0 flex-1 text-lg font-medium">{NOMBRES_GRUPO[grupo]}</span>
        {pct !== null && <span className="text-suave">{pct}%</span>}
        <span className="min-w-20 text-right text-lg font-semibold whitespace-nowrap">{pesos(monto)}</span>
        <ChevronDown aria-hidden className={`-mr-1 size-5 shrink-0 text-suave transition-transform ${abierto ? "rotate-180" : ""}`} />
      </button>
      {abierto && (
        <div className="pb-3 pl-11">
          {cosas.length ? (
            <ul>
              {cosas.map((c) => {
                const DeCosa = dibujoDe(c.categoria, c.concepto);
                return (
                  <li key={c.clave} className="flex items-start gap-2.5 py-1.5">
                    <DeCosa aria-hidden className="mt-0.5 size-5 shrink-0 text-suave" />
                    <span className="min-w-0 flex-1">
                      {c.concepto}
                      <span className="block text-suave">{estado[c.estado]}</span>
                    </span>
                    <span className="whitespace-nowrap">{pesos(c.monto)}</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-suave">Nada en esta quincena.</p>
          )}
        </div>
      )}
    </li>
  );
}
