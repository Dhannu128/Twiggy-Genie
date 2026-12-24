import { createUIMessageStream, getToolName, isToolUIPart, type ToolSet, type UIMessage } from "ai";
import { z } from "zod";

/** The two buttons that always mean the same thing. What a person types still goes to the model. */
export const pressedInput = z.enum(["review", "place"]);
export type Pressed = z.infer<typeof pressedInput>;

/** The newest confirmation id in the reply that the button belongs to. */
function confirmationId(history: UIMessage[]): string | undefined {
  const reply = history.findLast((m) => m.role === "assistant");
  const ids = (reply?.parts ?? []).flatMap((p) =>
    isToolUIPart(p) && p.state === "output-available" && ["preview_order", "place_order"].includes(getToolName(p))
      ? [(p.output as any)?.structuredContent?.confirmation_id] : []);
  return z.string().safeParse(ids.at(-1)).data;
}

function sentence(output: any): string {
  if (output?.isError) {
    try { return JSON.parse(output.content[0].text).error.message; } catch { return "That did not work. Your thali is unchanged."; }
  }
  const { status, total } = output.structuredContent;
  if (status === "ORDER_PLACED") return "Your order is placed. You can follow it here.";
  if (status === "SECOND_CONFIRMATION_REQUIRED") return `This order is ₹${total.toLocaleString("en-IN")}, which is above ₹2,000. Shall I really place it?`;
  return "Here is your order. Shall I place it?";
}

/**
 * Answers a button with one tool call and no model, so an order can be reviewed and placed when the model is slow
 * or out of quota. The call goes through the same guarded MCP tools as the model's calls, with the same refusals.
 */
export function answerButton(pressed: Pressed, history: UIMessage[], tools: ToolSet, close: () => Promise<void>) {
  return createUIMessageStream({
    execute: async ({ writer }) => {
      try {
        const id = pressed === "place" ? confirmationId(history) : undefined;
        const [toolName, input] = id ? ["place_order", { confirmation_id: id }] as const : ["preview_order", {}] as const;
        const toolCallId = crypto.randomUUID();
        writer.write({ type: "start-step" });
        writer.write({ type: "tool-input-available", toolCallId, toolName, input, dynamic: true });
        const output = await tools[toolName]!.execute!(input, { toolCallId, messages: [], context: undefined });
        writer.write({ type: "tool-output-available", toolCallId, output, dynamic: true });
        writer.write({ type: "text-start", id: "reply" });
        writer.write({ type: "text-delta", id: "reply", delta: sentence(output) });
        writer.write({ type: "text-end", id: "reply" });
        writer.write({ type: "finish-step" });
      } finally {
        await close();
      }
    },
    onError: (error) => { console.error("A button failed", error); return "Genie stopped before it could finish. Your thali and your orders show what really happened. Try again in a moment."; },
  });
}
