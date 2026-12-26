import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { Suspense } from "react";
import { FinanceSelect } from "@/components/finance-select";
import { RetryLoad } from "@/components/retry-load";
import { Surface } from "@/components/surface";
import { listAccountTemplates, type AccountTemplate } from "@/features/settings/account-templates";
import { listAccountMethods, type AccountMethod } from "@/features/settings/account-methods";
import {
  categoryErrorMessage,
  listOwnCategories,
  type Category,
} from "@/features/categories/categories";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { NewAccountAction } from "../accounts/new-account-action";
import { CategoryActions } from "../categories/category-actions";
import { CategoryGroup } from "../categories/category-group";
import { MethodActions } from "./method-actions";
import { ExchangeSettings } from "../exchange/exchange-settings";
import { ProfileCurrencySettings } from "@/features/profile/profile-currency-settings";
import { AccountSettings } from "./account-settings";
import { ExportForm } from "../data-portability/export-form";
import { CsvImportPreview } from "../data-portability/csv-import-preview";
import { DataReset } from "./data-reset";
import { listOwnAccounts, type Account } from "@/features/accounts/accounts";
import { AssistantSettingsSection } from "@/features/assistant/assistant-settings-section";
import {
  getAssistantMemorySummary,
  getAssistantParticipant,
  getAssistantUsageSummary,
  hasCurrentAssistantConsent,
} from "@/features/assistant/server";
import { getLegalAcceptanceStatus } from "@/features/legal/server";
import { SettingsLegalSection } from "@/features/legal/settings-legal-section";
import type { LegalAcceptanceSummary } from "@/features/legal/acceptance";

export default function SettingsPage() {
  return (
    <Suspense fallback={<p role="status" className="text-sm text-[var(--muted)]">Cargando ajustes…</p>}>
      <SettingsContent />
    </Suspense>
  );
}

