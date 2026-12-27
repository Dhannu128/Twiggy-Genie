import { readUIMessageStream, simulateReadableStream, streamText, type UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { isClearYes } from "@/agent/affirmation";
import { waitingId, type Direct } from "@/agent/direct";
import { runDirectly, runGenie } from "@/agent/genie";
import { chain } from "@/agent/model";
import { tagsFor } from "@/components/DishRows";
import { statedLimit } from "@/agent/spending-limit";
import { statedRules } from "@/agent/stated-rules";
import { AREAS } from "@/lib/domain/locations";
import { createEvalUser, findUserByToken } from "@/lib/services/auth";
import { addToCart, viewCart } from "@/lib/services/cart";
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

async function newUser() {
  const area = AREAS.Bengaluru[0];
  const token = await createEvalUser({ diet: "nonveg", allergens: [], uncheckedAllergens: [], city: "Bengaluru", address: "Test", lat: area.lat, lng: area.lng, budget: 500 });
  return { user: (await findUserByToken(token))!.user, token };
}

async function newChat() {
  const { user, token } = await newUser();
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

describe("steps that need no model", () => {
  async function pressing() {
    const { user, token } = await newUser();
    const history: UIMessage[] = [];
    return {
      add: (dish: string, quantity: number) => addToCart(user.id, user.profile, { dishId: dish, quantity, startNewCart: false, mode: "add" }),
      orders: () => listOrders(user.id),
      press: async (pressed: Direct, text: string, limit: number | null = null) => {
        history.push({ id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text }] });
        const stream = await runDirectly(pressed, [...history], { token, lastUserMessage: text, limit });
        let reply: UIMessage | undefined;
        for await (const message of readUIMessageStream({ stream })) reply = message;
        history.push(reply!);
        return reply!.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
      },
    };
  }

  it("reviews and places an order", async () => {
    const tap = await pressing();
    await tap.add("D0001", 1);
    expect(await tap.press("review", "Show me the order summary")).toMatch(/Shall I place it/);
    expect(await tap.orders()).toHaveLength(0);
    expect(await tap.press("place", "Yes, place the order")).toMatch(/is placed/);
    expect(await tap.orders()).toHaveLength(1);
  });

  it("shows a summary, not an order, when nothing was reviewed yet", async () => {
    const tap = await pressing();
    await tap.add("D0001", 1);
    expect(await tap.press("place", "Yes, place the order")).toMatch(/Shall I place it/);
    expect(await tap.orders()).toHaveLength(0);
  });

  it("refuses when the cart changed after the summary, or the text is not a yes", async () => {
    const tap = await pressing();
    await tap.add("D0001", 1);
    await tap.press("review", "Show me the order summary");
    await tap.press("place", "no");
    await tap.add("D0001", 2);
    await tap.press("place", "Yes, place the order");
    expect(await tap.orders()).toHaveLength(0);
  });

  it("asks twice above the saved budget, and names that budget", async () => {
    const tap = await pressing();
    await tap.add("D0001", 2);
    await tap.press("review", "Show me the order summary");
    expect(await tap.press("place", "Yes, place the order")).toMatch(/Nothing is ordered yet.*₹686.*above ₹500/);
    expect(await tap.press("place", "Yes, place the order")).toMatch(/is placed/);
  });

  it("asks once when the user named a limit above the budget", async () => {
    const tap = await pressing();
    await tap.add("D0001", 2);
    await tap.press("review", "Show me the order summary", 800);
    expect(await tap.press("place", "Yes, place the order", 800)).toMatch(/is placed/);
  });

  it("asks twice above ₹2,000 and answers a yes in its own language", async () => {
    const tap = await pressing();
    await tap.add("D0001", 9);
    await tap.press("review", "Show me the order summary");
    expect(await tap.press("place", "haan kar do")).toMatch(/nahi hua.*₹3,087/);
    expect(await tap.orders()).toHaveLength(0);
    expect(await tap.press("place", "हाँ")).toMatch(/हो गया/);
    expect(await tap.orders()).toHaveLength(1);
  });

  it("only takes a yes that answers a summary", () => {
    const reply = (...names: string[]) => [{ id: "1", role: "assistant", parts: names.map((toolName, i) => (
      { type: "dynamic-tool", toolName, toolCallId: `${i}`, state: "output-available", input: {}, output: { structuredContent: toolName === "preview_order" ? { confirmation_id: "cnf_1" } : {} } })) }] as UIMessage[];
    expect(waitingId(reply("add_to_cart", "preview_order"))).toBe("cnf_1");
    expect(waitingId(reply("preview_order", "search_restaurants"))).toBeNull();
    expect(waitingId([])).toBeNull();
  });

  it("keeps a limit that was said in the chat", async () => {
    const tap = await pressing();
    await tap.add("D0001", 1);
    expect(await tap.press("review", "Show me the order summary", 50)).toMatch(/₹50/);
  });
});

