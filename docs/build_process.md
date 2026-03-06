# Multi-Entity OS — Build Process

> Last updated: 2026-02-28

---

## Prerequisites

| Tool | Version | Purpose |
|------|---------|---------|
| Node.js | 20+ | Runtime |
| pnpm | 9+ | Package manager |
| PostgreSQL | 16+ | Database |
| Redis | 7+ | Cache + rate limiting |

Install pnpm globally if not present:
```bash
npm install -g pnpm
```

---

## Environment Setup

Copy the example env file and fill in values:

```bash
cp apps/web/.env.example apps/web/.env.local
```

Required environment variables:

```env
# Database
DATABASE_URL=postgresql://user:password@localhost:5432/meos

# Redis
REDIS_URL=redis://localhost:6379

# Clerk (auth)
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_...
CLERK_SECRET_KEY=sk_...
CLERK_WEBHOOK_SECRET=whsec_...

# EIN Encryption (32-byte hex key)
EIN_ENCRYPTION_KEY=<openssl rand -hex 32>

# Email (optional — disables email sending if not set)
RESEND_API_KEY=re_...
EMAIL_FROM=Multi-Entity OS <noreply@yourdomain.com>
```

---

## Install Dependencies

From the monorepo root:

```bash
pnpm install
```

This installs dependencies for all workspaces (`apps/web`, `packages/*`) in one pass.

---

## Database Setup

### Run migrations

Migrations are raw SQL files in `database/migrations/`. Apply them in order:

```bash
# Using psql directly
psql $DATABASE_URL -f database/migrations/001_initial_schema.sql
psql $DATABASE_URL -f database/migrations/003_accounting.sql
psql $DATABASE_URL -f database/migrations/004_fiscal_period_version.sql
psql $DATABASE_URL -f database/migrations/005_brin_indexes.sql
psql $DATABASE_URL -f database/migrations/006_audit_fixes.sql
```

Or via Drizzle Kit (generates + applies migrations from schema):

```bash
pnpm --filter @meos/db push      # Push schema to DB (dev)
pnpm --filter @meos/db migrate   # Run pending migrations (prod)
```

### Drizzle Studio (DB browser)

```bash
pnpm --filter @meos/db studio
```

Opens Drizzle Studio at `https://local.drizzle.studio`.

---

## Development

Start the Next.js dev server with Turbopack:

```bash
pnpm dev
# or directly:
pnpm --filter @meos/web dev
```

App runs at `http://localhost:3000`.

---

## Type Checking

Check all 6 packages for TypeScript errors:

```bash
pnpm typecheck
```

Uses Turborepo to run each package's `tsc --noEmit` in parallel, with caching.

Expected output (all passing):
```
Tasks:    6 successful, 6 total
Cached:   N cached, 6 total
Time:     < 5s
```

---

## Linting

```bash
pnpm lint
# or per-package:
pnpm --filter @meos/web lint
```

---

## Testing

### Unit tests (Vitest)

```bash
pnpm --filter @meos/web test         # Run once
pnpm --filter @meos/web test:watch   # Watch mode
```

### Integration tests

Requires a running test database:

```bash
pnpm --filter @meos/web test:integration
```

---

## Building for Production

```bash
pnpm build
# or directly:
pnpm --filter @meos/web build
```

Output: `.next/` directory in `apps/web/`.

---

## Turborepo Task Graph

Turborepo caches and parallelizes all tasks. Task dependencies:

```
typecheck → depends on: @meos/config, @meos/types, @meos/db, @meos/validators
build     → depends on: typecheck
test      → depends on: typecheck
```

To clear the Turbo cache:

```bash
pnpm --filter @meos/web clean
# or all packages:
pnpm turbo clean
```

---

## Package Scripts Reference

### Root (from monorepo root)

| Command | What it does |
|---------|-------------|
| `pnpm install` | Install all workspace dependencies |
| `pnpm dev` | Start Next.js dev server (Turbopack) |
| `pnpm build` | Production build |
| `pnpm typecheck` | TypeScript check all 6 packages |
| `pnpm lint` | ESLint across all packages |

### `@meos/web` (apps/web)

| Command | What it does |
|---------|-------------|
| `pnpm dev` | Next.js dev server with Turbopack |
| `pnpm build` | Production Next.js build |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm test` | Vitest unit tests |
| `pnpm test:watch` | Vitest watch mode |
| `pnpm test:integration` | Integration tests |
| `pnpm lint` | ESLint |
| `pnpm clean` | Remove `.next` and `.turbo` |

### `@meos/db` (packages/db)

| Command | What it does |
|---------|-------------|
| `pnpm generate` | Generate Drizzle migrations from schema |
| `pnpm push` | Push schema to DB (dev only) |
| `pnpm migrate` | Run pending migrations |
| `pnpm studio` | Open Drizzle Studio |
| `pnpm typecheck` | `tsc --noEmit` |

---

## Production Deployment

### Vercel (recommended)

1. Connect the GitHub repo to Vercel
2. Set `Root Directory` to `apps/web`
3. Add all environment variables in Vercel dashboard
4. Deploy — Vercel detects Next.js automatically

### Environment-specific notes

- **Database**: Use Supabase or Neon (serverless PostgreSQL) for production
- **Redis**: Use Upstash (serverless Redis) for production — ioredis is compatible
- **Migrations**: Always run migrations before deploying new app versions
- **RLS**: PostgreSQL Row-Level Security is enabled in `003_accounting.sql`. Ensure `app.current_organization_id` is set via middleware when using direct DB connections

### Health check

```bash
curl https://yourapp.vercel.app/api/health
# {"status":"ok","timestamp":"..."}
```

---

## Workspace Structure

All workspace packages are referenced as `workspace:*` in `package.json`. TypeScript paths resolve via each package's `main`/`types` field pointing to source (`.ts`), not compiled output — Next.js / Turborepo handles transpilation.

```json
// packages/db/package.json
{
  "main": "./src/index.ts",
  "types": "./src/index.ts"
}
```

This means you edit source directly and changes are reflected immediately in the dev server.

---

## Hardening History

| Date | Sweep | Status | Findings |
|------|-------|--------|---------|
| 2025-02-20 | Sweep 1 | CONVERGED | 5 HIGH, 8 MED, 9 LOW → 18 fixed, 4 LOWs deferred |
| 2026-02-28 | Sweep 2 | CONVERGED | 3 MED, 6 LOW → all fixed (7 passes to convergence) |

See `docs/sweep-reports/` for full details.
