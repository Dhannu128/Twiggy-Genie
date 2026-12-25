import { createUIMessageStream, getToolName, isToolUIPart, type ToolSet, type UIMessage } from "ai";
import { z } from "zod";

/**
 * Two steps need no model: showing the summary when its button is pressed, and placing the order after a clear yes.
 * Nothing is left to decide there, so code does them. They are quicker, and they work when the model is out of quota.
 */
export const directInput = z.enum(["review", "place"]);
export type Direct = z.infer<typeof directInput>;

/** The confirmation id that Genie's latest reply ended on. Null when that reply went on to do something else. */
export function waitingId(history: UIMessage[]): string | null {
  const reply = history.findLast((m) => m.role === "assistant");
  const last = reply?.parts.filter(isToolUIPart).at(-1);
  if (last?.state !== "output-available" || !["preview_order", "place_order"].includes(getToolName(last))) return null;
  return z.string().safeParse((last.output as any)?.structuredContent?.confirmation_id).data ?? null;
}

const SENTENCES = {
  english: { summary: "Here is your order. Shall I place it?", placed: "Your order is placed. You can follow it here.", again: (total: string, above: string) => `Nothing is ordered yet. This one is ${total}, which is above ${above}. Shall I really place it?` },
  hinglish: { summary: "Yeh raha aapka order. Kar doon?", placed: "Aapka order ho gaya hai. Yahan dekh sakte hain ki kahan tak pahuncha.", again: (total: string, above: string) => `Abhi order nahi hua hai. Total ${total} hai, yaani ${above} se zyada. Pakka kar doon?` },
  hindi: { summary: "यह रहा आपका ऑर्डर। कर दूँ?", placed: "आपका ऑर्डर हो गया है। यहाँ देख सकते हैं कि वह कहाँ तक पहुँचा।", again: (total: string, above: string) => `अभी ऑर्डर नहीं हुआ है। कुल ${total} है, यानी ${above} से ज़्यादा। पक्का कर दूँ?` },
};
const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;
const languageOf = (text: string) => /\p{Script=Devanagari}/u.test(text) ? "hindi"
  : /\b(haa?n?(ji)?|ji|kar|kardo|karo|do|bhejo?|mangwa\w*|bilkul|zaroor|pakka|chalega|theek|thik|sahi)\b(?! it)/i.test(text) ? "hinglish" : "english";

function sentence(output: any, said: string): string {
  if (output?.isError) {
    try { return JSON.parse(output.content[0].text).error.message; } catch { return "That did not work, and nothing was ordered. Try again in a moment."; }
  }
  const words = SENTENCES[languageOf(said)];
  const { status, total, second_confirmation_above: above } = output.structuredContent;
  if (status === "ORDER_PLACED") return words.placed;
  return status === "SECOND_CONFIRMATION_REQUIRED" ? words.again(rupees(total), rupees(above)) : words.summary;
}

/** One tool call and a fixed sentence. The tools are the guarded ones, so every check and refusal is the same as for the model. */
export function answerDirectly(step: Direct, history: UIMessage[], said: string, tools: ToolSet, close: () => Promise<void>) {
  return createUIMessageStream({
    execute: async ({ writer }) => {
      try {
        const id = step === "place" ? waitingId(history) : null;
        const [toolName, input] = id ? ["place_order", { confirmation_id: id }] as const : ["preview_order", {}] as const;
        const toolCallId = crypto.randomUUID();
        writer.write({ type: "start", messageMetadata: { models: [], inputTokens: 0, cachedTokens: 0, outputTokens: 0 } });
        writer.write({ type: "start-step" });
        writer.write({ type: "tool-input-available", toolCallId, toolName, input, dynamic: true });
        const output = await tools[toolName]!.execute!(input, { toolCallId, messages: [], context: undefined });
        writer.write({ type: "tool-output-available", toolCallId, output, dynamic: true });
        writer.write({ type: "text-start", id: "reply" });
        writer.write({ type: "text-delta", id: "reply", delta: sentence(output, said) });
        writer.write({ type: "text-end", id: "reply" });
        writer.write({ type: "finish-step" });
      } finally {
        await close();
      }
    },
    onError: (error) => { console.error("A direct step failed", error); return STOPPED; },
  });
}

/** Shown when a reply breaks off, with or without a model. */
export const STOPPED = "Genie stopped before it could finish. Your thali and your orders show what really happened. Try again in a moment.";
