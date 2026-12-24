import type { Metadata, Viewport } from "next";
import { Nunito } from "next/font/google";
import "./globals.css";

const nunito = Nunito({ subsets: ["latin"], variable: "--font-nunito" });

export const metadata: Metadata = {
  title: "Kai · Inglés platicando",
  description: "Platica en inglés con Kai: te escucha, te corrige y te acompaña.",
};

export const viewport: Viewport = { colorScheme: "light dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={nunito.variable}>
      {/* Algunas extensiones del navegador agregan atributos al body. */}
      <body suppressHydrationWarning className="bg-paper font-sans text-ink antialiased">{children}</body>
    </html>
  );
}
