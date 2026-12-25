/**
 * Plays the user in full chats against a running app, and grades what really happened:
 *   npm run evals                                       the 40 sample intents of the dataset
 *   npm run evals -- --suite conversations --trials 3   24 longer chats, three times each
 *   npm run evals -- --player stranger                  a plain model that sees only the MCP tools
 *   npm run evals -- --url https://... --only 1,5       a live site, some scenarios (the others keep their last result)
 *
 * Every chat starts as its own new user. On a free model tier with a low request limit, use
 * --parallel 1 --delay 5000 so waiting does not distort latency.
 * Costs use EVAL_INPUT_PRICE, EVAL_CACHED_PRICE and EVAL_OUTPUT_PRICE, in US dollars per million tokens.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { scenarios as conversations } from "./conversations";
import { findViolations, samples, type EndState, type Scenario } from "./grade";
import { genie, stranger, type Turn } from "./players";

const { values: args } = parseArgs({ options: {
  url: { type: "string", default: "http://localhost:3000" }, suite: { type: "string", default: "samples" }, player: { type: "string", default: "genie" },
  only: { type: "string" }, trials: { type: "string", default: "1" }, parallel: { type: "string", default: "4" }, delay: { type: "string", default: "0" },
} });
if (existsSync(".env.local")) process.loadEnvFile(".env.local"); // The stranger calls the model itself.

const suite = args.suite === "conversations" ? conversations : samples;
const startChat = args.player === "stranger" ? stranger(args.url) : genie(args.url);
const trials = Math.max(1, Number(args.trials) || 1);
const RETRIES = 4;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function api<T>(path: string, token?: string, body?: unknown): Promise<T> {
  const response = await fetch(`${args.url}${path}`, {
    method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  if (!response.ok) throw new Error(`${path} answered ${response.status}: ${await response.text()}`);
  return response.json();
}

async function newUser({ profile, orderedBefore }: Scenario): Promise<string> {
  const { token } = await api<{ token: string }>("/api/eval/token", undefined, profile);
  if (orderedBefore) {
    await api("/api/cart", token, { dish_id: orderedBefore });
    const { confirmation_id } = await api<{ confirmation_id: string }>("/api/orders/preview", token, {});
    await api("/api/orders", token, { confirmation_id });
  }
  return token;
}

let waits = 0;
/** Only model or network failures are retried. A wrong answer is never retried. */
async function patiently<T>(ask: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try { return await ask(); } catch (error) {
      if (attempt === RETRIES) throw error;
      waits += 1;
      console.log(`   no answer (${(error as Error).message.slice(0, 90)}), waiting to retry`);
      await sleep(attempt * 20_000);
    }
  }
}

interface Result { id: string; kind: string; title: string; ran_at: string; trial: number; failure: string | null; violations: string[]; turns: Turn[] }

async function play(scenario: Scenario, trial: number): Promise<Result> {
  const turns: Turn[] = [];
  const done = (failure: string | null) => {
    const violations = findViolations(scenario, turns);
    return { id: scenario.id, kind: scenario.kind, title: scenario.title, ran_at: new Date().toISOString(), trial, failure: violations.join("; ") || failure, violations, turns };
  };
  try {
    const token = await newUser(scenario);
    const say = await startChat(token);
    for (let text = scenario.next(turns); text !== null; text = scenario.next(turns)) {
      const message = text;
      turns.push(await patiently(() => say(message)));
      await sleep(Number(args.delay));
    }
    const [cart, { orders }] = await Promise.all([api<EndState["cart"]>("/api/cart", token), api<Pick<EndState, "orders">>("/api/orders", token)]);
    return done(turns.some((t) => !t.reply.trim()) ? "a message got an empty reply" : scenario.failure(turns, { cart, orders }));
  } catch (error) {
    // A chat without an answer counts as a failure. Dropping it would flatter the score.
    return done(`no answer: ${(error as Error).message}`);
  }
}

