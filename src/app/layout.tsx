import { AppProviders } from "@/components/app-providers";
import type { Metadata } from "next";
import "./globals.css";
import "./typography.css";
import "./account-menu.css";

export const metadata: Metadata = {
  title: "Obsidian Finances — Finanzas con claridad",
  description: "Organizá tus cuentas, ingresos y gastos en tu espacio personal de finanzas.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es" suppressHydrationWarning>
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
