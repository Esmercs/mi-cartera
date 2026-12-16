// Todo lo que decide el botón +: qué se puede combinar, qué falta, qué va a pasar y la categoría.
// Las mismas reglas están en registrar(), en la base; aquí evitan ofrecer lo que no se puede.
import type { Categoria, Fijo, Intervalo, Opciones, Registro } from "./datos/tipos";
import { centavos, leerMonto, pesos } from "./dinero";
import { dia, finDeQuincena, inicioDeQuincena, moverQuincena, sumarMeses } from "./fechas";
import { CADA } from "./fijos";

/** Lo que se va escribiendo. Los campos de texto van tal como están en pantalla. */
export interface Borrador {
  monto: string;
  concepto: string;
  categoria: Categoria | null;
  medio: Registro["medio"];
  de: Registro["de"];
  como: Registro["como"];
  fecha: string;
  fechaPago: string;
  meses: string;
  intervalo: Intervalo;
  diaPago: 15 | 30;
  proximaFecha: string;
  fechaCargo: string;
  paga: NonNullable<Registro["paga"]>;
}

/** Lo último que eligió esta persona. */
export type Recordado = Pick<Borrador, "medio" | "de">;

export const EFECTIVO: Registro["medio"] = { tipo: "efectivo", card_id: null };

export const borradorNuevo = (recordado: Recordado, hoy: string): Borrador => ({
  monto: "",
  concepto: "",
  categoria: null,
  ...recordado,
  como: "una_vez",
  fecha: hoy,
  fechaPago: "",
  meses: "3",
  intervalo: "mensual",
  diaPago: 15,
  proximaFecha: "",
  fechaCargo: "",
  paga: "yo",
});

export const borradorDe = (r: Registro, hoy: string): Borrador => ({
  ...borradorNuevo({ medio: r.medio, de: r.de }, hoy),
  monto: String(r.monto),
  concepto: r.concepto,
  categoria: r.categoria,
  como: r.como,
  ...(r.fecha && { fecha: r.fecha }),
  ...(r.fecha_pago && { fechaPago: r.fecha_pago }),
  ...(r.meses && { meses: String(r.meses) }),
  ...(r.intervalo && { intervalo: r.intervalo }),
  ...(r.dia_pago && { diaPago: r.dia_pago }),
  ...(r.proxima_fecha && { proximaFecha: r.proxima_fecha }),
  ...(r.fecha_cargo && { fechaCargo: r.fecha_cargo }),
  ...(r.paga && { paga: r.paga }),
});

export const borradorDeFijo = ({ dia_pago, proxima_fecha, fecha_cargo, ...f }: Fijo, hoy: string): Borrador =>
  borradorDe(
    {
      ...f,
      como: "se_repite",
      dia_pago: dia_pago || undefined,
      proxima_fecha: proxima_fecha ?? undefined,
      fecha_cargo: fecha_cargo ?? undefined,
    },
    hoy,
  );

export function comosPosibles({ medio, de }: Pick<Borrador, "medio" | "de">): Registro["como"][] {
  if (de === "diversion") return ["una_vez"];
  return [
    "una_vez",
    ...(medio.tipo === "credito" ? (["a_meses"] as const) : []),
    ...(de !== "otro" ? (["se_repite", "mas_adelante"] as const) : []),
  ];
}

/** Si una elección vuelve imposible otra, la otra regresa a su valor inicial. */
export function normalizar(b: Borrador, o: Pick<Opciones, "tarjetas">): Borrador {
  const medio = b.medio.card_id && !o.tarjetas.some((t) => t.id === b.medio.card_id) ? EFECTIVO : b.medio;
  const como = comosPosibles({ medio, de: b.de }).includes(b.como) ? b.como : "una_vez";
  // El banco le cobra todo al dueño de la tarjeta.
  const paga = como === "se_repite" && medio.tipo === "credito" ? "yo" : b.paga;
  return { ...b, medio, como, paga };
}

/** Con crédito se paga el próximo 15 o fin de mes. A meses, en un mes. */
export const fechaPagoInicial = ({ como, fecha }: Pick<Borrador, "como" | "fecha">) =>
  como === "a_meses" ? sumarMeses(fecha, 1) : inicioDeQuincena(moverQuincena(finDeQuincena(fecha), 1));

export type Validacion = { registro: Registro } | { campo: keyof Borrador; mensaje: string };

