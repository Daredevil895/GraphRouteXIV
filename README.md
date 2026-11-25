# ffxiv-market

Backend for a FFXIV crafting shopping planner: it expands a recipe tree, fetches
live Universalis listings for the EU physical data center and Materia, and picks
whole market-board lots so that total gil and travel hops are balanced.

## Stack

- Java 21, Spring Boot 4.2, Maven
- PostgreSQL (Flyway migrations; Spring Data JPA for the catalog, JDBC batch for the bulk import)
- Caffeine (market price cache)
- OR-Tools CP-SAT (planned, `optimize` module)
- springdoc OpenAPI

## Local run

Secrets live in `.env` (gitignored):

```
DB_URL=jdbc:postgresql://localhost:5432/ffxiv_market
DB_USER=ffxiv_app
DB_PASSWORD=...
```

Import reference data (items, recipes, books, vendor prices, marketable list):

```
mvn spring-boot:run -Dspring-boot.run.profiles=import
```

Run the API:

```
mvn spring-boot:run
```

- `GET /api/v1/items?q=walnut`
- `GET /api/v1/items/5371`
- `GET /api/v1/prices?items=5371,5388&hq=false`
- `POST /api/v1/plans`
- `GET /api/v1/meta`
- `GET /swagger-ui.html`

Example plan request:

```json
{
  "homeWorldId": 39,
  "targets": [{ "itemId": 5371, "quantity": 3 }],
  "maxMoves": 4,
  "includeVendors": true,
  "locks": { "42870": "BUY" }
}
```

The response is a Pareto list: each entry trades gil against travel moves. Lots are
indivisible, so the planner may deliberately overbuy a cheap stack.

## Status

M3 — recipe graph, CP-SAT planner (whole lots, vendors, craft-vs-buy, route cost
`m + k + 7`), Pareto plans. Next: HQ/NQ per ingredient, batching more than 90 item
IDs per Universalis call, company crafts, and solver progress reporting.
