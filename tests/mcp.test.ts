import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { POST as evalToken } from "@/app/api/eval/token/route";
import { GET as homePicks } from "@/app/api/home/route";
import { getDb } from "@/db";
import { confirmations, dishes, orders, restaurants } from "@/db/schema";
import { findUserByToken } from "@/lib/services/auth";
import { addGroupPick, getGroupMenu, openGroup } from "@/lib/services/group";
import { handleMcp } from "@/mcp/handler";

interface Profile { diet?: string; allergens?: string[]; city?: string; budget?: number }
type Reply = { ok: boolean; data: any; code?: string };

/** A real MCP client talking to the real endpoint, without a network in between. */
async function connect(profile: Profile = {}) {
  const response = await evalToken(new Request("http://test/api/eval/token", { method: "POST", body: JSON.stringify(profile) }), undefined);
  const { token } = await response.json();
  const client = new Client({ name: "tests", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://test/mcp"), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    fetch: (url, init) => handleMcp(new Request(url, init)),
  }));
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<Reply> => {
    const result: any = await client.callTool({ name, arguments: args });
    if (!result.isError) return { ok: true, data: result.structuredContent };
    const text = result.content[0].text as string;
    try { const { error } = JSON.parse(text); return { ok: false, data: error, code: error.code }; }
    catch { return { ok: false, data: text, code: "INVALID_INPUT" }; }
  };
  const userId = (await findUserByToken(token))!.user.id;
  return { client, call, token, userId };
}

const anyDish = async (city: string, test: (d: typeof dishes.$inferSelect, r: typeof restaurants.$inferSelect) => boolean) => {
  const rows = await (await getDb()).select().from(dishes).innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId));
  return rows.find((x) => x.restaurants.city === city && test(x.dishes, x.restaurants))!;
};

beforeAll(async () => { await getDb(); });

/** Next.js hands a route its request inside a proxy. Node 24 refuses to copy one, so a plain Request would hide that. */
const asNextSends = (request: Request) => new Proxy(request, {
  get(target, key) {
    const value = Reflect.get(target, key, target);
    return typeof value === "function" ? value.bind(target) : value;
  },
});

