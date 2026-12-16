import type { Credito } from "./datos/tipos";
import { centavos } from "./dinero";

// El IVA se cobra sobre el interés. Igual que nq.devengar_intereses(), en la base.
const interes = (saldo: number, tasa: number) => centavos((saldo * tasa * 1.16) / 1200);

/** En cuántos meses se termina pagando siempre lo mismo. null si así nunca baja. */
export function proyectar({ saldo, tasa, cuota }: Pick<Credito, "saldo" | "tasa" | "cuota">) {
  let queda = saldo;
  let intereses = 0;
  let meses = 0;
  while (queda > 0) {
    const i = interes(queda, tasa);
    if (i >= cuota || meses === 600) return null;
    meses++;
    intereses += i;
    queda = centavos(queda + i - Math.min(cuota, queda + i));
  }
  return { meses, intereses: centavos(intereses) };
}
