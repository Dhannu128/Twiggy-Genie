import { z } from "zod";
import { MAX_QUANTITY } from "@/lib/services/cart";
import { dietInput } from "@/lib/services/profile-input";
import { VEG_TYPES } from "@/lib/domain/types";
import { forgiving } from "./arguments";

// ---- Inputs ----

// Coerced, because some models send "2" for 2.
const number = () => z.coerce.number();

const avoidAllergens = z.array(z.string().max(40)).max(20).optional()
  .describe('Extra allergens the user mentioned now, e.g. ["peanut"]. The profile\'s allergens always apply too.');
const diet = dietInput.optional()
  .describe("A stricter diet the user mentioned now. It can only narrow the profile's diet, never relax it.");
const maxTotal = number().positive().optional()
  .describe("The most the user said they want to pay for the whole order. It stays on the cart until the order is placed. Pass a new amount only when the user gives one.");
const dishId = z.string().toUpperCase().regex(/^D\d{4}$/, "Dish ids look like D0001");
const orderId = z.uuid();

export const inputs = {
  search_restaurants: forgiving(z.object({
    query: z.string().max(200).optional().describe('Dish, cuisine or restaurant words, e.g. "paneer biryani". Leave out prices, times, and words like spicy or light, which have their own filters.'),
    cuisine: z.string().max(40).optional().describe("South Indian, North Indian, Chinese, Street Food, Healthy, Seafood, Biryani or Desserts"),
    veg_only: z.boolean().optional(),
    max_price: number().positive().optional().describe("Highest price of one dish, in rupees"),
    min_rating: number().min(0).max(5).optional().describe("Lowest restaurant rating"),
    max_eta_minutes: number().positive().optional().describe("Preparation plus travel time to the user's address"),
    min_spice: number().int().min(0).max(5).optional().describe("Spice runs from 0 to 5. Use 4 for spicy."),
    max_spice: number().int().min(0).max(5).optional().describe("Use 2 for mild or light"),
    avoid_allergens: avoidAllergens,
    diet,
    sort: z.enum(["rating", "price", "price_high", "eta", "spice"]).optional()
      .describe('Best first: "price" is cheapest, "price_high" is most expensive, "eta" is fastest, "spice" is hottest. Without it, dishes named in the query come first, then the best rated.'),
    limit: number().int().min(1).max(20).optional().describe("How many restaurants to return"),
  })),
  get_menu: forgiving(z.object({
    restaurant_id: z.string().toUpperCase().regex(/^R\d{3}$/, "Restaurant ids look like R001"),
    avoid_allergens: avoidAllergens,
    diet,
  })),
  add_to_cart: forgiving(z.object({
    dish_id: dishId,
    quantity: number().int().min(0).max(MAX_QUANTITY).default(1),
    mode: z.enum(["add", "set"]).default("add")
      .describe('"add" raises the quantity. "set" makes it exact, so "make it two" is set with quantity 2, and set with 0 removes the dish.'),
    replace_dish_id: dishId.optional().describe("Swap: remove this dish from the cart in the same step"),
    start_new_cart: z.boolean().default(false).describe("Empty a cart from another restaurant first. Ask the user before using it."),
    avoid_allergens: avoidAllergens,
    diet,
    max_total: maxTotal,
  })),
  view_cart: forgiving(z.object({})),
  preview_order: forgiving(z.object({
    max_total: maxTotal,
    avoid_allergens: avoidAllergens,
    diet,
  })),
  place_order: forgiving(z.object({
    confirmation_id: z.string().min(1).describe("The id from preview_order that the user said yes to"),
  })),
  track_order: forgiving(z.object({ order_id: orderId.optional().describe("Leave out for the newest order") })),
  cancel_order: forgiving(z.object({ order_id: orderId })),
};

// ---- Outputs ----

