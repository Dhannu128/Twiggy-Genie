import { convertToModelMessages, createUIMessageStreamResponse, toUIMessageStream, type UIMessage } from "ai";
import { z } from "zod";
import { runGenie } from "@/agent/genie";
import { getModel } from "@/agent/model";
import { CommerceError } from "@/lib/errors";
import { readBody, readSessionToken, requireUser, route } from "@/lib/http";
import { claimChatTurn } from "@/lib/services/chat-limit";

export const maxDuration = 60;

const MAX_HISTORY = 24;
const MAX_MESSAGE_LENGTH = 1000;

// The history comes from the browser, so it can be edited. That is acceptable because no rule
// depends on it: identity, limits and confirmation ids are all checked on the server.
const body = z.object({
  messages: z.array(z.looseObject({ id: z.string(), role: z.enum(["user", "assistant"]), parts: z.array(z.looseObject({ type: z.string() })) })).min(1).max(200),
});

export const POST = route(async (request) => {
  const user = await requireUser(request);
  const token = (await readSessionToken()) ?? request.headers.get("authorization")!.slice(7);
  const history = (await readBody(request, body)).messages.slice(-MAX_HISTORY) as unknown as UIMessage[];

  const last = history.at(-1)!;
  const lastUserMessage = last.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").trim();
  if (last.role !== "user" || !lastUserMessage || lastUserMessage.length > MAX_MESSAGE_LENGTH) {
    throw new CommerceError("BAD_REQUEST", `Send a message of 1 to ${MAX_MESSAGE_LENGTH} characters.`);
  }
  // A cut can leave the history starting with a reply. Models expect the user first.
  while (history[0]!.role !== "user") history.shift();

  const model = getModel();
  if (!model) throw new CommerceError("MODEL_UNAVAILABLE", "Genie has no AI model configured. Set GEMINI_API_KEY and restart.");
  await claimChatTurn(user.id);

  const result = await runGenie({
    user, token, model, lastUserMessage, abortSignal: request.signal,
    messages: await convertToModelMessages(history, { ignoreIncompleteToolCalls: true }),
  });
  const answeredBy = new Set<string>();
  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      // Read by the eval script to report models, tokens and cost.
      messageMetadata: ({ part }) => {
        // A backup model may answer any step, so the names come from the answers themselves.
        if (part.type === "finish-step") answeredBy.add(part.response.modelId);
        return part.type === "finish"
          ? { models: [...answeredBy], inputTokens: part.totalUsage.inputTokens, outputTokens: part.totalUsage.outputTokens } : undefined;
      },
      onError: () => "Genie could not answer just now. Your cart is safe. Try again in a moment.",
    }),
  });
});
