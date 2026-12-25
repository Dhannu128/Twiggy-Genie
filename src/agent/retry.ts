import { isToolUIPart, type UIMessage } from "ai";

/**
 * What to send when a reply broke off and the user presses "Try again".
 *
 * A dish may already be on the thali by then. Asking the same question from the start would add it a second time,
 * so the finished tool calls stay in the history and the model goes on from there. Words that came after them are
 * dropped, because the model writes those again. Without a finished call, the question is simply asked again.
 */
export function forRetry(messages: UIMessage[]): UIMessage[] {
  const last = messages.at(-1);
  if (last?.role !== "assistant") return messages;
  const done = last.parts.findLastIndex((p) => isToolUIPart(p) && p.state === "output-available");
  return done < 0 ? messages.slice(0, -1) : [...messages.slice(0, -1), { ...last, parts: last.parts.slice(0, done + 1) }];
}

/** The confirmation ids in a reply. Nobody has answered the ones in a reply that broke off. */
export function idsIn(message: UIMessage | undefined): string[] {
  return message?.role !== "assistant" ? [] : message.parts.flatMap((p) => {
    const id = isToolUIPart(p) && p.state === "output-available" ? (p.output as any)?.structuredContent?.confirmation_id : undefined;
    return typeof id === "string" ? [id] : [];
  });
}
