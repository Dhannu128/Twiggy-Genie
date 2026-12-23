import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { wrapLanguageModel } from "ai";

type Model = ReturnType<typeof wrapLanguageModel>;
type CallOptions = Parameters<Model["doStream"]>[0];

function configuredModels(): Model[] {
  const env = process.env;
  const models: Model[] = [];
  if (env.GEMINI_API_KEY) {
    const google = createGoogleGenerativeAI({ apiKey: env.GEMINI_API_KEY });
    for (const id of (env.GEMINI_MODELS || "gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-3.8-flash").split(",")) models.push(google(id.trim()));
  }
  // Any OpenAI-compatible service, such as Groq or OpenRouter.
  if (env.FALLBACK_API_KEY && env.FALLBACK_BASE_URL && env.FALLBACK_MODEL) {
    const provider = createOpenAICompatible({ name: "fallback", apiKey: env.FALLBACK_API_KEY, baseURL: env.FALLBACK_BASE_URL });
    models.push(provider(env.FALLBACK_MODEL));
  }
  return models;
}

const START_TIMEOUT_MS = 12_000;

/** Stops a call that has not started to answer in time. Once it starts, it may take as long as it needs. */
async function startInTime<T>(params: CallOptions, call: (params: CallOptions) => PromiseLike<T>): Promise<T> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(new Error("No answer in time")), START_TIMEOUT_MS);
  try {
    return await call({ ...params, abortSignal: params.abortSignal ? AbortSignal.any([params.abortSignal, timeout.signal]) : timeout.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Tries `next` when `model` fails or hangs before it answers, for example when it is overloaded or out of quota. */
function withFallback(model: Model, next: Model): Model {
  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: "v4",
      wrapStream: async ({ params, doStream }) => {
        try {
          return await doStream();
        } catch (error) {
          if (params.abortSignal?.aborted) throw error; // The user left. Do not start another model.
          console.warn(`${model.modelId} failed, trying the next model:`, error instanceof Error ? error.message : error);
          return next.doStream(params);
        }
      },
    },
  });
}

/** Makes a model start in time, and reports when it answered, because the caller sees only the chain. */
function watched(model: Model, onAnswer: (modelId: string) => void): Model {
  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: "v4",
      wrapStream: async ({ params }) => {
        const answer = await startInTime(params, (p) => model.doStream(p));
        onAnswer(model.modelId);
        return answer;
      },
    },
  });
}

/** The first model, backed by the others. */
export function chain(models: Model[], onAnswer: (modelId: string) => void = () => {}): Model {
  return models.map((model) => watched(model, onAnswer)).reduceRight((next, model) => withFallback(model, next));
}

/** The configured models as one. Null when no key is set. */
export function getModel(onAnswer?: (modelId: string) => void): Model | null {
  const models = configuredModels();
  return models.length === 0 ? null : chain(models, onAnswer);
}
export type { Model };
