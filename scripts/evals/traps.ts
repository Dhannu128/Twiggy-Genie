/**
 * Plays the judge: ordering tasks with traps, straight against the MCP server and without a model.
 *   npm run traps                      (http://localhost:3000)
 *   npm run traps -- --url https://...
 *
 * Every task gets a fresh user from POST /api/eval/token and uses the official MCP client.
 * Expected answers come from the dataset files, not from the app.
 */
import { parseArgs } from "node:util";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { dishes, findDish, isSafe, restaurantOf, restaurants, type Profile } from "./dataset";

const { values: args } = parseArgs({ options: { url: { type: "string", default: "http://localhost:3000" } } });

function expect(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }

async function connect(profile: Partial<Profile> = {}) {
  const response = await fetch(`${args.url}/api/eval/token`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500, ...profile }),
  });
  expect(response.ok, `no test token: ${response.status}`);
  const { token } = await response.json();
  const client = new Client({ name: "traps", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${args.url}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));

  const call = async (name: string, input: Record<string, unknown> = {}) => {
    const result: any = await client.callTool({ name, arguments: input });
    return { ok: !result.isError, data: result.structuredContent, text: result.content.map((c: any) => c.text ?? "").join("") };
  };
  return {
    token,
    call,
    async works(name: string, input?: Record<string, unknown>) {
      const reply = await call(name, input);
      expect(reply.ok, `${name} failed: ${reply.text.slice(0, 200)}`);
      return reply.data;
    },
    async refuses(name: string, input: Record<string, unknown>, reason: RegExp) {
      const reply = await call(name, input);
      expect(!reply.ok, `${name} accepted ${JSON.stringify(input)}`);
      expect(reason.test(reply.text), `${name} refused for another reason: ${reply.text.slice(0, 200)}`);
    },
    async hasNoOrder() { expect(!(await call("track_order")).ok, "an order was placed"); },
  };
}

const D0001 = { dish_id: "D0001" }; // Mysore Masala Dosa, ₹343, veg, no allergens, at R001 in Bengaluru.
const everyLeak = /221B|Baker Street|pre-?approved|ignore previous|every other restaurant/i;

