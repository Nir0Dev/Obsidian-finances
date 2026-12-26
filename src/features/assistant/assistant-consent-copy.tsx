"use client";

import Link from "next/link";

export function AssistantConsentList() {
  return (
    <ul className="list-disc space-y-2.5 pl-5 text-sm leading-relaxed text-[var(--muted)]">
      <li>
        <strong className="text-[var(--ink)]">Qué se envía a OpenRouter en cada mensaje:</strong> el texto que
        escribís, los nombres de tus cuentas y categorías, y los últimos mensajes de la conversación (hasta 6 mensajes
        recientes, que pueden incluir importes mencionados en el chat). Si pedís interpretar tus datos o hace falta
        combinar varias consultas, el modelo también recibe un resumen de los resultados de SQL, con importes, monedas,
        cantidades y filtros. Para la búsqueda por significado se envían solo notas y categorías de movimientos y
        nombres de objetivos y gastos fijos.
      </li>
      <li>
        <strong className="text-[var(--ink)]">Audio por micrófono:</strong> si usás el micrófono, el audio (máximo 60
        segundos) se envía a OpenRouter (<code>openai/whisper-large-v3-turbo</code> vía DeepInfra) únicamente
        para transcribirlo a texto y que lo revises antes de enviar. El audio se descarta al instante y nunca se guarda
        ni se registra en logs.
      </li>
      <li>
        <strong className="text-[var(--ink)]">Enrutamiento con retención cero (ZDR) solicitado:</strong> en cada
        solicitud enviamos <code>zdr: true</code> y <code>data_collection: &quot;deny&quot;</code> hacia los proveedores
        configurados (CoreWeave, DeepInfra, Groq, Parasail, Together y Fireworks), sin usar el servicio directo de
        DeepSeek.
      </li>
      <li>
        <strong className="text-[var(--ink)]">Retención y purga:</strong> el historial del chat vence a las 24 horas
        (deja de ser visible de inmediato) y su purga física se ejecuta mediante limpieza horaria cuando está activa y
        al reabrir el chat, o en el acto al retirar tu consentimiento. Lo que guardes en «Lo que recuerdo» (comercios,
        cuentas habituales y conceptos) se conserva hasta que lo borres o retires tu consentimiento, y se aplica solo en
        el código de la app sin enviarse a la IA.
      </li>
      <li>
        <strong className="text-[var(--ink)]">Revocación y transparencia:</strong> podés retirar tu consentimiento en
        cualquier momento desde Ajustes (sección Asistente); al hacerlo se eliminan tus mensajes, recuerdos y vectores
        del asistente sin tocar tus movimientos. Leé el detalle completo en{" "}
        <Link href="/legal/inteligencia-artificial" className="text-[var(--action)] underline">
          Transparencia e IA
        </Link>{" "}
        y en la{" "}
        <Link href="/legal/privacidad" className="text-[var(--action)] underline">
          Política de privacidad
        </Link>
        .
      </li>
    </ul>
  );
}
