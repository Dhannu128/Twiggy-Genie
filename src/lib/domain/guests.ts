/** Ready-made people for trying Twiggy without an account. Each one meets different rules. */
export const GUESTS = {
  veg: { label: "Vegetarian, no peanuts, in Bengaluru", diet: "veg", allergens: ["peanut"], city: "Bengaluru", area: "Indiranagar", address: "42, 100 Feet Road", budget: 500 },
  jain: { label: "Jain, in Mumbai", diet: "jain", allergens: [], city: "Mumbai", area: "Dadar", address: "7, Gokhale Road", budget: 400 },
  nonveg: { label: "Eats everything except egg, in Hyderabad", diet: "nonveg", allergens: ["egg"], city: "Hyderabad", area: "Banjara Hills", address: "12, Road No. 1", budget: 800 },
} as const;
export type Guest = keyof typeof GUESTS;
