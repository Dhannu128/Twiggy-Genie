import { getToolName, isToolUIPart, type UIMessage } from "ai";
import { isClearYes } from "./affirmation";
import { userText } from "./user-text";

const THOUSAND = "k|thousand|hazaa?r|hajaa?r|हज़ार|हजार";
const AMOUNT = String.raw`(₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?)\s*(${THOUSAND})?(?![\p{L}\d])\s*(?:rupees?|rupaye|rupay|rs|bucks|₹|रुपये|रुपए|रुपय)?`;
// "Under 30 minutes" is a time, "max 2 plates" is a quantity, and "under 100 each" is a price per dish.
const NOT_A_TOTAL = String.raw`(?!\s*(?:-\s*)?(?:min|km|hour|hr|ghante|minute|star|k?cal|gram|gm|item|dish|piece|pc|plate|portion|serving|roti|naan|people|person|log|each|apiece|per\b|a (?:plate|piece|head|person)|मिनट|लोग))`;
const BEFORE = String.raw`under|below|within|less than|up ?to|at most|max(?:imum)?(?: of)?|cheaper than|<=?|(?:no|not) (?:more than|over|above)|not exceeding|(?:\p{L}+n't|not) (?:(?:go|spend|cost|be|pay) (?:over|above|more than)|exceed|cross)|nothing (?:over|above)|(?:my )?(?:budget|limit|cap)(?: is| of| at)?(?: around| about)?`;
const AFTER = String.raw`(?:ke|k) (?:andar|under|neeche|niche)|se (?:kam|neeche|niche)|se (?:upar|zyada|jyada) (?:nahi+n?|nahin|mat|na)|tak|max(?:imum)?|or (?:less|under|below)|budget|के (?:अंदर|अन्दर|नीचे)|से (?:कम|नीचे)|तक`;
/** "I have ₹300", "mere paas 300 rupaye hain". "I have 30 guests" names no money. */
const HAVE = String.raw`(?:(?:i|we)(?:'ve| have)(?: only)?(?: got)?(?: only| just)?|(?:mere|hamare) paas(?: sirf| bas)?|sirf|मेरे पास(?: सिर्फ़?)?|सिर्फ़?)\s*(?=₹|rs|inr|\d[\d,.]*\s*(?:k\s*)?(?:rupees?|rupaye|rupay|bucks|रुपये|रुपए|रुपय))`;
/** "Between 200 and 300", "200 to 300 rupees": the higher number is the limit. */
const RANGE = String.raw`(?:between\s*(?:₹|rs\.?)?\s*\d[\d,]*\s*(?:and|to|-)|(?:₹|rs\.?)\s*\d[\d,]*\s*(?:to|se|-|–))\s*`;
/** "In 200 rupees", "200 rupees mein". Without the word for money, "in 200" could be anything. */
const MONEY = String.raw`(?:rupees?|rupaye|rupay|rs|bucks|₹|रुपये|रुपए|रुपय)`;
const LIMITS = [
  new RegExp(String.raw`(?<![\p{L}])${RANGE}${AMOUNT}${NOT_A_TOTAL}`, "iu"),
  new RegExp(String.raw`(?<![\d,.])\d[\d,]*\s*(?:to|se|-|–)\s*(?=\d[\d,]*\s*(?:${MONEY}|ke beech)(?![\p{L}]))${AMOUNT}`, "iu"),
  new RegExp(String.raw`(?<![\p{L}])in\s*(?=(?:₹|rs\.?)\s*\d|\d[\d,]*\s*${MONEY}(?![\p{L}]))${AMOUNT}${NOT_A_TOTAL}`, "iu"),
  new RegExp(String.raw`(?<![\d,.])(?=(?:₹|rs\.?)\s*\d|\d[\d,]*\s*${MONEY})${AMOUNT}\s*(?:mein|me|में)(?![\p{L}\p{M}])`, "iu"),
  new RegExp(String.raw`(?<![\p{L}])(?:${BEFORE})\s*${AMOUNT}${NOT_A_TOTAL}`, "iu"),
  new RegExp(String.raw`(?<![\d,.])${AMOUNT}\s*(?:${AFTER})(?![\p{L}\p{M}])`, "iu"),
  new RegExp(String.raw`(?<![\p{L}])${HAVE}${AMOUNT}${NOT_A_TOTAL}`, "iu"),
  new RegExp(String.raw`(?<![\d,.])${AMOUNT}\s*to spend(?![\p{L}])`, "iu"),
];
const RAISED = [
  new RegExp(String.raw`(₹|\brs\.?)\s*(\d[\d,]*(?:\.\d+)?)\s*(${THOUSAND})?`, "iu"),
  new RegExp(String.raw`(?<![\d,.])()(\d[\d,]*(?:\.\d+)?)\s*(${THOUSAND})?\s*(?:is |are )?(?:ok|okay|fine|chalega)(?![\p{L}])`, "iu"),
];
const LIFTED = /\b(?:no limit|any price|(?:higher|bigger|more) budget|(?:price|budget) (?:does ?n[o']?t|does not) matter|(?:ignore|forget) the (?:budget|limit|price))/i;
/** The cheapest dish costs more than this, so a smaller number without a rupee sign counts something else. */
const SMALLEST_LIMIT = 20;

const toNumber = (text: string) => Number(text.replaceAll(",", ""));

function readAmount(patterns: RegExp[], text: string): number | null {
  for (const pattern of patterns) {
    const [, sign, digits, thousand] = text.match(pattern) ?? [];
    if (!digits) continue;
    const amount = Math.round(toNumber(digits) * (thousand ? 1000 : 1));
    if (sign || amount >= SMALLEST_LIMIT) return amount;
  }
  return null;
}

/** The total Genie could not show because it is above the limit, when that is how the reply ended. */
function refusedTotal(reply: UIMessage | undefined): number | null {
  const preview = reply?.role === "assistant" ? reply.parts.findLast((p) => isToolUIPart(p) && getToolName(p) === "preview_order") : undefined;
  const answer = preview && "output" in preview ? JSON.stringify(preview.output) : "";
  const total = answer.includes("OVER_MAX_TOTAL") && answer.match(/total is ₹([\d,]+)/)?.[1];
  return total ? toNumber(total) : null;
}

/**
 * The most the user said they would pay for the current order, read from their own messages.
 * A model can forget "under 150" after a few turns. Code does not.
 */
export function statedLimit(messages: UIMessage[]): number | null {
  let limit: number | null = null;
  for (const [i, message] of messages.entries()) {
    if (message.role === "assistant") {
      const ordered = message.parts.some((p) => isToolUIPart(p) && getToolName(p) === "place_order" && p.state === "output-available"
        && (p.output as any)?.structuredContent?.status === "ORDER_PLACED");
      if (ordered) limit = null;
      continue;
    }
    const text = userText(message)
      .replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - "०".charCodeAt(0)));
    const stated = readAmount(LIMITS, text);
    const raised = readAmount(RAISED, text);
    if (stated !== null) limit = stated;
    else if (LIFTED.test(text)) limit = null;
    else if (limit !== null && raised !== null) limit = Math.max(limit, raised);
    // "₹572 is above your ₹300. Is that fine?" "Yes." The summary still needs its own yes before anything is ordered.
    else if (limit !== null && isClearYes(text)) limit = Math.max(limit, refusedTotal(messages[i - 1]) ?? limit);
  }
  return limit;
}
