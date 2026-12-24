import {
  convertToModelMessages, createUIMessageStreamResponse, toUIMessageStream, type TextStreamPart, type ToolSet, type UIMessage,
} from "ai";
import { z } from "zod";
import { pressedInput } from "@/agent/buttons";
import { runButton, runGenie } from "@/agent/genie";
import { getModel } from "@/agent/model";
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
  pressed: pressedInput.optional(),
});

export const POST = route(async (request) => {
  const user = await requireUser(request);
  const token = (await readSessionToken()) ?? request.headers.get("authorization")!.slice(7);
  const { messages, pressed } = await readBody(request, body);
  const everything = messages as unknown as UIMessage[];
  const history = everything.slice(-MAX_HISTORY);

  const last = history.at(-1)!;
  const lastUserMessage = last.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").trim();
  if (last.role !== "user" || !lastUserMessage || lastUserMessage.length > MAX_MESSAGE_LENGTH) {
    throw new CommerceError("BAD_REQUEST", `Send a message of 1 to ${MAX_MESSAGE_LENGTH} characters.`);
  }
  // A cut can leave the history starting with a reply. Models expect the user first.
  while (history[0]!.role !== "user") history.shift();

  const said = { token, lastUserMessage, limit: statedLimit(everything), stated: statedRules(everything) };
  if (pressed) {
    await claimChatTurn(user.id);
    return createUIMessageStreamResponse({ stream: await runButton(pressed, history, said) });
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
      onError: () => "Genie stopped before it could finish. Your thali and your orders show what really happened. Try again in a moment.",
    }),
  });
});
