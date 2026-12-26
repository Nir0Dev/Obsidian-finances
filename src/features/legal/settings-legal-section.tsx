import Link from "next/link";
import { Surface } from "@/components/surface";
import { formatLegalTimestamp, type LegalAcceptanceSummary } from "./acceptance";
import {
  AAIP_CLAIMS_URL,
  AAIP_OFFICIAL_LEGEND,
  buildPrivacyMailto,
  getLegalConfig,
  LEGAL_BUNDLE_VERSION,
  LEGAL_DOCUMENTS,
  LEGAL_EFFECTIVE_DATE_LABEL,
} from "./config";

export function SettingsLegalSection({
  status,
  showAssistant,
}: {
  status: LegalAcceptanceSummary | null;
  showAssistant: boolean;
}) {
  const config = getLegalConfig();
  const rightsMailto = buildPrivacyMailto(
    config,
    "Solicitud de derechos Ley 25.326 — Obsidian Finances",
  );
  const acceptedLabel = formatLegalTimestamp(status?.acceptedAt);

  return (
    <section aria-labelledby="settings-legal-title" className="mt-8 border-t border-[var(--line)] pt-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="settings-legal-title" className="text-lg font-medium text-[var(--ink)]">
            Legal y privacidad
          </h2>
          <p className="mt-2 text-sm text-[var(--muted)]">
            Consultá tus documentos legales vigentes, tu constancia de aceptación y las vías para
            ejercer tus derechos de protección de datos personales.
          </p>
        </div>
        <Link href="/legal" className="button-secondary">
          Abrir centro legal
        </Link>
      </div>

      <Surface className="mt-5 divide-y divide-[var(--line)]">
        <div className="p-5 sm:p-6">
          <h3 className="text-sm font-medium text-[var(--ink)]">Constancia de aceptación</h3>
          {status?.state === "accepted" ? (
            <p className="mt-1.5 text-sm text-[var(--muted)]">
              Aceptaste la versión vigente{" "}
              <strong className="font-mono text-[var(--ink)]">{status.acceptedVersion}</strong>{" "}
              (Términos, Privacidad y declaración de mayoría de edad)
              {acceptedLabel ? ` el ${acceptedLabel}` : ""}.
            </p>
          ) : status?.state === "migration_pending" ? (
            <p className="mt-1.5 text-sm text-[var(--muted)]">
              Versión legal publicada en la app:{" "}
              <strong className="font-mono text-[var(--ink)]">{LEGAL_BUNDLE_VERSION}</strong>{" "}
              (vigente desde {LEGAL_EFFECTIVE_DATE_LABEL}). La tabla de constancias aún requiere
              aplicar la migración SQL correspondiente en este entorno.
            </p>
          ) : (
            <p className="mt-1.5 text-sm text-[var(--muted)]">
              Versión vigente:{" "}
              <strong className="font-mono text-[var(--ink)]">{LEGAL_BUNDLE_VERSION}</strong>{" "}
              (vigente desde {LEGAL_EFFECTIVE_DATE_LABEL}).
            </p>
          )}
        </div>

        <div className="p-5 sm:p-6">
          <h3 className="text-sm font-medium text-[var(--ink)]">Documentos públicos</h3>
          <div className="mt-3 flex flex-wrap gap-2.5">
            {LEGAL_DOCUMENTS.map((doc) => (
              <Link
                key={doc.slug}
                href={doc.href}
                className="rounded-full border border-[var(--line)] bg-[var(--canvas)] px-3.5 py-2 text-xs font-medium text-[var(--ink)] transition hover:border-[var(--accent-line)] hover:text-[var(--action)]"
              >
                {doc.shortTitle}
              </Link>
            ))}
          </div>
        </div>

        <div className="p-5 sm:p-6">
          <h3 className="text-sm font-medium text-[var(--ink)]">
            Tus controles y derechos (Ley N° 25.326)
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--muted)]">
            Podés gestionar tus permisos opcionales en{" "}
            <Link href="/dashboard/alerts" className="text-[var(--action)] underline">
              Alertas (notificaciones push)
            </Link>
            {showAssistant ? (
              <>
                {" "}
                y en{" "}
                <Link href="/dashboard/assistant" className="text-[var(--action)] underline">
                  Asistente financiero (consentimiento y recuerdos de IA)
                </Link>
              </>
            ) : null}
            , descargar tu respaldo financiero en{" "}
            <a href="#data-export-title" className="text-[var(--action)] underline">
              Exportar
            </a>{" "}
            (alcance parcial: cuentas, tarjetas, categorías y movimientos) o eliminar tu cuenta en{" "}
            <a href="#reset-data-title" className="text-[var(--action)] underline">
              Borrar datos y cuenta
            </a>
            .
          </p>
          <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
            Para solicitar el <strong className="text-[var(--ink)]">acceso integral</strong> a todos
            tus datos (plazo máximo 10 días corridos) o su rectificación, actualización o supresión
            (5 días hábiles), escribí a{" "}
            {rightsMailto ? (
              <a href={rightsMailto} className="text-[var(--action)] underline">
                {config.privacyEmail.display}
              </a>
            ) : (
              <strong className="text-[var(--ink)]">{config.privacyEmail.display}</strong>
            )}{" "}
            o revisá el{" "}
            <Link href="/legal/privacidad#derechos" className="text-[var(--action)] underline">
              procedimiento de privacidad
            </Link>
            .
          </p>
          <p className="mt-3 rounded-lg border border-[var(--line)] bg-[var(--canvas)] p-3 text-xs leading-relaxed text-[var(--muted)]">
            {AAIP_OFFICIAL_LEGEND}{" "}
            <a
              href={AAIP_CLAIMS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--action)] underline"
            >
              Portal AAIP
            </a>
            .
          </p>
        </div>
      </Surface>
    </section>
  );
}
