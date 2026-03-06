# CLAUDE.md — Multi-Entity OS

> Master reference for Claude Code sessions. Read this first.

## Quick Start

```bash
# 1. Start infrastructure
docker compose up -d

# 2. Install dependencies
pnpm install

# 3. Copy environment file
cp .env.example .env.local

# 4. Run database migrations
pnpm db:push

# 5. Start development server
pnpm dev
```

## Project Identity

**Multi-Entity OS** is a unified operating system for managing multiple business entities
(companies, LLCs, trusts, nonprofits) from a single platform.

**Target Users:** Holding company operators, serial entrepreneurs, family offices, franchise groups, PE portfolio managers.

## Tech Stack

| Layer | Technology | Version |
|-------|-----------|---------|
| Runtime | Node.js | 22 LTS |
| Framework | Next.js (App Router) | 15.x |
| Language | TypeScript (strict) | 5.7+ |
| Database | PostgreSQL | 16 |
| ORM | Drizzle ORM | latest |
| Cache | Redis | 7.x |
| Auth | Clerk | latest |
| State | Zustand + TanStack Query v5 | latest |
| UI | shadcn/ui + Tailwind CSS 4 | latest |
| Testing | Vitest + Playwright | latest |
| Monorepo | Turborepo | latest |
| Deploy | Vercel (app) + Neon (DB) | — |

## Architecture

- **Multi-tenant** via `organization_id` on every table
- **Entity isolation** via `entity_id` on most tables
- **EntityContext** flows through every request (orgRole + entityRole)
- **Soft deletes** with partial unique indexes
- **Money**: `NUMERIC(19,4)` — never floats
- **Optimistic locking** via `version` columns
- **ServiceResult\<T\>** pattern for business logic errors
- **Cache-aside** with Redis invalidation on mutations
- **Idempotency keys** for financial operations (24h TTL)
- **EIN encryption** at rest (AES-256-GCM)

## Key Commands

| Command | Purpose |
|---------|---------|
| `pnpm dev` | Start dev server (Turbopack) |
| `pnpm build` | Build all packages |
| `pnpm typecheck` | TypeScript check all packages |
| `pnpm test` | Run all tests |
| `pnpm db:studio` | Open Drizzle Studio |
| `pnpm db:push` | Push schema changes to DB |

## Documentation

See `docs/` for detailed documentation:
- `docs/api-routes.md` — API endpoint reference
- `docs/database-schema.md` — Full database schema
- `docs/build-plan.md` — 8-week development plan
