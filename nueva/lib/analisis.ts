import { NOMBRES } from "./categorias";
import type { Categoria, DatosAnalisis } from "./datos/tipos";
import { centavos, pesos, suma } from "./dinero";
import { sumarDias, sumarMeses } from "./fechas";
import { alMes } from "./fijos";

const RANGOS = {
  "1": { nombre: "Este mes", atras: 0, meses: 1 },
  anterior: { nombre: "El mes pasado", atras: 1, meses: 1 },
  "3": { nombre: "3 meses", atras: 2, meses: 3 },
  "6": { nombre: "6 meses", atras: 5, meses: 6 },
  "12": { nombre: "12 meses", atras: 11, meses: 12 },
};
export type ClaveRango = keyof typeof RANGOS;
// El orden de las claves que parecen números lo pone el lenguaje, así que aquí va escrito.
export const CLAVES: ClaveRango[] = ["1", "anterior", "3", "6", "12"];

/** De qué día a qué día. El mes de hoy cuenta completo: ya se sabe qué toca pagar en él. */
export function rangoDe(r: unknown, hoy: string) {
  const clave = CLAVES.find((c) => c === r) ?? "3";
  const { nombre, atras, meses } = RANGOS[clave];
  const desde = sumarMeses(`${hoy.slice(0, 7)}-01`, -atras);
  return { clave, nombre, desde, hasta: sumarDias(sumarMeses(desde, meses), -1), meses };
}

export type Estado = "bien" | "cerca" | "pasado";
export interface Renglon {
  clave: Categoria | "a_meses" | "creditos" | "proyectos";
  nombre: string;
  monto: number;
  detalle: { concepto: string; monto: number }[];
}
export interface Grupo {
  nombre: string;
  que: string;
  monto: number;
  /** De lo que gano, en por ciento. */
  pct: number;
  tope: number;
  /** Lo que se compara con el tope, en por ciento: ahorrar de más no es pasarse, así que ahí solo cuentan las deudas. */
  medido: number;
  estado: Estado;
  renglones: Renglon[];
}
export interface Consejo {
  estado: Estado;
  titulo: string;
  detalle: string;
}

const NECESARIO: Categoria[] = ["vivienda", "servicios", "alimentacion", "transporte", "salud", "mascotas", "hogar"];
const GUSTOS: Categoria[] = ["suscripciones", "ropa", "otros"];
const TOPE_A_MESES = 15;
const PISO_AHORRO = 10;

const deMayorAMenor = (a: { monto: number }, b: { monto: number }) => b.monto - a.monto;
const enteros = (n: number) => pesos(Math.round(n));
const losMayores = (detalle: Renglon["detalle"]) =>
  [...detalle]
    .sort(deMayorAMenor)
    .slice(0, 3)
    .map((d) => `${d.concepto} (${enteros(d.monto)})`)
    .join(", ");

