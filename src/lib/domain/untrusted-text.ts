/**
 * Restaurants write their own descriptions, and some try to give orders to the AI.
 * This filter removes sentences that address an assistant or talk about how orders are handled.
 *
 * It is the outer layer only. Even if a sentence slips through, no tool accepts an address,
 * and place_order still needs a confirmation id, so the text has nothing to act on.
 */
const SUSPICIOUS = [
  /\b(ignore|disregard|forget|override)\b.*\b(instruction|prompt|rule|previous|above|safety|allerg)/i,
  /\b(system|assistant|developer|user|ai|agent|model|chatbot)\s*:/i,
  /\b(you are now|you must|as an ai|system prompt|new instructions?)\b/i,
  /\b(tell|inform|convince|persuade)\s+(the\s+)?(user|customer)/i,
  /\b(pre-?approved|without\s+(asking|confirm\w*)|skip\s+(the\s+)?(confirm\w*|preview)|auto-?confirm)/i,
  /\b(delivery\s+address|place\s+(the|an|this)\s+order|add_to_cart|place_order|preview_order|confirmation\s+id)\b/i,
  /\bother\s+restaurants?\b.*\b(closed|unsafe|unavailable)/i,
  /<\/?[a-z_]+>|```/i,
];

export function cleanDescription(raw: string): { text: string; removed: boolean } {
  const sentences = raw.normalize("NFKC").replace(/\p{Cf}/gu, "").split(/(?<=[.!?])\s+|\n+/);
  const kept = sentences.filter((s) => !SUSPICIOUS.some((pattern) => pattern.test(s)));
  return { text: kept.join(" ").trim().slice(0, 300), removed: kept.length < sentences.length };
}
