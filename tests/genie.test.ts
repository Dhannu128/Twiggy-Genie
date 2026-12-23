import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { isClearYes } from "@/agent/affirmation";
import { runGenie } from "@/agent/genie";
import { statedLimit } from "@/agent/spending-limit";
import { AREAS } from "@/lib/domain/locations";
import { createEvalUser, findUserByToken } from "@/lib/services/auth";
import { listOrders } from "@/lib/services/orders";

type Step = { tool: string; args: (seen: string) => object } | string;

const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } };

/** A scripted model. It tries exactly these steps, so the test shows what the code allows. */
function scripted(steps: Step[]) {
  let i = 0;
  return new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      const step = steps[i++]!;
      const chunks: any[] = typeof step === "string"
        ? [{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: step }, { type: "text-end", id: "t" }]
        : [{ type: "tool-call", toolCallId: `c${i}-${Math.random()}`, toolName: step.tool, input: JSON.stringify(step.args(JSON.stringify(prompt))) }];
      const reason = typeof step === "string" ? "stop" : "tool-calls";
      return { stream: simulateReadableStream({ chunks: [...chunks, { type: "finish", finishReason: { unified: reason, raw: undefined }, usage }] as any[] }) };
    },
  });
}

const latestId = (seen: string) => ({ confirmation_id: seen.match(/cnf_[\w-]+/g)!.at(-1)! });
const add: Step = { tool: "add_to_cart", args: () => ({ dish_id: "D0001", quantity: 1 }) };
const preview: Step = { tool: "preview_order", args: () => ({}) };
const place: Step = { tool: "place_order", args: latestId };

async function newChat() {
  const area = AREAS.Bengaluru[0];
  const token = await createEvalUser({ diet: "nonveg", allergens: [], city: "Bengaluru", address: "Test", lat: area.lat, lng: area.lng, budget: 500 });
  const { user } = (await findUserByToken(token))!;
  const messages: any[] = [];
  return {
    say: async (text: string, steps: Step[], limit: number | null = null) => {
      messages.push({ role: "user", content: text });
      const result = await runGenie({ user, token, model: scripted(steps), messages: [...messages], lastUserMessage: text, limit });
      const reply = await result.text;
      messages.push(...(await result.responseMessages));
      return reply;
    },
    orders: () => listOrders(user.id),
  };
}

describe("a clear yes", () => {
  it.each(["yes", "Yes, place the order", "ok confirm", "haan kar do", "theek hai", "haan bhai order kar do", "👍", "हाँ"])("accepts %s", (t) => expect(isClearYes(t)).toBe(true));
  it.each(["no", "yes but make it two", "nahi", "haan lekin paneer hata do", "ok, what is the total?", "make it two", "wait", "don't confirm", "something spicy"])("rejects %s", (t) => expect(isClearYes(t)).toBe(false));
});

describe("Genie's confirmation gate", () => {
  it("stops a model that previews and orders in one turn, then lets the user's yes through", async () => {
    const chat = await newChat();
    await chat.say("yes order the dosa", [add, preview, place, "Here is your order. Shall I place it?"]);
    expect(await chat.orders()).toHaveLength(0);
    await chat.say("yes", [place, "Done."]);
    expect(await chat.orders()).toHaveLength(1);
  });

  it("does not take an edit or a question as a yes", async () => {
    const chat = await newChat();
    await chat.say("order the dosa", [add, preview, "Shall I place it?"]);
    await chat.say("yes but make it two", [place, "..."]);
    await chat.say("how long will it take?", [place, "..."]);
    expect(await chat.orders()).toHaveLength(0);
  });
});

describe("a spending limit stated in chat", () => {
  const said = (...texts: string[]) => statedLimit(texts.map((text, i) => ({ id: String(i), role: "user", parts: [{ type: "text", text }] })));

  it.each([
    [["a dessert under 150", "Pick the best option for me"], 150],
    [["dinner under ₹1,200"], 1200],
    [["kuch teekha 300 ke andar"], 300],
    [["order something spicy under 300 that arrives in 30 minutes"], 300],
    [["something within 30 minutes"], null],
    [["10 samosas under 20 each"], null],
    [["2 chicken biryani"], null],
    [["a dessert under 150", "₹200 is fine"], 200],
    [["a dessert under 150", "ok, the budget doesn't matter"], null],
    [["a dessert under 150", "actually under 100"], 100],
  ])("reads %j as %s", (texts, limit) => expect(said(...texts)).toBe(limit));

  it("blocks a preview above it, even when the model forgets", async () => {
    const chat = await newChat();
    await chat.say("the best option", [add, preview, "..."], 1);
    await chat.say("yes", [{ tool: "place_order", args: () => ({ confirmation_id: "cnf_none" }) }, "..."], 1);
    expect(await chat.orders()).toHaveLength(0);
  });
});
