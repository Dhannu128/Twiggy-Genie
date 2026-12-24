import { sql } from "drizzle-orm";
import {
  boolean, check, doublePrecision, index, integer, pgTable, primaryKey, text, timestamp, uuid,
} from "drizzle-orm/pg-core";
import type { Allergen, City, Diet, VegType } from "@/lib/domain/types";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  // Null for test and demo users, who can never log in with a password.
  passwordHash: text("password_hash"),
  createdAt: createdAt(),
});

export const profiles = pgTable("profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  diet: text("diet").$type<Diet>().notNull(),
  allergens: text("allergens").array().$type<Allergen[]>().notNull().default(sql`'{}'`),
  // Words such as "sesame" that no dish in the catalogue is labelled for. Kept so that every cart can say so.
  uncheckedAllergens: text("unchecked_allergens").array().notNull().default(sql`'{}'`),
  city: text("city").$type<City>().notNull(),
  address: text("address").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  budget: integer("budget").notNull(),
});

/** Browser sessions and MCP bearer tokens. Only a SHA-256 hash of the token is stored. */
export const accessTokens = pgTable("access_tokens", {
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").$type<"session" | "mcp">().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (t) => [index("access_tokens_user_idx").on(t.userId)]);

/** One-time codes for connecting an assistant such as Claude. The user's Allow creates one, and the assistant swaps it for a token. */
export const oauthCodes = pgTable("oauth_codes", {
  codeHash: text("code_hash").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  clientId: text("client_id").notNull(),
  redirectUri: text("redirect_uri").notNull(),
  codeChallenge: text("code_challenge").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const restaurants = pgTable("restaurants", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  city: text("city").$type<City>().notNull(),
  cuisine: text("cuisine").notNull(),
  // Text written by restaurants, and some of it gives orders to an AI. Nothing in the app reads it.
  description: text("description").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  rating: doublePrecision("rating").notNull(),
  openHours: text("open_hours").notNull(),
  isOpen: boolean("is_open").notNull(),
  priceBand: integer("price_band").notNull(),
}, (t) => [index("restaurants_city_idx").on(t.city)]);

export const dishes = pgTable("dishes", {
  id: text("id").primaryKey(),
  restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
  name: text("name").notNull(),
  vegType: text("veg_type").$type<VegType>().notNull(),
  jainFriendly: boolean("jain_friendly").notNull(),
  spiceLevel: integer("spice_level").notNull(),
  allergens: text("allergens").array().$type<Allergen[]>().notNull(),
  price: integer("price").notNull(),
  prepMinutes: integer("prep_minutes").notNull(),
  rating: doublePrecision("rating").notNull(),
}, (t) => [index("dishes_restaurant_idx").on(t.restaurantId)]);

/** One open cart per user, holding dishes from one restaurant. */
export const carts = pgTable("carts", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").references(() => restaurants.id),
  // Limits the user stated for this order only. They add to the profile and never relax it.
  extraAllergens: text("extra_allergens").array().$type<Allergen[]>().notNull().default(sql`'{}'`),
  extraDiet: text("extra_diet").$type<Diet>(),
  maxTotal: integer("max_total"),
  // Goes up with every change and every order, so a confirmation belongs to one version of the cart.
  version: integer("version").notNull().default(0),
});

export const cartItems = pgTable("cart_items", {
  userId: uuid("user_id").notNull().references(() => carts.userId, { onDelete: "cascade" }),
  dishId: text("dish_id").notNull().references(() => dishes.id),
  quantity: integer("quantity").notNull(),
  addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.userId, t.dishId] }),
  check("cart_items_quantity_check", sql`${t.quantity} > 0`),
]);

export const orders = pgTable("orders", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
  total: integer("total").notNull(),
  address: text("address").notNull(),
  prepMinutes: integer("prep_minutes").notNull(),
  travelMinutes: integer("travel_minutes").notNull(),
  // The live status is worked out from placedAt (see domain/order-status.ts).
  placedAt: timestamp("placed_at", { withTimezone: true }).notNull(),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
}, (t) => [index("orders_user_idx").on(t.userId, t.placedAt)]);

/** Name and price are copied so that later menu edits never rewrite a past order. */
export const orderItems = pgTable("order_items", {
  orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  dishId: text("dish_id").notNull().references(() => dishes.id),
  name: text("name").notNull(),
  unitPrice: integer("unit_price").notNull(),
  quantity: integer("quantity").notNull(),
}, (t) => [primaryKey({ columns: [t.orderId, t.dishId] })]);

/** Issued by preview_order. place_order succeeds only with a live row from this table. */
export const confirmations = pgTable("confirmations", {
  id: text("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  // Hash of the exact cart version, prices, limits and address the user was shown.
  fingerprint: text("fingerprint").notNull(),
  total: integer("total").notNull(),
  // 1 = first yes, 2 = the second yes needed above the high-value limit.
  step: integer("step").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  orderId: uuid("order_id").references(() => orders.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
}, (t) => [index("confirmations_user_idx").on(t.userId, t.createdAt)]);

/** One row per counted event, such as a message to Genie or a wrong password. Used for rate limits. */
export const rateEvents = pgTable("rate_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull(),
  createdAt: createdAt(),
}, (t) => [index("rate_events_key_idx").on(t.key, t.createdAt)]);

/** Lets friends without an account add to one user's cart. Whoever has the code can use it until it expires. */
export const groupLinks = pgTable("group_links", {
  code: text("code").primaryKey(),
  userId: uuid("user_id").notNull().unique().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

/** Who added what through a link. The cart stays the only source of what will be ordered. */
export const groupPicks = pgTable("group_picks", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().references(() => groupLinks.code, { onDelete: "cascade" }),
  friend: text("friend").notNull(),
  dishId: text("dish_id").notNull().references(() => dishes.id),
  quantity: integer("quantity").notNull(),
  createdAt: createdAt(),
}, (t) => [index("group_picks_code_idx").on(t.code)]);

export type Dish = typeof dishes.$inferSelect;
export type Restaurant = typeof restaurants.$inferSelect;
export type Profile = typeof profiles.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type OrderItem = typeof orderItems.$inferSelect;
