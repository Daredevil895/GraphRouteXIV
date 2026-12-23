# GraphRouteXIV

**GraphRouteXIV** (shown in the app as **Graph Route XIV**) is a self-hosted
shopping and crafting planner for **FINAL FANTASY XIV**. Add the items you
need, choose your home world, and the planner builds a shopping route that
balances **gil spent** against **travel between worlds**.

The planner runs entirely on your own machine. Market prices come from
[Universalis](https://universalis.app/), and the optimisation itself runs in
your browser.

## Features

- **Pareto plans** — several good options instead of one: cheaper but more
  travel, or faster but more expensive.
- **Whole market-board lots** — the planner respects stack sizes, so it may
  deliberately overbuy a cheap stack.
- **Craft or buy** — four strategies:
  - **Auto** — the planner decides what to craft.
  - **Target only** — buy intermediate items, craft only the final target.
  - **Full tree** — craft everything and buy only raw materials.
  - **Manual** — choose craft or buy for the target and its direct
    sub-crafts; deeper levels are decided automatically.
- **HQ / NQ support** — pick quality per target and per material.
- **Shopping checklist** — tick purchases off while you shop; checkboxes and
  totals remain, with no "Left to spend" line.
- **Saved workspace** — targets, settings, manual choices, the bought
  checklist and the last calculated plan survive a page reload in the browser.
  A restored plan says its prices may be outdated and never fetches or
  recalculates by itself.
- **5% market tax** — included in plan totals for market purchases (NPC
  vendors are tax-free).
- **Item icons** — served locally by the backend; no third-party requests from
  your browser.
- **No account, no telemetry** — the app is a local web UI plus a local API.

## How it works

The backend is a small Spring Boot service. It reads the game catalogue from
PostgreSQL, fetches current market listings from Universalis, and returns a
prepared pricing/recipe model. The **plan itself is solved in the browser**
with HiGHS compiled to WebAssembly, in a single thread (no parallel solving).
There is no server-side solver and no external account.

## Requirements

- **Java 21** and **Maven 3.9+**
- **PostgreSQL 14+**
- **Node.js 22.12+** and npm
- Internet access for the initial game-data import and for live prices
- About 1 GB of free disk space (database, raw game data and icons)

## Quick start

### 1. Create the database

```bash
sudo -u postgres createuser ffxiv_app --pwprompt
sudo -u postgres createdb ffxiv_market -O ffxiv_app
```

Use any password you like; you will put it in `.env` below.

### 2. Configure the app

Create `.env` in the repository root:

```dotenv
DB_URL=jdbc:postgresql://localhost:5432/ffxiv_market
DB_USER=ffxiv_app
DB_PASSWORD=change-me
```

`.env` is ignored by git. The database schema is created automatically by
Flyway on first start.

### 3. Import the game catalogue

This downloads item, recipe, vendor and marketable-item data. It needs
internet access and may take a few minutes:

```bash
mvn spring-boot:run -Dspring-boot.run.profiles=import
```

The import runs without starting the web server and exits when finished.
Re-running it re-downloads the raw game data and updates the catalogue. If the
parsed data looks incomplete it aborts before touching the existing catalogue.

### 4. Download item icons (recommended)

Icons are served from `data/icons` and are not stored in git. A full download
is about **104 MB**:

```bash
mvn spring-boot:run -Dspring-boot.run.profiles=icons
```

If you skip this step the UI still works and shows neutral placeholders
instead of item icons. To try a small batch first:

```bash
APP_DATA_ICON_LIMIT=20 mvn spring-boot:run -Dspring-boot.run.profiles=icons
```

Re-running the profile downloads only missing icons.

### 5. Start the API

```bash
mvn spring-boot:run
```

The API listens on `http://127.0.0.1:8080` by default. Check it with:

```bash
curl http://127.0.0.1:8080/api/v1/meta
```

### 6. Start the web UI

In a second terminal:

```bash
cd frontend
npm ci
npm run dev
```

Open **http://127.0.0.1:5173**. The development server proxies `/api` to the
backend on port 8080. The UI starts in English and dark theme until you change
those controls; the privacy notice is at `/privacy`.

## Using the planner

1. **Add targets** — search by English item name and click `+`.
2. **Set quantity and quality** — NQ or HQ, where HQ is available.
3. **Choose your home world** — travel costs are calculated from there.
4. **Set the travel budget** — the route cost is world visits plus a base cost
   for each visited physical data center.
5. **Pick a strategy** — Auto is a good default; Manual lets you choose
   craft or buy for the target and its direct sub-crafts.
6. **Press “Calculate plan”**.
7. Compare the **Pareto plans**, review purchases grouped by world, and use
   the **shopping checklist** while buying.

Nothing is recalculated by itself: after changing targets, settings or manual
choices, press **Recalculate** (on the first run, **“Calculate plan”**).
Prices are cached for five minutes and never refresh automatically — press
**“Refresh prices”** to fetch fresh market data.

### Manual mode

Manual mode shows each target and, while the target is Craft, the direct
ingredients of a crafted target (levels 1–2, compact inline list). Each row
shows both **Buy** and **Craft** prices for the selected price basis (**Min
total** or **Per-unit lots**, chosen inside the header's collapsed **Price
basis** details), together with the source worlds and a **New worlds** badge
when a route fallback used offers outside the selected plan's route. Shared
ingredients are pooled across the plan and show an "Across plan" badge. Each
row's own Buy/Craft option prices stay stable when you switch that row's own
mode, though child choices still cascade into a parent's Craft estimate and
shared-pool changes can affect other pooled rows. The target recipe block was
removed: target rows have no recipe arrow or panel in Craft or Buy (in Craft
they just show the direct ingredient rows below). Direct ingredients open a
recipe panel from their arrow only in Craft mode (one child recipe at a time).
Child panels are visually nested
under the child row; each panel is titled
`Recipe: <item name>`, shows `Yield: X · Crafts: N` and material rows with
42px icons, names, quality controls and totals, using the already-loaded
pricing model with no extra request. HQ-capable direct-child rows (unless
they are also a target) and deeper HQ-capable materials inside a recipe panel
get compact NQ/HQ toggles; targets, non-HQ rows and also-targets keep static
quality badges, and visible direct-child materials show read-only synced
badges. Target row icons are 48px and child row icons 42px. Before the first
plan the panel appears in the empty results area as a market estimate using
all reachable worlds; after a plan it prefers the selected plan's route.
Choosing an option marks the plan as out of date and shows a Recalculate
banner: press **Recalculate** to rebuild plan totals and Pareto. Deeper
ingredients are decided by the solver. Prices include tax and do not include
travel.

## Configuration

All settings can be provided as environment variables or in `.env`.

| Variable | Default | Purpose |
|---|---|---|
| `DB_URL` | `jdbc:postgresql://localhost:5432/ffxiv_market` | PostgreSQL JDBC URL |
| `DB_USER` | `ffxiv_app` | Database user |
| `DB_PASSWORD` | empty | Database password |
| `SERVER_ADDRESS` | `127.0.0.1` | API bind address |
| `APP_DATA_ICON_LIMIT` | `0` (all) | Limit icon downloads |
| `APP_DATA_ICON_CONCURRENCY` | `8` | Parallel icon downloads |
| `VITE_API_BASE_URL` | same origin | Frontend API base URL |

The backend binds to loopback by default. If you expose it, put it behind a
reverse proxy and keep the browser and API on the same origin.

## Production build

```bash
cd frontend
npm ci
npm run build
```

Serve `frontend/dist` with your web server and proxy `/api` to the backend.
Keep the API on loopback and terminate TLS at the proxy.

## Data and credits

- Market data: [Universalis](https://universalis.app/)
- Item icons and game data: [XIVAPI](https://xivapi.com/) and
  [ffxiv-datamining](https://github.com/xivapi/ffxiv-datamining)
- FINAL FANTASY XIV © Square Enix. This project is not affiliated with or
  endorsed by Square Enix.

## Privacy

GraphRouteXIV has no accounts and no analytics. Your browser talks only to
your own backend and keeps the planner workspace in local storage so a reload
does not lose it. The backend forwards public market-data requests to
Universalis. If you host the app for other people, your server will see their
IP address in normal web-server logs. The full bilingual policy is at
`/privacy`.

## Status

The project is usable but still **pre-release**: interfaces, data formats and
UI may change. There is no warranty; always double-check prices in game before
spending gil.

## License

Apache License 2.0 — see [LICENSE](LICENSE).

## Sources

| Source | Covers |
| --- | --- |
| `frontend/src/store/planner.ts` | saved workspace, explicit recalculation, manual choices |
| `frontend/public/privacy.html` | privacy notice served at `/privacy` |
| [docs/05-frontend.md](docs/05-frontend.md) | frontend behavior, MANUAL workflow, persistence and defaults |
| [docs/10-roadmap.md](docs/10-roadmap.md) | current status and planned work |
