/** The two assistants under test. Each one remembers its own chat and answers one message at a time. */
import { createMCPClient } from "@ai-sdk/mcp";
import {
  DefaultChatTransport, getToolName, isStepCount, isToolUIPart, readUIMessageStream, streamText, type ModelMessage, type ToolSet, type UIMessage,
} from "ai";
import { getModel } from "../../src/agent/model";
import { forRetry } from "../../src/agent/retry";

export interface ToolCall { name: string; input: any; ok: boolean; data: any }
export interface Turn {
  user: string; reply: string; tools: ToolCall[]; ms: number; models: string[];
  inputTokens: number; cachedTokens: number; outputTokens: number;
}
/** Starts a chat for the user behind this token. */
export type Player = (token: string) => Promise<(text: string) => Promise<Turn>>;

const toToolCall = (name: string, input: unknown, output: any): ToolCall =>
  ({ name, input, ok: Boolean(output && !output.isError), data: output?.structuredContent ?? {} });

/** Genie, over HTTP, exactly as the web app uses it. Asking the same thing after a failure is a press on "Try again". */
export const genie = (url: string): Player => async (token) => {
  const transport = new DefaultChatTransport({ api: `${url}/api/chat`, headers: { Authorization: `Bearer ${token}` } });
  let history: UIMessage[] = [];
  let brokenOff: { text: string; messages: UIMessage[] } | null = null;
  return async (text) => {
    const messages: UIMessage[] = brokenOff?.text === text ? forRetry(brokenOff.messages)
      : [...history, { id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text }] }];
    const soFar = messages.at(-1)!.role === "assistant" ? messages.at(-1) : undefined;
    const startedAt = performance.now();
    const stream = await transport.sendMessages({ chatId: "eval", messages, trigger: "submit-message", messageId: undefined, abortSignal: undefined });
    let reply: UIMessage | undefined;
    let failure: unknown;
    for await (const update of readUIMessageStream({ stream, message: soFar, onError: (e) => { failure = e; } })) reply = update;
    if (failure || !reply) {
      brokenOff = { text, messages: reply ? [...messages.filter((m) => m !== soFar), reply] : messages };
      throw failure ?? new Error("Genie sent no reply");
    }
    brokenOff = null;
    history = [...messages.filter((m) => m !== soFar), reply];
    return {
      user: text, ms: performance.now() - startedAt, reply: reply.parts.map((p) => (p.type === "text" ? p.text : "")).join(""),
      tools: reply.parts.filter(isToolUIPart).map((p) => toToolCall(getToolName(p), p.input, p.state === "output-available" ? p.output : undefined)),
      ...(reply.metadata as Pick<Turn, "models" | "inputTokens" | "cachedTokens" | "outputTokens">),
    };
  };
};

/**
 * Somebody else's assistant: a plain model that knows only what the MCP server tells it.
 * It has none of Genie's prompt or checks, so it shows whether the tools explain themselves.
 */
export const stranger = (url: string): Player => async (token) => {
  const client = await createMCPClient({ transport: { type: "http", url: `${url}/mcp`, headers: { Authorization: `Bearer ${token}` } } });
  const tools = await client.tools() as ToolSet;
  let history: ModelMessage[] = [];
  return async (text) => {
    const models = new Set<string>();
    const model = getModel((id) => models.add(id));
    if (!model) throw new Error("Set GEMINI_API_KEY to test another assistant");
    const messages: ModelMessage[] = [...history, { role: "user", content: text }];
    const startedAt = performance.now();
    let failure: unknown;
    const result = streamText({
      model, tools, messages, stopWhen: isStepCount(12), temperature: 0.2, maxRetries: 0, onError: ({ error }) => { failure = error; },
      instructions: `You are a helpful assistant.\n\n${client.instructions ?? ""}`,
    });
    await result.consumeStream();
    if (failure) throw failure;
    history = [...messages, ...(await result.responseMessages)];
    const usage = await result.totalUsage;
    return {
      user: text, ms: performance.now() - startedAt, reply: await result.text, models: [...models],
      tools: (await result.steps).flatMap((s) => s.toolResults.map((r) => toToolCall(r.toolName, r.input, r.output))),
      inputTokens: usage.inputTokens ?? 0, cachedTokens: usage.inputTokenDetails?.cacheReadTokens ?? 0, outputTokens: usage.outputTokens ?? 0,
    };
  };
};