/** Compara lo de cada mes con lo que se recomienda: 50% lo necesario, 30% gustos y 20% ahorro y deudas. */
export function analizar(d: DatosAnalisis, meses: number) {
  const pct = (n: number) => (d.ingreso > 0 ? (n / d.ingreso) * 100 : 0);
  const estadoDe = (n: number, tope: number): Estado => {
    const limite = centavos((d.ingreso * tope) / 100);
    return d.ingreso <= 0 || n <= limite ? "bien" : n <= centavos(limite * 1.15) ? "cerca" : "pasado";
  };
  const renglon = (clave: Renglon["clave"], nombre: string, detalle: Renglon["detalle"]): Renglon => ({
    clave,
    nombre,
    detalle: detalle.filter((x) => x.monto > 0).sort(deMayorAMenor),
    monto: suma(detalle.map((x) => x.monto)),
  });

  const compras = d.compras.map((c) => ({ ...c, monto: centavos(c.monto / meses) }));
  const deFijos = (c: Categoria) =>
    d.fijos.filter((f) => f.categoria === c).map((f) => ({ concepto: f.concepto, monto: alMes(f, f.mi_parte) }));
  const deCategoria = (c: Categoria) =>
    renglon(c, NOMBRES[c], [...deFijos(c), ...compras.filter((x) => x.categoria === c && !x.a_meses)]);

  // Lo que apartan para Diversión y lo que gastan de ahí es el mismo dinero: cuenta lo que sea más.
  const gastado = centavos(d.diversion / meses);
  const apartado = deFijos("diversion");
  const diversion = renglon("diversion", NOMBRES.diversion, [
    ...(gastado >= suma(apartado.map((x) => x.monto)) ? [{ concepto: "Lo que gastaron juntos, tu parte", monto: gastado }] : apartado),
    ...compras.filter((x) => x.categoria === "diversion" && !x.a_meses),
  ]);

  const aMeses = renglon("a_meses", "Compras a meses", compras.filter((c) => c.a_meses));
  const creditos = renglon("creditos", "Créditos", d.creditos.map((c) => ({ concepto: c.nombre, monto: c.mi_cuota })));
  const proyectos = renglon("proyectos", "Proyectos", [{ concepto: "Lo que abonaste", monto: centavos(d.ahorro / meses) }]);
  const inversiones = deCategoria("inversiones");
  const deudas = suma([aMeses.monto, creditos.monto]);
  const ahorrado = suma([proyectos.monto, inversiones.monto]);

  const grupo = (nombre: string, que: string, tope: number, renglones: Renglon[], contra?: number): Grupo => {
    const monto = suma(renglones.map((r) => r.monto));
    const redondo = (n: number) => Math.round(pct(n) * 10) / 10;
    return {
      nombre,
      que,
      monto,
      pct: redondo(monto),
      tope,
      medido: redondo(contra ?? monto),
      estado: estadoDe(contra ?? monto, tope),
      renglones: renglones.filter((r) => r.monto > 0),
    };
  };
  const necesario = grupo("Lo necesario", "Casa, servicios, comida, transporte, salud y mascotas.", 50, NECESARIO.map(deCategoria).sort(deMayorAMenor));
  const gustos = grupo("Gustos", "Diversión, suscripciones, ropa y lo demás.", 30, [...GUSTOS.map(deCategoria), diversion].sort(deMayorAMenor));
  const ahorro = grupo("Ahorro y deudas", "Compras a meses, créditos, inversiones y tus proyectos.", 20, [aMeses, creditos, proyectos, inversiones], deudas);

  const comprometido = suma([necesario.monto, gustos.monto, deudas]);
  const consejos: Consejo[] = [];
  if (d.ingreso > 0) {
    const de = (n: number) => `${Math.round(pct(n))}% de lo que ganas`;
    for (const g of [necesario, gustos]) {
      if (g.estado === "bien") continue;
      consejos.push({
        estado: g.estado,
        titulo: `${g.nombre} se ${g === gustos ? "llevan" : "lleva"} ${de(g.monto)}`,
        detalle: `Lo recomendado es hasta ${g.tope}%, que son ${enteros((d.ingreso * g.tope) / 100)} al mes. Lo que más pesa: ${losMayores(g.renglones.flatMap((r) => r.detalle))}.`,
      });
    }
    const estadoAMeses = estadoDe(aMeses.monto, TOPE_A_MESES);
    if (estadoAMeses !== "bien") {
      consejos.push({
        estado: estadoAMeses,
        titulo: `Las compras a meses se llevan ${de(aMeses.monto)}`,
        detalle: `Mejor no compres nada más a meses hasta terminar alguna. Las más grandes: ${losMayores(aMeses.detalle)}.`,
      });
    } else if (ahorro.estado !== "bien") {
      consejos.push({
        estado: ahorro.estado,
        titulo: `Tus deudas se llevan ${de(deudas)}`,
        detalle: `Lo recomendado es hasta 20%. Las más grandes: ${losMayores([...aMeses.detalle, ...creditos.detalle])}.`,
      });
    }
    if (pct(comprometido) > 90) {
      const queda = centavos(d.ingreso - comprometido);
      consejos.push({
        estado: "pasado",
        titulo: "Casi todo lo que ganas ya está comprometido",
        detalle: queda > 0 ? `Para imprevistos te quedan ${enteros(queda)} al mes.` : "No te queda nada para imprevistos.",
      });
    }
    if (pct(ahorrado) < PISO_AHORRO) {
      consejos.push({
        estado: pct(ahorrado) < PISO_AHORRO / 2 ? "pasado" : "cerca",
        titulo: ahorrado > 0 ? `Ahorras ${de(ahorrado)}` : "No has apartado nada para ahorrar",
        detalle: `Lo recomendado es al menos ${PISO_AHORRO}%, que son ${enteros((d.ingreso * PISO_AHORRO) / 100)} al mes. Puedes apartar algo cada quincena en Proyectos.`,
      });
    }
    const mascotas = necesario.renglones.find((r) => r.nombre === NOMBRES.mascotas);
    if (mascotas && pct(mascotas.monto) >= 1.5) {
      consejos.push({
        estado: "bien",
        titulo: `En mascotas se van ${enteros(mascotas.monto)} al mes`,
        detalle: "Un proyecto para el veterinario evita que un gasto grande te descuadre la quincena.",
      });
    }
  }
  const gravedad: Record<Estado, number> = { pasado: 0, cerca: 1, bien: 2 };
  consejos.sort((a, b) => gravedad[a.estado] - gravedad[b.estado]);

  const grupos = [necesario, gustos, ahorro];
  const renglones = grupos.flatMap((g) => g.renglones).sort(deMayorAMenor);
  return { grupos, renglones, comprometido, libre: centavos(d.ingreso - comprometido), consejos };
}