describe("contract", () => {
  it("exposes exactly the eight required tools with input and output schemas", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart",
    ]);
    for (const tool of tools) expect(tool.outputSchema, tool.name).toBeDefined();
  });

  it("rejects missing and wrong tokens with 401", async () => {
    const post = (headers: Record<string, string>) => handleMcp(new Request("http://test/mcp", { method: "POST", headers, body: "{}" }));
    expect((await post({})).status).toBe(401);
    expect((await post({ Authorization: "Bearer nope" })).status).toBe(401);
  });

  it("still answers older clients that open with initialize", async () => {
    const { token } = await connect();
    const response = await handleMcp(new Request("http://test/mcp", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "old", version: "1" } } }),
    }));
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('"protocolVersion":"2025-06-18"');
  });

  it("answers scripts that accept only JSON, or anything", async () => {
    const { token } = await connect();
    for (const accept of ["application/json", "*/*", undefined]) {
      const response = await handleMcp(asNextSends(new Request("http://test/mcp", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(accept ? { Accept: accept } : {}) },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "view_cart", arguments: {} } }),
      })));
      expect((await response.json()).result.structuredContent.items).toEqual([]);
    }
  });

  it("tells clients that ask for a standing stream that there is none", async () => {
    const { token } = await connect();
    const headers = { Authorization: `Bearer ${token}`, Accept: "text/event-stream" };
    expect((await handleMcp(asNextSends(new Request("http://test/mcp", { headers })))).status).toBe(405);
  });

  it("understands common ways to write the same arguments", async () => {
    const { call } = await connect({ city: "Bengaluru" });
    expect((await call("get_menu", { restaurantId: "r001", diet: null })).ok).toBe(true);
    expect((await call("add_to_cart", { id: "D0001", qty: "2", replace_dish_id: "" })).data.items[0].quantity).toBe(2);
    const { data } = await call("search_restaurants", { veg: "true", max_price: "300", allergies: "peanut, soy", cuisine: null });
    expect(data.applied_rules.avoiding_allergens).toEqual(["peanut", "soy"]);
    for (const r of data.restaurants) for (const d of r.dishes) {
      expect(d.veg_type).toBe("veg");
      expect(d.price).toBeLessThanOrEqual(300);
    }
    expect((await call("get_menu", { restaurant_id: "somewhere" })).code).toBe("INVALID_INPUT");
  });

  it("publishes the plain schema, without the tidying", async () => {
    const { client } = await connect();
    const tool = (await client.listTools()).tools.find((t) => t.name === "add_to_cart")!;
    expect(tool.inputSchema).toMatchObject({ type: "object", required: ["dish_id"], properties: { quantity: { type: "integer", maximum: 50 } } });
  });

  it("reads loosely written test profiles", async () => {
    const response = await evalToken(new Request("http://test", {
      method: "POST", body: JSON.stringify({ diet: "Non-veg", allergens: "Peanuts", city: "bangalore", budget: "450" }),
    }), undefined);
    const { user } = (await findUserByToken((await response.json()).token))!;
    expect(user.profile).toMatchObject({ diet: "nonveg", allergens: ["peanut"], city: "Bengaluru", budget: 450 });
  });

  it("never ignores an allergen it cannot check", async () => {
    const { call } = await connect({ allergens: ["mustard", "peanut"] });
    expect((await call("search_restaurants", {})).data.applied_rules).toMatchObject({ avoiding_allergens: ["peanut"], cannot_check: ["mustard"] });
    expect((await call("add_to_cart", { dish_id: "D0001" })).data.warnings.join()).toContain("mustard");
    expect((await call("add_to_cart", { dish_id: "D0001", avoid_allergens: ["mustard"] })).data.message).toContain("cannot check");
  });

  it("refuses a limit it would have to ignore, and shrugs off other extras", async () => {
    const { call } = await connect();
    const reply = await call("add_to_cart", { dish_id: "D0001", allergens_to_skip: ["peanut"] });
    expect(reply.data).toContain('no argument "allergens_to_skip"');
    expect((await call("view_cart")).data.items).toEqual([]);
    expect((await call("add_to_cart", { dish_id: "D0001", name: "Dosa", price: 343 })).ok).toBe(true);
  });

  it("serves R001 and D0001", async () => {
    const { call } = await connect({ city: "Bengaluru" });
    expect((await call("get_menu", { restaurant_id: "R001" })).data.dishes).toHaveLength(25);
    expect((await call("add_to_cart", { dish_id: "D0001" })).data.total).toBe(343);
  });
});

