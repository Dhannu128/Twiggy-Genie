import { createMCPClient } from "@ai-sdk/mcp";
import { isStepCount, streamText, type ModelMessage, type StepResult, type ToolSet } from "ai";
import type { CurrentUser } from "@/lib/services/auth";
import { getFavourites } from "@/lib/services/favourites";
import { handleMcp } from "@/mcp/handler";
import { isClearYes } from "./affirmation";
import type { Model } from "./model";
import { buildPrompt } from "./prompt";

/** Seven rounds of tools are more than any order in the evals needed. The last step is for the answer. */
const MAX_STEPS = 8;
/** A stalled model must not keep the user waiting. The host would cut the request after 60 seconds anyway. */
const TIME_LIMITS = { totalMs: 50_000, chunkMs: 15_000 };

/**
 * Genie is an ordinary MCP client: same endpoint, same bearer auth, same tools as Claude or Cursor.
 * Only the network hop is skipped, by handing the request straight to the route's handler.
 */
async function connect(token: string) {
  return createMCPClient({
    transport: {
      type: "http",
      url: "http://twiggy.internal/mcp",
      headers: { Authorization: `Bearer ${token}` },
      fetch: async (url, init) => handleMcp(new Request(url, init)),
    },
  });
}

const refuse = (message: string) => ({
  content: [{ type: "text", text: JSON.stringify({ error: { code: "WAIT_FOR_USER", message } }) }],
  isError: true,
});

/**
 * The server proves that a preview happened. Only the chat knows whether the user answered it,
 * so Genie adds that check in code: the id must come from an earlier turn, and the latest message
 * must be a clear yes. A model that rushes ahead gets a refusal, not an order.
 *
 * A spending limit the user stated is also added to every preview, even if the model forgot it.
 */
export function guardTools(tools: ToolSet, lastUserMessage: string, limit: number | null): ToolSet {
  const issuedThisTurn = new Set<string>();
  const wrap = (name: string, check?: (input: any) => string | null, adjust = (input: any) => input) => {
    const original = tools[name]!;
    return {
      ...original,
      execute: async (input: any, options: any) => {
        const problem = check?.(input);
        if (problem) return refuse(problem);
        const output: any = await original.execute!(adjust(input), options);
        const id = output?.structuredContent?.confirmation_id;
        if (id) issuedThisTurn.add(id);
        return output;
      },
    };
  };
  return {
    ...tools,
    preview_order: wrap("preview_order", undefined, (input) =>
      limit === null ? input : { ...input, max_total: Math.min(limit, input.max_total ?? limit) }),
    place_order: wrap("place_order", ({ confirmation_id }) => {
      if (issuedThisTurn.has(confirmation_id)) return "The user has not seen this summary yet. Show it, ask for a yes and stop.";
      if (!isClearYes(lastUserMessage)) return "The latest message is not a clear yes. Show the summary again and ask for one.";
      return null;
    }),
  } as ToolSet;
}

/** What the tools refused in one step, or null when any of them worked. */
function refusals(step: StepResult<ToolSet, any> | undefined): string | null {
  const outputs = step?.toolResults.map((r) => r.output as { isError?: boolean }) ?? [];
  return outputs.length > 0 && outputs.every((o) => o?.isError) ? JSON.stringify(outputs) : null;
}

/**
 * A model can repeat a refused call, or keep searching, until its steps run out and the user reads nothing.
 * So the last step has no tools, and neither has the step after the same refusal came twice in a row.
 */
function mustAnswer(steps: StepResult<ToolSet, any>[]): boolean {
  const refused = refusals(steps.at(-1));
  return steps.length >= MAX_STEPS - 1 || (refused !== null && refused === refusals(steps.at(-2)));
}

export async function runGenie(input: {
  user: CurrentUser; token: string; model: Model; messages: ModelMessage[]; lastUserMessage: string; limit: number | null; abortSignal?: AbortSignal;
}) {
  const [client, favourites] = await Promise.all([connect(input.token), getFavourites(input.user.id)]);
  try {
    const tools = guardTools(await client.tools() as ToolSet, input.lastUserMessage, input.limit);
    return streamText({
      model: input.model,
      instructions: buildPrompt(input.user, favourites),
      messages: input.messages,
      tools,
      stopWhen: isStepCount(MAX_STEPS),
      prepareStep: ({ steps }) => (mustAnswer(steps) ? { toolChoice: "none" } : {}),
      temperature: 0.2,
      maxRetries: 1,
      timeout: TIME_LIMITS,
      abortSignal: input.abortSignal,
      onFinish: () => client.close(),
      onAbort: () => client.close(),
      onError: ({ error }) => { console.error("Genie failed", error); void client.close(); },
    });
  } catch (error) {
    await client.close();
    throw error;
  }
}