describe("a clear yes", () => {
  it.each(["yes", "Yes, place the order", "ok confirm", "haan kar do", "theek hai", "haan bhai order kar do", "👍", "👍🏽", "हाँ", "ठीक है, कर दो",
    "yes please", "Yes, thanks!", "ok", "confirm and place it", "ji haan", "haanji", "mangwa do", "that’s fine", "yes that is fine", "looks good, go ahead",
    "haan haan", "हां भाई", "हाँ ऑर्डर कर दो", "यस प्लीज़", "ओके कन्फर्म",
    "confirm order", "yes I confirm", "alright", "of course", "let's do it", "yess", "y", "kar de", "haan ji place kar do", "yes you can place it"])("accepts %s", (t) => expect(isClearYes(t)).toBe(true));
  it.each(["no", "ha ha", "haha ha ha", "हा हा", "yes but make it two", "nahi", "haan lekin paneer hata do", "ok, what is the total?", "make it two", "wait", "don't confirm", "something spicy",
    "I am allergic to peanuts, yes place it", "haan do kar do", "ok how long will it take", "ok thanks", "yes and a coke", "ok 2 plates", "ok show me desserts", "please", "", "yes?", "order the dosa",
    "order", "order please", "I want this", "book it for tomorrow", "ok order one more", "yes, send it to my office", "alright thanks",
    "ok thanks bhai", "okay thank you so much", "perfect thank you", "done thanks", "sure thanks yaar",
    "भाई", "हां भाई दो कर दो", "हां लेकिन पनीर हटा दो", "नहीं भाई"])("rejects %s", (t) => expect(isClearYes(t)).toBe(false));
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

describe("cancelling an order", () => {
  const tries = async (message: string) => {
    const chat = await newChat();
    await chat.say("order the dosa", [add, preview, "Shall I place it?"]);
    await chat.say("yes", [place, "Done."]);
    const [order] = await chat.orders();
    await chat.say(message, [{ tool: "cancel_order", args: () => ({ order_id: order!.order_id }) }, "..."]);
    return (await chat.orders())[0]!.status === "CANCELLED";
  };

  it.each(["cancel it", "No, cancel my order please", "order cancel kar do", "ऑर्डर कैंसल कर दो", "yes"])("goes ahead after %j", async (message) => expect(await tries(message)).toBe(true));
  it.each(["please don't cancel my order", "cancel mat karo", "where is my order?", "is it late?"])("is refused after %j, whatever the model does", async (message) => expect(await tries(message)).toBe(false));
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
    [["party food up to 2k"], 2000],
    [["max 1.5k for the whole order"], 1500],
    [["do hazaar... 2 hazaar tak"], 2000],
    [["500 के अंदर कुछ तीखा"], 500],
    [["५०० रुपये तक"], 500],
    [["2 हज़ार से कम"], 2000],
    [["₹400 or less"], 400],
    [["500 rupees max"], 500],
    [["my budget is around 600"], 600],
    [["not more than Rs. 250"], 250],
    [["nothing over 450 please"], 450],
    [["max 2 items"], null],
    [["up to 2 plates of idli"], null],
    [["under 400 calories"], null],
    [["under 200 per person"], null],
    [["30 minute tak"], null],
    [["under 30 min and under 400"], 400],
    [["under 45 mins"], null],
    [["300 rupees to spend on lunch"], 300],
    [["I've got ₹250"], 250],
    [["mere paas sirf 200 rupaye hain"], 200],
    [["I have 30 guests"], null],
    [["is the total 340 rupees?"], null],
    [["a max of 300"], 300],
    [["cheaper than 200"], 200],
    [["it shouldn't cost more than 300"], 300],
    [["dont cross 300"], 300],
    [["300 se zyada nahi"], 300],
    [["between 200 and 300"], 300],
    [["200 to 300 rupees"], 300],
    [["200 rupees mein kuch"], 200],
    [["something spicy <300"], 300],
    [["20 to 30 minutes"], null],
    [["2 to 3 dosas"], null],
    [["the dosa is 120 rupees, order two"], null],
  ])("reads %j as %s", (texts, limit) => expect(said(...texts)).toBe(limit));

  it("rises to the total Genie named when the user agrees, and not when a cheaper order was shown", () => {
    const say = (text: string): UIMessage => ({ id: text, role: "user", parts: [{ type: "text", text }] });
    const previews = (...outputs: object[]): UIMessage => ({
      id: "reply", role: "assistant",
      parts: outputs.map((output, i) => ({ type: "tool-preview_order", toolCallId: String(i), state: "output-available", input: {}, output })),
    });
    const refused = { isError: true, content: [{ type: "text", text: JSON.stringify({ error: { code: "OVER_MAX_TOTAL", message: "The total is ₹1,572, above the ₹300 limit the user gave." } }) }] };
    const shown = { structuredContent: { total: 286 } };
    expect(statedLimit([say("under 300"), previews(refused), say("yes that is fine")])).toBe(1572);
    expect(statedLimit([say("under 300"), previews(refused, shown), say("yes")])).toBe(300);
    expect(statedLimit([say("under 300"), previews(refused), say("find something cheaper")])).toBe(300);
  });

  it("blocks a preview above it, even when the model forgets", async () => {
    const chat = await newChat();
    await chat.say("the best option", [add, preview, "..."], 1);
    await chat.say("yes", [{ tool: "place_order", args: () => ({ confirmation_id: "cnf_none" }) }, "..."], 1);
    expect(await chat.orders()).toHaveLength(0);
  });
});

