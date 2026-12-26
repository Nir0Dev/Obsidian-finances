export type AssistantModelId =
  | "openai/gpt-oss-120b"
  | "deepseek/deepseek-v4.1-flash-1214";

export type EmbeddingModelId = "baai/bge-m3";

export type TranscriptionModelId = "openai/whisper-large-v3-turbo";

export type ModelEndpointConfig = {
  id: AssistantModelId;
  providers: readonly string[];
  timeoutMs: number;
};

export type EmbeddingEndpointConfig = {
  id: EmbeddingModelId;
  providers: readonly string[];
  dimensions: 1024;
  timeoutMs: number;
};

export type TranscriptionEndpointConfig = {
  id: TranscriptionModelId;
  providers: readonly string[];
  timeoutMs: number;
};

export const ASSISTANT_MODELS: Record<AssistantModelId, ModelEndpointConfig> = {
  "openai/gpt-oss-120b": {
    id: "openai/gpt-oss-120b",
    providers: ["coreweave", "deepinfra", "groq"],
    timeoutMs: 25_000,
  },
  "deepseek/deepseek-v4.1-flash-1214": {
    id: "deepseek/deepseek-v4.1-flash-1214",
    providers: ["parasail", "together", "fireworks"],
    timeoutMs: 25_000,
  },
};

export const EMBEDDING_MODEL: EmbeddingEndpointConfig = {
  id: "baai/bge-m3",
  providers: ["parasail", "deepinfra"],
  dimensions: 1024,
  timeoutMs: 15_000,
};

// Selected after the 20-phrase Rioplatense Spanish benchmark (20/20 exact amounts, lowest cost, ZDR via DeepInfra).
export const TRANSCRIPTION_MODEL: TranscriptionEndpointConfig = {
  id: "openai/whisper-large-v3-turbo",
  providers: ["deepinfra"],
  timeoutMs: 20_000,
};

// Updated after the strict 66-case x 3 benchmark (item 16):
// deepseek-v4.1-flash-1214 won on accuracy (96.5% clear / 97.0% total vs 95.9% / 95.5%, 0 wrong amounts) and cost.
export const DEFAULT_PRIMARY_MODEL: AssistantModelId = "deepseek/deepseek-v4.1-flash-1214";
export const DEFAULT_FALLBACK_MODEL: AssistantModelId | null = "openai/gpt-oss-120b";

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

export type OpenRouterErrorCode =
  | "missing_api_key"
  | "no_credit"
  | "key_limit"
  | "rate_limit"
  | "upstream_unavailable"
  | "timeout"
  | "bad_request"
  | "invalid_response";

export class OpenRouterError extends Error {
  readonly code: OpenRouterErrorCode;
  readonly status?: number;
  readonly model?: string;

  constructor(code: OpenRouterErrorCode, message: string, options?: { status?: number; model?: string }) {
    super(message);
    this.name = "OpenRouterError";
    this.code = code;
    this.status = options?.status;
    this.model = options?.model;
  }

  get canFallback(): boolean {
    return this.code === "rate_limit" || this.code === "upstream_unavailable" || this.code === "timeout";
  }
}

export type ChatRole = "system" | "user" | "assistant" | "tool";

export type ChatToolCall = {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
};

export type ChatMessage = {
  role: ChatRole;
  content: string | null;
  tool_calls?: ChatToolCall[];
  tool_call_id?: string;
  name?: string;
};

export type ToolDefinition = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export type OpenRouterUsage = {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
};

export type ChatCompletionResult = {
  model: AssistantModelId;
  provider: string | null;
  content: string | null;
  toolCalls: ChatToolCall[];
  finishReason?: string | null;
  usage: OpenRouterUsage;
  usedFallback: boolean;
  latencyMs: number;
};

export type EmbeddingResult = {
  model: EmbeddingModelId;
  provider: string | null;
  vectors: number[][];
  usage: OpenRouterUsage;
  latencyMs: number;
};