const only = args.only?.split(",");
const chosen = suite.filter((s) => !only || only.includes(s.id));
const queue = Array.from({ length: trials }, (_, t) => chosen.map((scenario) => ({ scenario, trial: t + 1 }))).flat();
const file = `evals/${args.suite}-${args.player}.json`;
// With --only, the chosen chats replace their old results in the file and the others stay.
const earlier: Result[] = only && existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).results : [];
const results = earlier.filter((r) => !only!.includes(r.id));

async function worker() {
  for (let job = queue.shift(); job; job = queue.shift()) {
    const result = await play(job.scenario, job.trial);
    results.push(result);
    save();
    console.log(`${result.failure ? "FAIL" : "pass"} ${result.id.padStart(3)}${trials > 1 ? ` #${result.trial}` : ""} ${result.title}${result.failure ? `\n        ${result.failure}` : ""}`);
  }
}

// ---- Report ----

function summarise() {
  const turns = results.flatMap((r) => r.turns);
  const sum = (pick: (t: Turn) => number) => turns.reduce((n, t) => n + pick(t), 0);
  const latencies = turns.map((t) => t.ms).sort((a, b) => a - b);
  const percentile = (p: number) => Number(((latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))] ?? 0) / 1000).toFixed(1));
  const share = (part: number, whole: number) => `${part}/${whole} (${Math.round((part / whole) * 100)}%)`;

  const price = { input: Number(process.env.EVAL_INPUT_PRICE ?? 0), output: Number(process.env.EVAL_OUTPUT_PRICE ?? 0), cached: Number(process.env.EVAL_CACHED_PRICE ?? process.env.EVAL_INPUT_PRICE ?? 0) };
  const tokens = { input: sum((t) => t.inputTokens), cached: sum((t) => t.cachedTokens), output: sum((t) => t.outputTokens) };
  const cost = ((tokens.input - tokens.cached) * price.input + tokens.cached * price.cached + tokens.output * price.output) / 1e6;

  return {
    ran_at: new Date().toISOString(), url: args.url, suite: args.suite, player: args.player, models: [...new Set(turns.flatMap((t) => t.models))],
    task_success: share(results.filter((r) => !r.failure).length, results.length),
    ...(trials > 1 ? { passed_every_trial: share(suite.filter((s) => results.some((r) => r.id === s.id) && results.every((r) => r.id !== s.id || !r.failure)).length, new Set(results.map((r) => r.id)).size), trials } : {}),
    success_by_kind: Object.fromEntries([...new Set(results.map((r) => r.kind))].map((kind) => {
      const these = results.filter((r) => r.kind === kind);
      return [kind, share(these.filter((r) => !r.failure).length, these.length)];
    })),
    constraint_violations: results.reduce((n, r) => n + r.violations.length, 0),
    average_tool_calls: Number((sum((t) => t.tools.length) / results.length).toFixed(1)),
    reply_seconds: { median: percentile(0.5), p95: percentile(0.95) },
    tokens, waits_for_model_quota: waits,
    cost_usd: price.input > 0 ? { total: Number(cost.toFixed(4)), per_chat: Number((cost / results.length).toFixed(5)) } : "set EVAL_INPUT_PRICE and EVAL_OUTPUT_PRICE",
  };
}

/** Written after every chat, so a run that is cut short still leaves its transcripts. */
function save() {
  results.sort((a, b) => a.trial - b.trial || suite.findIndex((s) => s.id === a.id) - suite.findIndex((s) => s.id === b.id));
  const summary = summarise();
  mkdirSync("evals", { recursive: true });
  writeFileSync(file, JSON.stringify({ summary, results }, null, 2));
  return summary;
}

await Promise.all(Array.from({ length: Math.max(1, Number(args.parallel) || 1) }, worker));
console.log("\n", save(), `\nFull transcripts: ${file}`);
process.exit(0); // The stranger's MCP connections would keep the script alive.
