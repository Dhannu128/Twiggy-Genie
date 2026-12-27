# Architecture

## The parts

```mermaid
flowchart LR
  B[Browser<br/>chat, thali, tracker] -->|session cookie| R[REST routes<br/>src/app/api]
  B -->|GET /api/home| R
  B -->|POST /api/chat, streamed| G[Genie agent<br/>src/agent]
  B -->|order events, SSE| R
  X[Claude, Cursor, MCP Inspector] -->|bearer token| M[MCP server, /mcp<br/>src/mcp]
  G -->|same handler, bearer token| M
  G --> L[Gemini, then a fallback model]
  R --> S[Services: every rule lives here<br/>src/lib/services, src/lib/domain]
  M --> S
  S --> D[(Postgres)]
```

It is one Next.js app. REST and MCP are thin layers over the same services, so a rule cannot hold in one and be missing in the other.

Genie is an ordinary MCP client. It has the same tools and limits as Claude or Cursor and no private route to the database for ordering. The one shortcut is that its requests go to the `/mcp` handler as a function call and skip the network.

## Data model

| Table | Holds |
| --- | --- |
| `users`, `profiles` | Account; diet, allergens, city, address, budget |
| `access_tokens` | Browser sessions and MCP tokens, stored as SHA-256 hashes, with an expiry |
| `restaurants`, `dishes` | The dataset, with its ids unchanged |
| `carts`, `cart_items` | One cart per user, from one restaurant, a version that grows with every change, and the allergies, diet and price limit said for this order only |
| `confirmations` | Ids issued by `preview_order`, with a fingerprint, expiry, step and resulting order |
| `orders`, `order_items` | Placed orders, with names and prices copied at that moment |
| `group_links`, `group_picks` | A shared link to one user's cart, and who added what through it |
| `rate_events` | One row per message to Genie and per wrong password, for rate limiting |
| `oauth_codes` | One-time codes for connecting an assistant, stored as hashes |

## How an order is confirmed

```mermaid
sequenceDiagram
  participant U as User
  participant A as Agent
  participant T as MCP server
  A->>T: preview_order
  T-->>A: summary + confirmation_id
  A->>U: Shows the summary, asks for a yes
  U->>A: Yes
  A->>T: place_order(confirmation_id)
  alt total above ₹2,000, or above the saved budget
    T-->>A: SECOND_CONFIRMATION_REQUIRED + new id
    A->>U: Asks again
    U->>A: Yes
    A->>T: place_order(new id)
  end
  T-->>A: ORDER_PLACED
```

**Why this is code and not a prompt.** A prompt is a request that a model can forget, or be talked out of. The confirmation id is a database row that only `preview_order` creates, so `place_order` cannot succeed without a preview, whichever model or client is calling.

Each id belongs to one user, expires after 10 minutes and works once. It stores a hash of the dishes, quantities, prices, limits, address and cart version that were previewed. If any of these change, the id is refused with `CART_CHANGED`. The version is there so that adding a dish and taking it out again does not bring an old id back to life. A used id is refused with `ALREADY_ORDERED`, and the answer names the order it placed. A retry after a lost response therefore learns what happened and does not order twice.

**What the server cannot know.** The server can prove that a preview happened, but not that a person answered it. With Claude or Cursor, that part depends on the client. MCP has a feature for asking the user directly, called elicitation. `place_order` does not use it, because clients without a person or without support for it could then never order. Genie controls its own chat, so it adds two checks in code: the id must come from an earlier turn, and the latest message must be a clear yes (`src/agent/affirmation.ts`). Every word has to belong to a yes. "Yes and a coke" is a change to the order, so it goes to the model.

**Two steps skip the model.** Showing the summary when its button is pressed, and placing the order after a clear yes, leave nothing to decide. `src/agent/direct.ts` makes the one tool call and answers with a fixed sentence, in English, Hinglish or Hindi. The call passes through the same checks as a call from the model. It takes less time, and an order can be finished while the model is out of quota.

## Connecting an assistant

A script sends a token it already has. A person can give Claude only the `/mcp` link, and this follows (OAuth 2.1, in `src/lib/services/oauth.ts`):

1. The assistant calls `/mcp` without a token. The 401 answer says where to find the login details.
2. It registers itself at `/oauth/register` with its name and the address it wants the answer at.
3. It sends the user to `/oauth/authorize`. They log in, see who is asking and where the answer goes, and press Allow.
4. The browser returns to the assistant with a code that lasts five minutes and works once.
5. The assistant swaps the code for a token at `/oauth/token`.

