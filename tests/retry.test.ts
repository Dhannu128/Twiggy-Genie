import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { guardTools } from "@/agent/genie";
import { forRetry, idsIn } from "@/agent/retry";
import { NO_RULES } from "@/agent/stated-rules";

const user = { id: "u", role: "user", parts: [{ type: "text", text: "add one idli" }] } as UIMessage;
const reply = (...parts: object[]) => ({ id: "a", role: "assistant", parts }) as UIMessage;
const call = (tool: string, output?: object) => ({
  type: `tool-${tool}`, toolCallId: tool, input: {},
  ...(output ? { state: "output-available", output: { structuredContent: output } } : { state: "input-available" }),
});

describe("Try again after a reply that broke off", () => {
  it("keeps a dish that was already added, so it is not added a second time", () => {
    const added = call("add_to_cart", { items: 1 });
    expect(forRetry([user, reply(added, { type: "text", text: "I have add" })])).toEqual([user, reply(added)]);
  });

  it("asks the same question again when nothing was finished", () => {
    expect(forRetry([user, reply(call("search_restaurants"), { type: "text", text: "Let me" })])).toEqual([user]);
    expect(forRetry([user])).toEqual([user]);
  });

  it("does not let an order through on an id from the broken reply", async () => {
    const seen = idsIn(reply(call("preview_order", { confirmation_id: "cnf_1" })));
    expect(seen).toEqual(["cnf_1"]);
    let placed = 0;
    const tool = { execute: async () => { placed++; return {}; } } as any;
    const names = ["search_restaurants", "get_menu", "add_to_cart", "preview_order", "place_order"];
    const tools = guardTools(Object.fromEntries(names.map((n) => [n, tool])), "yes", null, NO_RULES, seen) as any;
    expect((await tools.place_order.execute({ confirmation_id: "cnf_1" }, {})).isError).toBe(true);
    await tools.place_order.execute({ confirmation_id: "cnf_0" }, {});
    expect(placed).toBe(1);
  });
});
