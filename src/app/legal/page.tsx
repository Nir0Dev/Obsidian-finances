import Link from "next/link";
import type { Metadata } from "next";
import { Surface } from "@/components/surface";
import {
  AAIP_CLAIMS_URL,
  AAIP_OFFICIAL_LEGEND,
  buildPrivacyMailto,
  getLegalConfig,
  LEGAL_BUNDLE_VERSION,
  LEGAL_DOCUMENTS,
  LEGAL_EFFECTIVE_DATE,
  LEGAL_EFFECTIVE_DATE_LABEL,
} from "@/features/legal/config";
import { PrintLegalButton } from "@/features/legal/legal-controls";
import { LegalControllerCard, LegalPublicationNotice } from "@/features/legal/legal-document-layout";

export const metadata: Metadata = {
  title: "Centro legal y de privacidad",
  description:
    "Documentos legales, gestión de tus datos y canales para ejercer tus derechos en Obsidian Finances.",
};

export default function LegalCenterPage() {
  const config = getLegalConfig();
  const rightsMailto = buildPrivacyMailto(
    config,
    "Solicitud de derechos Ley 25.326 — Obsidian Finances",
    "Hola,\n\nSolicito ejercer el siguiente derecho (acceso integral / rectificación / actualización / supresión) respecto de mis datos en Obsidian Finances.\n\nCorreo de mi cuenta:\nDetalle del pedido:\n",
  );

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8 sm:py-10">
      <header className="border-b border-[var(--line)] pb-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <p className="eyebrow uppercase">Obsidian Finances · Transparencia</p>
            <h1 className="mt-2 text-2xl text-[var(--ink)] sm:text-3xl">
              Centro legal y de privacidad
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-[var(--muted)] sm:text-base">
              Acá podés consultar en lenguaje claro cómo funciona Obsidian Finances, qué datos
              tratamos, qué proveedores intervienen y cómo gestionar o eliminar tu información en
              cualquier momento, incluso sin tener una sesión iniciada.
            </p>
          </div>
          <PrintLegalButton />
        </div>
        <dl className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-xs text-[var(--muted)] sm:text-sm">
          <div className="flex items-center gap-1.5">
            <dt className="text-[var(--subtle)]">Versión vigente:</dt>
            <dd className="font-mono font-semibold text-[var(--ink)]">{LEGAL_BUNDLE_VERSION}</dd>
          </div>
          <div className="flex items-center gap-1.5">
            <dt className="text-[var(--subtle)]">Fecha de vigencia:</dt>
            <dd className="font-medium text-[var(--ink)]">
              <time dateTime={LEGAL_EFFECTIVE_DATE}>{LEGAL_EFFECTIVE_DATE_LABEL}</time>
            </dd>
          </div>
          <div className="flex items-center gap-1.5">
            <dt className="text-[var(--subtle)]">Servicio:</dt>
            <dd className="font-medium text-[var(--ink)]">Gratuito · Mayores de 18 años · Argentina</dd>
          </div>
        </dl>
      </header>

      <div className="mt-6">
        <LegalPublicationNotice />
      </div>

      <section aria-labelledby="legal-docs-title" className="mt-8">
        <h2 id="legal-docs-title" className="text-xl font-semibold text-[var(--ink)]">
          Documentos vigentes
        </h2>
        <p className="mt-1.5 text-sm text-[var(--muted)]">
          Todos los documentos están disponibles públicamente antes del registro y durante todo el
          uso de la aplicación.
        </p>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {LEGAL_DOCUMENTS.map((doc) => (
            <Link
              key={doc.slug}
              href={doc.href}
              className="surface group flex flex-col justify-between rounded-xl bg-[var(--panel)] p-5 transition hover:border-[var(--accent-line)] sm:p-6"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--subtle)]">
                  <span className="font-mono">Versión {doc.version}</span>
                  <time dateTime={doc.effectiveDate}>Vigente desde {doc.effectiveDateLabel}</time>
                </div>
                <h3 className="mt-2.5 text-base font-semibold text-[var(--ink)] group-hover:text-[var(--action)]">
                  {doc.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">{doc.summary}</p>
              </div>
              <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-[var(--action)]">
                Leer documento <span aria-hidden="true">→</span>
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section aria-labelledby="legal-controls-title" className="mt-10 border-t border-[var(--line)] pt-8">
        <h2 id="legal-controls-title" className="text-xl font-semibold text-[var(--ink)]">
          Tus datos y controles en la aplicación
        </h2>
        <p className="mt-1.5 text-sm text-[var(--muted)]">
          Si tenés sesión iniciada, podés usar directamente los controles integrados en Obsidian
          Finances. Si no podés ingresar o todavía no aceptaste los documentos vigentes, igual podés
          ejercer todos tus derechos desde la sección de ayuda más abajo.
        </p>

        <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Surface className="flex flex-col justify-between p-5">
            <div>
              <h3 className="text-base font-semibold text-[var(--ink)]">Exportar extracto financiero</h3>
              <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
                Descargá en Excel o CSV tus cuentas, categorías, movimientos y configuración de
                tarjetas. Esta exportación es parcial y no reemplaza tu derecho de acceso integral.
              </p>
            </div>
            <Link
              href="/dashboard/settings#data-export-title"
              className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-[var(--action)] underline"
            >
              Ir a Ajustes › Exportar
            </Link>
          </Surface>

          <Surface className="flex flex-col justify-between p-5">
            <div>
              <h3 className="text-base font-semibold text-[var(--ink)]">Corregir datos y perfil</h3>
              <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
                Actualizá tus movimientos, cuentas, categorías, gastos fijos, objetivos o tus datos
                de cuenta (nombre, correo y seguridad en Clerk) desde tu espacio personal.
              </p>
            </div>
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm font-medium">
              <Link href="/dashboard/settings" className="text-[var(--action)] underline">
                Ir a Ajustes
              </Link>
              <Link href="/dashboard/transactions" className="text-[var(--action)] underline">
                Ir a Movimientos
              </Link>
            </div>
          </Surface>

          <Surface className="flex flex-col justify-between p-5">
            <div>
              <h3 className="text-base font-semibold text-[var(--ink)]">Gestionar permisos opcionales</h3>
              <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
                Las notificaciones push y el asistente con IA (solo en piloto cerrado) son
                opcionales, independientes y revocables en cualquier momento sin afectar el uso
                principal.
              </p>
            </div>
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm font-medium">
              <Link href="/dashboard/alerts" className="text-[var(--action)] underline">
                Notificaciones en Alertas
              </Link>
              <Link href="/legal/inteligencia-artificial" className="text-[var(--action)] underline">
                Detalle de IA
              </Link>
            </div>
          </Surface>

          <Surface className="flex flex-col justify-between p-5 md:col-span-2 lg:col-span-3">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="max-w-2xl">
                <h3 className="text-base font-semibold text-[var(--ink)]">
                  Borrar datos o eliminar tu cuenta
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[var(--muted)]">
                  Desde Ajustes podés borrar solo tus movimientos, empezar de cero conservando tu
                  cuenta, o eliminar definitivamente tu cuenta de Clerk y los registros asociados en
                  Obsidian Finances (incluidos avisos, suscripciones push y registros del asistente).
                </p>
              </div>
              <Link href="/dashboard/settings#reset-data-title" className="button-secondary">
                Ir a Borrar datos y cuenta
              </Link>
            </div>
          </Surface>
        </div>
      </section>

      <section aria-labelledby="legal-help-title" className="mt-10 border-t border-[var(--line)] pt-8">
        <h2 id="legal-help-title" className="text-xl font-semibold text-[var(--ink)]">
          Ayuda y ejercicio de derechos (Ley N° 25.326)
        </h2>
        <p className="mt-1.5 text-sm text-[var(--muted)]">
          Podés solicitar el acceso integral a todos tus datos personales (plazo máximo de{" "}
          <strong className="text-[var(--ink)]">10 días corridos</strong>) o su rectificación,
          actualización o supresión (plazo máximo de{" "}
          <strong className="text-[var(--ink)]">5 días hábiles</strong>), incluso si cerraste
          sesión o decidiste no aceptar una actualización de los documentos.
        </p>

        <div className="mt-5 grid gap-5">
          <LegalControllerCard />

          <Surface className="p-5 sm:p-6">
            <h3 className="text-base font-semibold text-[var(--ink)]">
              Cómo enviar una solicitud de privacidad
            </h3>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-[var(--muted)]">
              <li>
                Escribí al correo de contacto de privacidad indicando tu solicitud (acceso integral,
                rectificación, actualización o supresión) y el correo con el que te registraste en
                Obsidian Finances.
              </li>
              <li>
                Realizaremos una verificación proporcionada de tu identidad (por ejemplo, desde el
                mismo correo registrado o mediante confirmación de sesión) sin pedirte DNI ni datos
                excesivos, salvo que una norma legal lo exija de forma fundada.
              </li>
              <li>
                Te responderemos dentro de los plazos legales de la Ley 25.326. Consultá el detalle
                completo y las excepciones legales en la{" "}
                <Link href="/legal/privacidad#derechos" className="text-[var(--action)] underline">
                  Política de privacidad
                </Link>
                .
              </li>
            </ol>
            <div className="mt-4 flex flex-wrap gap-3">
              {rightsMailto ? (
                <a href={rightsMailto} className="button-primary">
                  Enviar solicitud de privacidad
                </a>
              ) : (
                <span className="rounded-lg border border-[var(--line)] bg-[var(--canvas)] px-4 py-2.5 text-xs text-[var(--muted)]">
                  Canal de correo pendiente de configuración previa a publicación.
                </span>
              )}
              <Link href="/legal/privacidad#derechos" className="button-secondary">
                Ver procedimiento completo
              </Link>
            </div>
          </Surface>

          <Surface className="border-[var(--accent-line)]/50 p-5 sm:p-6">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--subtle)]">
              Órgano de control — Art. 3 Resolución AAIP N° 14/2018
            </p>
            <p className="mt-2 text-sm leading-relaxed text-[var(--ink)]">{AAIP_OFFICIAL_LEGEND}</p>
            <p className="mt-3 text-xs text-[var(--muted)]">
              Consultá el portal oficial de la Agencia de Acceso a la Información Pública:{" "}
              <a
                href={AAIP_CLAIMS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--action)] underline"
              >
                argentina.gob.ar/aaip/datospersonales
              </a>
              .
            </p>
          </Surface>
        </div>
      </section>
    </div>
  );
}
