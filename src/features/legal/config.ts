export const LEGAL_EFFECTIVE_DATE = "2026-12-26";
export const LEGAL_EFFECTIVE_DATE_LABEL = "26 de diciembre de 2026";

export const LEGAL_BUNDLE_VERSION = "2026-12-v1";

export const LEGAL_DOCUMENT_VERSIONS = {
  terminos: LEGAL_BUNDLE_VERSION,
  privacidad: LEGAL_BUNDLE_VERSION,
  cookies: LEGAL_BUNDLE_VERSION,
  inteligenciaArtificial: LEGAL_BUNDLE_VERSION,
} as const;

export const AAIP_OFFICIAL_LEGEND =
  "LA AGENCIA DE ACCESO A LA INFORMACIÓN PÚBLICA, en su carácter de Órgano de Control de la Ley N° 25.326, tiene la atribución de atender las denuncias y reclamos que interpongan quienes resulten afectados en sus derechos por incumplimiento de las normas vigentes en materia de protección de datos personales.";

export const AAIP_CLAIMS_URL = "https://www.argentina.gob.ar/aaip/datospersonales";

export const LEGAL_CHECKBOX_LABELS = {
  age18: "Declaro tener 18 años o más",
  termsAndPrivacyPrefix: "Acepto los ",
  termsLinkText: "Términos y condiciones",
  termsAndPrivacyMiddle: " y declaro haber leído la ",
  privacyLinkText: "Política de privacidad",
} as const;

export type LegalDocumentSlug =
  | "terminos"
  | "privacidad"
  | "cookies"
  | "inteligencia-artificial";

export type LegalDocumentInfo = {
  slug: LegalDocumentSlug;
  href: `/legal/${LegalDocumentSlug}`;
  title: string;
  shortTitle: string;
  summary: string;
  version: string;
  effectiveDate: string;
  effectiveDateLabel: string;
};

export const LEGAL_DOCUMENTS: readonly LegalDocumentInfo[] = [
  {
    slug: "terminos",
    href: "/legal/terminos",
    title: "Términos y condiciones de uso",
    shortTitle: "Términos",
    summary:
      "Alcance gratuito de la aplicación, requisito de mayoría de edad, límites de cálculos y derechos irrenunciables.",
    version: LEGAL_DOCUMENT_VERSIONS.terminos,
    effectiveDate: LEGAL_EFFECTIVE_DATE,
    effectiveDateLabel: LEGAL_EFFECTIVE_DATE_LABEL,
  },
  {
    slug: "privacidad",
    href: "/legal/privacidad",
    title: "Política de privacidad y protección de datos personales",
    shortTitle: "Privacidad",
    summary:
      "Datos tratados, finalidades, proveedores, transferencias internacionales, plazos y ejercicio de derechos de la Ley 25.326.",
    version: LEGAL_DOCUMENT_VERSIONS.privacidad,
    effectiveDate: LEGAL_EFFECTIVE_DATE,
    effectiveDateLabel: LEGAL_EFFECTIVE_DATE_LABEL,
  },
  {
    slug: "cookies",
    href: "/legal/cookies",
    title: "Política de cookies y almacenamiento del navegador",
    shortTitle: "Cookies",
    summary:
      "Inventario real de cookies de sesión, almacenamiento local, Service Worker y por qué no usamos seguimiento opcional.",
    version: LEGAL_DOCUMENT_VERSIONS.cookies,
    effectiveDate: LEGAL_EFFECTIVE_DATE,
    effectiveDateLabel: LEGAL_EFFECTIVE_DATE_LABEL,
  },
  {
    slug: "inteligencia-artificial",
    href: "/legal/inteligencia-artificial",
    title: "Transparencia y privacidad del asistente con IA",
    shortTitle: "Inteligencia artificial",
    summary:
      "Piloto cerrado optativo: datos enviados a OpenRouter y proveedores, expiración de 24 h vs. purga, recuerdos y revocación.",
    version: LEGAL_DOCUMENT_VERSIONS.inteligenciaArtificial,
    effectiveDate: LEGAL_EFFECTIVE_DATE,
    effectiveDateLabel: LEGAL_EFFECTIVE_DATE_LABEL,
  },
] as const;

export type LegalEnvSource = Record<string, string | undefined>;

export type LegalContactField = {
  value: string | null;
  display: string;
  configured: boolean;
  envVar: string;
  label: string;
};