async function SettingsContent() {
  const { userId } = await auth.protect();
  let categories: Category[] = [];
  let templates: AccountTemplate[] = [];
  let methods: AccountMethod[] = [];
  let categoriesError: string | null = null;
  let templatesError = false;
  let exportAccounts: Account[] = [];
  let legalStatus: LegalAcceptanceSummary | null = null;

  try {
    const client = createServerSupabaseClient();
    const [categoryResult, templateResult, methodResult, accountResult, legalResult] = await Promise.allSettled([
      listOwnCategories(client, userId),
      listAccountTemplates(client, userId),
      listAccountMethods(client, userId),
      listOwnAccounts(client, userId),
      getLegalAcceptanceStatus(userId),
    ]);
    if (categoryResult.status === "fulfilled") categories = categoryResult.value;
    else categoriesError = categoryErrorMessage(categoryResult.reason);
    if (templateResult.status === "fulfilled") templates = templateResult.value;
    else templatesError = true;
    if (methodResult.status === "fulfilled") methods = methodResult.value;
    if (accountResult.status === "fulfilled") exportAccounts = accountResult.value;
    if (legalResult.status === "fulfilled") legalStatus = legalResult.value;
  } catch (error) {
    categoriesError = categoryErrorMessage(error);
    templatesError = true;
  }

  const assistantParticipant = await getAssistantParticipant(userId);
  const [assistantUsage, assistantMemories] = assistantParticipant
    ? await Promise.all([
        getAssistantUsageSummary(userId, Number(assistantParticipant.monthly_budget_usd) || 1.0),
        getAssistantMemorySummary(userId),
      ])
    : [null, null];

  return (
    <div className="mx-auto max-w-6xl">
      <header className="border-b border-[var(--line)] pb-5 sm:pb-6">
        <h1 className="text-2xl text-[var(--ink)] sm:text-3xl">
          Ajustes
        </h1>
      </header>

      <div className="mt-6 grid gap-6 xl:grid-cols-[5fr_6fr]">
        <AccountSettings><ProfileCurrencySettings userId={userId} /></AccountSettings>
        <ExchangeSettings user={userId} />
      </div>

      {assistantParticipant && assistantUsage && assistantMemories && (
        <AssistantSettingsSection
          hasCurrentConsent={hasCurrentAssistantConsent(assistantParticipant)}
          consentedAt={assistantParticipant.consented_at}
          consentVersion={assistantParticipant.consent_version}
          usage={assistantUsage}
          initialMemories={assistantMemories}
        />
      )}

      <section aria-labelledby="settings-categories-title" className="mt-8 border-t border-[var(--line)] pt-6">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="settings-categories-title" className="text-lg font-medium text-[var(--ink)]">
              Categorías
            </h2>
            <p className="mt-2 text-sm text-[var(--muted)]">
              Clasificá tus ingresos y gastos con nombres, iconos y colores propios.
            </p>
          </div>
          {!categoriesError && <CategoryActions />}
        </div>

        {categoriesError ? (
          <Surface className="p-5 sm:p-6">
            <p role="alert" className="text-sm text-[var(--negative)]">{categoriesError}</p>
            <RetryLoad />
          </Surface>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            <CategoryGroup title="Egresos" kind="expense" categories={categories} />
            <CategoryGroup title="Ingresos" kind="income" categories={categories} />
          </div>
        )}
      </section>

      <section aria-labelledby="settings-account-types-title" className="mt-8 border-t border-[var(--line)] pt-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="settings-account-types-title" className="text-lg font-medium text-[var(--ink)]">
              Tipos de cuenta
            </h2>
            <p className="mt-2 text-sm text-[var(--muted)]">
              Ajustá el nombre, el icono y el color de las plantillas base. Podés crear y administrar tus métodos personalizados desde Crear cuenta.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            {!templatesError && <NewAccountAction templates={templates} methods={methods} />}
            <Link href="/dashboard/accounts" className="button-secondary">
              Ir a Patrimonio
            </Link>
          </div>
        </div>
        {templatesError ? (
          <Surface className="mt-5 p-5 sm:p-6">
            <p role="alert" className="text-sm text-[var(--negative)]">No pudimos cargar los tipos de cuenta.</p>
            <RetryLoad />
          </Surface>
        ) : (
          <Surface className="mt-5">
            <ul role="list" className="divide-y divide-[var(--line)]">
              {templates.map(template => <li key={template.kind}><MethodActions template={template} /></li>)}
            </ul>
          </Surface>
        )}
      </section>
      <section
        aria-labelledby="settings-data-title"
        className="mt-8 border-t border-[var(--line)] pt-6"
      >
        <h2
          id="settings-data-title"
          className="text-lg font-medium text-[var(--ink)]"
        >
          Tus datos
        </h2>

        <Surface className="mt-5 p-5 sm:p-6">
          <section aria-labelledby="data-import-title" className="pb-5">
            <h3 id="data-import-title" className="font-medium">Importar</h3>
            <p className="mt-2 text-sm text-[var(--muted)]">Para usar la plantilla, reemplazá el ejemplo y completá las hojas de Categorías, Cuentas y Movimientos.</p>
            <div className="mt-3 flex flex-wrap gap-3">
              <CsvImportPreview />
              <a href="/dashboard/settings/data/template" className="button-secondary">Descargar plantilla Excel</a>
              <a href="/dashboard/settings/data/template?format=csv" className="button-secondary">Descargar plantilla CSV</a>
            </div>
          </section>
          <section aria-labelledby="data-export-title" className="border-t border-[var(--line)] pt-5">
            <h3 id="data-export-title" className="font-medium">Exportar</h3>
            <p className="mb-3 mt-2 text-sm text-[var(--muted)]">Descargá el historial de una cuenta o de todas (cuentas, configuración de tarjetas, categorías y movimientos), en la moneda original y con fechas de Buenos Aires. Las transferencias incluyen la cuenta relacionada. Para el acceso integral a todos tus datos (Ley 25.326), consultá Legal y privacidad.</p>
            <ExportForm>
              <FinanceSelect label="Cuenta del extracto" labelClassName="sr-only" name="account"
                options={[{ value: "", label: "Todas las cuentas" }, ...exportAccounts.map(account => ({
                  value: account.id, label: account.name + " · " + account.currency_code, account,
                }))]} />
            </ExportForm>
          </section>
        </Surface>
        <SettingsLegalSection status={legalStatus} showAssistant={Boolean(assistantParticipant)} />
        <DataReset />
      </section>
    </div>
  );
}
