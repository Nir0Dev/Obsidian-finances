import localFont from "next/font/local";
import { AppProviders } from "@/components/app-providers";
import type { Metadata } from "next";
import "./globals.css";
import "./typography.css";
import "./account-menu.css";

const geist = localFont({
  src: "../../node_modules/next/dist/next-devtools/server/font/geist-latin.woff2",
  variable: "--font-geist",
  weight: "100 900",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Obsidian Finances — Finanzas con claridad",
  description: "Organizá tus cuentas, ingresos y gastos en tu espacio personal de finanzas.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es" className={geist.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem('obsidian-theme');document.documentElement.dataset.theme=t==='light'||(t==='system'&&matchMedia('(prefers-color-scheme: light)').matches)?'light':'dark'}catch{}` }} />
      </head>
      <body className="min-h-screen antialiased">
        <AppProviders>
          {children}
        </AppProviders>
      </body>
    </html>
  );
}