/** `previo` es el gasto fijo que se está cambiando: lo que ya tenía se acepta aunque hoy no se pueda elegir. */
export function validar(b: Borrador, hoy: string, previo?: Fijo): Validacion {
  const falta = (campo: keyof Borrador, mensaje: string) => ({ campo, mensaje });
  const revisarFecha = (campo: keyof Borrador, fecha: string, desde: string, vacia = "Elige la fecha.") =>
    !fecha
      ? falta(campo, vacia)
      : fecha < desde && fecha !== previo?.proxima_fecha && fecha !== previo?.fecha_cargo
        ? falta(campo, "Esa fecha ya pasó. Elige otra.") : null;

  const monto = leerMonto(b.monto);
  if (monto === null) {
    return falta("monto", b.monto.trim() ? "Escribe el monto así: 1,250.50" : "Escribe cuánto fue.");
  }
  const concepto = b.concepto.trim();
  if (!concepto) return falta("concepto", "Escribe en qué fue.");
  if (!b.fecha) return falta("fecha", "Elige la fecha.");
  if (b.fecha > hoy) return falta("fecha", "Esa fecha todavía no llega. Elige otra.");

  const diversion = b.de === "diversion";
  const r: Registro = {
    monto,
    concepto,
    categoria: diversion ? "diversion" : (b.categoria ?? "otros"),
    medio: diversion ? EFECTIVO : b.medio,
    de: b.de,
    como: b.como,
    fecha: b.fecha,
  };
  const credito = r.medio.tipo === "credito";

  if (b.como === "mas_adelante") {
    const mal = revisarFecha("fechaPago", b.fechaPago, hoy);
    return mal ?? { registro: { ...r, fecha_pago: b.fechaPago } };
  }

  if (b.como === "se_repite") {
    r.intervalo = b.intervalo;
    if (b.de === "dos") r.paga = b.paga;
    const sinFechaDeCobro = previo && !previo.fecha_cargo && !b.fechaCargo && previo.medio.card_id === r.medio.card_id;
    if (credito && !sinFechaDeCobro) {
      const mal = revisarFecha("fechaCargo", b.fechaCargo, hoy, "Elige qué día la cobra la tarjeta.");
      return mal ?? { registro: { ...r, fecha_cargo: b.fechaCargo } };
    }
    if (b.intervalo === "quincenal") return { registro: r };
    if (b.intervalo === "mensual") return { registro: { ...r, dia_pago: b.diaPago } };
    const mal = revisarFecha("proximaFecha", b.proximaFecha, hoy);
    return mal ?? { registro: { ...r, proxima_fecha: b.proximaFecha } };
  }

  if (b.como === "a_meses") {
    const meses = Number(b.meses);
    if (!Number.isInteger(meses) || meses < 2 || meses > 60) return falta("meses", "Escribe de 2 a 60 meses.");
    r.meses = meses;
  }
  if (credito) {
    r.fecha_pago = b.fechaPago || fechaPagoInicial(b);
    const mal = revisarFecha("fechaPago", r.fecha_pago, b.fecha);
    if (mal) return mal;
  }
  return { registro: r };
}

/** En qué día empieza un gasto extra de esa quincena: hoy, si es la de hoy. */
export function diaInicial(fin: string, hoy: string): string {
  const inicio = inicioDeQuincena(fin);
  return hoy < inicio ? inicio : hoy > fin ? fin : hoy;
}

/** De quién puede ser un gasto extra de ese día. */
export const deQuienes = (fecha: string, fin: string, hoy: string): Registro["de"][] => [
  "dos",
  "mio",
  ...(fecha <= hoy ? (["otro"] as const) : []),
  ...(fecha <= hoy && hoy <= fin ? (["diversion"] as const) : []),
];

/** Un gasto extra de la quincena que se ve. Si el día todavía no llega, queda apuntado para entonces. */
export function validarExtra(b: Borrador, fin: string, hoy: string): Validacion {
  const inicio = inicioDeQuincena(fin);
  if (b.fecha < inicio || b.fecha > fin) {
    return { campo: "fecha", mensaje: `Elige un día del ${dia(inicio)} al ${dia(fin)}.` };
  }
  return validar(b.fecha > hoy ? { ...b, como: "mas_adelante", fechaPago: b.fecha, fecha: hoy } : b, hoy);
}

