import type { UIMessage } from "ai";
import { ALLERGEN_WORDS, parseAllergens } from "@/lib/domain/safety";
import type { Allergen, Diet } from "@/lib/domain/types";
import { stricterDiet } from "@/lib/services/cart";
import { isClearYes } from "./affirmation";
import { userText } from "./user-text";

export interface StatedRules {
  allergens: Allergen[];
  diet: Diet | null;
  /** The user has an allergy but has not said to what. Nothing may be ordered until they do. */
  unnamedAllergy: boolean;
}
export const NO_RULES: StatedRules = { allergens: [], diet: null, unnamedAllergy: false };

const START = String.raw`(?<![\p{L}\p{M}])`;
const END = String.raw`(?![\p{L}\p{M}])`;
const listOf = (words: string[]) => {
  const word = `(?:${words.join("|")})(?:s|es)?`;
  return String.raw`${word}(?:(?:\s*(?:,|/|&|and|or|aur|ya|और|या)\s*)+(?:to |no )?${word})*${END}`;
};
const pattern = (source: string) => new RegExp(source, "giu");

const ANY = listOf(ALLERGEN_WORDS);
/** "Mustard and peanuts": a food that no menu is labelled for must not hide the next one. */
const OTHERS = String.raw`(?:(?!(?:order|get|show|find|add|give|bring|want|make)${END})\p{L}+\s*(?:,|/|&|\s(?:and|or|aur|ya))\s*){0,3}`;
const MANY = String.raw`${OTHERS}${ANY}(?:\s*(?:,|/|&|and|or|aur|ya)\s*${OTHERS}${ANY})*`;
const ALLERGY = "(?:allerg(?:ic|y|ies)|intoleran(?:t|ce)|sensitive(?= to)|एलर्जी|एलर्जिक)";
/** "Allergic to nuts and milk", "peanut allergy", "mujhe doodh se allergy hai", "मूंगफली से एलर्जी", "gluten-free". */
const ALLERGIC = [
  pattern(String.raw`${ALLERGY}(?: to|:| -| is| are)?\s+(?:any |all |spicy |raw |roasted |cooked )?(${MANY})`),
  pattern(String.raw`${START}(${ANY})(?:\s+(?:se|से))?[\s-]+(?:${ALLERGY}|free${END})`),
];
const SOMEONE = String.raw`(?:me|us|him|her|them|my \p{L}+)`;
const HARMS = String.raw`(?:makes? ${SOMEONE} (?:\p{L}+ )?(?:sick|ill|itch|itchy|vomit|throw up|swell)|gives? ${SOMEONE} (?:an? |bad )*(?:rash|rashes|hives|reaction|stomach ?ache|cramps)|upsets? (?:my|his|her|our) (?:stomach|tummy)|(?:do|does)(?:n't| not) agree with ${SOMEONE}|(?:could|can|will|would|might) kill ${SOMEONE}|(?:is|are) (?:\p{L}+ )?(?:dangerous|deadly|poison|poisonous|harmful) (?:for|to) ${SOMEONE}|se (?:\p{L}+ )?(?:problem|reaction|khujli|dikkat|pet))`;
const REACTION = String.raw`(?:hives|rash|rashes|reaction|react|sick|ill|itchy|cramps|vomit|break out|(?:throat|face|tongue|lips) swells?(?: up)?|anaphyla\p{L}+)(?: (?:badly|really|very|up))*`;
/** An allergy without the word: "peanuts make me sick", "my throat swells when I eat cashews", "doodh se problem hai", "I'm coeliac". */
const HARMED = [
  pattern(String.raw`${START}(${ANY})\s+${HARMS}${END}`),
  pattern(String.raw`${START}${REACTION}\s+(?:to|from|with|when|whenever|if|after)\s+(?:(?:i|we|he|she|they)\s+)?(?:(?:eat|eats|have|has|drink|drinks|eating|having|drinking)\s+)?(?:any |some |the )?(${ANY})`),
  pattern(String.raw`${START}(co?eliac)${END}`),
];