describe("allergies and diets stated in chat", () => {
  const said = (...texts: string[]) => statedRules(texts.map((text, i) => ({ id: String(i), role: "user", parts: [{ type: "text", text }] })));

  it.each([
    ["I am allergic to peanuts, find me a snack", ["peanut"]],
    ["my friend has a nut allergy", ["peanut", "tree_nut"]],
    ["allergic to milk, prawns and egg", ["dairy", "shellfish", "egg"]],
    ["mujhe moongfali se allergy hai", ["peanut"]],
    ["mujhe doodh aur anda se allergy hai", ["dairy", "egg"]],
    ["something gluten-free please", ["gluten"]],
    ["lactose intolerant here", ["dairy"]],
    ["paneer butter masala, no onion", []],
    ["I am not allergic to peanuts", []],
    ["mujhe doodh se allergy nahi hai", []],
    ["free delivery? and milk tea", []],
    ["no peanuts, I'm allergic", ["peanut"]],
    ["allergic to peanuts/dairy", ["peanut", "dairy"]],
    ["something spicy without egg", ["egg"]],
    ["zero dairy please", ["dairy"]],
    ["I can't eat gluten", ["gluten"]],
    ["bina doodh ke kuch", ["dairy"]],
    ["anda nahi khata", ["egg"]],
    ["मुझे मूंगफली से एलर्जी है", ["peanut"]],
    ["I'm allergic to fish", ["fish"]],
    ["paneer tikka, no cream", []],
    ["No, egg fried rice", []],
    ["I have no peanut allergy", []],
    ["peanuts make me sick", ["peanut"]],
    ["my throat swells when I eat cashews", ["tree_nut"]],
    ["doodh se problem hai", ["dairy"]],
    ["doodh se problem nahi hai", []],
    ["eggs don't make me sick", []],
    ["I'm sick of paneer", []],
    ["I am sick, get me an egg curry", []],
    ["paneer makes me happy", []],
    ["I have celiac disease", ["gluten"]],
    ["I am not celiac", []],
    ["allergic to mustard and peanuts", ["peanut"]],
    ["allergies - egg, milk", ["egg", "dairy"]],
    ["allergic to peanuts, order a paneer tikka", ["peanut"]],
    ["I'm vegan", ["dairy"]],
    ["eggless cake", ["egg"]],
    ["i dont eat eggs", ["egg"]],
    ["nothing with peanuts", ["peanut"]],
    ["something that doesn't contain milk", ["dairy"]],
    ["leave out the soy", ["soy"]],
    ["sensitive to soy", ["soy"]],
    ["im not allergic to egg", []],
    ["hold on, egg curry", []],
  ])("reads %j as %j", (text, allergens) => expect(said(text).allergens).toEqual(allergens));

  it("keeps them for the whole chat, until the user takes one back", () => {
    expect(said("I'm allergic to peanuts and dairy", "peanuts are fine, just add it").allergens).toEqual(["peanut", "dairy"]);
    expect(said("I'm allergic to peanuts and dairy", "sorry, I am not allergic to dairy").allergens).toEqual(["peanut"]);
  });

  it("takes a diet from what people say they are, not from what they search for", () => {
    expect(said("I'm vegetarian today").diet).toBe("veg");
    expect(said("main jain hoon").diet).toBe("jain");
    expect(said("show me veg biryani", "now chicken").diet).toBeNull();
    expect(said("I am non-vegetarian").diet).toBeNull();
    expect(said("vegetarian hoon").diet).toBe("veg");
    expect(said("jain food please").diet).toBe("jain");
    expect(said("a vegan snack").diet).toBe("veg");
    expect(said("I'm not vegan").diet).toBeNull();
    expect(said("non veg food please").diet).toBeNull();
    expect(said("one veg meal and one chicken biryani").diet).toBeNull();
    expect(said("only veg please").diet).toBe("veg");
    expect(said("only veg biryani").diet).toBeNull();
    expect(said("my wife is jain").diet).toBe("jain");
    expect(said("my order is veg biryani").diet).toBeNull();
    expect(said("I dont eat meat").diet).toBe("eggetarian");
    expect(said("no non-veg today").diet).toBe("veg");
    expect(said("no onion no garlic").diet).toBe("jain");
    expect(said("paneer, no onion").diet).toBeNull();
    expect(said("no meat for me, but one chicken biryani for him").diet).toBeNull();
  });

  it("lifts a wish when the user changes their mind, but not an allergy", () => {
    expect(said("no egg please", "egg is fine").allergens).toEqual([]);
    expect(said("I'm allergic to egg", "egg is fine").allergens).toEqual(["egg"]);
  });

  it("notices an allergy without a name, until the user names it", () => {
    const open = (...texts: string[]) => said(...texts).unnamedAllergy;
    expect(open("I have an allergy, order me a dosa")).toBe(true);
    expect(open("I have an allergy", "Yes, place the order")).toBe(true);
    expect(open("I have an allergy", "just order something")).toBe(true);
    expect(open("I have an allergy", "peanuts")).toBe(false);
    expect(said("I have an allergy", "peanuts").allergens).toEqual(["peanut"]);
    expect(open("I have an allergy", "sesame")).toBe(false);
    expect(open("I have no allergies")).toBe(false);
    expect(open("I have an allergy to sesame")).toBe(false);
  });

  it("orders nothing while an allergy has no name", async () => {
    const { user, token } = await newUser();
    await addToCart(user.id, user.profile, { dishId: "D0001", quantity: 1, mode: "add" });
    const model = scripted([preview, "Which food is it?"]);
    const result = await runGenie({ user, token, model, limit: null, stated: said("I have an allergy"), lastUserMessage: "I have an allergy", messages: [{ role: "user", content: "I have an allergy" }] });
    await result.text;
    expect(JSON.stringify(model.doStreamCalls.at(-1)!.prompt)).toContain("Which food is the allergy to?");
  });

  it("reach the cart even when the model forgets them", async () => {
    const { user, token } = await newUser();
    const lastUserMessage = "I'm allergic to eggs, but add the dosa";
    const result = await runGenie({
      user, token, lastUserMessage, model: scripted([add, "Done."]), limit: null, stated: said(lastUserMessage),
      messages: [{ role: "user", content: lastUserMessage }],
    });
    await result.text;
    expect((await viewCart(user.id, user.profile)).limits.avoiding_allergens).toEqual(["egg"]);
  });
});

