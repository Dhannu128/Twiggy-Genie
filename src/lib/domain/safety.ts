import { ALLERGENS, type Allergen, type Diet, type VegType } from "./types";

export interface SafetyRules {
  allergens: readonly Allergen[];
  /** Every diet that applies. A dish must satisfy all of them. */
  diets: readonly Diet[];
}

export interface SafetyFacts {
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  allergens: readonly Allergen[];
}

export interface SafetyProblem {
  code: "ALLERGEN_CONFLICT" | "DIET_CONFLICT";
  message: string;
}

const DIET_LABEL: Record<Diet, string> = {
  veg: "vegetarian",
  jain: "Jain",
  eggetarian: "eggetarian",
  nonveg: "non-vegetarian",
};

function fitsDiet(dish: SafetyFacts, diet: Diet): boolean {
  switch (diet) {
    case "nonveg": return true;
    case "eggetarian": return dish.vegType !== "nonveg";
    case "veg": return dish.vegType === "veg";
    case "jain": return dish.vegType === "veg" && dish.jainFriendly;
  }
}

/** The single rule that decides whether a user may have a dish. Null means it is safe. */
export function findSafetyProblem(dish: SafetyFacts, rules: SafetyRules): SafetyProblem | null {
  const hits = dish.allergens.filter((a) => rules.allergens.includes(a));
  if (hits.length > 0) {
    return {
      code: "ALLERGEN_CONFLICT",
      message: `${dish.name} contains ${hits.map(allergenLabel).join(" and ")}, which this user must avoid.`,
    };
  }
  const broken = rules.diets.find((diet) => !fitsDiet(dish, diet));
  if (broken) {
    return { code: "DIET_CONFLICT", message: `${dish.name} does not fit a ${DIET_LABEL[broken]} diet.` };
  }
  return null;
}

export const allergenLabel = (a: Allergen) => a.replace("_", " ");

/** Everyday words people and assistants use, mapped to the dataset's seven allergens. */
const ALIASES: Record<string, Allergen[]> = {
  nut: ["peanut", "tree_nut"],
  groundnut: ["peanut"], moongfali: ["peanut"], mungfali: ["peanut"],
  cashew: ["tree_nut"], kaju: ["tree_nut"], almond: ["tree_nut"], badam: ["tree_nut"], walnut: ["tree_nut"], akhrot: ["tree_nut"],
  pistachio: ["tree_nut"], pista: ["tree_nut"], hazelnut: ["tree_nut"], treenut: ["tree_nut"],
  milk: ["dairy"], doodh: ["dairy"], lactose: ["dairy"], cheese: ["dairy"], paneer: ["dairy"], butter: ["dairy"], ghee: ["dairy"],
  curd: ["dairy"], dahi: ["dairy"], yogurt: ["dairy"], cream: ["dairy"],
  wheat: ["gluten"], maida: ["gluten"], atta: ["gluten"],
  soya: ["soy"], soybean: ["soy"], tofu: ["soy"],
  anda: ["egg"],
  prawn: ["shellfish"], shrimp: ["shellfish"], jhinga: ["shellfish"], crab: ["shellfish"], lobster: ["shellfish"], crustacean: ["shellfish"],
};

/** Every word parseAllergens understands, for finding them inside a sentence. */
export const ALLERGEN_WORDS = [...ALLERGENS.map(allergenLabel), ...Object.keys(ALIASES)];

/**
 * Turns "Peanuts" or "milk" into dataset allergens. Unknown words are returned separately:
 * silently dropping one would tell the user they are protected when they are not.
 */
export function parseAllergens(input: readonly string[]): { allergens: Allergen[]; unknown: string[] } {
  const found = new Set<Allergen>();
  const unknown: string[] = [];
  for (const raw of input) {
    const word = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (word === "" || word === "none") continue;
    const candidates = [word, word.replace(/s$/, "")];
    const direct = ALLERGENS.find((a) => candidates.includes(a));
    const alias = candidates.map((c) => ALIASES[c]).find(Boolean);
    if (direct) found.add(direct);
    else if (alias) alias.forEach((a) => found.add(a));
    else unknown.push(raw);
  }
  return { allergens: [...found], unknown };
}