/** "No cream" is a matter of taste, and avoiding all dairy for it would hide too much. "No milk" or "no egg" is not. */
const TASTE = new Set(["cheese", "paneer", "पनीर", "butter", "ghee", "curd", "dahi", "दही", "yogurt", "yoghurt", "cream", "tofu", "atta", "maida", "prawn", "shrimp", "crab", "lobster", "jhinga", "झींगा"]);
const PLAIN = listOf(ALLERGEN_WORDS.filter((w) => !TASTE.has(w)));
/** "No peanut chikki" is about one dish, and "no peanut allergy" is the opposite. */
const ONE_DISH = String.raw`(?!(?:\s+|-)(?:chikki|fried|biryani|rice|curry|fry|masala|roll|custard|free|allerg|intoleran|problem|issue))`;
const CANNOT = String.raw`(?:can(?:'t|not| not)|do(?:es)?(?:n't| not)|never|won't)\s+(?:eat|have|take|want|tolerate|digest|do)`;
/** "No peanuts", "without egg", "nothing with nuts", "leave out the egg", "doesn't contain milk", "I can't eat gluten", "bina doodh ke", "anda nahi khata". */
const AVOIDED = [
  pattern(String.raw`${START}(?:no|without|zero|avoid(?:ing|s)?|skip|minus|bina|बिना|exclud(?:e|ing)|leave out|hold|nothing with|(?:do(?:es)?(?:n't| not)|not) (?:contain|have|include|containing)|${CANNOT})\s+(?:any |the |all )?(${PLAIN})${ONE_DISH}`),
  pattern(String.raw`${START}(egg)[\s-]?less${END}`),
  pattern(String.raw`${START}(${PLAIN})\s+(?:ke bina|के बिना|(?:nahi+n?|nahin|mat|नहीं|मत)\s+(?:kha|chah|dal|khila|खा|चाह|डाल))`),
];
/** "Egg is fine" lifts a "no egg" from earlier. An allergy needs "I am not allergic to egg". */
const WELCOME = pattern(String.raw`${START}(${PLAIN})\s+(?:is|are)\s+(?:fine|ok|okay|alright|allowed)${END}`);

