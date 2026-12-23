import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { wrapLanguageModel } from "ai";

type Model = ReturnType<typeof wrapLanguageModel>;

function configuredModels(): Model[] {
  const env = process.env;
  const models: Model[] = [];
  if (env.GEMINI_API_KEY) {
    const google = createGoogleGenerativeAI({ apiKey: env.GEMINI_API_KEY });
    for (const id of (env.GEMINI_MODELS || "gemini-3.8-flash,gemini-3.5-flash-lite").split(",")) models.push(google(id.trim()));
  }
  // Any OpenAI-compatible service, such as Groq or OpenRouter.
  if (env.FALLBACK_API_KEY && env.FALLBACK_BASE_URL && env.FALLBACK_MODEL) {
    const provider = createOpenAICompatible({ name: "fallback", apiKey: env.FALLBACK_API_KEY, baseURL: env.FALLBACK_BASE_URL });
    models.push(provider(env.FALLBACK_MODEL));
  }
  return models;
}

/** Tries `next` when `model` fails before it answers, for example when a free quota runs out. */
function withFallback(model: Model, next: Model): Model {
  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: "v4",
      wrapGenerate: async ({ doGenerate, params }) => {
        try { return await doGenerate(); } catch (error) { warn(model, error); return next.doGenerate(params); }
      },
      wrapStream: async ({ doStream, params }) => {
        try { return await doStream(); } catch (error) { warn(model, error); return next.doStream(params); }
      },
    },
  });
}

const warn = (model: Model, error: unknown) =>
  console.warn(`${model.modelId} failed, trying the next model:`, error instanceof Error ? error.message : error);

/** The first configured model, backed by the others. Null when no key is set. */
export function getModel(): Model | null {
  const models = configuredModels();
  return models.length === 0 ? null : models.reduceRight((next, model) => withFallback(model, next));
}
export type { Model };