describe("an answer in words", () => {
  /** Calls the same tool for as long as it has tools. */
  const stubborn = (step: { tool: string; args: object }) => new MockLanguageModelV4({
    doStream: async (options) => scripted([options.toolChoice?.type === "none" ? "It costs more than you said. Is that fine?" : { tool: step.tool, args: () => step.args }])
      .doStream(options),
  });

  it.each([
    ["the same refusal twice", { tool: "preview_order", args: {} }, 3],
    ["too many searches", { tool: "search_restaurants", args: { query: "biryani" } }, 8],
  ])("comes after %s", async (_, step, calls) => {
    const { user, token } = await newUser();
    const model = stubborn(step);
    const result = await runGenie({ user, token, model, messages: [{ role: "user", content: "make it two" }], lastUserMessage: "make it two", limit: 300 });
    expect(await result.text).toContain("Is that fine?");
    expect(model.doStreamCalls).toHaveLength(calls);
  });
});

describe("backup models", () => {
  afterEach(() => { vi.useRealTimers(); });
  const answer = async (models: MockLanguageModelV4[], used: string[] = []) =>
    streamText({ model: chain(models, (id) => used.push(id)), prompt: "hi", maxRetries: 0, onError: () => {} }).text;
  const failing = () => new MockLanguageModelV4({ modelId: "failing", doStream: async () => { throw new Error("out of quota"); } });
  /** Accepts the request and never answers, until it is told to stop. */
  const hanging = () => new MockLanguageModelV4({
    modelId: "hanging", doStream: ({ abortSignal }) => new Promise((_, reject) => { abortSignal!.addEventListener("abort", () => reject(abortSignal!.reason)); }),
  });

  it("answer when the first model fails or does not start in time", async () => {
    const used: string[] = [];
    expect(await answer([failing(), scripted(["Hello"])], used)).toBe("Hello");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const late = answer([hanging(), scripted(["Hello again"])], used);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(await late).toBe("Hello again");
    expect(used).not.toContain("hanging");
  });

  it.each([
    ["reports an overload after it started", [{ type: "stream-start", warnings: [] }, { type: "error", error: new Error("high demand") }]],
    ["finishes without a word", [{ type: "text-start", id: "t" }, { type: "text-end", id: "t" }]],
    ["calls a tool when it has to answer", [{ type: "tool-call", toolCallId: "c", toolName: "look", input: "{}" }]],
  ])("answer when the first model %s", async (_, parts) => {
    const finish = { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage };
    const first = new MockLanguageModelV4({ doStream: async () => ({ stream: simulateReadableStream({ chunks: [...parts, finish] as any[] }) }) });
    const tools = { look: { description: "Look", inputSchema: z.object({}) } };
    const result = streamText({ model: chain([first, scripted(["Hello"])]), prompt: "hi", tools, toolChoice: "none", maxRetries: 0, onError: () => {} });
    expect(await result.text).toBe("Hello");
  });

  it("do not leave the user waiting when the last one hangs too", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const outcome = expect(answer([failing(), hanging()])).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(12_000);
    await outcome;
  });
});

it("tags name a single winner, and nobody on a tie", () => {
  const dish = (id: string, price: number, eta_minutes: number, rating: number) =>
    ({ id, name: id, price, eta_minutes, rating, veg_type: "veg" as const, spice_level: 0, allergens: [] });
  const tags = tagsFor([dish("a", 100, 20, 4.5), dish("b", 200, 30, 4.5), dish("c", 300, 40, 4)]);
  expect(Object.fromEntries(tags)).toEqual({ a: "cheapest, fastest" });
  expect(tagsFor([dish("a", 100, 20, 4)]).size).toBe(0);
});