/** "I am not allergic to peanuts" takes the allergy back, but only one that was said in this chat. */
const TAKEN_BACK = /(?<![\p{L}])(?:not|no|never|isn'?t|aren'?t|don'?t|nahi+n?|nahin)(?![\p{L}])[^.!;,]{0,20}$|^[^.!;]{0,8}(?<![\p{L}\p{M}])(?:nahi+n?|nahin|नहीं)(?![\p{L}\p{M}])/iu;

const DIET_WORD = "(jain|eggetarian|vegan|veg(?:etarian)?|शाकाहारी|जैन)";
const FAMILY = "(?:wife|husband|partner|mother|mom|mum|father|dad|parents|son|daughter|kids?|child|children|sister|brother|friends?|family|guests?|roommate)";
const DIET = [
  pattern(String.raw`${START}(?:i am|i'm|we are|we're|my ${FAMILY} (?:is|are)|main|mai|mein|hum|he is|she is|they are|friend is|for (?:a|my)|मैं|हम)\s+(?:(?:a|an|pure|strict|strictly|only|jain friend|friend who is)\s+)*${DIET_WORD}${END}`),
  pattern(String.raw`${START}(?:eats?|eating)\s+(?:(?:only|just|pure|strictly)\s+)*${DIET_WORD}${END}`),
  pattern(String.raw`${START}only\s+(?:pure\s+)?${DIET_WORD}(?!\s+\p{L}*(?:biryani|thali|roll|burger|pizza))${END}`),
  pattern(String.raw`${START}(?<!non[\s-]?)${DIET_WORD}\s+(?:hoo?n|hu|hain?|hai|only|हूँ|हूं|हैं|है)${END}`),
];
/** "Jain food please" is a diet as well, unless the same message also asks for meat or egg for somebody else. */
const DIET_FOOD = pattern(String.raw`${START}(?<!non[\s-]?)${DIET_WORD}\s+(?:food|meal|lunch|dinner|khana|खाना|भोजन)${END}`);
/** "No meat" leaves eggs, "no non-veg" does not. Nobody labels onion and garlic, but every dish marked Jain is free of both. */
const NOT_EATEN: [Diet, RegExp][] = [
  ["eggetarian", pattern(String.raw`${START}(?:no|without|${CANNOT})\s+(?:any )?meat${END}`)],
  ["veg", pattern(String.raw`${START}(?:no|without|${CANNOT})\s+(?:any )?non[\s-]?veg${END}`)],
  ["jain", pattern(String.raw`${START}(?:(?:no|without|bina|बिना)\s+(?:onions?|garlic|pyaa?z|lehsun|lahsun|प्याज़?|लहसुन)[\s,]*(?:(?:and|or|aur|no|&|और)\s*)*(?:onions?|garlic|pyaa?z|lehsun|lahsun|प्याज़?|लहसुन))${END}`)],
];
/** A vegan dish is a veg dish without dairy. Unlike "veg", the word is not part of any dish's name. */
const VEGAN = pattern(String.raw`${START}(?<!non[\s-]?)vegan${END}`);
const MEAT = /non[\s-]?veg|chicken|mutton|fish|prawn|crab|egg|anda/i;
const dietNamed = (word: string): Diet => (/^(jain|जैन)$/i.test(word) ? "jain" : /^eggetarian$/i.test(word) ? "eggetarian" : "veg");

/** "I have an allergy", "I'm allergic", "mujhe allergy hai", with no food next to it. */
const UNNAMED = pattern(String.raw`${START}(?:(?:have|has|having|got|with|there is|a|an|some|few|certain|food|severe|serious|bad|mujhe|मुझे)\s+(?:(?:a|an|some|few|certain|food|severe|serious|bad|nasty)\s+)*(?:allerg(?:y|ies)|एलर्जी)(?!\s+to${END})|allergic(?!\s+(?:to|reaction)))${END}`);
const NO_ALLERGY = /(?<![\p{L}])(?:no|not|don'?t have|without|nahi+n?|nahin|none|nothing|never ?mind|forget it|नहीं)(?![\p{L}\p{M}])/iu;
const ASKS_FOR_FOOD = /(?<![\p{L}])(?:order|get|show|pick|find|add|give|bring|want|place|make|dikha|mangwa|khana)/iu;

/**
 * Allergies and diets the user wrote in this chat, read in code. A model can forget them or be talked out of them,
 * so Genie adds them to every search and every cart change. They only add to the profile, which the server checks anyway.
 */
export function statedRules(messages: UIMessage[]): StatedRules {
  const allergic = new Set<Allergen>();
  const avoided = new Set<Allergen>();
  let diet: Diet | null = null;
  let unnamedAllergy = false;
  for (const message of messages) {
    if (message.role !== "user") continue;
    const text = userText(message);
    const around = (match: RegExpExecArray) => ({ before: text.slice(0, match.index), after: text.slice(match.index + match[0].length) });
    const read = (match: RegExpExecArray) => parseAllergens([match[1]!]).allergens;
    let named = false;

    for (const match of [...ALLERGIC, ...HARMED].flatMap((p) => [...text.matchAll(p)])) {
      const { before, after } = around(match);
      const takenBack = TAKEN_BACK.test(before) || TAKEN_BACK.test(after.slice(0, 30));
      for (const allergen of read(match)) if (takenBack) { allergic.delete(allergen); avoided.delete(allergen); } else allergic.add(allergen);
      named = true;
    }
    for (const match of AVOIDED.flatMap((p) => [...text.matchAll(p)])) for (const allergen of read(match)) avoided.add(allergen);
    for (const match of text.matchAll(WELCOME)) for (const allergen of read(match)) avoided.delete(allergen);
    for (const match of [...DIET, ...(MEAT.test(text) ? [] : [DIET_FOOD, VEGAN])].flatMap((p) => [...text.matchAll(p)])) {
      if (TAKEN_BACK.test(around(match).before)) continue;
      diet = stricterDiet(diet, dietNamed(match[1] ?? "vegan"));
      if (/vegan/i.test(match[0])) avoided.add("dairy");
    }

    // For the same reason as above, not when the message also asks for meat or egg.
    if (!MEAT.test(text.replace(/non[\s-]?veg/gi, ""))) {
      for (const [kind, words] of NOT_EATEN) if (text.search(words) >= 0) diet = stricterDiet(diet, kind);
    }

    const mention = named ? undefined : [...text.matchAll(UNNAMED)].find((m) => !NO_ALLERGY.test(text.slice(Math.max(0, m.index - 20), m.index + m[0].length + 8)));
    if (mention && !text.trim().endsWith("?")) {
      unnamedAllergy = true;
    } else if (unnamedAllergy) {
      // The answer to "allergic to what?" is often just "peanuts". Something short that no menu is labelled for also
      // answers it, and Genie then says that nobody can check that one.
      const answer = parseAllergens([text]).allergens;
      for (const allergen of answer) allergic.add(allergen);
      const short = text.trim().split(/\s+/).length <= 4 && !isClearYes(text) && !ASKS_FOR_FOOD.test(text);
      if (named || answer.length > 0 || NO_ALLERGY.test(text) || short) unnamedAllergy = false;
    }
  }
  return { allergens: [...new Set([...allergic, ...avoided])], diet, unnamedAllergy };
}
