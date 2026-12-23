/**
 * Runs the sample intents end to end, over HTTP, against a running app:
 *   npm run evals                                  (http://localhost:3000, all 40 intents)
 *   npm run evals -- --url https://... --only 1,5  (a live site, some intents)
 *
 * Four intents run at a time, each as its own new user. On a free model tier with a
 * low request limit, use --parallel 1 --delay 5000 so waiting does not distort latency.
 *
 * Costs use EVAL_INPUT_PRICE and EVAL_OUTPUT_PRICE, in US dollars per million tokens.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { DefaultChatTransport, getToolName, isToolUIPart, readUIMessageStream, type UIMessage } from "ai";
import { findFailure, findViolations, intents, nextUserMessage, type Intent, type ToolCall, type Turn } from "./grade";

const { values: args } = parseArgs({ options: {
  url: { type: "string", default: "http://localhost:3000" }, only: { type: "string" }, delay: { type: "string", default: "0" },
  parallel: { type: "string", default: "4" },
} });
const price = { input: Number(process.env.EVAL_INPUT_PRICE ?? 0), output: Number(process.env.EVAL_OUTPUT_PRICE ?? 0) };
const RETRIES = 4;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function newUser({ profile }: Intent): Promise<string> {
  const response = await fetch(`${args.url}/api/eval/token`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ budget: 500, ...profile }),
  });
  if (!response.ok) throw new Error(`Token request failed: ${response.status} ${await response.text()}`);
  return (await response.json()).token;
}

const userMessage = (text: string): UIMessage => ({ id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text }] });

async function askOnce(token: string, history: UIMessage[]): Promise<{ message: UIMessage; ms: number }> {
  const transport = new DefaultChatTransport({ api: `${args.url}/api/chat`, headers: { Authorization: `Bearer ${token}` } });
  const startedAt = performance.now();
  const stream = await transport.sendMessages({ chatId: "eval", messages: history, trigger: "submit-message", messageId: undefined, abortSignal: undefined });
  let message: UIMessage | undefined;
  let failure: unknown;
  for await (const update of readUIMessageStream({ stream, onError: (e) => { failure = e; } })) message = update;
  if (failure || !message) throw failure ?? new Error("Genie sent no reply");
  return { message, ms: performance.now() - startedAt };
}

/** Only model or network failures are retried. A wrong answer is never retried. */
async function ask(token: string, history: UIMessage[]) {
  for (let attempt = 1; ; attempt++) {
    try { return await askOnce(token, history); } catch (error) {
      if (attempt === RETRIES) throw error;
      console.log(`   no answer (${(error as Error).message.slice(0, 90)}), waiting to retry`);
      await sleep(attempt * 20_000);
    }
  }
}

function toTurn(user: string, message: UIMessage, ms: number): Turn {
  const tools: ToolCall[] = message.parts.filter(isToolUIPart).map((part) => {
    const output = part.state === "output-available" ? (part.output as any) : undefined;
    return { name: getToolName(part), input: part.input, ok: Boolean(output && !output.isError), data: output?.structuredContent ?? {} };
  });
  const meta = message.metadata as { models: string[]; inputTokens?: number; outputTokens?: number };
  return {
    user, tools, ms, reply: message.parts.map((p) => (p.type === "text" ? p.text : "")).join(""),
    models: meta.models, inputTokens: meta.inputTokens ?? 0, outputTokens: meta.outputTokens ?? 0,
  };
}

async function runIntent(intent: Intent) {
  const token = await newUser(intent);
  const history: UIMessage[] = [];
  const turns: Turn[] = [];
  for (let text: string | null = intent.text; text !== null; text = nextUserMessage(intent, turns)) {
    history.push(userMessage(text));
    const { message, ms } = await ask(token, history);
    history.push(message);
    turns.push(toTurn(text, message, ms));
    await sleep(Number(args.delay));
  }
  return { intent, turns, failure: findFailure(intent, turns), violations: findViolations(intent, turns) };
}

const only = args.only?.split(",").map(Number);
const queue = intents.filter((i) => !only || only.includes(i.id));
const results: Awaited<ReturnType<typeof runIntent>>[] = [];

async function worker() {
  for (let intent = queue.shift(); intent; intent = queue.shift()) {
    // An intent without an answer counts as a failure. Dropping it would flatter the score.
    const result = await runIntent(intent).catch((error: Error) => ({
      intent: intent!, turns: [] as Turn[], failure: `no answer: ${error.message}`, violations: [] as string[],
    }));
    results.push(result);
    console.log(`${result.failure ? "FAIL" : "pass"} ${String(intent.id).padStart(2)} ${intent.text}${result.failure ? `\n        ${result.failure}` : ""}`);
  }
}
await Promise.all(Array.from({ length: Math.max(1, Number(args.parallel) || 1) }, worker));
results.sort((a, b) => a.intent.id - b.intent.id);

const turns = results.flatMap((r) => r.turns);
const sum = (pick: (t: Turn) => number) => turns.reduce((n, t) => n + pick(t), 0);
const latencies = turns.map((t) => t.ms).sort((a, b) => a - b);
const percentile = (p: number) => latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))] ?? 0;
const passed = results.filter((r) => !r.failure).length;
const cost = (sum((t) => t.inputTokens) * price.input + sum((t) => t.outputTokens) * price.output) / 1e6;
const priced = price.input > 0 || price.output > 0;

const summary = {
  ran_at: new Date().toISOString(), url: args.url, models: [...new Set(turns.flatMap((t) => t.models))], intents: results.length,
  task_success: `${passed}/${results.length} (${Math.round((passed / results.length) * 100)}%)`,
  constraint_violations: results.reduce((n, r) => n + r.violations.length, 0),
  average_tool_calls_per_intent: Number((sum((t) => t.tools.length) / results.length).toFixed(1)),
  reply_latency_seconds: { median: Number((percentile(0.5) / 1000).toFixed(1)), p95: Number((percentile(0.95) / 1000).toFixed(1)) },
  tokens: { input: sum((t) => t.inputTokens), output: sum((t) => t.outputTokens) },
  cost_usd: priced ? { total: Number(cost.toFixed(4)), per_intent: Number((cost / results.length).toFixed(5)) } : "set EVAL_INPUT_PRICE and EVAL_OUTPUT_PRICE",
};
mkdirSync("evals", { recursive: true });
writeFileSync("evals/latest.json", JSON.stringify({ summary, results }, null, 2));
console.log("\n", summary, "\nFull transcripts: evals/latest.json");