export type OpenRouterClientOptions = {
  apiKey?: string;
  primaryModel?: AssistantModelId;
  fallbackModel?: AssistantModelId | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

function resolveApiKey(explicit?: string): string {
  const key = (explicit ?? process.env.OPENROUTER_API_KEY ?? "").trim();
  if (!key) {
    throw new OpenRouterError("missing_api_key", "Falta configurar la clave de OpenRouter.");
  }
  return key;
}

function classifyHttpError(status: number, model: string, detail: string): OpenRouterError {
  if (status === 402) {
    return new OpenRouterError("no_credit", "Se agotó el crédito de OpenRouter.", { status, model });
  }
  if (status === 403) {
    return new OpenRouterError("key_limit", "Se alcanzó el límite configurado en la clave de OpenRouter.", { status, model });
  }
  if (status === 429) {
    return new OpenRouterError("rate_limit", "OpenRouter recibió demasiados pedidos en este momento.", { status, model });
  }
  if (status === 502 || status === 503 || status === 504 || status >= 500) {
    return new OpenRouterError("upstream_unavailable", "El proveedor de IA no respondió correctamente.", { status, model });
  }
  return new OpenRouterError("bad_request", detail || "Error en la solicitud a OpenRouter.", { status, model });
}

function parseUsage(raw: unknown): OpenRouterUsage {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const promptTokens = Number(obj.prompt_tokens ?? 0);
  const completionTokens = Number(obj.completion_tokens ?? 0);
  const totalTokens = Number(obj.total_tokens ?? promptTokens + completionTokens);
  const costUsd = Number(obj.cost ?? 0);
  return {
    promptTokens: Number.isFinite(promptTokens) ? Math.max(0, Math.trunc(promptTokens)) : 0,
    completionTokens: Number.isFinite(completionTokens) ? Math.max(0, Math.trunc(completionTokens)) : 0,
    totalTokens: Number.isFinite(totalTokens) ? Math.max(0, Math.trunc(totalTokens)) : 0,
    costUsd: Number.isFinite(costUsd) ? Math.max(0, costUsd) : 0,
  };
}

export function buildProviderPolicy(providers: readonly string[]) {
  // Never allow DeepSeek direct endpoint.
  const filtered = providers.filter((p) => p.toLowerCase() !== "deepseek");
  return {
    only: filtered,
    zdr: true,
    data_collection: "deny" as const,
    require_parameters: true,
    sort: "price" as const,
  };
}

export function createOpenRouterClient(options: OpenRouterClientOptions = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const primaryModel = options.primaryModel ?? DEFAULT_PRIMARY_MODEL;
  const fallbackModel = options.fallbackModel === undefined ? DEFAULT_FALLBACK_MODEL : options.fallbackModel;

  async function postJson(
    path: string,
    body: Record<string, unknown>,
    model: string,
    timeoutMs: number,
  ): Promise<{ json: Record<string, unknown>; latencyMs: number }> {
    const apiKey = resolveApiKey(options.apiKey);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const started = Date.now();
    try {
      const response = await fetchImpl(`${OPENROUTER_BASE_URL}${path}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "X-Title": "Obsidian Finances Assistant",
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const latencyMs = Date.now() - started;
      const text = await response.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        parsed = {};
      }
      if (!response.ok) {
        const errMsg =
          typeof (parsed.error as Record<string, unknown> | undefined)?.message === "string"
            ? String((parsed.error as Record<string, unknown>).message)
            : `HTTP ${response.status}`;
        throw classifyHttpError(response.status, model, errMsg);
      }
      return { json: parsed, latencyMs };
    } catch (error) {
      if (error instanceof OpenRouterError) throw error;
      if (error instanceof Error && error.name === "AbortError") {
        throw new OpenRouterError("timeout", "Se agotó el tiempo de espera del modelo de IA.", { model });
      }
      throw new OpenRouterError("upstream_unavailable", "No se pudo conectar con OpenRouter.", { model });
    } finally {
      clearTimeout(timer);
    }
  }

  async function callSingleChat(
    model: AssistantModelId,
    params: {
      messages: ChatMessage[];
      tools?: ToolDefinition[];
      toolChoice?: "auto" | "none" | "required";
      temperature?: number;
      maxTokens?: number;
    },
  ): Promise<Omit<ChatCompletionResult, "usedFallback">> {
    const config = ASSISTANT_MODELS[model];
    const body: Record<string, unknown> = {
      model: config.id,
      messages: params.messages,
      temperature: params.temperature ?? 0,
      max_tokens: params.maxTokens ?? 1024,
      provider: buildProviderPolicy(config.providers),
    };
    if (params.tools && params.tools.length > 0) {
      body.tools = params.tools;
      body.tool_choice = params.toolChoice ?? "auto";
    }
    const { json, latencyMs } = await postJson(
      "/chat/completions",
      body,
      config.id,
      options.timeoutMs ?? config.timeoutMs,
    );
    const choices = Array.isArray(json.choices) ? json.choices : [];
    const first = (choices[0] ?? {}) as Record<string, unknown>;
    const message = (first.message ?? {}) as Record<string, unknown>;
    const rawToolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
    const toolCalls: ChatToolCall[] = rawToolCalls
      .filter((tc): tc is Record<string, unknown> => Boolean(tc && typeof tc === "object"))
      .map((tc, index) => {
        const fn = (tc.function ?? {}) as Record<string, unknown>;
        return {
          id: typeof tc.id === "string" && tc.id ? tc.id : `call_${index}`,
          type: "function" as const,
          function: {
            name: typeof fn.name === "string" ? fn.name : "",
            arguments: typeof fn.arguments === "string" ? fn.arguments : JSON.stringify(fn.arguments ?? {}),
          },
        };
      })
      .filter((tc) => tc.function.name.length > 0);

    return {
      model: config.id,
      provider: typeof json.provider === "string" ? json.provider : null,
      content: typeof message.content === "string" ? message.content : null,
      toolCalls,
      finishReason: typeof first.finish_reason === "string" ? first.finish_reason : null,
      usage: parseUsage(json.usage),
      latencyMs,
    };
  }

  async function chat(params: {
    messages: ChatMessage[];
    tools?: ToolDefinition[];
    toolChoice?: "auto" | "none" | "required";
    temperature?: number;
    maxTokens?: number;
    allowFallback?: boolean;
  }): Promise<ChatCompletionResult> {
    try {
      const result = await callSingleChat(primaryModel, params);
      return { ...result, usedFallback: false };
    } catch (error) {
      const canTryFallback =
        params.allowFallback !== false &&
        fallbackModel !== null &&
        fallbackModel !== primaryModel &&
        error instanceof OpenRouterError &&
        error.canFallback;
      if (!canTryFallback) throw error;
      const fallbackResult = await callSingleChat(fallbackModel, params);
      return { ...fallbackResult, usedFallback: true };
    }
  }

  async function embed(texts: string[]): Promise<EmbeddingResult> {
    if (texts.length === 0) {
      return {
        model: EMBEDDING_MODEL.id,
        provider: null,
        vectors: [],
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0 },
        latencyMs: 0,
      };
    }
    const { json, latencyMs } = await postJson(
      "/embeddings",
      {
        model: EMBEDDING_MODEL.id,
        input: texts,
        provider: buildProviderPolicy(EMBEDDING_MODEL.providers),
      },
      EMBEDDING_MODEL.id,
      options.timeoutMs ?? EMBEDDING_MODEL.timeoutMs,
    );
    const data = Array.isArray(json.data) ? json.data : [];
    const sorted = [...data].sort((a, b) => Number((a as Record<string, unknown>).index ?? 0) - Number((b as Record<string, unknown>).index ?? 0));
    const vectors = sorted.map((item) => {
      const emb = (item as Record<string, unknown>).embedding;
      if (!Array.isArray(emb) || emb.length !== EMBEDDING_MODEL.dimensions) {
        throw new OpenRouterError("invalid_response", "Dimensión de vector inesperada en OpenRouter.", {
          model: EMBEDDING_MODEL.id,
        });
      }
      return emb.map(Number);
    });
    if (vectors.length !== texts.length) {
      throw new OpenRouterError("invalid_response", "Cantidad de vectores devuelta no coincide con la entrada.", {
        model: EMBEDDING_MODEL.id,
      });
    }
    return {
      model: EMBEDDING_MODEL.id,
      provider: typeof json.provider === "string" ? json.provider : null,
      vectors,
      usage: parseUsage(json.usage),
      latencyMs,
    };
  }

  return {
    primaryModel,
    fallbackModel,
    chat,
    embed,
  };
}

export type OpenRouterClient = ReturnType<typeof createOpenRouterClient>;

export function openRouterErrorMessage(error: unknown): string {
  if (!(error instanceof OpenRouterError)) {
    return "No pudimos procesar tu mensaje en este momento. Intentá de nuevo en unos segundos.";
  }
  switch (error.code) {
    case "no_credit":
      return "El asistente está pausado temporalmente porque se agotó el crédito de IA.";
    case "key_limit":
      return "El asistente alcanzó el límite mensual de consumo configurado.";
    case "rate_limit":
      return "El servicio de IA está con mucha demanda ahora. Esperá unos segundos y volvé a intentar.";
    case "timeout":
      return "El asistente tardó demasiado en responder. Intentá nuevamente.";
    case "upstream_unavailable":
      return "El servicio de IA no está disponible en este momento. Intentá nuevamente más tarde.";
    case "missing_api_key":
      return "El asistente no está configurado en este entorno.";
    default:
      return "No pudimos procesar tu consulta. Intentá reformular el mensaje.";
  }
}
