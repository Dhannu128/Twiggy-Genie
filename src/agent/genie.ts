import { createMCPClient } from "@ai-sdk/mcp";
import { isStepCount, streamText, type ModelMessage, type StepResult, type ToolSet, type UIMessage } from "ai";
import type { CurrentUser } from "@/lib/services/auth";
import { NO_LIMIT, stricterDiet } from "@/lib/services/cart";
import { getFavourites } from "@/lib/services/favourites";
import { dietInput } from "@/lib/services/profile-input";
import { getWeather } from "@/lib/services/weather";
import { handleMcp } from "@/mcp/handler";
import { isClearYes } from "./affirmation";
import { answerDirectly, type Direct } from "./direct";
import type { Model } from "./model";
import { buildPrompt } from "./prompt";
import { NO_RULES, type StatedRules } from "./stated-rules";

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

const CANCEL = /(?<![\p{L}])(?:cancel|cancle|call (?:it )?off|radd|कैंसल|कैंसिल|रद्द)/iu;
/** "Please don't cancel it", "cancel mat karo". */
const KEEP = /(?<![\p{L}])(?:do ?n[o']?t|do not|never|not|no need to|without|mat|na|मत)\s+(?:\p{L}+\s+){0,2}cancel|(?:cancel|कैंसल|कैंसिल|रद्द)\p{L}*\s+(?:\p{L}+\s+)?(?:mat|nahi+n?|nahin|na kar\p{L}*|मत|नहीं)(?![\p{L}\p{M}])/iu;
/** A yes counts as well: it answers "Shall I cancel it?". */
const asksToCancel = (message: string) => { const text = message.replaceAll("’", "'"); return (CANCEL.test(text) && !KEEP.test(text)) || isClearYes(text); };

const refuse = (message: string) => ({
  content: [{ type: "text", text: JSON.stringify({ error: { code: "WAIT_FOR_USER", message } }) }],
  isError: true,
});

/**
 * The server proves that a preview happened. Only the chat knows whether the user answered it,
 * so Genie adds that check in code: the id must come from an earlier turn, and the latest message
 * must be a clear yes. A model that rushes ahead gets a refusal, not an order.
 *
 * What the user said about allergies, diet and money is also added to the calls, even if the model forgot it.
 */
export function guardTools(tools: ToolSet, lastUserMessage: string, limit: number | null, stated: StatedRules, unseenIds: string[] = [], budget = NO_LIMIT): ToolSet {
  const issuedThisTurn = new Set(unseenIds);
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
  const unnamed = stated.unnamedAllergy ? "Which food is the allergy to? Nothing can be ordered until that is clear." : null;
  const withRules = (input: any) => ({
    ...input,
    ...(stated.allergens.length > 0 ? { avoid_allergens: [...new Set([...(input.avoid_allergens ?? []), ...stated.allergens])] } : {}),
    ...(stated.diet ? { diet: stricterDiet(stated.diet, dietInput.safeParse(input.diet).data) } : {}),
  });
  return {
    ...tools,
    ...Object.fromEntries(["search_restaurants", "get_menu", "add_to_cart"].map((name) => [name, wrap(name, undefined, withRules)])),
    // The chat knows the newest limit. Without one, an older limit on the cart has been lifted.
    // A limit above the saved budget saves the second yes, so it must be the user's. The model's own idea of one does not count.
    preview_order: wrap("preview_order", () => unnamed, (input) =>
      ({ ...withRules(input), max_total: Math.min(limit ?? NO_LIMIT, limit === null && input.max_total > budget ? NO_LIMIT : input.max_total ?? NO_LIMIT) })),
    place_order: wrap("place_order", ({ confirmation_id }) => {
      if (unnamed) return unnamed;
      if (issuedThisTurn.has(confirmation_id)) return "The user has not seen this summary yet. Show it, ask for a yes and stop.";
      if (!isClearYes(lastUserMessage)) return "The latest message is not a clear yes. Show the summary again and ask for one.";
      return null;
    }),
    // The only other step that cannot be taken back.
    cancel_order: wrap("cancel_order", () => asksToCancel(lastUserMessage) ? null
      : "The latest message does not ask to cancel an order. If the user may want that, ask one short question and stop."),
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

interface Said { token: string; lastUserMessage: string; limit: number | null; stated?: StatedRules; /** From a reply that broke off before the user could answer it. */ unseenIds?: string[]; /** Saved in the profile. */ budget?: number }

/** The eight MCP tools with Genie's own checks around them. The caller closes the connection. */
async function guardedTools({ token, lastUserMessage, limit, stated, unseenIds, budget }: Said) {
  const client = await connect(token);
  try {
    return { client, tools: guardTools(await client.tools() as ToolSet, lastUserMessage, limit, stated ?? NO_RULES, unseenIds, budget) };
  } catch (error) {
    await client.close();
    throw error;
  }
}

export async function runDirectly(step: Direct, history: UIMessage[], said: Said) {
  const { client, tools } = await guardedTools(said);
  return answerDirectly(step, history, said.lastUserMessage, tools, () => client.close());
}

export async function runGenie(input: Said & { user: CurrentUser; model: Model; messages: ModelMessage[]; abortSignal?: AbortSignal }) {
  const [{ client, tools }, favourites, weather] = await Promise.all([guardedTools(input), getFavourites(input.user.id), getWeather(input.user.profile)]);
  try {
    return streamText({
      model: input.model,
      instructions: buildPrompt(input.user, favourites, weather),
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
