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

M5.2 — craft strategies (`AUTO`, `TARGET_ONLY` + `allowCraftFallback`, `FULL_TREE`),
structured `422 items_unavailable`, vendor locations (all zones, one cheapest NPC per
zone, name/title/zone/map), `vendor` info in plans, flat craft tree, 40-target limit.
Next: HQ/NQ with per-material overrides; vendor X/Y after map-formula calibration.

## Tuning for a 2-vCPU VPS

- `app.planner.max-concurrent-solves: 2` — solver semaphore, matches 2 vCPU.
- `app.planner.queue-timeout-millis: 15000` — beyond that the API returns 503 `planner_busy`.
- Solver: 2 search workers, 0.5 s per route limit, lots capped at 60 per item.
- Universalis requests are chunked by 90 item IDs.

Load test on 2 pinned vCPUs (`taskset -c 2,3`, `-XX:ActiveProcessorCount=2`, `-Xmx1g`,
remote Postgres, warm price cache):

| Scenario | c=1 | c=8 |
|---|---|---|
| Vendor plan (5371×3) | 26 rps, p50 36 ms | 53 rps, p50 126 ms |
| Craft plan (42870, maxMoves 8) | 3.6 rps, p50 274 ms | 5.1 rps, p50 1238 ms, p99 2235 ms |
| `POST /plans/model` (no solve) | — | 270 rps, p50 27 ms |

No errors. RSS 625 MB, heap 192 MB. Heavy plans saturate around 5 rps on 2 vCPU;
the semaphore keeps latency bounded instead of thrashing the CPU.
