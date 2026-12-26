import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { AssistantChat } from "./assistant-chat";
import { AssistantLogo } from "./assistant-logo";
import {
  getAssistantChatOptions,
  getAssistantParticipant,
  getAssistantUsageSummary,
  hasCurrentAssistantConsent,
  isAssistantEnabled,
  listRecentAssistantMessages,
} from "./server";

export default function AssistantPage() {
  return (
    <Suspense fallback={<p role="status" className="text-sm text-[var(--muted)]">Cargando asistente…</p>}>
      <AssistantContent />
    </Suspense>
  );
}

async function AssistantContent() {
  await connection();
  if (!isAssistantEnabled()) {
    notFound();
  }
  const { userId } = await auth.protect();
  const participant = await getAssistantParticipant(userId);
  if (!participant) {
    notFound();
  }

  const budgetUsd = Number(participant.monthly_budget_usd) || 1.0;
  const now = new Date();
  const consented = hasCurrentAssistantConsent(participant);
  const [messages, usage] = await Promise.all([
    consented ? listRecentAssistantMessages(userId) : Promise.resolve([]),
    getAssistantUsageSummary(userId, budgetUsd, now),
  ]);
  const chatOptions = consented
    ? await getAssistantChatOptions(userId, messages, now)
    : { accounts: [], categories: [], movementStates: {} };

  return (
    <div data-assistant-root="true" className="mx-auto flex max-w-4xl flex-col gap-3">
      <header className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--action)]">
            <AssistantLogo size={22} />
          </span>
          <h1 className="truncate text-2xl text-[var(--ink)] sm:text-3xl">Asistente</h1>
        </div>
        <Link
          href="/dashboard/settings#asistente"
          aria-label="Privacidad y opciones"
          className="button-secondary min-h-11 shrink-0 px-4 py-2 text-xs"
        >
          <span className="hidden min-[430px]:inline">Privacidad y opciones</span>
          <span className="min-[430px]:hidden">Opciones</span>
        </Link>
      </header>
      <AssistantChat
        consented={consented}
        initialMessages={messages}
        initialUsage={usage}
        initialChatOptions={chatOptions}
        variant="page"
      />
    </div>
  );
}
