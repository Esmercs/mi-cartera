import type { Metadata, Viewport } from "next";
import { Asap } from "next/font/google";
import "./globals.css";

const asap = Asap({ variable: "--fuente", subsets: ["latin"], axes: ["wdth"] });

export const metadata: Metadata = {
  title: { default: "Nuestra Quincena", template: "%s · Nuestra Quincena" },
  description: "Lo que falta por pagar, lo que queda libre y lo que se deben.",
  appleWebApp: { capable: true, title: "Quincena", statusBarStyle: "default" },
  robots: { index: false },
};

export const viewport: Viewport = {
  viewportFit: "cover",
  interactiveWidget: "resizes-content", // que el teclado no tape Guardar
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f9f6" },
    { media: "(prefers-color-scheme: dark)", color: "#0f1f19" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es-MX" className={asap.variable}>
      <body>{children}</body>
    </html>
  );
}
