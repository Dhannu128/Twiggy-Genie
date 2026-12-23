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

## Status

| Item | State |
| --- | --- |
| M1 Auth and profile | API done, screens next |
| M2 Commerce API | Done |
| M3 MCP server | Done |
| M4 Genie agent | Not started |
| M5 Guardrails in code | Done in the MCP server |
| M6 Evals | Not started |
