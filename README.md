# ffxiv-market

Backend for a FFXIV crafting shopping planner: it expands a recipe tree, fetches
live Universalis listings for the EU physical data center and Materia, and picks
whole market-board lots so that total gil and travel hops are balanced.

## Stack

- Java 21, Spring Boot 4.2, Maven
- PostgreSQL (Flyway migrations; Spring Data JPA for the catalog, JDBC batch for the bulk import)
- Caffeine (market price cache)
- springdoc OpenAPI

No server-side solver: the API only validates the request and prepares the
recipe/pricing model (`POST /api/v1/plans/model`). The plan itself is solved
in the browser with HiGHS WASM (see `frontend/`). The UI also has a
browser-only `MANUAL` strategy (craft/buy per node via `locks`, sent to the
server as `AUTO` + locks).

## Local run

Secrets live in `.env` (gitignored):

```
DB_URL=jdbc:postgresql://db.example.internal:5432/ffxiv_market
DB_USER=***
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

### Item icons

The API returns `iconUrl` as a relative path (`/api/v1/icons/{iconId}.png`) and serves
the PNG itself from `data/icons/`. Download the icons ahead of time (the profile runs
without a web server, so it does not occupy port 8080):

```
mvn spring-boot:run -Dspring-boot.run.profiles=icons
```

- Files go to `data/icons/{iconId}.png` (gitignored).
- The current catalog has 26,258 distinct icon ids; a full download is about **104 MB**.
  Older icons come from XIVAPI v1; ids that v1 does not host (newer content) are fetched
  from the XIVAPI v2 asset API automatically.
- Re-running the profile downloads only missing/empty files. A 404 means the icon does
  not exist upstream and is reported as `missing`, not as a failure; only real transport
  or server errors make the process exit with code 1.
- Settings: `app.data.icon-base-url` (default `https://xivapi.com`),
  `app.data.icon-fallback-base-url` (default `https://v2.xivapi.com/api/asset`),
  `app.data.icon-concurrency` (8), `app.data.icon-limit` (0 = all). Env overrides:
  `APP_DATA_ICON_BASE_URL`, `APP_DATA_ICON_FALLBACK_BASE_URL`,
  `APP_DATA_ICON_CONCURRENCY`, `APP_DATA_ICON_LIMIT`.
  Smoke test: `APP_DATA_ICON_LIMIT=20 mvn spring-boot:run -Dspring-boot.run.profiles=icons`.
- Icons are cached as immutable for a year and support `ETag`/`If-None-Match`.

Icon images are provided by [XIVAPI](https://xivapi.com/) (v1 and v2 assets); item data
comes from ffxiv-datamining and Universalis. Please keep usage reasonable.

- `GET /api/v1/items?q=walnut`
- `GET /api/v1/items/5371`
- `GET /api/v1/prices?items=5371,5388&hq=false`
- `POST /api/v1/plans/model` — validates the request and returns the
  recipe/pricing model (the browser solves it)
- `GET /api/v1/meta`
- `GET /swagger-ui.html`

Example model request:

```json
{
  "homeWorldId": 39,
  "targets": [{ "itemId": 5371, "quantity": 3 }],
  "maxMoves": 4,
  "includeVendors": true,
  "locks": { "42870": "BUY" }
}
```

The response is the prepared model (worlds, items, demands, recipes, lots,
vendors). The browser solves it and produces the Pareto list itself: each
entry trades gil against travel moves. Lots are indivisible, so the planner
may deliberately overbuy a cheap stack. Plan totals include a 5% market tax
on lots (NPC vendors are untaxed); the rate is `marketTaxPercent` in
`/api/v1/meta` and `/api/v1/plans/model`.

## Status

M5.4 + интеграция с фронтендом (2026-11-28). Контракт — `docs/frontend-spec.md`
v0.2, журнал и отчёты — `docs/integration/`. 2026-11-29: серверный солвер
удалён полностью (нет `POST /api/v1/plans`, CP-SAT/OR-Tools) — расчёт целиком
в браузере через `/plans/model`; волны 1–2 (включая `MANUAL`) и налог 5%
реализованы 2026-11-29. Бэкенд: 139 тестов зелёные; фронтенд: 85 тестов,
e2e 4/4 (`npm run compare` удалён). Известные ограничения (time-limit
солвера в браузере, деплой одним origin) — `docs/integration/CONTRACT.md`, раздел P3.

## Tuning for a 2-vCPU VPS

- `app.planner.max-concurrent-models: 4` — model-preparation semaphore; once
  `model-queue-timeout-millis: 10000` expires the API returns 503 `planner_busy`.
- Lots capped at 60 per item (`app.market.max-lots-per-item`).
- Universalis requests are chunked by 90 item IDs.

Historical load test on 2 pinned vCPUs (`taskset -c 2,3`, `-XX:ActiveProcessorCount=2`,
`-Xmx1g`, remote Postgres, warm price cache), measured while the server-side
solver still existed — only the `/plans/model` row applies now:

| Scenario | c=1 | c=8 |
|---|---|---|
| Vendor plan (5371×3) *(removed endpoint)* | 26 rps, p50 36 ms | 53 rps, p50 126 ms |
| Craft plan (42870, maxMoves 8) *(removed endpoint)* | 3.6 rps, p50 274 ms | 5.1 rps, p50 1238 ms, p99 2235 ms |
| `POST /plans/model` (no solve) | — | 270 rps, p50 27 ms |

No errors. RSS 625 MB, heap 192 MB.
