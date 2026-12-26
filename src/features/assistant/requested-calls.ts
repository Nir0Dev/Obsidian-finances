import { extractAmountsFromText } from "./amounts.ts";
import type { ChatToolCall } from "./openrouter.ts";

/** Words that may announce a second request: then every call matters and nothing is dropped. */
const OTHER_REQUEST =
  /\?|\b(otr[oa]s?|mism[oa]s?|tambien|ademas|igual|anterior(es)?|ultim[oa]s?|recien|repeti\w*|volve\w*|cuant[oa]s?|cual(es)?|que|mostra\w*|mostre\w*|deci\w*|dame|pasame|lista\w*|busca\w*|ver|saldos?|total(es)?|resumen|borra\w*|deshace\w*|elimina\w*|cambia\w*|corregi\w*|edita\w*)\b/;

function importeOf(call: ChatToolCall): string | null {
  try {
    const value = Number((JSON.parse(call.function.arguments) as { importe?: unknown }).importe);
    return Number.isFinite(value) && value > 0 ? value.toFixed(2) : null;
  } catch {
    return null;
  }
}

/**
 * The model sometimes adds calls taken from the history (registering the previous expense again, or
 * looking it up). When the message is one plain movement with one amount, keep only the call that
 * registers that amount. Anything less clear is returned untouched and the engine rejects it.
 */
export function keepRequestedCalls(
  message: string,
  calls: ChatToolCall[],
  isReadOnly: (name: string) => boolean,
): ChatToolCall[] {
  if (calls.length < 2) return calls;
  const amounts = extractAmountsFromText(message);
  const plain = message.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (amounts.length !== 1 || OTHER_REQUEST.test(plain)) return calls;

  const requested: ChatToolCall[] = [];
  for (const call of calls) {
    if (isReadOnly(call.function.name)) continue;
    const importe = call.function.name === "registrar_movimiento" ? importeOf(call) : null;
    if (importe === null) return calls;
    if (importe === amounts[0].decimal) requested.push(call);
  }
  return requested.length === 1 ? requested : calls;
}