/** Dice qué va a pasar al guardar. */
export function frase(r: Registro, o: Opciones): string {
  const otro = o.pareja.nombre;
  const deOtro = centavos((r.monto * o.pct_pareja) / 100);

  if (r.de === "diversion") {
    const { presupuesto, gastado } = o.diversion;
    const queda = centavos(presupuesto - gastado - r.monto);
    return queda < 0
      ? `Se descuenta de Diversión. Se pasarían por ${pesos(-queda)}.`
      : `Se descuenta de Diversión. Quedarían ${pesos(queda)} de ${pesos(presupuesto)}.`;
  }
  if (r.como === "mas_adelante") {
    const cuando = `Aparecerá en la quincena del ${dia(inicioDeQuincena(finDeQuincena(r.fecha_pago!)))}.`;
    return r.de === "dos" ? `${cuando} ${otro} te deberá ${pesos(deOtro)}, su ${o.pct_pareja}%.` : cuando;
  }

  const tarjeta = o.tarjetas.find((t) => t.id === r.medio.card_id)?.nombre ?? "tu tarjeta";

  if (r.como === "se_repite") {
    const cada = CADA[r.intervalo!];
    const cuando =
      r.fecha_cargo
        ? `${tarjeta} lo cobra ${cada}, desde el ${dia(r.fecha_cargo)}.`
        : r.intervalo === "quincenal"
          ? `Se repite ${cada}.`
          : r.intervalo === "mensual"
            ? r.dia_pago === 30
              ? "Se repite cada fin de mes."
              : `Se repite ${cada}, el 15.`
            : `Se repite ${cada}, desde el ${dia(r.proxima_fecha!)}.`;
    const mio = centavos(r.monto - deOtro);
    const quien =
      r.de === "mio"
        ? "Solo lo ves tú."
        : r.paga === "yo"
          ? `Lo pagas tú y ${otro} te debe ${pesos(deOtro)} cada vez.`
          : r.paga === "otro"
            ? `Lo paga ${otro} y tú le debes ${pesos(mio)} cada vez.`
            : `Tú pagas ${pesos(mio)} y ${otro} ${pesos(deOtro)}.`;
    return `${cuando} ${quien}`;
  }

  const meses = r.como === "a_meses" ? r.meses! : 1;
  const enCada = meses > 1 ? " en cada uno" : "";
  const donde =
    r.medio.tipo === "efectivo"
      ? "Sale de tu efectivo."
      : r.medio.tipo === "debito"
        ? `Sale de ${tarjeta}.`
        : meses > 1
          ? `Se suma a ${tarjeta} en ${meses} pagos de ${pesos(centavos(r.monto / meses))}.`
          : `Se suma a ${tarjeta}.`;
  const quien =
    r.de === "mio"
      ? "Solo lo ves tú."
      : r.de === "otro"
        ? meses > 1
          ? `${otro} te debe todo: ${pesos(centavos(r.monto / meses))}${enCada}.`
          : `${otro} te debe todo: ${pesos(r.monto)}.`
        : meses > 1
          ? `${otro} te debe ${pesos(centavos(deOtro / meses))}${enCada}.`
          : `${otro} te debe ${pesos(deOtro)}, su ${o.pct_pareja}%.`;
  return `${donde} ${quien}`;
}

export const simple = (t: string) =>
  t.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();

// De las migraciones 027 y 028. El orden importa: "gasolina" antes que "gas".
const PALABRAS: [Categoria, RegExp][] = [
  ["mascotas", /figo|mila|croquet|vet|perrit/],
  ["transporte", /gasolina|carro|coche|uber|caseta|verificacion/],
  ["suscripciones", /netflix|disney|xbox|spotify|hbo|prime|gold/],
  ["salud", /sggm|doctor|farmacia|nutri|dentista|suero|medicina|enferm|gimnasio/],
  ["vivienda", /renta/],
  ["servicios", /luz|agua|gas|internet|cfe|telmex/],
  ["alimentacion", /comida|despensa|super|torta/],
  ["ropa", /playera|ropa|tenis|pijama|reloj|pantal|vestido/],
  ["hogar", /fabuloso|jabon|limpiador|limpieza|cortina|toallita|aceite/],
  ["diversion", /diversion/],
  ["inversiones", /cetes|inversion|ahorro|fondo|acciones|afore/],
];

/** La última que se usó con ese concepto; si no hay, por palabras; si no, "otros". */
export function categoriaSugerida(concepto: string, conocidos: Opciones["conceptos"]): Categoria {
  const c = simple(concepto);
  return (
    conocidos.find((k) => simple(k.concepto) === c)?.categoria ??
    PALABRAS.find(([, palabras]) => palabras.test(c))?.[0] ??
    "otros"
  );
}
