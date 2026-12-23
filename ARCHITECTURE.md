# Architecture

## The parts

```mermaid
flowchart LR
  B[Browser<br/>chat, cart ticket, tracker] -->|session cookie| R[REST routes<br/>src/app/api]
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
| `carts`, `cart_items` | One cart per user, from one restaurant, plus limits stated for this order only |
| `confirmations` | Ids issued by `preview_order`, with a fingerprint, expiry, step and resulting order |
| `orders`, `order_items` | Placed orders, with names and prices copied at that moment |
| `chat_turns` | One row per message to Genie, for rate limiting |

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
  alt total above ₹2,000
    T-->>A: SECOND_CONFIRMATION_REQUIRED + new id
    A->>U: Asks again
    U->>A: Yes
    A->>T: place_order(new id)
  end
  T-->>A: ORDER_PLACED
```

**Why this is code and not a prompt.** A prompt is a request that a model can forget, or be talked out of. The confirmation id is a database row that only `preview_order` creates, so `place_order` cannot succeed without a preview, whichever model or client is calling.

Each id belongs to one user, expires after 10 minutes and works once. It stores a hash of the dishes, quantities, prices, diet, allergens and address that were previewed. If any of these change, the id is refused with `CART_CHANGED`. Sending a used id again returns the same order, so a retry after a lost response does not order twice.

**What the server cannot know.** The server can prove that a preview happened, but not that a person answered it. With Claude or Cursor, that part depends on the client. Genie controls its own chat, so it adds two checks in code: the id must come from an earlier turn, and the latest message must be a clear yes (`src/agent/affirmation.ts`).

## Guardrails

| Risk | Where it is stopped |
| --- | --- |
| Allergen or diet conflict | Checked in `add_to_cart`, again in `preview_order` and again in `place_order` |
| Allergy mentioned only in chat | Saved on the cart. It can add to the profile's limits, never relax them |
| An allergen the app does not know | The request fails. Ignoring it silently could hurt someone |
| Closed restaurant, or one in another city | Refused by the services |
| Order above ₹2,000 | Needs a second id, which exists only after the first is used |
| Instructions hidden in restaurant descriptions | Suspicious sentences are removed. No tool accepts an address or a user id, so text that slips through has little to act on |
| Reading another user's order | Every query is scoped to the token's user. The answer matches a missing order |

## How Genie decides to ask or act

The rule in `src/agent/prompt.ts` is: act if there is anything to search with, and ask one short question if there is not.

- "Jain food, gluten free" is enough to search, so Genie acts.
- "Something nice" gives nothing to search with, so Genie asks.
- "Make it two" with an empty cart refers to nothing, so Genie asks.

This is a judgement about language, so it belongs to the model. A wrong guess costs one message. Anything that could cost money or cause harm is decided in code.

## Trade-offs

| Choice | Why | Cost |
| --- | --- | --- |
| One app, not three services | One deployment, and one copy of each rule | The parts cannot scale separately |
| Order status calculated from the time since it was placed | Needs no background worker and survives restarts | Real kitchens would need stored status events |
| Stateless MCP server | Any server instance can answer any request | The user is looked up on every call |
| Live tracking over SSE | Updates flow one way, and browsers reconnect by themselves | Each open tracker holds a connection |
| Embedded Postgres when `DATABASE_URL` is empty | A reviewer can run the app with no setup | Two drivers, so the tests are run on both |
| Pattern filter for injected text | Fast and predictable | New wording can get past it, so it is only the outer layer |
| `is_open` decides whether a restaurant is open | It is the dataset's explicit flag | `open_hours` is only displayed |
| The bill is the sum of the dishes | The dataset has no fees or taxes | A real bill would have more lines |
| Demo speed: one promised minute takes four seconds | An order can be watched from start to finish | Not real time |
