import { inicioDeQuincena, sumarDias } from "@/lib/fechas";

/** Un punto por cada día de la quincena: los que ya pasaron, hoy y los que faltan. */
export function TiraDeDias({ fin, hoy }: { fin: string; hoy: string }) {
  const dias: string[] = [];
  for (let d = inicioDeQuincena(fin); d <= fin; d = sumarDias(d, 1)) dias.push(d);
  return (
    <div aria-hidden className="flex items-center justify-between">
      {dias.map((d) => (
        <span
          key={d}
          className={
            d === hoy
              ? "size-3.5 rounded-full bg-acento"
              : d < hoy
                ? "size-2 rounded-full bg-tinta"
                : "size-2 rounded-full bg-linea"
          }
        />
      ))}
    </div>
  );
}
