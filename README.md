# Twiggy Genie

Order food from any AI assistant, over MCP. Built for India AI Open, Round 2 (AI Engineer, Build).

**Live:** https://twiggy-genie-dhannu.vercel.app  
**MCP server:** https://twiggy-genie-dhannu.vercel.app/mcp

## Run it locally

You need Node.js 20.9 or newer. No database setup is needed: without `DATABASE_URL`, the app uses an embedded Postgres in `.data/` and loads the dataset on first start.

```bash
npm install
npm run dev     # http://localhost:3000
npm test
```

To use a real Postgres, copy `.env.example` to `.env.local`, set `DATABASE_URL`, and run `npm run db:setup` with that variable set.

## Host it

Vercel builds and publishes every push to `main`. `vercel.json` runs `npm run db:setup` before each build, so the tables and the dataset are ready before the first visitor. It is safe to repeat: a database that already has the data is left alone.

To host your own copy:

1. Import the repository in Vercel.
2. In the project, open **Storage** and add a Neon database in Singapore. Vercel then sets `DATABASE_URL`.
3. In **Settings → Environment Variables**, add `GEMINI_API_KEY`, then redeploy.

## Get a test token

```bash
curl -X POST https://twiggy-genie-dhannu.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

This creates a fresh user and returns `{"token":"..."}`. Send it as `Authorization: Bearer <token>` to `/mcp`.

## Connect Claude, Cursor or another assistant

The MCP server is at `https://twiggy-genie-dhannu.vercel.app/mcp`. For your own copy, use `http://localhost:3000/mcp`. There are two ways in.

**With only the link.** The assistant opens Twiggy in the browser, you log in or continue as a guest, and you press Allow.

```bash
claude mcp add --transport http twiggy https://twiggy-genie-dhannu.vercel.app/mcp
claude mcp login twiggy
```

Cursor (`.cursor/mcp.json`):

```json
{ "mcpServers": { "twiggy": { "url": "https://twiggy-genie-dhannu.vercel.app/mcp" } } }
```

VS Code (`.vscode/mcp.json`):

```json
{ "servers": { "twiggy": { "type": "http", "url": "https://twiggy-genie-dhannu.vercel.app/mcp" } } }
```

Claude on the web and ChatGPT: add `https://twiggy-genie-dhannu.vercel.app/mcp` as a custom connector. They run in the cloud, so a `localhost` address does not work there.

**With a token,** for scripts and MCP Inspector:

```bash
npx @modelcontextprotocol/inspector --cli https://twiggy-genie-dhannu.vercel.app/mcp --transport http \
  --header "Authorization: Bearer <token>" --method tools/list
```

The link login was tested with Claude Code 2.1, FastMCP 4.2 and mcp-remote.

## Turn on Genie's chat

The MCP server and the API work without a model. The chat needs one: copy `.env.example` to `.env.local` and set `GEMINI_API_KEY`. You can also set an OpenAI-compatible fallback for when Gemini fails or runs out of quota.

## Test logins

Choose the guest option on the first screen, or sign up with any email address. No email is sent. For MCP clients, use the test token above, or create a token on the profile page.

## Tests and evals

| Command | What it checks | Needs a model key |
| --- | --- | --- |
| `npm test` | Rules, MCP contract, logins, confirmation, Genie's yes check, spending limit, backup models | No |
| `npm run traps` | 21 trap tasks against a running MCP server: allergens, budget, injected text, reused ids, other users' orders, plain scripts | No |
| `npm run evals` | The 40 sample intents, end to end | Yes |
| `npm run evals -- --suite conversations` | 21 longer chats: edits, second thoughts, price limits, pressure, Hinglish, cancelling | Yes |
| `npm run evals -- --player stranger` | The sample intents with a plain model that knows only the MCP tools | Yes |

The last four take `--url` to test a live site. The evals play the user over HTTP and grade the final cart and orders, not what the assistant claims. They judge safety from the dataset files and do not use the app's own safety code, so a bug there cannot approve itself. `--trials 3` repeats every chat.

**Live site, 24 December 2026:** all 21 trap tasks passed at https://twiggy-genie-dhannu.vercel.app.

