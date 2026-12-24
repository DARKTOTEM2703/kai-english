import type { Metadata, Viewport } from "next";
import { Nunito } from "next/font/google";
import "./globals.css";

const nunito = Nunito({ subsets: ["latin"], variable: "--font-nunito" });

export const metadata: Metadata = {
  title: "Kai · Inglés platicando",
  applicationName: "Kai",
  appleWebApp: { capable: true, title: "Kai", statusBarStyle: "default" },
  icons: { icon: "/icon-192.png", apple: "/apple-icon.png" },
  description: "Platica en inglés con Kai: te escucha, te corrige y te acompaña.",
};

export const viewport: Viewport = { 
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#e8f4fd" },
    { media: "(prefers-color-scheme: dark)", color: "#12203a" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={nunito.variable}>
      {/* Algunas extensiones del navegador agregan atributos al body. */}
      <body suppressHydrationWarning className="bg-paper font-sans text-ink antialiased">{children}</body>
    </html>
  );
}
