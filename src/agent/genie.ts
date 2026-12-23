import { createMCPClient } from "@ai-sdk/mcp";
import { isStepCount, streamText, type ModelMessage, type ToolSet } from "ai";
import type { CurrentUser } from "@/lib/services/auth";
import { getFavourites } from "@/lib/services/favourites";
import { handleMcp } from "@/mcp/handler";
import { isClearYes } from "./affirmation";
import type { Model } from "./model";
import { buildPrompt } from "./prompt";

const MAX_STEPS = 10;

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
 */
export function requireUserYes(tools: ToolSet, lastUserMessage: string): ToolSet {
  const issuedThisTurn = new Set<string>();
  const wrap = (name: string, check?: (input: any) => string | null) => {
    const original = tools[name]!;
    return {
      ...original,
      execute: async (input: any, options: any) => {
        const problem = check?.(input);
        if (problem) return refuse(problem);
        const output: any = await original.execute!(input, options);
        const id = output?.structuredContent?.confirmation_id;
        if (id) issuedThisTurn.add(id);
        return output;
      },
    };
  };
  return {
    ...tools,
    preview_order: wrap("preview_order"),
    place_order: wrap("place_order", ({ confirmation_id }) => {
      if (issuedThisTurn.has(confirmation_id)) return "The user has not seen this summary yet. Show it, ask for a yes and stop.";
      if (!isClearYes(lastUserMessage)) return "The latest message is not a clear yes. Show the summary again and ask for one.";
      return null;
    }),
  } as ToolSet;
}

export async function runGenie(input: {
  user: CurrentUser; token: string; model: Model; messages: ModelMessage[]; lastUserMessage: string; abortSignal?: AbortSignal;
}) {
  const [client, favourites] = await Promise.all([connect(input.token), getFavourites(input.user.id)]);
  try {
    const tools = requireUserYes(await client.tools() as ToolSet, input.lastUserMessage);
    return streamText({
      model: input.model,
      instructions: buildPrompt(input.user, favourites),
      messages: input.messages,
      tools,
      stopWhen: isStepCount(MAX_STEPS),
      temperature: 0.2,
      maxRetries: 1,
      abortSignal: input.abortSignal,
      onFinish: () => client.close(),
      onError: ({ error }) => { console.error("Genie failed", error); void client.close(); },
    });
  } catch (error) {
    await client.close();
    throw error;
  }
}