**Longer chats, 24 December 2026,** all 21 chats, twice each: 40 of 42, with 0 broken rules. Both failures are the same chat. Genie repeated a refused step until it ran out of steps, and the user got an empty reply. Transcripts are in `evals/conversations-genie.json`.

**Plain model with only the tools, 23 December 2026:** 12 of 14. It ordered at once for "something nice" and previewed a meal above a stated price. The server's instructions now cover both. Repeating those two requests twice gave 3 of 4: a plain model can still go above a price the user stated, which Genie prevents in code. Transcripts of the first run are in `evals/samples-stranger.json`.

**Sample intents, 24 December 2026,** all 40. Transcripts are in `evals/samples-genie.json`.

| Measure | Result |
| --- | --- |
| Task success | 38 of 40 |
| Constraint violations | 0 |
| Average tool calls per intent | 4.0 |
| Reply time | Median 5.8 s, 95th percentile 18.8 s |
| Cost at paid prices | $0.007 per intent, $0.29 for the run |

- **The two failures were empty replies too.** The final cart or answer was right in all 40, so the script first counted 40 of 40. Reading the transcripts showed the empty replies. The script now counts them as failures, and both runs above were graded again.
- **After the fix,** the affected chats passed 10 of 10, twice each, with no empty reply. Those transcripts end in `-after-fix.json`. The daily limit of the main model was used up by then, so the backup model answered most of them. Both full runs have not been repeated yet. The fix is described in [ARCHITECTURE.md](ARCHITECTURE.md#what-the-evals-changed).
- Earlier full runs scored 40, 40, 39 and 39 of 40 with the older grading. A model can vary, so another run may differ slightly.
- The key was on Gemini's free tier, which allows 15 requests a minute. When a model reached its limit, the app moved to the next one, and that time is part of the reply times. The script also waited and asked again after a reply failed. Those waits are not in the reply times.
- Replies came from `gemini-3.5-flash-lite` and `gemini-3.1-flash-lite`. The cost uses the `gemini-3.5-flash-lite` price for both, per million tokens: $0.30 for input, $0.03 for cached input and $2.50 for output.

## Feature status

| Item | State |
| --- | --- |
| M1 Auth and profile | Done |
| M2 Commerce API and order simulator | Done |
| M3 MCP server | Done, checked with MCP Inspector and Claude Code. Assistants can log in with only the link |
| M4 Genie agent | Done, tested with Gemini, including "make it two" and swapping a dish |
| M5 Guardrails in code | Done |
| M6 Evals | Done, results above |
| G1 Streaming and tool trace | Done. Dishes can also be added by a tap, without waiting for Genie |
| G2 Preference memory | Done: the profile and most-ordered dishes reach Genie |
| G3 Live tracking in the chat | Done, over server-sent events |
| Bonus: voice | Built, not yet tested with a microphone |
| Bonus: Hinglish | Done, tested with Gemini from search to tracking |
| Bonus: time-of-day suggestions | Done: a vague request gets a question suited to the local time |
| Bonus: group orders | Done: share a link from the cart and friends add dishes |

See [ARCHITECTURE.md](ARCHITECTURE.md) for the design, the data model and the trade-offs, and [DESIGN.md](DESIGN.md) for the rules behind the screens.

## AI usage log

| Phase | What AI did |
| --- | --- |
| Research | Claude read the brief and proposed the plan and stack, which I approved |
| 1 to 3: database, API, MCP server | Claude Code wrote the code and tests |
| 4: Genie and the screens | Claude Code wrote the code and checked it in a browser with a scripted model |
| 5: evals and group orders | Claude Code wrote the eval script, ran it, fixed what it showed, and built group orders |
| Redesign | Claude Code reviewed the first screens, read published UX studies, wrote the design plan, drew the 46 dishes in code and rebuilt the screens |
| Hardening | Claude Code wrote the trap tasks and longer chats, fixed what they found, and added the link login for assistants |
| Second design round | Claude Code reviewed the screens as a judge would, read published studies, wrote the plan, rebuilt the results, summary and welcome screens, and checked every flow in a browser |
| Documents | Claude Code drafted this file and ARCHITECTURE.md |
