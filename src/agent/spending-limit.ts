import { getToolName, isToolUIPart, type UIMessage } from "ai";

const AMOUNT = String.raw`(?:₹|rs\.?|inr)?\s*(\d[\d,]*)`;
// "under 30 minutes" is a time, and "under 100 each" is a price per dish.
const NOT_A_TOTAL = String.raw`(?![\d,]*\s*(?:min|km|hour|hr|each|per\b|star))`;
const LIMITS = [
  new RegExp(String.raw`\b(?:under|below|within|less than|up ?to|at most|not more than|max(?:imum)?|budget(?: is| of)?)\s*${AMOUNT}${NOT_A_TOTAL}`, "i"),
  new RegExp(String.raw`${AMOUNT}\s*(?:rupees|rupaye|rs)?\s*(?:ke andar|se kam|ke neeche|tak)(?![\p{L}])`, "iu"),
];
const RAISED = /(?:₹|\brs\.?)\s*(\d[\d,]*)|\b(\d[\d,]*)\s*(?:is |are )?(?:ok|okay|fine|chalega)\b/i;
const LIFTED = /\b(?:no limit|any price|(?:higher|bigger|more) budget|(?:price|budget) (?:does ?n[o']?t|does not) matter|(?:ignore|forget) the (?:budget|limit|price))/i;

const toNumber = (text: string) => Number(text.replaceAll(",", ""));

/**
 * The most the user said they would pay for the current order, read from their own messages.
 * A model can forget "under 150" after a few turns. Code does not.
 */
export function statedLimit(messages: UIMessage[]): number | null {
  let limit: number | null = null;
  for (const message of messages) {
    if (message.role === "assistant") {
      const ordered = message.parts.some((p) => isToolUIPart(p) && getToolName(p) === "place_order" && p.state === "output-available"
        && (p.output as any)?.structuredContent?.status === "ORDER_PLACED");
      if (ordered) limit = null;
      continue;
    }
    const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ");
    const stated = LIMITS.map((pattern) => text.match(pattern)?.[1]).find(Boolean);
    const raised = text.match(RAISED);
    if (stated) limit = toNumber(stated);
    else if (LIFTED.test(text)) limit = null;
    else if (limit !== null && raised) limit = Math.max(limit, toNumber((raised[1] ?? raised[2])!));
  }
  return limit;
}