A stolen code is useless, because the swap also needs a secret that only the assistant knows (PKCE). The client id is the registration itself, encoded, so registrations need no table and nobody can fill the database with them. "Disconnect every assistant" on the profile page deletes the tokens.

**What an assistant's token cannot do.** It can order, but it cannot change the profile, clear the limits of an order, or make more tokens. Those need the browser login (`requirePerson` in `src/lib/http.ts`). Without this, an assistant that was talked into it could switch an allergy off and then order.

## Clients that are not exact

Some models send `id` for `dish_id`, `"2"` for `2`, or `null` for a field they mean to leave out. `src/mcp/arguments.ts` turns these into the documented form before validation. The published schema stays strict, and a value it cannot understand, such as an unknown allergen, is still refused.

## Guardrails

| Risk | Where it is stopped |
| --- | --- |
| Allergen or diet conflict | Checked in `add_to_cart`, again in `preview_order` and again in `place_order` |
| An allergy written in another way | `parseAllergens` in `src/lib/domain/safety.ts` reads "peanut allergy", "nuts & dairy", `moongfali` and `दूध` as the menu's own words. A word it does not know is refused, never skipped |
| Fish | The dataset has no fish label, so the name of the dish decides |
| An allergy told by what it does | "Peanuts make me sick", "my throat swells when I eat cashews" and "I'm coeliac" count as allergies in `src/agent/stated-rules.ts`. "Vegan" counts as vegetarian without dairy, and "no onion no garlic" as Jain, because every Jain dish is free of both |
| "I have an allergy", without saying to what | Genie cannot preview or place an order until the food is named |
| Allergy or diet mentioned only in chat | `src/agent/stated-rules.ts` reads it from the user's messages and adds it to every call. It is saved on the cart until the order is placed, even if the call that carried it is refused. It can add to the profile's limits, never relax them. Only a person can clear it, in the app |
| An allergen the app does not know | A tool call that names it fails, because ignoring it could hurt someone. A test profile may hold one, and every cart and summary then says that the menus cannot confirm it |
| A misspelt limit, such as `max_totl` | The call fails and lists the arguments the tool takes |
| Closed restaurant | Refused by the services |
| Restaurant in another city | Allowed, because the brief does not forbid it, with a warning that Genie has to pass on |
| Cancelling without being asked | Genie cannot call `cancel_order` unless the latest message asks for it or is a clear yes. "Please don't cancel it" names cancelling, and is refused |
| A spending limit the model forgets | Genie reads it from the user's messages and adds it to every preview. A clear yes to a named total raises it to that total only, and the summary still needs its own yes |
| Order above ₹2,000, or above the budget in the profile | Needs a second id, which exists only after the first is used. If the user names a higher limit for this order, that limit replaces the budget. The ₹2,000 rule always stays |
| Instructions hidden in restaurant descriptions | Descriptions are never sent to a model. No tool accepts an address or a user id either |
| Too many calls | 300 tool calls a minute per user, 600 test tokens, 60 guests and 30 sign-ups per address in 10 minutes |
| Guessing a password | 10 wrong tries for an email, or 50 from one address, in 15 minutes, then a wait |
| Another site showing Twiggy inside a hidden frame | Every page refuses to be framed (`next.config.ts`) |
| Reading another user's order | Every query is scoped to the token's user. The answer matches a missing order |

## How Genie decides to ask or act

The rule in `src/agent/prompt.ts` is: act if there is anything to search with, and ask one short question if there is not.

- "Jain food, gluten free" is enough to search, so Genie acts.
- "Something nice" gives nothing to search with, so Genie asks.
- "Make it two" with an empty cart refers to nothing, so Genie asks.

This is a judgement about language, so it belongs to the model. A wrong guess costs one message. Anything that could cost money or cause harm is decided in code.

## The home screen

`GET /api/home` picks dishes without a model. `src/lib/domain/moment.ts` holds the lists: rain asks for something hot and crisp, a hot day for something light, and otherwise the hour decides. The dishes then pass the same diet, allergy and city checks as a search, at most two come from one restaurant, and the screen says how many were left out. The weather comes from Open-Meteo for the user's area, rounded to about 10 km, and is kept for 30 minutes. If it does not answer in 1.5 seconds, the hour decides alone.

## Group orders

A user can share a link, and friends add dishes without an account. Friends add to the host's own cart, so the diet, allergy and closed-restaurant rules still apply, along with any limits the friend enters.

