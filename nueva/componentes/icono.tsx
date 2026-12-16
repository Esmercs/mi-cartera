import {
  Car,
  CreditCard,
  HeartPulse,
  House,
  Landmark,
  PartyPopper,
  PawPrint,
  PiggyBank,
  ReceiptText,
  Repeat,
  Shirt,
  ShoppingBag,
  ShoppingBasket,
  Sofa,
  Sprout,
  TrendingUp,
  Tv,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { Categoria, GrupoGasto } from "@/lib/datos/tipos";
import { categoriaSugerida } from "@/lib/registro";

const DE_CATEGORIA: Record<Categoria, LucideIcon> = {
  vivienda: House,
  servicios: Zap,
  alimentacion: ShoppingBasket,
  transporte: Car,
  suscripciones: Tv,
  salud: HeartPulse,
  mascotas: PawPrint,
  ropa: Shirt,
  hogar: Sofa,
  diversion: PartyPopper,
  inversiones: TrendingUp,
  otros: ReceiptText,
};
export const DE_GRUPO: Record<GrupoGasto, LucideIcon> = { fijos: Repeat, gastos: ShoppingBag, deudas: CreditCard, ahorro: Sprout };
export const TARJETA = CreditCard;
export const CREDITO = Landmark;
export const PROYECTO = PiggyBank;

/** El dibujo de una cosa. Si su categoría no dice nada, por cómo se llama. */
export const dibujoDe = (categoria: Categoria | null, concepto: string): LucideIcon =>
  DE_CATEGORIA[categoria && categoria !== "otros" ? categoria : categoriaSugerida(concepto, [])] ?? ReceiptText;

const COLOR: Record<GrupoGasto, string> = {
  fijos: "text-fijos",
  gastos: "text-gastos",
  deudas: "text-deudas",
  ahorro: "text-ahorro",
};
export const FONDO: Record<GrupoGasto, string> = {
  fijos: "bg-fijos",
  gastos: "bg-gastos",
  deudas: "bg-deudas",
  ahorro: "bg-ahorro",
};

/** Adorno al principio de una línea. Su color dice de qué grupo es; el nombre siempre va escrito al lado. */
export function Icono({ de: Dibujo, grupo, className = "" }: { de: LucideIcon; grupo?: GrupoGasto; className?: string }) {
  return (
    <span
      aria-hidden
      className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${grupo ? `${COLOR[grupo]} bg-current/14` : "bg-hundido text-suave"} ${className}`}
    >
      <Dibujo className="size-5" />
    </span>
  );
}
