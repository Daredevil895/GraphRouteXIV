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
- `GET /api/v1/meta`
- `GET /swagger-ui.html`

## Status

M2.1 — catalog moved to Spring Data JPA (Hibernate schema validation on), live Universalis
prices for Europe + Oceania with a 90-second Caffeine cache, JDBC batch import.
Next: recipe expansion and the CP-SAT planner.
