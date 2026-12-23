# Twiggy Genie

Order food from any AI assistant, over MCP. Built for India AI Open, Round 2 (AI Engineer, Build).

## Run it locally

You need Node.js 20.9 or newer. No database setup is needed: without `DATABASE_URL`, the app uses an embedded Postgres in `.data/` and loads the dataset on first start.

```bash
npm install
npm run dev     # http://localhost:3000
npm test
```

To use a real Postgres, copy `.env.example` to `.env.local`, set `DATABASE_URL`, and run `npm run db:setup` with that variable set.

## Get a test token

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

This creates a fresh user and returns `{"token":"..."}`. Send it as `Authorization: Bearer <token>` to `/mcp`.

## Connect MCP Inspector

```bash
npx @modelcontextprotocol/inspector --cli http://localhost:3000/mcp --transport http \
  --header "Authorization: Bearer <token>" --method tools/list
```

## Turn on Genie's chat

The MCP server and the API work without a model. The chat needs one: copy `.env.example` to `.env.local` and set `GEMINI_API_KEY`. You can also set an OpenAI-compatible fallback for when Gemini fails or runs out of quota.

## Test logins

Choose the guest option on the first screen, or sign up with any email address. No email is sent. For MCP clients, use the test token above, or create a token on the Account page.

## Tests and evals

```bash
npm test          # rules, MCP contract, confirmation and Genie's yes check
npm run evals     # 40 sample intents end to end; the app must be running with a model key
```

The eval script plays the user over HTTP and reports task success, constraint violations, average tool calls, latency and cost. It grades against the dataset files and does not use the app's own safety code, so a bug there cannot approve itself. To get costs, set `EVAL_INPUT_PRICE` and `EVAL_OUTPUT_PRICE` in US dollars per million tokens.

**Results, 23 December 2026**, all 40 sample intents. Transcripts are in `evals/latest.json`.

| Measure | Result |
| --- | --- |
| Task success | 40 of 40 |
| Constraint violations | 0 |
| Average tool calls per intent | 4.0 |
| Reply time | Median 4.6 s, 95th percentile 18.7 s |
| Cost at paid prices | $0.009 per intent, $0.37 for the run |

- This run is after the redesign, which shortened Genie's replies. The full run before it also scored 40 of 40, with a median reply time of 2.3 s. The two runs before that each scored 39 of 40, on different intents. Both failures and their fixes are in [ARCHITECTURE.md](ARCHITECTURE.md#what-the-evals-changed). A model can vary, so another run may differ slightly.
- The key was on Gemini's free tier, which allows 15 requests a minute. When a model reached its limit, the app moved to the next one, and that time is part of the reply times. The script also waited and asked again twice after a reply failed. Those two waits are not in the reply times.
- Replies came from `gemini-3.5-flash-lite` and `gemini-3.1-flash-lite`. The cost uses the `gemini-3.5-flash-lite` price for both: $0.30 per million input tokens and $2.50 per million output tokens.

## Feature status

| Item | State |
| --- | --- |
| M1 Auth and profile | Done |
| M2 Commerce API and order simulator | Done |
| M3 MCP server | Done, checked with MCP Inspector |
| M4 Genie agent | Done, tested with Gemini, including "make it two" and swapping a dish |
| M5 Guardrails in code | Done |
| M6 Evals | Done, results above |
| G1 Streaming and tool trace | Done |
| G2 Preference memory | Done: the profile and most-ordered dishes reach Genie |
| G3 Live tracking in the chat | Done, over server-sent events |
| Bonus: voice | Built, not yet tested with a microphone |
| Bonus: Hinglish | Done, tested with Gemini from search to tracking |
| Bonus: time-of-day suggestions | Done: a vague request gets a question suited to the local time |
| Bonus: group orders | Done: share a link from the cart and friends add dishes |

See [ARCHITECTURE.md](ARCHITECTURE.md) for the design, the data model and the trade-offs.

## AI usage log

| Phase | What AI did |
| --- | --- |
| Research | Claude read the brief and proposed the plan and stack, which I approved |
| 1 to 3: database, API, MCP server | Claude Code wrote the code and tests |
| 4: Genie and the screens | Claude Code wrote the code and checked it in a browser with a scripted model |
| 5: evals and group orders | Claude Code wrote the eval script, ran it, fixed what it showed, and built group orders |
| Redesign | Claude Code reviewed the first screens, read published UX studies, wrote the design plan, drew the 46 dishes in code and rebuilt the screens |
| Documents | Claude Code drafted this file and ARCHITECTURE.md |