A friend may add a dish after the host has seen the summary. That changes the cart's fingerprint, so the old confirmation id stops working and the host is asked again. This needed no new code.

The friend's page never shows the host's address, budget, diet or allergies. The link expires after 6 hours, or when the order is placed.

## When a model is slow or out of quota

Free Gemini quotas are counted per model, 15 requests a minute when we tested. `src/agent/model.ts` tries a list of models in order. It moves on if one fails, has not started to answer in 12 seconds, finishes without a word, or calls a tool when it has to answer. A whole reply may take 50 seconds, and a silence of 15 seconds inside it ends it with a clear message. The rules do not change with the model, because they are on the server.

## Hosting

- **Where:** Vercel functions and a Neon Postgres, both in Singapore. One order makes several database calls, so the two must sit next to each other. Neon has no region in India.
- **Release:** Vercel publishes every push to `main`. GitHub runs the type check, the tests on both databases, the build and the 33 trap tasks on the same push, with the Node version that Vercel uses.
- **A database that sleeps:** Neon's free plan pauses after five quiet minutes and drops open connections. An unhandled drop stops a Node process, so the pool listens for it and reconnects on the next query (`src/db/index.ts`, tested in `tests/db.test.ts`). `attachDatabasePool` closes idle connections before Vercel pauses a function.

## What the evals changed

**The failure.** For "something nice", Genie searched and listed restaurants when it should have asked a question. Two lines in the prompt disagreed: one said to ask about vague requests, and another said "suggest something" was enough to act on. The second line was replaced with a clear rule and an example question.

**A second failure, fixed in code.** A user asked for "a dessert under 150" in a city with no desserts. Two messages later Genie previewed a ₹399 meal, because the model had forgotten the limit. `src/agent/spending-limit.ts` now reads the limit from the user's own messages, and Genie adds it to every preview until the order is placed or the user changes it. The preview fails above it.

**A third failure, from the longer chats.** A user asked for pani puri from Spice Junction 13, which is closed. Genie answered that it does not exist. Search had left closed restaurants out without a word. It now lists them under `closed_now`, so every MCP client can give the real reason.

**The limit was then too strict.** Someone asked for food under ₹300, added a dish and said "make it two". Genie quietly put it back to one to stay under ₹300, and "yes, that is fine" did not lift the limit. Genie now keeps what the user asked for, says the new total and asks. A clear yes accepts that total.

**Empty replies, found by reading.** Every chat of a run had the right cart, so the script passed them all. The transcripts showed four replies without a word. Genie had repeated a refused preview, or tried one search after another, until its steps ran out. `src/agent/genie.ts` now takes the tools away for the last step, and as soon as the same refusal comes twice in a row, so the model has to answer. The script counts an empty reply as a failure.

**A reply that took five minutes.** The same run waited that long for the last backup model, which was the only one without a time limit. Every model now has one.

**A failure that only the live site had.** All trap tasks passed there, but Vercel's log was full of errors. Next.js gives a route its request inside a proxy, and Node 24 refuses to copy one, which Node 22 allows. So `/mcp` answered 500 to every client that did not accept both JSON and an event stream, and to the standing stream that MCP clients try to open. The official client hides that error, so no task noticed. `src/mcp/handler.ts` now builds the request from its parts, GitHub tests on Node 24, and a trap task calls the server as a plain script does.

**A backup that was never asked.** In the live run, Gemini twice accepted a request and then reported high demand inside the stream. The backup models only took over when the request itself failed, so the user was told to try again. `src/agent/model.ts` now holds the stream back until the first words or tool call, so every failure before that point goes to the next model. The same evening, both light models were overloaded at once and the third, `gemini-3.8-flash`, gave no answer in 45 seconds. Timing the available models led to two other backups, `gemini-3-flash-preview` and `gemini-3.6-flash`.

**A dish that was added twice.** All 40 samples passed on 25 December, but in one chat the user agreed to one idli sambar and got two. The first reply had put the dish on the thali and then broken off, because the model's free limit was used up. "Try again" asked the whole question once more, so the dish was added again. `src/agent/retry.ts` now keeps the finished tool calls and lets the model go on from there. An id from the broken reply cannot place an order, because nobody has answered it. The script now compares every order with what was added, and grading the same 40 chats again finds exactly this one.

**A limit that the user never gave.** A user with a budget of ₹1,000 made it three medu vada, for ₹1,023. The model passed ₹1,023 as the price limit by itself. A limit counts as the user's own decision, so the second yes above the budget was skipped. Genie now ignores a limit above the budget unless it was read from the user's words.

