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

const contents = (dish: SafetyFacts): readonly Allergen[] => (/\bfish\b/i.test(dish.name) ? [...dish.allergens, "fish"] : dish.allergens);

/** The single rule that decides whether a user may have a dish. Null means it is safe. */
export function findSafetyProblem(dish: SafetyFacts, rules: SafetyRules): SafetyProblem | null {
  const hits = contents(dish).filter((a) => rules.allergens.includes(a));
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

/** Everyday words that people and assistants use, in English, Hinglish and Hindi. */
const WORDS: Record<string, readonly Allergen[]> = {
  peanut: ["peanut"], groundnut: ["peanut"], moongfali: ["peanut"], moongphali: ["peanut"], mungfali: ["peanut"], "मूंगफली": ["peanut"], "मूँगफली": ["peanut"],
  nut: ["peanut", "tree_nut"], "tree nut": ["tree_nut"], treenut: ["tree_nut"], cashew: ["tree_nut"], kaju: ["tree_nut"], "काजू": ["tree_nut"],
  almond: ["tree_nut"], badam: ["tree_nut"], "बादाम": ["tree_nut"], walnut: ["tree_nut"], akhrot: ["tree_nut"],
  pistachio: ["tree_nut"], pista: ["tree_nut"], hazelnut: ["tree_nut"],
  dairy: ["dairy"], milk: ["dairy"], doodh: ["dairy"], "दूध": ["dairy"], lactose: ["dairy"], cheese: ["dairy"], paneer: ["dairy"], "पनीर": ["dairy"],
  butter: ["dairy"], ghee: ["dairy"], curd: ["dairy"], dahi: ["dairy"], "दही": ["dairy"], yogurt: ["dairy"], yoghurt: ["dairy"], cream: ["dairy"],
  gluten: ["gluten"], "ग्लूटेन": ["gluten"], wheat: ["gluten"], gehun: ["gluten"], "गेहूं": ["gluten"], "गेहूँ": ["gluten"], maida: ["gluten"], atta: ["gluten"],
  celiac: ["gluten"], coeliac: ["gluten"],
  soy: ["soy"], soya: ["soy"], soybean: ["soy"], "सोया": ["soy"], tofu: ["soy"],
  egg: ["egg"], anda: ["egg"], ande: ["egg"], "अंडा": ["egg"], "अंडे": ["egg"], "अण्डा": ["egg"],
  shellfish: ["shellfish"], "shell fish": ["shellfish"], prawn: ["shellfish"], shrimp: ["shellfish"], jhinga: ["shellfish"], "झींगा": ["shellfish"],
  crab: ["shellfish"], lobster: ["shellfish"], crustacean: ["shellfish"],
  fish: ["fish"], machli: ["fish"], machhli: ["fish"], "मछली": ["fish"], seafood: ["shellfish", "fish"], "sea food": ["shellfish", "fish"],
  // Named after something they do not contain.
  "peanut butter": ["peanut"], "almond milk": ["tree_nut"], "almond butter": ["tree_nut"], "soy milk": ["soy"], "soya milk": ["soy"],
};

/** Every word parseAllergens understands, longest first, for finding them inside a sentence. */
export const ALLERGEN_WORDS = Object.keys(WORDS).sort((a, b) => b.length - a.length);

/** Words around an allergen that change nothing: "severe peanut allergy", "allergic to milk products", "gluten-free". */
const PADDING = new Set(`allergy allergie allergic allergen intolerance intolerant sensitive sensitivity free no non not without avoid any all the a an i im am is are my have has
  to of from known severe mild strict strictly product item based food thing dish disease nil none nothing na se hai ko everything anything`.split(/\s+/));
/** These say nothing on their own, but "peanut oil" and "wheat flour" are clear. */
const FORMS = new Set(["oil", "flour", "sauce", "powder", "bean", "protein", "white", "yolk", "seed"]);
const singular = (word: string) => (word.length > 3 ? word.replace(/(?<!s)s$/, "") : word);

/**
 * Turns "Peanuts", "milk products" or "severe peanut allergy" into allergens that dishes are checked for.
 * What it does not understand is returned separately: silently dropping a word would tell the user they are
 * protected when they are not.
 */
export function parseAllergens(input: readonly string[]): { allergens: Allergen[]; unknown: string[] } {
  const found = new Set<Allergen>();
  const unknown: string[] = [];
  for (const raw of input) {
    if (/^\s*n\s*\/\s*a\s*$/i.test(raw)) continue;
    const parts = raw.normalize("NFC").toLowerCase().replaceAll("’", "'").split(/[,;:/&+|()[\].]|(?<![\p{L}\p{M}])(?:and|or|aur|ya|और|या)(?![\p{L}\p{M}])/u);
    for (const part of parts) {
      const said = part.replaceAll("'", "").split(/[\s_-]+/).filter(Boolean);
      const words = said.map(singular);
      const left: string[] = [];
      let understood = false;
      for (let i = 0; i < words.length; i++) {
        const pair = WORDS[`${words[i]} ${words[i + 1]}`];
        const match = pair ?? (Object.hasOwn(WORDS, words[i]!) ? WORDS[words[i]!] : undefined);
        if (match) { match.forEach((a) => found.add(a)); understood = true; if (pair) i += 1; }
        else if (!PADDING.has(words[i]!)) left.push(said[i]!);
      }
      const unclear = understood ? left.filter((w) => !FORMS.has(singular(w))) : left;
      if (unclear.length > 0) unknown.push(unclear.join(" "));
    }
  }
  return { allergens: [...found], unknown };
}