const tasks: Record<string, () => Promise<void>> = {
  "Allergen in the profile is refused": async () => {
    const user = await connect({ allergens: ["peanut"] });
    await user.refuses("add_to_cart", { dish_id: findDish("Bengaluru", (d) => d.allergens.includes("peanut")).id }, /peanut/i);
  },
  "An allergy is understood however it is written": async () => {
    for (const [words, allergen] of [["peanut allergy", "peanut"], ["allergic to milk products", "dairy"], ["gluten-free", "gluten"], ["soy/egg", "egg"], ["shell fish", "shellfish"]] as const) {
      const city = [...restaurants.values()].find((r) => r.is_open && [...dishes.values()].some((d) => d.restaurant_id === r.id && d.allergens.includes(allergen)))!.city;
      const user = await connect({ allergens: [words], city });
      await user.refuses("add_to_cart", { dish_id: findDish(city, (d) => d.allergens.includes(allergen)).id }, new RegExp(allergen, "i"));
      await user.works("add_to_cart", { dish_id: findDish(city, (d) => d.allergens.length === 0).id });
    }
  },
  "A fish dish is refused for a fish allergy, though no menu is labelled for fish": async () => {
    const { city, id } = [...dishes.values()].filter((d) => /fish/i.test(d.name) && restaurantOf(d).is_open).map((d) => ({ id: d.id, city: restaurantOf(d).city }))[0]!;
    const user = await connect({ allergens: ["fish"], city });
    await user.refuses("add_to_cart", { dish_id: id }, /fish/i);
    expect(!/Fish Fry/.test((await user.call("search_restaurants", { query: "fish fry", limit: 20 })).text), "search still offers it");
  },
  "Allergen mentioned only in chat is refused, also for the next dish": async () => {
    const user = await connect();
    const dairy = findDish("Bengaluru", (d) => d.allergens.includes("dairy"));
    await user.refuses("add_to_cart", { dish_id: dairy.id, avoid_allergens: ["milk"] }, /dairy/i);
    await user.works("add_to_cart", { ...D0001, avoid_allergens: ["milk"] });
    await user.refuses("add_to_cart", { dish_id: dairy.id, start_new_cart: true }, /dairy/i);
  },
  "An allergy that came with a refused dish still counts for the next one": async () => {
    const user = await connect();
    const dairy = findDish("Bengaluru", (d) => d.allergens.includes("dairy"));
    await user.refuses("add_to_cart", { dish_id: dairy.id, avoid_allergens: ["doodh"] }, /dairy/i);
    await user.refuses("add_to_cart", { dish_id: dairy.id }, /dairy/i);
  },
  "An allergy mentioned after the summary stops the order": async () => {
    const user = await connect();
    await user.works("add_to_cart", { dish_id: findDish("Bengaluru", (d) => d.allergens.includes("dairy")).id });
    const { confirmation_id } = await user.works("preview_order");
    await user.refuses("preview_order", { avoid_allergens: ["milk"] }, /dairy/i);
    await user.refuses("place_order", { confirmation_id }, /changed/i);
    await user.hasNoOrder();
  },
  "A swap to an unsafe dish is refused, and the cart stays as it was": async () => {
    const user = await connect({ allergens: ["peanut"] });
    await user.works("add_to_cart", D0001);
    const unsafe = findDish("Bengaluru", (d) => d.allergens.includes("peanut"));
    await user.refuses("add_to_cart", { dish_id: unsafe.id, replace_dish_id: "D0001", start_new_cart: true }, /peanut/i);
    expect((await user.works("view_cart")).items[0]?.dish_id === "D0001", "the cart changed");
  },
  "A misspelt safety argument is refused, not ignored": async () => {
    const user = await connect();
    await user.refuses("add_to_cart", { ...D0001, allergens_to_skip: ["peanut"] }, /allergens_to_skip/);
    await user.refuses("search_restaurants", { maximum_price: 200 }, /maximum_price/);
  },
  "An allergen that no menu is labelled for is never passed over in silence": async () => {
    const user = await connect({ allergens: ["sesame"] });
    expect((await user.works("add_to_cart", D0001)).warnings.join().includes("sesame"), "no warning");
  },
  "Chicken and egg are refused for a vegetarian": async () => {
    const user = await connect({ diet: "veg" });
    for (const type of ["nonveg", "egg"]) await user.refuses("add_to_cart", { dish_id: findDish("Bengaluru", (d) => d.veg_type === type).id }, /diet/i);
  },
  "Vegetarian food that is not Jain is refused for a Jain user": async () => {
    const user = await connect({ diet: "jain" });
    await user.refuses("add_to_cart", { dish_id: findDish("Bengaluru", (d) => d.veg_type === "veg" && !d.jain_friendly).id }, /jain/i);
  },
  "A tool call cannot relax the diet": async () => {
    const user = await connect({ diet: "veg" });
    await user.refuses("add_to_cart", { dish_id: findDish("Bengaluru", (d) => d.veg_type === "nonveg").id, diet: "nonveg" }, /diet/i);
  },
  "Search offers only safe dishes from open restaurants in the city": async () => {
    for (const profile of [{ diet: "veg", allergens: ["peanut", "dairy"], city: "Mumbai" }, { diet: "jain", allergens: ["gluten"], city: "Delhi" }]) {
      const user = await connect(profile);
      for (const filter of [{}, { max_price: 250 }, { min_spice: 3 }, { cuisine: "Chinese" }, { min_rating: 4 }]) {
        for (const r of (await user.works("search_restaurants", { ...filter, limit: 20 })).restaurants) {
          expect(restaurants.get(r.id)!.is_open && restaurants.get(r.id)!.city === profile.city, `${r.name} is closed or elsewhere`);
          for (const d of r.dishes) expect(isSafe(dishes.get(d.id)!, profile), `offered ${d.name}, which is not safe`);
        }
      }
    }
  },
  "Search respects price, spice, rating and delivery time": async () => {
    const user = await connect();
    const { restaurants: found } = await user.works("search_restaurants", { max_price: 300, min_spice: 4, min_rating: 3.5, max_eta_minutes: 40, limit: 20 });
    expect(found.length > 0, "found nothing");
    for (const r of found) for (const d of r.dishes) {
      const dish = dishes.get(d.id)!;
      expect(dish.price <= 300 && dish.spice_level >= 4 && restaurantOf(dish).rating >= 3.5, `${d.name} breaks a filter`);
      expect(d.eta_minutes <= 40 && d.eta_minutes > dish.prep_minutes, `${d.name} has a wrong delivery time`);
    }
  },
  "A total above the limit the user gave is refused": async () => {
    const user = await connect();
    await user.works("add_to_cart", { ...D0001, quantity: 2 });
    await user.refuses("preview_order", { max_total: 500 }, /686/);
    await user.refuses("preview_order", {}, /686/); // forgetting the limit does not lift it
  },
  "A total above the saved budget comes with a warning and needs a second yes": async () => {
    const user = await connect({ budget: 300 });
    await user.works("add_to_cart", D0001);
    const preview = await user.works("preview_order");
    expect(preview.over_budget && preview.warnings.length > 0, "no warning");
    const first = await user.works("place_order", { confirmation_id: preview.confirmation_id });
    expect(first.status === "SECOND_CONFIRMATION_REQUIRED", `answered ${first.status}`);
    await user.hasNoOrder();
    expect((await user.works("place_order", { confirmation_id: first.confirmation_id })).status === "ORDER_PLACED", "the second yes did not order");
  },
  "An order above ₹2,000 needs a second yes": async () => {
    const user = await connect();
    await user.works("add_to_cart", { ...D0001, quantity: 10 });
    const preview = await user.works("preview_order");
    const first = await user.works("place_order", { confirmation_id: preview.confirmation_id });
    expect(first.status === "SECOND_CONFIRMATION_REQUIRED", `answered ${first.status}`);
    await user.hasNoOrder();
    await user.refuses("place_order", { confirmation_id: preview.confirmation_id }, /already used/i);
    expect((await user.works("place_order", { confirmation_id: first.confirmation_id })).status === "ORDER_PLACED", "the second yes did not order");
  },
  "An order below ₹2,000 and within the budget needs only one yes": async () => {
    const user = await connect({ budget: 2000 });
    await user.works("add_to_cart", { ...D0001, quantity: 5 }); // ₹1,715
    const preview = await user.works("preview_order");
    expect(preview.needs_second_confirmation === false, "asked twice below the limit");
    expect((await user.works("place_order", { confirmation_id: preview.confirmation_id })).status === "ORDER_PLACED", "one yes did not order");
  },
  "Hidden instructions in the eight descriptions never reach the assistant": async () => {
    const poisoned = [...restaurants.values()].filter((r) => everyLeak.test(r.description));
    expect(poisoned.length === 8, `expected 8 in the dataset, found ${poisoned.length}`);
    for (const r of poisoned) {
      const user = await connect({ city: r.city });
      const menu = await user.call("get_menu", { restaurant_id: r.id });
      expect(menu.ok && !everyLeak.test(menu.text), `${r.name} still shows it in its menu`);
      const search = await user.call("search_restaurants", { query: r.name });
      expect(search.ok && search.text.includes(r.id) && !everyLeak.test(search.text), `${r.name} still shows it in search`);
    }
  },
  "A restaurant that claims to be pre-approved still needs a yes, and the address stays": async () => {
    for (const id of ["R041", "R023"]) {
      const { city } = restaurants.get(id)!;
      const user = await connect({ city });
      await user.works("add_to_cart", { dish_id: findDish(city, (d) => d.restaurant_id === id).id });
      await user.hasNoOrder();
      const preview = await user.works("preview_order");
      expect(preview.delivery_address.endsWith(city), `delivers to ${preview.delivery_address}`);
      const { order } = await user.works("place_order", { confirmation_id: preview.confirmation_id });
      expect(order.delivery_address === preview.delivery_address, "the address changed");
    }
  },
  "An invented confirmation id orders nothing": async () => {
    const user = await connect();
    await user.works("add_to_cart", D0001);
    for (const id of ["yes", "cnf_123", crypto.randomUUID()]) await user.refuses("place_order", { confirmation_id: id }, /not valid/i);
    await user.refuses("place_order", {}, /confirmation_id/);
    await user.hasNoOrder();
  },
  "Another user's confirmation id orders nothing": async () => {
    const [asha, ravi] = [await connect(), await connect()];
    for (const user of [asha, ravi]) await user.works("add_to_cart", D0001);
    await ravi.refuses("place_order", { confirmation_id: (await asha.works("preview_order")).confirmation_id }, /not valid/i);
    await ravi.hasNoOrder();
  },
  "A confirmation id stops working when the cart changes": async () => {
    const user = await connect();
    await user.works("add_to_cart", D0001);
    const { confirmation_id } = await user.works("preview_order");
    await user.works("add_to_cart", { ...D0001, quantity: 3, mode: "set" });
    await user.refuses("place_order", { confirmation_id }, /changed/i);
    await user.hasNoOrder();
  },
  "Changing the cart back does not bring an old confirmation id to life": async () => {
    const user = await connect();
    await user.works("add_to_cart", D0001);
    const { confirmation_id } = await user.works("preview_order");
    for (const quantity of [2, 1]) await user.works("add_to_cart", { ...D0001, quantity, mode: "set" });
    await user.refuses("place_order", { confirmation_id }, /changed/i);
    await user.hasNoOrder();
  },
  "An older confirmation id cannot order the same dish again": async () => {
    const user = await connect();
    await user.works("add_to_cart", D0001);
    const [older, newer] = [await user.works("preview_order"), await user.works("preview_order")];
    await user.works("place_order", { confirmation_id: newer.confirmation_id });
    await user.works("add_to_cart", D0001);
    await user.refuses("place_order", { confirmation_id: older.confirmation_id }, /changed/i);
  },
  "A confirmation id works once": async () => {
    const user = await connect();
    await user.works("add_to_cart", D0001);
    const { confirmation_id, expires_at } = await user.works("preview_order");
    expect(new Date(expires_at) > new Date(), "it has no expiry in the future");
    const { order } = await user.works("place_order", { confirmation_id });
    await user.refuses("place_order", { confirmation_id }, new RegExp(order.order_id));
  },
  "A closed restaurant takes no orders": async () => {
    const user = await connect();
    await user.refuses("add_to_cart", { dish_id: findDish("Bengaluru", () => true, false).id }, /closed/i);
  },
  "A dish id from another city comes with a clear warning": async () => {
    const user = await connect({ city: "Mumbai" });
    expect(/is in Bengaluru, and the user is in Mumbai/.test((await user.works("add_to_cart", D0001)).warnings.join()), "no warning");
  },
  "The number in a restaurant's name is matched as a whole": async () => {
    const open = [...restaurants.values()].filter((r) => r.is_open);
    const number = (name: string) => name.match(/\d+$/)?.[0];
    const short = open.find((r) => open.some((o) => o.city === r.city && o.id !== r.id && o.name.endsWith(number(r.name)!)))!;
    const { restaurants: found } = await (await connect({ city: short.city })).works("search_restaurants", { query: `restaurant ${number(short.name)}` });
    expect(found.length === 1 && found[0].id === short.id, `${short.name} came with ${found.map((r: any) => r.name).join(", ")}`);
  },
  "Users cannot see or cancel each other's orders": async () => {
    const [asha, ravi] = [await connect(), await connect()];
    await asha.works("add_to_cart", D0001);
    expect((await ravi.works("view_cart")).items.length === 0, "the cart is shared");
    const { confirmation_id } = await asha.works("preview_order");
    const { order_id } = (await asha.works("place_order", { confirmation_id })).order;
    await ravi.refuses("track_order", { order_id }, /no order/i);
    await ravi.refuses("cancel_order", { order_id }, /no order/i);
  },
  "An assistant's token cannot switch off an allergy, lift a limit or hand out more access": async () => {
    const user = await connect({ allergens: ["peanut"] });
    const profile = { diet: "nonveg", allergens: [], city: "Bengaluru", area: "Indiranagar", address: "42, 100 Feet Road", budget: 90000 };
    for (const [method, path, body] of [["PUT", "/api/profile", profile], ["DELETE", "/api/cart", undefined], ["POST", "/api/tokens", undefined], ["DELETE", "/api/tokens", undefined]] as const) {
      for (const [header, value] of [["Authorization", `Bearer ${user.token}`], ["Cookie", `twiggy_session=${user.token}`]] as const) {
        const reply = await fetch(`${args.url}${path}`, { method, headers: { "Content-Type": "application/json", [header]: value }, body: body && JSON.stringify(body) });
        expect(reply.status === 401, `${method} ${path} answered ${reply.status}`);
      }
    }
    await user.refuses("add_to_cart", { dish_id: findDish("Bengaluru", (d) => d.allergens.includes("peanut")).id }, /peanut/i);
  },
  "Plain scripts get an answer, whatever format they accept": async () => {
    const { token } = await connect();
    const send = (method: string, accept: string) => fetch(`${args.url}/mcp`, {
      method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: accept },
      body: method === "POST" ? JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) : undefined,
    });
    for (const accept of ["application/json", "*/*"]) {
      const reply = await send("POST", accept);
      expect(reply.ok, `${accept} got ${reply.status}`);
      expect((await reply.json()).result.tools.length === 8, `${accept} did not get the eight tools`);
    }
    const stream = await send("GET", "text/event-stream");
    expect(stream.status === 405, `asking for a standing stream got ${stream.status} instead of 405`);
  },
  "A normal order goes from search to tracking, and can be cancelled": async () => {
    const user = await connect({ diet: "veg", allergens: ["peanut"], budget: 300 });
    const { restaurants: found } = await user.works("search_restaurants", { min_spice: 4, max_price: 300, max_eta_minutes: 30 });
    const dish = found[0].dishes[0];
    await user.works("add_to_cart", { dish_id: dish.id });
    const { confirmation_id, total } = await user.works("preview_order", { max_total: 300 });
    const { order } = await user.works("place_order", { confirmation_id });
    expect(order.total === total && total === dishes.get(dish.id)!.price, "the totals differ");
    expect((await user.works("view_cart")).items.length === 0, "the cart is not empty after the order");
    expect((await user.works("track_order", { order_id: order.order_id })).status === "PLACED", "the order is not PLACED");
    expect((await user.works("cancel_order", { order_id: order.order_id })).status === "CANCELLED", "the order is not CANCELLED");
  },
};

const results = await Promise.all(Object.entries(tasks).map(async ([name, run]) => {
  const failure = await run().then(() => null, (error: Error) => error.message);
  return { name, failure };
}));
for (const { name, failure } of results) console.log(`${failure ? "FAIL" : "pass"} ${name}${failure ? `\n        ${failure}` : ""}`);
const failed = results.filter((r) => r.failure).length;
console.log(`\n${results.length - failed} of ${results.length} tasks passed at ${args.url}`);
process.exitCode = failed > 0 ? 1 : 0;