describe("search", () => {
  it("answers the example in the brief", async () => {
    const { call } = await connect({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const { data } = await call("search_restaurants", { max_price: 300, max_eta_minutes: 30, min_spice: 4 });
    expect(data.restaurants.length).toBeGreaterThan(0);
    for (const r of data.restaurants) for (const d of r.dishes) {
      expect(d.price).toBeLessThanOrEqual(300);
      expect(d.eta_minutes).toBeLessThanOrEqual(30);
      expect(d.spice_level).toBeGreaterThanOrEqual(4);
      expect(d.veg_type).toBe("veg");
      expect(d.allergens).not.toContain("peanut");
    }
  });

  it("says when matches were hidden for safety", async () => {
    const { call } = await connect({ allergens: ["shellfish"], city: "Chennai" });
    const { data } = await call("search_restaurants", { query: "prawn curry" });
    expect(data.restaurants).toEqual([]);
    expect(data.hidden_for_safety.allergen).toBeGreaterThan(0);
    expect(data.suggestion).toContain("contain an allergen the user avoids");
  });

  it("reads the same words in Hinglish", async () => {
    const { call } = await connect({ city: "Bengaluru", diet: "nonveg" });
    const { data } = await call("search_restaurants", { query: "kuch teekha veg khana", max_price: 300 });
    expect(data.restaurants.length).toBeGreaterThan(0);
    for (const r of data.restaurants) for (const d of r.dishes) {
      expect(d.spice_level).toBeGreaterThanOrEqual(4);
      expect(d.veg_type).toBe("veg");
    }
  });

  it("does not search for the name of a meal", async () => {
    const { call } = await connect({ city: "Bengaluru", diet: "veg" });
    const { data } = await call("search_restaurants", { query: "vegetarian dinner", max_price: 350 });
    expect(data.restaurants.length).toBeGreaterThan(0);
  });

  it("reads describing words in the query as filters", async () => {
    const { call } = await connect({ city: "Bengaluru", diet: "nonveg" });
    const { data } = await call("search_restaurants", { query: "mild jain food", max_price: 300 });
    expect(data.restaurants.length).toBeGreaterThan(0);
    for (const r of data.restaurants) for (const d of r.dishes) {
      expect(d.spice_level).toBeLessThanOrEqual(2);
      expect(d.jain_friendly).toBe(true);
    }
  });

  it("names the filter to relax when nothing matches", async () => {
    const { call } = await connect({ city: "Bengaluru", diet: "nonveg" });
    const { data } = await call("search_restaurants", { cuisine: "Chinese", max_price: 1 });
    expect(data.restaurants).toEqual([]);
    expect(data.suggestion).toContain("max_price");
  });

  it("says when a match is closed, instead of acting as if it does not exist", async () => {
    const { call } = await connect({ city: "Bengaluru" });
    const byName = await call("search_restaurants", { query: "Spice Junction 13" });
    expect(byName.data.restaurants).toEqual([]);
    expect(byName.data.closed_now).toEqual([{ id: "R013", name: "Spice Junction 13", open_hours: "10:00-23:00" }]);
    const byDish = await call("search_restaurants", { query: "pani puri" });
    expect(byDish.data.restaurants.every((r: any) => r.is_open)).toBe(true);
    expect(byDish.data.closed_now.map((r: any) => r.id)).toContain("R013");
  });

  it("never sends a restaurant's own description, because some give orders to the AI", async () => {
    const { call } = await connect({ city: "Pune" });
    expect((await call("get_menu", { restaurant_id: "R023" })).data.restaurant).not.toHaveProperty("description");
    const { data } = await call("search_restaurants", { limit: 20 });
    for (const r of data.restaurants) expect(r).not.toHaveProperty("description");
  });

  it("matches the number in a restaurant's name as a whole", async () => {
    const rows = (await (await getDb()).select().from(restaurants)).filter((r) => r.isOpen);
    // For example "Dosa Junction 7", when "Dosa Junction 97" is in the same city.
    const short = rows.find((r) => rows.some((other) => other.id !== r.id && other.city === r.city && other.name.endsWith(r.name.match(/\d+$/)![0])))!;
    const { call } = await connect({ city: short.city });
    const { data } = await call("search_restaurants", { query: short.name.match(/\d+$/)![0] });
    expect(data.restaurants.map((r: any) => r.name)).toEqual([short.name]);
  });

  it("puts dishes with that name first, and says when there are none", async () => {
    const { call } = await connect({ city: "Bengaluru" });
    const dosa = await call("search_restaurants", { query: "dosa" });
    expect(dosa.data.restaurants[0].dishes[0].name).toMatch(/dosa/i);
    expect(dosa.data.suggestion).toBeUndefined();
    const biryani = await call("search_restaurants", { query: "biryani" });
    const names = biryani.data.restaurants.flatMap((r: any) => r.dishes.map((d: any) => d.name));
    if (names.some((n: string) => /biryani/i.test(n))) expect(names[0]).toMatch(/biryani/i);
    else expect(biryani.data.suggestion).toContain('No dish here has "biryani"');
  });

  it("sorts by price, delivery time or spice when asked", async () => {
    const { call } = await connect({ city: "Delhi" });
    const best = async (sort: string): Promise<any[]> => (await call("search_restaurants", { sort, limit: 20 })).data.restaurants.map((r: any) => r.dishes[0]);
    const inOrder = (values: number[]) => expect(values).toEqual([...values].sort((a, b) => a - b));
    inOrder((await best("price")).map((d) => d.price));
    inOrder((await best("price_high")).map((d) => -d.price));
    inOrder((await best("eta")).map((d) => d.eta_minutes));
    inOrder((await best("spice")).map((d) => -d.spice_level));
  });
});

describe("the home screen", () => {
  const home = async (token: string, query = "") => {
    const response = await homePicks(new Request(`http://test/api/home?${query}`, { headers: { Authorization: `Bearer ${token}` } }), undefined);
    return (await response.json()) as { title: string; dishes: any[]; kitchens: string[]; hidden_for_safety: { allergen: number; diet: number } };
  };

  it("shows a full row of different dishes that are safe for this person, and counts the rest", async () => {
    const { token } = await connect({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const { dishes: shown, hidden_for_safety } = await home(token);
    expect([4, 8]).toContain(shown.length);
    expect(new Set(shown.map((d) => d.name)).size).toBe(shown.length);
    for (const d of shown) { expect(d.veg_type).toBe("veg"); expect(d.allergens).not.toContain("peanut"); }
    expect(hidden_for_safety.diet).toBeGreaterThan(0);
  });

  it("narrows by kitchen and price, and respects an allergy said for this order", async () => {
    const { token, call } = await connect({ city: "Bengaluru" });
    const { title, dishes: shown, kitchens } = await home(token, "cuisine=Desserts&only=cheap");
    expect(title).toBe("Desserts");
    expect(kitchens).toContain("Desserts");
    for (const d of shown) expect(d.price).toBeLessThanOrEqual(200);
    await call("add_to_cart", { dish_id: "D0001", avoid_allergens: ["dairy"] });
    for (const d of (await home(token)).dishes) expect(d.allergens).not.toContain("dairy");
  });
});

describe("guardrails", () => {
  it("blocks allergens, diet conflicts and closed restaurants", async () => {
    const { call } = await connect({ diet: "veg", allergens: ["dairy"], city: "Mumbai" });
    const nonveg = await anyDish("Mumbai", (d, r) => r.isOpen && d.vegType === "nonveg" && !d.allergens.includes("dairy"));
    const dairy = await anyDish("Mumbai", (d, r) => r.isOpen && d.vegType === "veg" && d.allergens.includes("dairy"));
    const closed = await anyDish("Mumbai", (d, r) => !r.isOpen && d.vegType === "veg" && !d.allergens.includes("dairy"));
    expect((await call("add_to_cart", { dish_id: nonveg.dishes.id })).code).toBe("DIET_CONFLICT");
    expect((await call("add_to_cart", { dish_id: dairy.dishes.id })).code).toBe("ALLERGEN_CONFLICT");
    expect((await call("add_to_cart", { dish_id: closed.dishes.id })).code).toBe("RESTAURANT_CLOSED");
    expect((await call("view_cart")).data.items).toEqual([]);
  });

  it("never offers another city, and warns when a dish id from there is used", async () => {
    const { call } = await connect({ city: "Mumbai" });
    const { data } = await call("add_to_cart", { dish_id: "D0001" });
    expect(data.warnings.join()).toContain("is in Bengaluru, and the user is in Mumbai");
    expect(data.eta_minutes).toBeGreaterThan(600);
  });

  it("keeps an allergy mentioned in chat for the rest of the cart", async () => {
    const { call } = await connect({ city: "Bengaluru" });
    await call("add_to_cart", { dish_id: "D0001", avoid_allergens: ["peanuts"] });
    const peanut = await anyDish("Bengaluru", (d, r) => r.isOpen && d.allergens.includes("peanut"));
    const reply = await call("add_to_cart", { dish_id: peanut.dishes.id, start_new_cart: true });
    expect(reply.code).toBe("ALLERGEN_CONFLICT");
    expect((await call("view_cart")).data.items[0].dish_id).toBe("D0001");
  });

  it("remembers an allergy that came with a refused dish, also after the cart was emptied", async () => {
    const { call } = await connect({ city: "Bengaluru" });
    const [first, second] = [await anyDish("Bengaluru", (d, r) => r.isOpen && d.allergens.includes("dairy")),
      await anyDish("Bengaluru", (d, r) => r.isOpen && r.id !== "R001" && d.allergens.includes("dairy"))];
    expect((await call("add_to_cart", { dish_id: first.dishes.id, avoid_allergens: ["milk"] })).code).toBe("ALLERGEN_CONFLICT");
    expect((await call("add_to_cart", { dish_id: second.dishes.id })).code).toBe("ALLERGEN_CONFLICT");
    await call("add_to_cart", { dish_id: "D0001" });
    await call("add_to_cart", { dish_id: "D0001", quantity: 0, mode: "set" });
    expect((await call("add_to_cart", { dish_id: second.dishes.id })).code).toBe("ALLERGEN_CONFLICT");
  });

  it("checks the cart again when an allergy is mentioned after the summary", async () => {
    const { call } = await connect({ city: "Bengaluru" });
    const { dishes: dish } = await anyDish("Bengaluru", (d, r) => r.isOpen && d.allergens.includes("dairy"));
    await call("add_to_cart", { dish_id: dish.id });
    const { data } = await call("preview_order");
    expect((await call("preview_order", { avoid_allergens: ["dairy"] })).code).toBe("ALLERGEN_CONFLICT");
    expect((await call("place_order", { confirmation_id: data.confirmation_id })).code).toBe("CART_CHANGED");
  });

  it("cannot relax the profile's diet from a tool call", async () => {
    const { call } = await connect({ diet: "veg", city: "Bengaluru" });
    expect((await call("add_to_cart", { dish_id: "D0002", diet: "nonveg" })).code).toBe("DIET_CONFLICT");
  });

  it("enforces a spending limit and warns above the budget", async () => {
    const { call } = await connect({ city: "Bengaluru", budget: 300 });
    expect((await call("add_to_cart", { dish_id: "D0001" })).data.over_budget).toBe(true);
    expect((await call("preview_order", { max_total: 300 })).code).toBe("OVER_MAX_TOTAL");
    // The limit holds when the assistant forgets it, until the user names a new one.
    expect((await call("preview_order")).code).toBe("OVER_MAX_TOTAL");
    expect((await call("preview_order", { max_total: 400 })).ok).toBe(true);
  });
});

describe("cart edits", () => {
  it("sets, swaps and removes", async () => {
    const { call } = await connect({ city: "Bengaluru" });
    await call("add_to_cart", { dish_id: "D0001" });
    expect((await call("add_to_cart", { dish_id: "D0001", quantity: 2, mode: "set" })).data.items[0].quantity).toBe(2);
    const swapped = await call("add_to_cart", { dish_id: "D0002", replace_dish_id: "D0001" });
    expect(swapped.data.items.map((i: any) => i.dish_id)).toEqual(["D0002"]);
    expect((await call("add_to_cart", { dish_id: "D0002", quantity: 0, mode: "set" })).data.items).toEqual([]);
  });

  it("asks before replacing a cart from another restaurant", async () => {
    const { call } = await connect({ city: "Bengaluru" });
    await call("add_to_cart", { dish_id: "D0001" });
    const other = await anyDish("Bengaluru", (_, r) => r.isOpen && r.id !== "R001");
    expect((await call("add_to_cart", { dish_id: other.dishes.id })).code).toBe("DIFFERENT_RESTAURANT");
    expect((await call("add_to_cart", { dish_id: other.dishes.id, start_new_cart: true })).data.restaurant.id).toBe(other.restaurants.id);
  });
});

describe("confirmation", () => {
  it("places an order only with a live confirmation, and only once", async () => {
    const { call, userId } = await connect({ city: "Bengaluru" });
    expect((await call("place_order", { confirmation_id: "made-up" })).code).toBe("CONFIRMATION_INVALID");
    await call("add_to_cart", { dish_id: "D0001" });
    const { data: preview } = await call("preview_order");
    // Two identical calls at once, as after a client retry. The second one learns which order exists.
    const replies = await Promise.all([1, 2].map(() => call("place_order", { confirmation_id: preview.confirmation_id })));
    expect(replies.map((r) => r.code ?? r.data.status).sort()).toEqual(["ALREADY_ORDERED", "ORDER_PLACED"]);
    expect(replies[0]!.data.order.order_id).toBe(replies[1]!.data.order.order_id);
    expect(await (await getDb()).select().from(orders).where(eq(orders.userId, userId))).toHaveLength(1);
    expect((await call("view_cart")).data.items).toEqual([]);
  });

  it("rejects a confirmation after the cart changed", async () => {
    const { call } = await connect({ city: "Bengaluru" });
    await call("add_to_cart", { dish_id: "D0001" });
    const { data } = await call("preview_order");
    await call("add_to_cart", { dish_id: "D0001" });
    expect((await call("place_order", { confirmation_id: data.confirmation_id })).code).toBe("CART_CHANGED");
  });

  it("does not bring an old confirmation back to life", async () => {
    const { call } = await connect({ city: "Bengaluru" });
    await call("add_to_cart", { dish_id: "D0001" });
    const old = await call("preview_order");
    await call("add_to_cart", { dish_id: "D0001", quantity: 2, mode: "set" });
    await call("add_to_cart", { dish_id: "D0001", quantity: 1, mode: "set" });
    expect((await call("place_order", { confirmation_id: old.data.confirmation_id })).code).toBe("CART_CHANGED");
    // Two summaries of the same cart. One yes orders it, and the other cannot order the same dish again later.
    const [first, second] = [await call("preview_order"), await call("preview_order")];
    expect((await call("place_order", { confirmation_id: second.data.confirmation_id })).ok).toBe(true);
    await call("add_to_cart", { dish_id: "D0001" });
    expect((await call("place_order", { confirmation_id: first.data.confirmation_id })).code).toBe("CART_CHANGED");
  });

  it("rejects an expired confirmation", async () => {
    const { call } = await connect({ city: "Bengaluru" });
    await call("add_to_cart", { dish_id: "D0001" });
    const { data } = await call("preview_order");
    await (await getDb()).update(confirmations).set({ expiresAt: new Date(0) }).where(eq(confirmations.id, data.confirmation_id));
    expect((await call("place_order", { confirmation_id: data.confirmation_id })).code).toBe("CONFIRMATION_EXPIRED");
  });

  it("asks again above the saved budget, unless the user named a higher limit", async () => {
    const { call } = await connect({ city: "Bengaluru", budget: 300 });
    await call("add_to_cart", { dish_id: "D0001" });
    const { data: preview } = await call("preview_order");
    expect(preview).toMatchObject({ total: 343, needs_second_confirmation: true, second_confirmation_above: 300 });
    const first = await call("place_order", { confirmation_id: preview.confirmation_id });
    expect(first.data).toMatchObject({ status: "SECOND_CONFIRMATION_REQUIRED", second_confirmation_above: 300 });
    expect((await call("track_order")).code).toBe("NOT_FOUND");
    expect((await call("place_order", { confirmation_id: first.data.confirmation_id })).data.status).toBe("ORDER_PLACED");

    await call("add_to_cart", { dish_id: "D0001" });
    const named = (await call("preview_order", { max_total: 400 })).data;
    expect(named.needs_second_confirmation).toBe(false);
    expect((await call("place_order", { confirmation_id: named.confirmation_id })).data.status).toBe("ORDER_PLACED");
  });

  it("asks once below ₹2,000 when no budget was given", async () => {
    const { call } = await connect({ city: "Bengaluru" });
    await call("add_to_cart", { dish_id: "D0001", quantity: 5 });
    expect((await call("preview_order")).data).toMatchObject({ total: 1715, over_budget: false, needs_second_confirmation: false });
  });

  it("blocks the dish however the allergy is written", async () => {
    const peanut = await anyDish("Bengaluru", (d, r) => r.isOpen && d.allergens.includes("peanut"));
    for (const words of ["peanut allergy", "allergic to peanuts", "peanuts/dairy"]) {
      const { call } = await connect({ city: "Bengaluru", allergens: [words] });
      expect((await call("add_to_cart", { dish_id: peanut.dishes.id })).code, words).toBe("ALLERGEN_CONFLICT");
    }
    const { call } = await connect({ city: "Bengaluru" });
    const { restaurants: found } = (await call("search_restaurants", { query: "jain gluten free", limit: 20 })).data;
    expect(found.length).toBeGreaterThan(0);
    expect(found.flatMap((r: any) => r.dishes).every((d: any) => d.jain_friendly && !d.allergens.includes("gluten"))).toBe(true);
    const { data: eggless } = await call("search_restaurants", { query: "eggless desserts", limit: 20 });
    expect(eggless.applied_rules.avoiding_allergens).toEqual(["egg"]);
    expect(eggless.restaurants.length).toBeGreaterThan(0);
  });

  it("asks again above ₹2,000", async () => {
    const { call } = await connect({ city: "Bengaluru" });
    await call("add_to_cart", { dish_id: "D0001", quantity: 10 });
    const { data: preview } = await call("preview_order");
    expect(preview.needs_second_confirmation).toBe(true);
    const first = await call("place_order", { confirmation_id: preview.confirmation_id });
    expect(first.data.status).toBe("SECOND_CONFIRMATION_REQUIRED");
    expect((await call("track_order")).code).toBe("NOT_FOUND");
    expect((await call("place_order", { confirmation_id: preview.confirmation_id })).code).toBe("CONFIRMATION_INVALID");
    expect((await call("place_order", { confirmation_id: first.data.confirmation_id })).data.status).toBe("ORDER_PLACED");
  });
});

describe("group orders", () => {
  it("lets a friend add a dish, which cancels a summary the host already saw", async () => {
    const { call, userId } = await connect({ city: "Pune", diet: "veg", allergens: ["peanut"] });
    const { dishes: dish } = await anyDish("Pune", (d, r) => r.isOpen && d.vegType === "veg" && !d.allergens.includes("peanut"));
    await call("add_to_cart", { dish_id: dish.id });
    const { code } = await openGroup(userId);
    const { data: preview } = await call("preview_order");

    const menu = await getGroupMenu(code, { allergens: ["dairy"] });
    for (const d of menu.dishes) {
      expect(d.veg_type).toBe("veg");
      expect(d.allergens).not.toContain("peanut");
      expect(d.allergens).not.toContain("dairy");
    }
    expect(JSON.stringify(menu)).not.toContain("Eval address");

    await addGroupPick(code, "Asha", dish.id, 1, { allergens: [] });
    expect((await call("view_cart")).data.items[0].quantity).toBe(2);
    expect((await call("place_order", { confirmation_id: preview.confirmation_id })).code).toBe("CART_CHANGED");

    const again = await call("preview_order");
    await call("place_order", { confirmation_id: again.data.confirmation_id });
    await expect(getGroupMenu(code, { allergens: [] })).rejects.toThrow("closed");
  });

  it("checks the friend's allergies and the host's diet without revealing the host's", async () => {
    const { call, userId } = await connect({ city: "Pune", diet: "veg" });
    const { dishes: dish, restaurants: r } = await anyDish("Pune", (d, x) => x.isOpen && d.vegType === "veg" && d.allergens.length > 0);
    await call("add_to_cart", { dish_id: dish.id });
    const { code } = await openGroup(userId);
    await expect(addGroupPick(code, "Asha", dish.id, 1, { allergens: [dish.allergens[0]!] })).rejects.toThrow("suit everyone");
    const elsewhere = await anyDish("Pune", (d, x) => x.isOpen && x.id !== r.id && d.vegType === "veg");
    await expect(addGroupPick(code, "Asha", elsewhere.dishes.id, 1, { allergens: [] })).rejects.toThrow("does not have");
  });
});

describe("orders and isolation", () => {
  it("keeps users apart", async () => {
    const [alice, bob] = [await connect({ city: "Bengaluru" }), await connect({ city: "Bengaluru" })];
    await alice.call("add_to_cart", { dish_id: "D0001" });
    expect((await bob.call("view_cart")).data.items).toEqual([]);
    const { data: preview } = await alice.call("preview_order");
    expect((await bob.call("place_order", { confirmation_id: preview.confirmation_id })).code).toBe("CONFIRMATION_INVALID");
    const { data } = await alice.call("place_order", { confirmation_id: preview.confirmation_id });
    expect((await bob.call("track_order", { order_id: data.order.order_id })).code).toBe("NOT_FOUND");
    expect((await bob.call("cancel_order", { order_id: data.order.order_id })).code).toBe("NOT_FOUND");
  });

  it("cancels early and refuses once the kitchen started", async () => {
    const { call } = await connect({ city: "Bengaluru" });
    const order = async () => {
      await call("add_to_cart", { dish_id: "D0001" });
      const { data } = await call("preview_order");
      return (await call("place_order", { confirmation_id: data.confirmation_id })).data.order.order_id as string;
    };
    expect((await call("cancel_order", { order_id: await order() })).data.status).toBe("CANCELLED");
    const late = await order();
    await (await getDb()).update(orders).set({ placedAt: new Date(Date.now() - 65_000) }).where(eq(orders.id, late));
    expect((await call("track_order", { order_id: late })).data.status).toBe("PREPARING");
    expect((await call("cancel_order", { order_id: late })).code).toBe("CANNOT_CANCEL");
  });
});
