export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
export type City = (typeof CITIES)[number];

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

export const VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export type VegType = (typeof VEG_TYPES)[number];

/** The allergens that the menus are labelled for. */
export const LABELLED_ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"] as const;
/** What a user can avoid. No menu is labelled for fish, but fish dishes say it in their name. */
export const ALLERGENS = [...LABELLED_ALLERGENS, "fish"] as const;
export type Allergen = (typeof ALLERGENS)[number];
