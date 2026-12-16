/**
 * Cuánto va de un total. Con `tope`, una raya marca hasta dónde se recomienda llegar: la barra
 * entonces mide hasta el doble del tope, para que se vea cuánto se pasó.
 */
export function Barra({
  nombre,
  pct,
  tope,
  alerta = false,
  color = "bg-tinta",
}: {
  nombre: string;
  pct: number;
  tope?: number;
  alerta?: boolean;
  color?: string;
}) {
  const maximo = tope ? tope * 2 : 100;
  return (
    <div
      role={tope ? "meter" : "progressbar"}
      aria-label={nombre}
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={maximo}
      aria-valuetext={tope ? `${pct}%, lo recomendado es hasta ${tope}%` : `${pct}%`}
      className="relative h-3 rounded-full bg-hundido"
    >
      <div
        className={`h-full rounded-full ${alerta ? "bg-alerta" : color}`}
        style={{ width: `${Math.min(100, (pct / maximo) * 100)}%`, minWidth: pct > 0 ? "0.75rem" : 0 }}
      />
      {tope && <span aria-hidden className="absolute -inset-y-1 left-1/2 w-0.5 bg-tinta outline-2 outline-fondo" />}
    </div>
  );
}
