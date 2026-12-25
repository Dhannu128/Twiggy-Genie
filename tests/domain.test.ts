import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { photoOf } from "@/components/DishPhoto";
import { travelMinutes } from "@/lib/domain/eta";
import { momentFor } from "@/lib/domain/moment";
import { canCancel, currentStatus, timeline } from "@/lib/domain/order-status";
import { findSafetyProblem, parseAllergens } from "@/lib/domain/safety";
import { allowToolCall } from "@/lib/services/rate-limit";
import dishes from "../data/dishes.json";

const dish = { name: "Test dish", vegType: "veg" as const, jainFriendly: false, allergens: [] };

it("has a photo for every dish", () => {
  expect(dishes.map((d) => photoOf(d.name)).filter((photo) => !existsSync(`public${photo}`))).toEqual([]);
});

describe("diet and allergy rules", () => {
  it.each([
    ["veg", "veg", true], ["veg", "egg", false], ["veg", "nonveg", false],
    ["eggetarian", "egg", true], ["eggetarian", "nonveg", false],
    ["nonveg", "nonveg", true], ["jain", "veg", false],
  ] as const)("%s user, %s dish: allowed = %s", (diet, vegType, allowed) => {
    expect(findSafetyProblem({ ...dish, vegType }, { allergens: [], diets: [diet] }) === null).toBe(allowed);
  });

  it("lets a Jain user have Jain-friendly food", () => {
    expect(findSafetyProblem({ ...dish, jainFriendly: true }, { allergens: [], diets: ["jain"] })).toBeNull();
  });

  it("reports the allergen first", () => {
    const problem = findSafetyProblem({ ...dish, vegType: "nonveg", allergens: ["shellfish"] }, { allergens: ["shellfish"], diets: ["veg"] });
    expect(problem?.code).toBe("ALLERGEN_CONFLICT");
  });

  it("understands everyday words and never drops an unknown one", () => {
    expect(parseAllergens(["Peanuts", "milk", "Tree Nuts", "prawns", "none"]).allergens).toEqual(["peanut", "dairy", "tree_nut", "shellfish"]);
    expect(parseAllergens(["nuts"]).allergens).toEqual(["peanut", "tree_nut"]);
    expect(parseAllergens(["moongfali", "doodh", "anda"]).allergens).toEqual(["peanut", "dairy", "egg"]);
    expect(parseAllergens(["mustard"]).unknown).toEqual(["mustard"]);
  });

  it.each([
    ["peanut allergy", ["peanut"]], ["allergic to peanuts", ["peanut"]], ["severe peanut allergy", ["peanut"]], ["peanut-free", ["peanut"]],
    ["no peanuts", ["peanut"]], ["lactose intolerance", ["dairy"]], ["milk products", ["dairy"]], ["gluten free", ["gluten"]], ["soya sauce", ["soy"]],
    ["peanuts/dairy", ["peanut", "dairy"]], ["peanuts and dairy", ["peanut", "dairy"]], ["allergies: nuts, milk", ["peanut", "tree_nut", "dairy"]],
    ["peanut butter", ["peanut"]], ["shell fish", ["shellfish"]], ["seafood", ["shellfish", "fish"]], ["fish", ["fish"]], ["मूंगफली", ["peanut"]],
    ["no allergies", []], ["none", []], ["n/a", []], ["", []],
  ])("reads %j as %j, with nothing left over", (words, allergens) => expect(parseAllergens([words])).toEqual({ allergens, unknown: [] }));

  it("keeps the part it does not know next to the part it does", () => {
    expect(parseAllergens(["peanuts and sesame seeds"])).toEqual({ allergens: ["peanut"], unknown: ["sesame seeds"] });
    expect(parseAllergens(["constructor"]).unknown).toEqual(["constructor"]);
  });

  it("finds fish by the dish's name, because no menu is labelled for it", () => {
    const fish = { ...dish, name: "Fish Fry (Large)", vegType: "nonveg" as const };
    expect(findSafetyProblem(fish, { allergens: ["fish"], diets: ["nonveg"] })?.code).toBe("ALLERGEN_CONFLICT");
    expect(findSafetyProblem(fish, { allergens: ["shellfish"], diets: ["nonveg"] })).toBeNull();
  });
});

it("stops a runaway loop of tool calls, and lets it go on after a minute", () => {
  const allowed = (now: number) => allowToolCall("looping", 3, now);
  expect([0, 1, 2, 3].map(allowed)).toEqual([true, true, true, false]);
  expect(allowed(60_000)).toBe(true);
});

describe("what suits the moment", () => {
  it.each([
    [8, null, "For breakfast"], [13, null, "For lunch"], [17, null, "For chai time"], [21, null, "For dinner"], [2, null, "For a late bite"],
    [21, { temperature: 24, raining: true }, "For the rain"], [13, { temperature: 38, raining: false }, "To cool down"],
    [8, { temperature: 9, raining: false }, "To warm up"], [13, { temperature: 26, raining: false }, "For lunch"],
  ])("at %i with %j it is %s", (hour, weather, title) => expect(momentFor(hour, weather).title).toBe(title));

  it("only names dishes that the catalogue has", () => {
    const known = new Set(dishes.map((d) => d.name.replace(/\s*\(.*\)$/, "")));
    for (let hour = 0; hour < 24; hour++) for (const weather of [null, ...[5, 25, 40].map((temperature) => ({ temperature, raining: temperature === 25 }))]) {
      expect(momentFor(hour, weather).dishes.filter((d) => !known.has(d))).toEqual([]);
    }
  });
});

describe("ETA and the order simulator", () => {
  it("grows with distance", () => {
    const home = { lat: 12.9756, lng: 77.6069 };
    expect(travelMinutes(home, home)).toBe(0);
    // One degree of latitude is 111 km; 0.09 degrees is about 10 km, or 31 minutes by road.
    expect(travelMinutes(home, { ...home, lat: home.lat + 0.09 })).toBe(32);
  });

  const placedAt = new Date("2026-12-23T12:00:00Z");
  const order = { placedAt, cancelledAt: null, prepMinutes: 10, travelMinutes: 5 };
  const after = (s: number) => new Date(placedAt.getTime() + s * 1000);

  it.each([[0, "PLACED"], [20, "ACCEPTED"], [60, "PREPARING"], [100, "OUT_FOR_DELIVERY"], [120, "DELIVERED"], [9999, "DELIVERED"]])(
    "after %i seconds the order is %s", (s, status) => expect(currentStatus(order, after(s))).toBe(status));

  it("freezes at the moment of cancellation", () => {
    const cancelled = { ...order, cancelledAt: after(30) };
    expect(timeline(cancelled, after(9999)).map((s) => s.status)).toEqual(["PLACED", "ACCEPTED", "CANCELLED"]);
    expect(canCancel("PREPARING")).toBe(false);
  });
});