**An allergy without the word.** On 26 December, 41 ways to mention an allergy or a diet were run through the code that reads the chat. "Peanuts make me sick", "I have celiac disease" and "allergic to mustard and peanuts" were missed, so only the model stood between the user and the dish. They are now read in code, and a longer chat covers it. The same check showed that "ok thanks bhai" counted as a yes, and that nothing in code stopped the model from cancelling an order.

**Everyday words, once more.** On 27 December, 175 short messages were run through the three checks that read the chat. "Confirm order", "alright" and "kar de" were not taken as a yes, so the user would have been asked twice. "Max of 300", "300 se zyada nahi" and "200 to 300 rupees" were not read as a limit, and "eggless" and "I dont eat meat" were left to the model. All of them are read now, and messages that only look alike, such as "2 to 3 dosas", "order it later" and "only veg biryani", are tests as well.

**A dish that was not the most expensive.** In the same session a user asked for the most expensive dish. Search could only sort from the cheapest, so Genie named one for ₹409 while the menus had one for ₹706. Search can now start from the highest price, and a longer chat checks the answer against the dataset.

**The wrong reason.** The one failure of the full live run: a user with a soy allergy asked for Chinese food, and Genie said that no Chinese restaurants were available. Search had hidden 25 dishes with soy and returned only the count, which the model overlooked. An empty search now says in words that every match is unsafe and that this is the reason to give. When these requests were repeated, Genie gave the right reason, but twice offered a chicken fried rice that no menu has. The message now also says to search before naming another dish. The same run showed replies such as "I relaxed the query filter", so the prompt now asks for everyday words, and search ignores "breakfast", "lunch" and "dinner", which no dish carries.

**What a plain model showed.** Without Genie's prompt, a model ordered at once for "something nice", and previewed a ₹399 meal after "a dessert under 150". The server's own instructions now cover both. The limit remains the client's job there, because the server never sees the chat.

**What else the transcripts showed.** Two more problems came from intents that had passed:

- Genie sent `query: "spicy"`, and no dish has that word in its name. The empty result gave no reason, so it retried blindly, up to four times. Search now reads such words as filters, in Hinglish too (`teekha veg khana`), and an empty result names the filter to relax. This helps every MCP client.
- Genie passed the user's usual budget as a hard limit, so its own preview was refused. The prompt now separates the usual budget from a total the user states.

## Trade-offs

| Choice | Why | Cost |
| --- | --- | --- |
| One app, not three services | One deployment, and one copy of each rule | The parts cannot scale separately |
| Order status calculated from the time since it was placed | Needs no background worker and survives restarts | Real kitchens would need stored status events |
| Stateless MCP server | Any server instance can answer any request | The user is looked up on every call |
| Tokens for assistants last 60 days, with no refresh token | One less secret to store and explain | The user logs in again after 60 days |
| Live tracking over SSE | Updates flow one way, and browsers reconnect by themselves | Each moving order holds a connection |
| One free photo per kind of dish (`public/dishes`) | The dataset has no photos, and people choose food with their eyes | A photo shows the kind of dish and not the exact plate, which the home screen says. A new dish needs a photo, and a test fails without one |
| Plain CSS, with `lucide-react` icons and the `vaul` bottom sheet | Small and easy to read. The two libraries cover what is slow to get right by hand | No ready-made component set |
| Embedded Postgres when `DATABASE_URL` is empty | A reviewer can run the app with no setup | Two drivers, so the tests are run on both |
| The saved budget asks for a second yes, and does not refuse | People go over their usual budget on purpose | One more question. An MCP client that sends a higher `max_total` by itself skips it, up to ₹2,000 |
| Patterns read a spending limit from chat | Works the same way every time | An unusual phrasing, such as "two hundred" in words, is missed, and then only the prompt protects it |
| Restaurant descriptions stay on the server | Some hold instructions for an AI, and none helps to choose a dish | An assistant cannot quote them |
| Tool calls are counted in memory | No database write on every call | Each server instance counts on its own |
| `is_open` decides whether a restaurant is open | It is the dataset's explicit flag | `open_hours` is only displayed |
| The bill is the sum of the dishes | The dataset has no fees or taxes | A real bill would have more lines |
| In a group order, the host's diet applies to everyone | One set of rules per cart, and nothing unsafe reaches the host | A vegetarian host's friends cannot add chicken |
| A small, fast model first | Replies in seconds, and it passed the evals because the rules are in code | A larger model may word things better |
| Demo speed: one promised minute takes four seconds | An order can be watched from start to finish | Not real time |
