import type { UIMessage } from "ai";
import { ALLERGEN_WORDS, parseAllergens } from "@/lib/domain/safety";
import type { Allergen, Diet } from "@/lib/domain/types";
import { stricterDiet } from "@/lib/services/cart";

export interface StatedRules { allergens: Allergen[]; diet: Diet | null }

const WORD = `(?:${ALLERGEN_WORDS.join("|")})(?:s|es)?`;
const LIST = String.raw`${WORD}(?:(?:\s*(?:,|and|or|&|aur|ya)\s*)+(?:to )?${WORD})*(?![\p{L}])`;
/** "Allergic to nuts and milk", "peanut allergy", "mujhe doodh se allergy hai", "gluten-free". */
const ALLERGIC = [
  new RegExp(String.raw`(?:allerg(?:ic|y|ies)|intoleran(?:t|ce))(?: to|:| is| are)?\s+(?:any |all )?(${LIST})`, "giu"),
  new RegExp(String.raw`(?<![\p{L}])(${LIST})(?:\s+se)?[\s-]+(?:allerg(?:y|ies|ic)|intoleran(?:t|ce)|free(?![\p{L}]))`, "giu"),
];
/** "I am not allergic to peanuts" takes the allergy back, but only one that was said in this chat. */
const TAKEN_BACK = /(?<![\p{L}])(?:not|no|never|isn'?t|aren'?t|nahi+n?|nahin)(?![\p{L}])[^.!;]{0,20}$|^[^.!;]{0,8}(?<![\p{L}])(?:nahi+n?|nahin)(?![\p{L}])/iu;
const DIET = /(?<![\p{L}])(?:i am|i'm|we are|we're|main|mai|mein|hum|he is|she is|they are|friend is|for (?:a|my))\s+(?:(?:a|an|pure|strict|strictly|only|jain friend|friend who is)\s+)*(jain|eggetarian|veg(?:etarian)?)(?![\p{L}])/giu;

/**
 * Allergies and diets the user wrote in this chat, read in code. A model can forget them or be talked out of them,
 * so Genie adds them to every search and every cart change. They only add to the profile, which the server checks anyway.
 */
export function statedRules(messages: UIMessage[]): StatedRules {
  const allergens = new Set<Allergen>();
  let diet: Diet | null = null;
  for (const message of messages) {
    if (message.role !== "user") continue;
    const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").replaceAll("’", "'");
    for (const pattern of ALLERGIC) for (const match of text.matchAll(pattern)) {
      const found = parseAllergens(match[1]!.split(/\s*(?:,|&|(?<![\p{L}])(?:and|or|aur|ya|to)(?![\p{L}]))\s*/iu)).allergens;
      const [before, after] = [text.slice(0, match.index), text.slice(match.index + match[0].length)];
      const takenBack = TAKEN_BACK.test(before) || TAKEN_BACK.test(after.slice(0, 30));
      for (const allergen of found) if (takenBack) allergens.delete(allergen); else allergens.add(allergen);
    }
    for (const [, word] of text.matchAll(DIET)) {
      const said = word!.toLowerCase();
      diet = stricterDiet(diet, said === "jain" ? "jain" : said === "eggetarian" ? "eggetarian" : "veg");
    }
  }
  return { allergens: [...allergens], diet };
}
