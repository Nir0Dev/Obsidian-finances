import { Doto, Inter } from "next/font/google";
import { AppProviders } from "@/components/app-providers";
import type { Metadata } from "next";
import { PushAccountGuard } from "@/features/pwa/push-banner";
import "./globals.css";
import "./typography.css";
import "./account-menu.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const doto = Doto({
  subsets: ["latin"],
  variable: "--font-doto",
  display: "swap",
});

export const metadata: Metadata = {
  icons: { apple: "/obsidian-192.png" },
  title: "Obsidian Finances — Finanzas con claridad",
  description: "Organizá tus cuentas, ingresos y gastos en tu espacio personal de finanzas.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es" className={`${inter.variable} ${doto.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: "addEventListener('beforeinstallprompt',e=>{e.preventDefault();window.obsidianInstall=e});addEventListener('appinstalled',()=>delete window.obsidianInstall);" }} />
        <script dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem('obsidian-theme');document.documentElement.dataset.theme=t==='light'||(t==='system'&&matchMedia('(prefers-color-scheme: light)').matches)?'light':'dark'}catch{}` }} />
      </head>
      <body className="min-h-screen antialiased">
        <AppProviders>
          <PushAccountGuard />
          {children}
        </AppProviders>
      </body>
    </html>
  );
}
