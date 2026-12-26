import { auth } from "@clerk/nextjs/server";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { AssistantChat } from "./assistant-chat";
import {
  getAssistantMemorySummary,
  getAssistantParticipant,
  hasCurrentAssistantConsent,
  getAssistantUsageSummary,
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
  const [messages, usage, memories] = await Promise.all([
    listRecentAssistantMessages(userId),
    getAssistantUsageSummary(userId, budgetUsd),
    getAssistantMemorySummary(userId),
  ]);

  return (
    <div className="mx-auto max-w-4xl">
      <header className="border-b border-[var(--line)] pb-5">
        <h1 className="text-2xl text-[var(--ink)] sm:text-3xl">Asistente financiero</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Registrá gastos e ingresos o consultá tus datos en lenguaje natural. El historial se borra cada 24 h.
        </p>
      </header>
      <AssistantChat
        consented={hasCurrentAssistantConsent(participant)}
        initialMessages={messages}
        initialUsage={usage}
        initialMemories={memories}
      />
    </div>
  );
}
