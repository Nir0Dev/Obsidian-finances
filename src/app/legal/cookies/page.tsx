import Link from "next/link";
import type { Metadata } from "next";
import { Surface } from "@/components/surface";
import { getLegalDocument } from "@/features/legal/config";
import { LegalDocumentLayout, type LegalTocItem } from "@/features/legal/legal-document-layout";

const doc = getLegalDocument("cookies");

export const metadata: Metadata = {
  title: doc.title,
  description: doc.summary,
};

const toc: readonly LegalTocItem[] = [
  { id: "que-usamos", label: "Resumen de tecnologías utilizadas" },
  { id: "cookies-clerk", label: "Cookies estrictamente necesarias (Clerk)" },
  { id: "storage", label: "Almacenamiento local y de sesión" },
  { id: "pwa-push", label: "Service Worker, PWA y notificaciones" },
  { id: "terceros", label: "Fuentes y ausencia de seguimiento de terceros" },
  { id: "banner", label: "Por qué no mostramos un banner de cookies en V1" },
  { id: "gestion", label: "Cómo gestionar o borrar estos datos" },
];

export default function LegalCookiesPage() {
  return (
    <LegalDocumentLayout
      document={doc}
      lead="Esta política detalla con precisión qué cookies, claves de almacenamiento del navegador y tecnologías equivalentes utiliza Obsidian Finances según su código actual."
      toc={toc}
    >
      <section id="que-usamos">
        <h2>1. Resumen de tecnologías utilizadas</h2>
        <p>
          Obsidian Finances utiliza <strong>únicamente</strong> cookies y almacenamiento del
          navegador estrictamente necesarios para iniciar sesión, proteger tu cuenta, recordar el
          tema visual elegido y gestionar notificaciones opcionales si las activás.
        </p>
        <p>
          <strong>No utilizamos</strong> cookies de publicidad, analítica de comportamiento,
          seguimiento entre sitios ni píxeles de redes sociales.
        </p>
      </section>

      <section id="cookies-clerk">
        <h2>2. Cookies estrictamente necesarias (Clerk)</h2>
        <p>
          Para la autenticación y protección de sesiones utilizamos <strong>Clerk</strong>{" "}
          (<code>@clerk/nextjs</code>). Estas cookies son técnicas e indispensables para que puedas
          iniciar sesión, navegar por el panel privado y mantener protegida tu cuenta:
        </p>
        <div className="legal-table-wrap">
          <table className="legal-table">
            <thead>
              <tr>
                <th>Nombre / grupo</th>
                <th>Proveedor</th>
                <th>Finalidad técnica</th>
                <th>Tipo</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <code>__session</code> y tokens de sesión Clerk
                </td>
                <td>Clerk</td>
                <td>
                  Mantener tu sesión autenticada y emitir tokens seguros para consultar tus datos en
                  Supabase.
                </td>
                <td>Estrictamente necesaria</td>
              </tr>
              <tr>
                <td>
                  <code>__client_uat</code> y cookies auxiliares de handshake/seguridad
                </td>
                <td>Clerk</td>
                <td>
                  Sincronizar el estado de sesión entre cliente y servidor y prevenir ataques de
                  falsificación de solicitudes o abuso automatizado.
                </td>
                <td>Estrictamente necesaria</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p>
          La duración exacta de las cookies de sesión depende de la configuración de sesiones de la
          instancia de Clerk y de cuándo cierres sesión.
        </p>
      </section>

      <section id="storage">
        <h2>3. Almacenamiento local y de sesión del navegador</h2>
        <p>
          Además de las cookies de autenticación de Clerk, el código de Obsidian Finances utiliza
          únicamente estas claves acotadas en el almacenamiento del navegador:
        </p>
        <div className="legal-table-wrap">
          <table className="legal-table">
            <thead>
              <tr>
                <th>Almacenamiento y clave</th>
                <th>Qué guarda</th>
                <th>Finalidad</th>
                <th>Duración</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <code>localStorage</code> · <code>obsidian-theme</code>
                </td>
                <td>
                  <code>light</code>, <code>dark</code> o <code>system</code>
                </td>
                <td>
                  Recordar tu preferencia visual (modo claro, oscuro o del sistema) y aplicarla al
                  cargar la página sin parpadeos.
                </td>
                <td>Hasta que cambies el tema o borres los datos del sitio.</td>
              </tr>
              <tr>
                <td>
                  <code>localStorage</code> · <code>obsidian-push-owner</code>
                </td>
                <td>Identificador técnico de usuario (Clerk user ID)</td>
                <td>
                  Seguridad en dispositivos compartidos: solo se guarda si activás notificaciones
                  push, para desvincular automáticamente el dispositivo si otra cuenta inicia sesión
                  o si cerrás sesión.
                </td>
                <td>Hasta desactivar push, cerrar sesión o eliminar la cuenta.</td>
              </tr>
              <tr>
                <td>
                  <code>sessionStorage</code> ·{" "}
                  <code>obsidian-install-reminder-dismissed</code>
                </td>
                <td>
                  <code>1</code>
                </td>
                <td>
                  Recordar que elegiste «Ahora no» en el aviso de instalación/notificaciones en
                  Alertas.
                </td>
                <td>Solo mientras dure la pestaña abierta.</td>
              </tr>
              <tr>
                <td>
                  <code>sessionStorage</code> · <code>obsidian-legal-signup-intent</code>
                </td>
                <td>Versión legal seleccionada antes de iniciar el registro</td>
                <td>
                  Mantener continuidad visual durante el flujo de registro en <code>/sign-up</code>;
                  la aceptación oficial siempre se registra en el servidor.
                </td>
                <td>Solo mientras dure la pestaña abierta.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section id="pwa-push">
        <h2>4. Service Worker, PWA y notificaciones</h2>
        <p>
          Obsidian Finances incluye un manifiesto web (<code>/manifest.webmanifest</code>) y un
          Service Worker (<code>/obsidian-worker.js</code>) que se registra únicamente cuando
          accedés a configurar o usar notificaciones push en Alertas.
        </p>
        <ul>
          <li>
            <strong>Sin caché de datos financieros privados:</strong> el Service Worker no guarda en
            caché páginas privadas ni respuestas con tus saldos o movimientos. Si perdés conexión,
            muestra una pantalla neutra sin almacenamiento (<code>Cache-Control: no-store</code>).
          </li>
          <li>
            <strong>Notificaciones opcionales:</strong> solo se activan con tu permiso expreso del
            navegador y muestran avisos genéricos sin importes.
          </li>
        </ul>
      </section>

      <section id="terceros">
        <h2>5. Fuentes y ausencia de seguimiento de terceros</h2>
        <ul>
          <li>
            <strong>Tipografías autoalojadas:</strong> las fuentes Inter y Doto se descargan en el
            momento de compilación mediante <code>next/font</code> y se sirven desde el mismo
            dominio de la aplicación, sin conectar tu navegador a servidores externos de Google
            Fonts en tiempo de ejecución.
          </li>
          <li>
            <strong>Sin analítica ni publicidad:</strong> en esta versión V1 no están instalados ni
            habilitados Vercel Analytics, Google Analytics, Meta Pixel ni herramientas de rastreo
            publicitario.
          </li>
        </ul>
      </section>

      <section id="banner">
        <h2>6. Por qué no mostramos un banner de cookies en V1</h2>
        <Surface className="p-4 sm:p-5">
          <p className="text-sm leading-relaxed text-[var(--muted)]">
            Porque en V1 <strong className="text-[var(--ink)]">no activamos cookies ni tecnologías de seguimiento opcionales</strong>{" "}
            (analítica, marketing, perfilado o publicidad). Todas las cookies y claves de
            almacenamiento existentes cumplen funciones estrictamente técnicas, de autenticación, de
            seguridad o de preferencia visual elegida por vos.
          </p>
          <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
            Si en una versión futura incorporáramos cookies de analítica o cualquier mecanismo
            opcional, permanecerán <strong className="text-[var(--ink)]">desactivados por defecto</strong>{" "}
            y solo se habilitarán mediante un aviso y control previo de consentimiento granular.
          </p>
        </Surface>
      </section>

      <section id="gestion">
        <h2>7. Cómo gestionar o borrar cookies y almacenamiento</h2>
        <p>
          Podés bloquear o eliminar cookies y almacenamiento local en cualquier momento desde la
          configuración de privacidad de tu navegador (Chrome, Safari, Firefox, Edge, etc.). Tené en
          cuenta que:
        </p>
        <ul>
          <li>
            Si bloqueás las cookies estrictamente necesarias de Clerk, no podrás iniciar ni mantener
            tu sesión en el panel privado.
          </li>
          <li>
            Si borrás el almacenamiento local, se restablecerá el tema visual al valor inicial y
            deberás volver a activar las notificaciones push si querés recibirlas en ese
            dispositivo.
          </li>
        </ul>
        <p>
          Para más información sobre cómo protegemos tus datos personales, consultá nuestra{" "}
          <Link href="/legal/privacidad">Política de privacidad</Link>.
        </p>
      </section>
    </LegalDocumentLayout>
  );
}