const dish = z.object({
  id: z.string(), name: z.string(), price: z.number(), veg_type: z.enum(VEG_TYPES), jain_friendly: z.boolean(),
  spice_level: z.number(), allergens: z.array(z.string()), rating: z.number(), eta_minutes: z.number(),
});
const restaurant = z.object({
  id: z.string(), name: z.string(), city: z.string(), cuisine: z.string(), rating: z.number(), price_band: z.number(),
  open_hours: z.string(), is_open: z.boolean(),
});
const cart = z.object({
  restaurant: z.object({ id: z.string(), name: z.string(), is_open: z.boolean() }).nullable(),
  items: z.array(z.object({
    dish_id: z.string(), name: z.string(), veg_type: z.enum(VEG_TYPES), spice_level: z.number(),
    allergens: z.array(z.string()), quantity: z.number(), unit_price: z.number(), line_total: z.number(),
  })),
  total: z.number(), currency: z.literal("INR"), eta_minutes: z.number().nullable(),
  budget: z.number(), over_budget: z.boolean(),
  limits: z.object({ avoiding_allergens: z.array(z.string()), diet: z.string().nullable(), max_total: z.number().nullable() })
    .describe("What the user said for this order only. The profile's own limits apply as well."),
  warnings: z.array(z.string()).describe("Tell the user every one of these"),
});
const order = z.object({
  order_id: z.string(),
  status: z.enum(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]),
  restaurant: z.object({ id: z.string(), name: z.string() }),
  items: z.array(z.object({ dish_id: z.string(), name: z.string(), quantity: z.number(), unit_price: z.number() })),
  total: z.number(), delivery_address: z.string(), promised_eta_minutes: z.number(), simulated_seconds_left: z.number(),
  can_cancel: z.boolean(), placed_at: z.string(), timeline: z.array(z.object({ status: z.string(), at: z.string() })),
});

export const outputs = {
  search_restaurants: z.object({
    city: z.string(),
    applied_rules: z.object({
      diets: z.array(z.string()), avoiding_allergens: z.array(z.string()),
      cannot_check: z.array(z.string()).describe("Allergens in the profile that no menu is labelled for. Tell the user to ask the restaurant."),
    }),
    total_restaurants: z.number(),
    hidden_for_safety: z.object({ allergen: z.number(), diet: z.number() })
      .describe("Dishes that matched the words but break the user's allergy or diet rules"),
    suggestion: z.string().optional().describe("Present when the results need a word: why there are none, or why they are not quite what was asked"),
    restaurants: z.array(restaurant.extend({ eta_minutes: z.number(), matching_dish_count: z.number(), dishes: z.array(dish) })),
    closed_now: z.array(z.object({ id: z.string(), name: z.string(), open_hours: z.string() }))
      .describe("Restaurants that match but are closed. They exist, but cannot take orders."),
  }),
  get_menu: z.object({
    restaurant: restaurant.extend({ delivers_to_you: z.boolean() }),
    dishes: z.array(dish.extend({ allowed_for_you: z.boolean(), blocked_reason: z.string().nullable() })),
  }),
  add_to_cart: cart,
  view_cart: cart,
  preview_order: cart.extend({
    delivery_address: z.string(), needs_second_confirmation: z.boolean(),
    second_confirmation_above: z.number().nullable().describe("The amount that makes a second yes necessary: ₹2,000 or the user's own budget"),
    confirmation_id: z.string(), expires_at: z.string(), next_step: z.string(),
  }),
  place_order: z.object({
    status: z.enum(["ORDER_PLACED", "SECOND_CONFIRMATION_REQUIRED"]),
    order: order.optional(),
    message: z.string().optional(),
    total: z.number().optional(),
    second_confirmation_above: z.number().optional().describe("The amount this order is above"),
    confirmation_id: z.string().optional().describe("Present only when a second yes is needed"),
    expires_at: z.string().optional(),
  }),
  track_order: order,
  cancel_order: order,
};

export type ToolName = keyof typeof inputs;
