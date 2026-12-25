import {
  convertToModelMessages, createUIMessageStreamResponse, toUIMessageStream, type TextStreamPart, type ToolSet, type UIMessage,
} from "ai";
import { z } from "zod";
import { isClearYes } from "@/agent/affirmation";
import { directInput, STOPPED, waitingId } from "@/agent/direct";
import { runDirectly, runGenie } from "@/agent/genie";
import { getModel } from "@/agent/model";
import { forRetry, idsIn } from "@/agent/retry";
import { statedLimit } from "@/agent/spending-limit";
import { statedRules } from "@/agent/stated-rules";
import { CommerceError } from "@/lib/errors";
import { readBody, readSessionToken, requireUser, route } from "@/lib/http";
import { claimChatTurn } from "@/lib/services/rate-limit";

export const maxDuration = 60;

const MAX_HISTORY = 24;
const MAX_MESSAGE_LENGTH = 1000;

// The history comes from the browser, so it can be edited. That is acceptable because no rule
// depends on it: identity, limits and confirmation ids are all checked on the server.
const body = z.object({
  messages: z.array(z.looseObject({ id: z.string(), role: z.enum(["user", "assistant"]), parts: z.array(z.looseObject({ type: z.string() })) })).min(1).max(200),
  /** Set by the two buttons that always mean the same thing. */
  pressed: directInput.optional(),
});

export const POST = route(async (request) => {
  const user = await requireUser(request);
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? (await readSessionToken())!;
  const { messages, pressed } = await readBody(request, body);
  // It ends with a reply when that one broke off and the user tries again.
  const everything = forRetry(messages as unknown as UIMessage[]);
  const history = everything.slice(-MAX_HISTORY);

  const brokenOff = history.at(-1)?.role === "assistant" ? history.at(-1) : undefined;
  const last = history.at(brokenOff ? -2 : -1);
  const lastUserMessage = (last?.parts ?? []).map((p) => (p.type === "text" ? p.text : "")).join(" ").trim();
  if (last?.role !== "user" || !lastUserMessage || lastUserMessage.length > MAX_MESSAGE_LENGTH) {
    throw new CommerceError("BAD_REQUEST", `Send a message of 1 to ${MAX_MESSAGE_LENGTH} characters.`);
  }
  // A cut can leave the history starting with a reply. Models expect the user first.
  while (history[0]!.role !== "user") history.shift();

  const stated = statedRules(everything);
  // Somebody whose profile already names an allergy means that one.
  const said = { token, lastUserMessage, limit: statedLimit(everything), stated: { ...stated, unnamedAllergy: stated.unnamedAllergy && user.profile.allergens.length === 0 }, unseenIds: idsIn(brokenOff), budget: user.profile.budget };
  const step = brokenOff ? null : pressed ?? (isClearYes(lastUserMessage) && waitingId(history) ? "place" : null);
  if (step) {
    await claimChatTurn(user.id);
    return createUIMessageStreamResponse({ stream: await runDirectly(step, history, said) });
  }

  // Read by the eval script. A backup model may answer any step.
  const answeredBy = new Set<string>();
  const model = getModel((modelId) => answeredBy.add(modelId));
  if (!model) throw new CommerceError("MODEL_UNAVAILABLE", "Genie has no AI model configured. Set GEMINI_API_KEY and restart.");
  await claimChatTurn(user.id);

  const result = await runGenie({
    ...said, user, model, abortSignal: request.signal,
    messages: await convertToModelMessages(history, { ignoreIncompleteToolCalls: true }),
  });
  // A time limit ends the stream like a click on Stop does. Nobody clicked, so the user gets the error text below.
  const timeoutToError = new TransformStream<TextStreamPart<ToolSet>, TextStreamPart<ToolSet>>({
    transform: (part, out) => out.enqueue(part.type === "abort" && !request.signal.aborted ? { type: "error", error: part.reason } : part),
  });
  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream.pipeThrough(timeoutToError),
      messageMetadata: ({ part }) => part.type === "finish"
        ? {
            models: [...answeredBy], inputTokens: part.totalUsage.inputTokens ?? 0, outputTokens: part.totalUsage.outputTokens ?? 0,
            cachedTokens: part.totalUsage.inputTokenDetails?.cacheReadTokens ?? 0,
          } : undefined,
      onError: () => STOPPED,
    }),
  });
});
