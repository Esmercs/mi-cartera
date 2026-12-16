import { ChevronDown } from "lucide-react";
import { cambiarPresupuestoAccion } from "@/app/acciones";
import type { Quincena } from "@/lib/datos/tipos";
import { centavos, pesos } from "@/lib/dinero";
import { dia } from "@/lib/fechas";
import { Barra } from "./barra";
import { CambiarMonto } from "./cambiar-monto";

export function Diversion({ q }: { q: Quincena }) {
  const { presupuesto, gastado, gastos } = q.diversion;
  const queda = centavos(presupuesto - gastado);
  return (
    <section aria-labelledby="diversion" className="mt-10 border-t border-linea pt-6">
      <h2 id="diversion" className="text-xl font-semibold">
        Diversión de la quincena
      </h2>
      {presupuesto > 0 && (
        <div className="mt-3">
          <Barra
            nombre="Diversión gastada"
            pct={Math.min(100, Math.round((gastado / presupuesto) * 100))}
            alerta={queda < 0}
            color="bg-gastos"
          />
        </div>
      )}
      <details className="group">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 text-lg [&::-webkit-details-marker]:hidden">
          {queda < 0 ? `Se pasaron por ${pesos(-queda)}` : `Quedan ${pesos(queda)}`} de {pesos(presupuesto)}
          <ChevronDown aria-hidden className="size-5 text-suave transition-transform group-open:rotate-180" />
        </summary>
        {gastos.length ? (
          <ul className="divide-y divide-linea">
            {gastos.map((g, i) => (
              <li key={i} className="flex justify-between gap-3 py-3">
                <div>
                  <p className="font-medium">{g.concepto}</p>
                  <p className="text-suave">
                    {g.quien}, {dia(g.fecha)}
                  </p>
                </div>
                <span className="whitespace-nowrap">{pesos(g.monto)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-suave">Todavía no hay gastos de diversión.</p>
        )}
        {q.es_actual && (
          <div className="mt-3">
            <CambiarMonto
              titulo="Cambiar el presupuesto"
              boton="Cambiar el presupuesto"
              etiqueta="¿Cuánto para esta quincena?"
              ayuda="Es de los dos y cualquiera lo puede cambiar."
              actual={presupuesto}
              accion={cambiarPresupuestoAccion}
              listo="Presupuesto de Diversión"
            />
          </div>
        )}
      </details>
    </section>
  );
}
