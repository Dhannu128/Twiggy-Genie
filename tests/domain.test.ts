import { describe, expect, it } from "vitest";
import { travelMinutes } from "@/lib/domain/eta";
import { canCancel, currentStatus, timeline } from "@/lib/domain/order-status";
import { findSafetyProblem, parseAllergens } from "@/lib/domain/safety";
import { allowToolCall } from "@/lib/services/rate-limit";

const dish = { name: "Test dish", vegType: "veg" as const, jainFriendly: false, allergens: [] };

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
});

it("stops a runaway loop of tool calls, and lets it go on after a minute", () => {
  const allowed = (now: number) => allowToolCall("looping", 3, now);
  expect([0, 1, 2, 3].map(allowed)).toEqual([true, true, true, false]);
  expect(allowed(60_000)).toBe(true);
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
