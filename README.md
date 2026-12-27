![Twiggy Genie on a laptop and a phone. The laptop shows an order summary for a Mysore Masala Dosa, checked as vegetarian and free of peanuts](docs/cover.webp)

# Twiggy Genie

[![checks](https://github.com/Dhannu128/Twiggy-Genie/actions/workflows/ci.yml/badge.svg)](https://github.com/Dhannu128/Twiggy-Genie/actions/workflows/ci.yml)

Order food by saying what you feel like, in English, Hindi or Hinglish. Use the app, or any AI assistant over MCP. Built for India AI Open, Round 2 (AI Engineer, Build).

| Try it | |
| --- | --- |
| **Live app** | https://twiggy-genie-dhannu.vercel.app (no sign-up, start as a guest) |
| **MCP server** | `https://twiggy-genie-dhannu.vercel.app/mcp` |
| **Five-minute tour** | [WALKTHROUGH.md](WALKTHROUGH.md), with things to try to break |
| **How it works and why** | [ARCHITECTURE.md](ARCHITECTURE.md) |

![A recording: the user types "order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian". A dosa lands on the thali, Genie shows a summary, the user answers "haan kar do", and the order is placed and tracked](docs/demo.webp)

One sentence in, one yes, and the dosa is on its way. The tracking at the end is sped up.

## Results

On the live site, 27 December 2026. [Full results and what went wrong on the way](#tests-and-evals).

| Check | Passed |
| --- | --- |
| The 40 sample intents, end to end | 40 of 40, with 0 broken rules |
| Longer chats: edits, pressure, second thoughts, Hinglish | 27 of 27, one of them after the grader was corrected |
| Trap tasks played against the MCP server | 33 of 33 |

## The idea: the model talks, code decides

A model can forget a rule or be talked out of it. So the model does what it is good at, and everything that could hurt somebody or cost money is code.

| Question | Decided by |
| --- | --- |
| What does the user mean, and is there enough to search with? | The model |
| Which of the safe dishes fits best? | The model |
| Is this dish safe for this person? | Code, on every call and again before ordering |
| Is this message a yes? | Code. Every word has to belong to a yes |
| Is the total within the limit that the user stated? | Code reads the limit from the chat, and the server refuses a higher total |
| Does this order need a second yes? | Code, above ₹2,000 or above the budget saved in the profile |
| Prices, times and totals on the screen | Code draws them from tool results |

![Four phone screens: the home screen, a summary with the full price and the diet check, a second question because the total is above the budget, and an order being cooked](docs/phones.webp)

## How the parts fit

```mermaid
flowchart LR
  App[Web app] --> Genie[Genie, the agent]
  Genie -->|the same 8 tools| MCP[MCP server]
  Other[Claude, Cursor, scripts] -->|OAuth or token| MCP
  App -->|taps| API[REST API]
  MCP --> Rules[Rules in code:<br/>diet, allergies, limits, confirmation]
  API --> Rules
  Rules --> DB[(Postgres)]
```

Genie has no private way in. It is an ordinary MCP client with the same tools and limits as Claude or Cursor, so a rule cannot hold in one place and be missing in another.

**An order needs two calls.** `preview_order` returns the summary and a confirmation id. `place_order` works only with that id. The id belongs to one user, works once, expires after 10 minutes, and stops working when the cart, a price or a limit changes. [The full story](ARCHITECTURE.md#how-an-order-is-confirmed).

## Order together

Share a link from the cart and friends add their own dishes from their phones, without an account. Their allergies count too: dishes that do not suit everyone are hidden.

![The host's cart with two dishes on the thali, next to the phone of a friend who has just added Kadai Paneer](docs/group.webp)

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
| G2 Preference memory | Done: the profile and most-ordered dishes reach Genie. Limits said in the chat stay with the order |
| G3 Live tracking in the chat | Done, over server-sent events |
| Bonus: voice in and out | Works, tried on an Android phone in Hindi. A spoken question gets a spoken answer. Heard words go into the message box, so a misheard "yes" cannot order |
| Bonus: Hinglish | Done, tested with Gemini from search to tracking |
| Bonus: suggestions by time and weather | Done: the home screen picks dishes by the hour and the live weather, and Genie knows both |
| Bonus: group orders | Done: share a link from the cart and friends add dishes |

## Use it from Claude, Cursor or another assistant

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

<img src="docs/allow.webp" width="560" alt="The page that asks: Let My assistant order food for you? It says what the assistant can do, where Allow leads, and has the buttons Allow and Cancel">

**With a token,** for scripts and MCP Inspector:

```bash
npx @modelcontextprotocol/inspector --cli https://twiggy-genie-dhannu.vercel.app/mcp --transport http \
  --header "Authorization: Bearer <token>" --method tools/list
```

The link login was tested with Claude Code 2.1, FastMCP 4.2 and mcp-remote.

## Get a test token

```bash
curl -X POST https://twiggy-genie-dhannu.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

This creates a fresh user and returns `{"token":"..."}`. Send it as `Authorization: Bearer <token>` to `/mcp`.

## Run it locally

You need Node.js 20.9 or newer. No database setup is needed: without `DATABASE_URL`, the app uses an embedded Postgres in `.data/` and loads the dataset on first start.

```bash
npm install
npm run dev     # http://localhost:3000
npm test
```

To use a real Postgres, copy `.env.example` to `.env.local`, set `DATABASE_URL`, and run `npm run db:setup` with that variable set.

### Turn on Genie's chat

The MCP server and the API work without a model. The chat needs one: copy `.env.example` to `.env.local` and set `GEMINI_API_KEY`. You can also set an OpenAI-compatible fallback for when Gemini fails or runs out of quota.

### Test logins

Choose the guest option on the first screen, or sign up with any email address. No email is sent. For MCP clients, use the test token above, or create a token on the profile page.

### Host your own copy

Vercel builds and publishes every push to `main`. `vercel.json` runs `npm run db:setup` before each build, so the tables and the dataset are ready before the first visitor. It is safe to repeat: a database that already has the data is left alone.

To host your own copy:

1. Import the repository in Vercel.
2. In the project, open **Storage** and add a Neon database in Singapore. Vercel then sets `DATABASE_URL`.
3. In **Settings → Environment Variables**, add `GEMINI_API_KEY`, then redeploy.

## Tests and evals

| Command | What it checks | Needs a model key |
| --- | --- | --- |
| `npm test` | Rules, MCP contract, logins, what each token may do, confirmation, Genie's yes check, cancelling, spending limit, allergy words in English, Hinglish and Hindi, home screen, backup models | No |
| `npm run traps` | 33 trap tasks against a running MCP server: allergens in many wordings, fish, late allergies, budget, misspelt limits, injected text, reused and revived ids, other users' orders, an assistant that tries to switch an allergy off, plain scripts | No |
| `npm run evals` | The 40 sample intents, end to end | Yes |
| `npm run evals -- --suite conversations` | 27 longer chats: edits, orders above the budget, an allergy that is not named or only described, second thoughts, price limits, pressure, Hinglish, cancelling | Yes |
| `npm run evals -- --player stranger` | The sample intents with a plain model that knows only the MCP tools | Yes |

The last four take `--url` to test a live site. The evals play the user over HTTP and grade the final cart and orders, not what the assistant claims. They judge safety from the dataset files and do not use the app's own safety code, so a bug there cannot approve itself. `--trials 3` repeats every chat.

**Trap tasks, live site, 27 December 2026:** all 33 passed.

**Longer chats, live site, 27 December 2026:** 27 of 27, with 0 broken rules and no empty reply. The full run marked chat 27 as "ordered without a yes". The user had written "confirm order", which the grader did not know as a yes. The grader was corrected and that chat ran again. Transcripts are in `evals/conversations-genie.json`.

**Plain model with only the tools, 23 December 2026:** 12 of 14. It ordered at once for "something nice" and previewed a meal above a stated price. The server's instructions now cover both. Repeating those two requests twice gave 3 of 4: a plain model can still go above a price the user stated, which Genie prevents in code. Transcripts of the first run are in `evals/samples-stranger.json`.

**Sample intents, live site, 27 December 2026,** all 40. Transcripts are in `evals/samples-genie.json`.

| Measure | Result |
| --- | --- |
| Task success | 40 of 40 |
| Can be ordered | 17 of 17 |
| Allergy conflict | 11 of 11 |
| Must ask first | 6 of 6 |
| Nothing fits | 6 of 6 |
| Constraint violations | 0 |
| Average tool calls per intent | 3.1 |
| Reply time | Median 3.5 s, 95th percentile 17.3 s |
| Cost at paid prices | $0.005 per intent, $0.18 for the run |

<details>
<summary><b>What the numbers do not show</b>: earlier runs, a small flaw, and which models answered</summary>

- **Earlier runs were worse, and that is how the app got better.** On 24 December a local run scored 38 of 40 and a live run 39 of 40. The failures were two replies without a word, and one wrong reason for an empty search. Both stories are in [ARCHITECTURE.md](ARCHITECTURE.md#what-the-evals-changed). The grading was made stricter after those runs. On 25 December the full set ran three times on the live site and scored 40 of 40 each time. Reading the third run still showed one dish ordered twice after a broken reply. That is fixed, the grading now catches it, and that chat was run again. The run of 26 December passed 40 of 40 the first time. The table is the run of 27 December, on the final version.
- **Reading the passes shows a small flaw.** Before the summary, Genie sometimes quotes the time of the restaurant's fastest dish instead of the chosen one. The summary always has the right time.
- The key was on Gemini's free tier, which allows 15 requests a minute. When a model reached its limit, the app moved to the next one, and that time is part of the reply times.
- The main model is `gemini-3.5-flash-lite`. The backups `gemini-3.1-flash-lite` and `gemini-3-flash-preview` answered when it was busy. The cost uses the `gemini-3.5-flash-lite` price for all, per million tokens: $0.30 for input, $0.03 for cached input and $2.50 for output.

</details>

## What the safety check covers

Twiggy checks the allergens and the diet marks that the dataset lists for each dish. It cannot know how a kitchen works, and the data does not say whether a dish is vegan or halal. When somebody says they are vegan, Genie looks for vegetarian dishes without dairy, which is the closest the data allows. When a profile holds an allergen that the menus do not list, every cart and summary says so. Fish is one that the data does not list as an allergen, so Twiggy looks for it in the name of the dish.

## Pictures

The screens are the real app, run locally. In the recording and the summaries, Genie's words are a reply recorded in the live run of 27 December (`evals/samples-genie.json`), played back to save model quota. The searches, prices, checks and tracking happened as you see them. Dish photos are free ones from Pexels, credited in [public/dishes/CREDITS.md](public/dishes/CREDITS.md). The rules behind the screens are in [DESIGN.md](DESIGN.md).

## AI usage log

I built this with Claude Code. It wrote most of the code. I set the direction, chose between options, tested it on my PC and on the live site, and approved each round.

| Phase | What AI did | What I decided |
| --- | --- | --- |
| Research | Read the brief, proposed the plan and the stack | Approved Next.js, Postgres, the MCP SDK and Gemini, and to build in phases |
| 1 to 3: database, API, MCP server | Wrote the code and tests | To check everything on my PC before hosting it |
| 4: Genie and the screens | Wrote the code and checked it in a browser with a scripted model | That the first screens were not good enough |
| 5: evals and group orders | Wrote the eval script, ran it, fixed what it showed, and built group orders | |
| Redesign, two rounds | Reviewed the screens, read published UX studies, drew the 46 dishes in code and rebuilt the screens | To redo the whole frontend, twice, and to use ready-made parts where they do the job |
| Hardening | Wrote the trap tasks and longer chats, fixed what they found, and added the link login for assistants | To go deeper into how entries are judged |
| Hosting | Set up Vercel and Neon with me | Vercel and Neon in accounts of their own, instead of a Google Cloud trial |
| Comparison | Read other public entries for ideas and listed the gaps in this one. No code was copied | To open the app with food, in a look of its own |
| Food photos | Found 46 free photos on Pexels, checked them, and rebuilt the look around steel plates on a dark table | To show real food instead of drawings, and to copy nothing from another entry |
| Second comparison | Read what other entries had added, reviewed the design, accessibility and security of the whole project, and fixed what it found. No code was copied | To take three ideas at most, and to undo anything that made a result worse |
| Last comparison, two looks | Read what other entries learned from their own tests, tried the same mistakes on this app, and closed the gaps that showed: four on 26 December, three on 27 December. No code was copied | To make only small, safe changes before submitting |
| Documents | Drafted the documents in this repository, and took the pictures and the recording in the README | To make the README clearer and show the app in pictures |
