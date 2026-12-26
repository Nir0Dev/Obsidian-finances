import Link from "next/link";
import type { ReactNode } from "react";
import { Surface } from "@/components/surface";
import {
  buildPrivacyMailto,
  getLegalConfig,
  LEGAL_DOCUMENTS,
  type LegalDocumentInfo,
} from "./config";
import { PrintLegalButton } from "./legal-controls";

export type LegalTocItem = {
  id: string;
  label: string;
};

export function LegalPublicationNotice() {
  const config = getLegalConfig();
  if (config.isPublicationReady) return null;

  return (
    <aside
      aria-label="Datos del responsable pendientes antes de publicar"
      className="rounded-xl border border-[var(--info)]/40 bg-[var(--panel)] p-4 text-sm text-[var(--muted)]"
    >
      <p className="font-medium text-[var(--ink)]">
        Aviso de configuración previa a publicación pública
      </p>
      <p className="mt-1 leading-relaxed">
        Este entorno todavía no tiene configurados todos los datos identificatorios del responsable
        requeridos para operar públicamente en Argentina:{" "}
        <strong className="text-[var(--ink)]">
          {config.missingPublicationFields.map((item) => item.label).join(", ")}
        </strong>
        . Completalos mediante variables de entorno y realizá revisión jurídica profesional antes de
        publicar.
      </p>
    </aside>
  );
}

export function LegalControllerCard() {
  const config = getLegalConfig();
  const mailto = buildPrivacyMailto(config, "Consulta de privacidad — Obsidian Finances");

  return (
    <Surface className="p-5 sm:p-6">
      <h2 className="text-base font-semibold text-[var(--ink)]">
        Identificación del responsable y canal de contacto
      </h2>
      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs uppercase tracking-wider text-[var(--subtle)]">Responsable</dt>
          <dd className="mt-1 text-[var(--ink)]">{config.controllerName.display}</dd>
          <dd className="mt-0.5 text-xs text-[var(--muted)]">{config.controllerRole}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wider text-[var(--subtle)]">Domicilio</dt>
          <dd className="mt-1 text-[var(--ink)]">{config.controllerAddress.display}</dd>
          <dd className="mt-0.5 text-xs text-[var(--muted)]">{config.jurisdiction}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wider text-[var(--subtle)]">
            Contacto de privacidad y derechos (aun sin sesión)
          </dt>
          <dd className="mt-1 text-[var(--ink)]">
            {mailto ? (
              <a href={mailto} className="text-[var(--action)] underline">
                {config.privacyEmail.display}
              </a>
            ) : (
              <span>{config.privacyEmail.display}</span>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wider text-[var(--subtle)]">
            Registro de bases de datos (AAIP)
          </dt>
          <dd className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
            {config.aaipRegistryStatus}
          </dd>
        </div>
        {config.additionalRoles && (
          <div className="sm:col-span-2">
            <dt className="text-xs uppercase tracking-wider text-[var(--subtle)]">
              Roles adicionales declarados
            </dt>
            <dd className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
              {config.additionalRoles}
            </dd>
          </div>
        )}
      </dl>
    </Surface>
  );
}

export function LegalDocumentLayout({
  document,
  lead,
  toc,
  children,
}: {
  document: LegalDocumentInfo;
  lead: string;
  toc: readonly LegalTocItem[];
  children: ReactNode;
}) {
  const otherDocs = LEGAL_DOCUMENTS.filter((item) => item.slug !== document.slug);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8 sm:py-10">
      <nav aria-label="Ruta de navegación" className="legal-no-print mb-5 text-sm text-[var(--muted)]">
        <ol className="flex flex-wrap items-center gap-2">
          <li>
            <Link href="/legal" className="hover:text-[var(--ink)]">
              Centro legal
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="text-[var(--ink)]">
            {document.shortTitle}
          </li>
        </ol>
      </nav>

      <header className="border-b border-[var(--line)] pb-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-3xl">
            <p className="eyebrow uppercase">Obsidian Finances · Documentación legal</p>
            <h1 className="mt-2 text-2xl text-[var(--ink)] sm:text-3xl">{document.title}</h1>
            <p className="mt-3 text-sm leading-relaxed text-[var(--muted)] sm:text-base">{lead}</p>
          </div>
          <PrintLegalButton />
        </div>
        <dl className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-xs text-[var(--muted)] sm:text-sm">
          <div className="flex items-center gap-1.5">
            <dt className="text-[var(--subtle)]">Versión:</dt>
            <dd className="font-mono font-semibold text-[var(--ink)]">{document.version}</dd>
          </div>
          <div className="flex items-center gap-1.5">
            <dt className="text-[var(--subtle)]">Fecha de vigencia:</dt>
            <dd className="font-medium text-[var(--ink)]">
              <time dateTime={document.effectiveDate}>{document.effectiveDateLabel}</time>
            </dd>
          </div>
          <div className="flex items-center gap-1.5">
            <dt className="text-[var(--subtle)]">Ámbito:</dt>
            <dd className="font-medium text-[var(--ink)]">República Argentina · Mayores de 18 años</dd>
          </div>
        </dl>
      </header>

      <div className="mt-6">
        <LegalPublicationNotice />
      </div>

      <div className="mt-6 grid gap-8 lg:grid-cols-[248px_minmax(0,1fr)] lg:items-start">
        <aside aria-label="Índice de secciones" className="legal-no-print lg:sticky lg:top-28">
          <details open className="surface rounded-xl bg-[var(--panel)] p-4">
            <summary className="cursor-pointer list-none text-sm font-semibold text-[var(--ink)]">
              Índice navegable
            </summary>
            <ol className="mt-3 grid gap-1 border-t border-[var(--line)] pt-3">
              {toc.map((item, idx) => (
                <li key={item.id}>
                  <a href={`#${item.id}`} className="legal-toc-link">
                    <span className="mr-1.5 text-xs text-[var(--subtle)]">{idx + 1}.</span>
                    {item.label}
                  </a>
                </li>
              ))}
            </ol>
          </details>
        </aside>

        <article className="legal-prose grid min-w-0 gap-6">
          {children}

          <section className="legal-no-print mt-4 border-t border-[var(--line)] pt-6" aria-labelledby="otros-documentos-title">
            <h2 id="otros-documentos-title" className="text-base font-semibold text-[var(--ink)]">
              Otros documentos del centro legal
            </h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {otherDocs.map((other) => (
                <Link
                  key={other.slug}
                  href={other.href}
                  className="surface block rounded-xl bg-[var(--panel)] p-4 no-underline transition hover:border-[var(--accent-line)]"
                >
                  <span className="block text-sm font-semibold text-[var(--ink)]">{other.shortTitle}</span>
                  <span className="mt-1 block text-xs leading-relaxed text-[var(--muted)]">
                    {other.summary}
                  </span>
                </Link>
              ))}
            </div>
          </section>
        </article>
      </div>
    </div>
  );
}