export type LegalConfig = {
  appName: string;
  jurisdiction: string;
  controllerName: LegalContactField;
  controllerRole: string;
  additionalRoles: string | null;
  controllerAddress: LegalContactField;
  privacyEmail: LegalContactField;
  supportEmail: string | null;
  aaipRegistryStatus: string;
  missingPublicationFields: Array<{ envVar: string; label: string }>;
  isPublicationReady: boolean;
};

function cleanEnvValue(raw: string | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function cleanEmail(raw: string | undefined): string | null {
  const value = cleanEnvValue(raw);
  if (!value) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null;
}

export function getLegalConfig(env: LegalEnvSource = process.env): LegalConfig {
  const controllerNameVal = cleanEnvValue(env.NEXT_PUBLIC_LEGAL_CONTROLLER_NAME);
  const controllerAddressVal = cleanEnvValue(env.NEXT_PUBLIC_LEGAL_CONTROLLER_ADDRESS);
  const privacyEmailVal = cleanEmail(env.NEXT_PUBLIC_LEGAL_PRIVACY_EMAIL);
  const supportEmailVal = cleanEmail(env.NEXT_PUBLIC_LEGAL_SUPPORT_EMAIL) ?? privacyEmailVal;
  const controllerRole =
    cleanEnvValue(env.NEXT_PUBLIC_LEGAL_CONTROLLER_ROLE) ??
    "Persona humana responsable titular de Obsidian Finances";
  const additionalRoles = cleanEnvValue(env.NEXT_PUBLIC_LEGAL_ADDITIONAL_ROLES);
  const jurisdiction =
    cleanEnvValue(env.NEXT_PUBLIC_LEGAL_JURISDICTION) ?? "República Argentina";
  const aaipRegistryStatus =
    cleanEnvValue(env.NEXT_PUBLIC_LEGAL_AAIP_REGISTRY_STATUS) ??
    "Pendiente de verificación e inscripción ante el Registro Nacional de Bases de Datos Personales (AAIP) según corresponda antes de la apertura pública.";

  const controllerName: LegalContactField = {
    value: controllerNameVal,
    display:
      controllerNameVal ??
      "[Pendiente de completar antes de publicar: nombre y apellido del responsable]",
    configured: controllerNameVal !== null,
    envVar: "NEXT_PUBLIC_LEGAL_CONTROLLER_NAME",
    label: "Nombre y apellido del responsable",
  };

  const controllerAddress: LegalContactField = {
    value: controllerAddressVal,
    display:
      controllerAddressVal ??
      "[Pendiente de completar antes de publicar: domicilio válido en la República Argentina]",
    configured: controllerAddressVal !== null,
    envVar: "NEXT_PUBLIC_LEGAL_CONTROLLER_ADDRESS",
    label: "Domicilio válido en la República Argentina",
  };

  const privacyEmail: LegalContactField = {
    value: privacyEmailVal,
    display:
      privacyEmailVal ??
      "[Pendiente de completar antes de publicar: correo electrónico de privacidad]",
    configured: privacyEmailVal !== null,
    envVar: "NEXT_PUBLIC_LEGAL_PRIVACY_EMAIL",
    label: "Correo electrónico de privacidad y ejercicio de derechos",
  };

  const missingPublicationFields = [controllerName, controllerAddress, privacyEmail]
    .filter((field) => !field.configured)
    .map(({ envVar, label }) => ({ envVar, label }));

  return {
    appName: "Obsidian Finances",
    jurisdiction,
    controllerName,
    controllerRole,
    additionalRoles,
    controllerAddress,
    privacyEmail,
    supportEmail: supportEmailVal,
    aaipRegistryStatus,
    missingPublicationFields,
    isPublicationReady: missingPublicationFields.length === 0,
  };
}

export function getLegalDocument(slug: LegalDocumentSlug): LegalDocumentInfo {
  const doc = LEGAL_DOCUMENTS.find((item) => item.slug === slug);
  if (!doc) {
    throw new Error(`Documento legal desconocido: ${slug}`);
  }
  return doc;
}

export function buildPrivacyMailto(
  config: LegalConfig,
  subject: string,
  body?: string,
): string | null {
  if (!config.privacyEmail.value) return null;
  const params = new URLSearchParams({ subject });
  if (body) params.set("body", body);
  return `mailto:${config.privacyEmail.value}?${params.toString()}`;
}
