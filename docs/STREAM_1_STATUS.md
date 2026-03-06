# STREAM_1_STATUS.md — Foundation & Auth

> Updated by Terminal 1 at the end of each work block.

---

## Current Week: 1

### Completed
- [ ] *(nothing yet — project initialized)*

### Blocked
- Nothing — S1 has no upstream dependencies

### Next
**Day 1-2: Infrastructure (unblocks all streams)**
- [ ] Turborepo scaffold with `apps/web` + `packages/*` (types, validators, config, db, email)
- [ ] Docker Compose: PostgreSQL 16 + Redis 7 + db-test (port 5433) + Typesense
- [ ] Next.js 15 App Router with TypeScript strict mode
- [ ] Tailwind CSS 4 + shadcn/ui installation
- [ ] Run migration `001_initial_schema.sql` — verify all tables, RLS policies, triggers
- [ ] Create `.env.example` with all required/optional variables
- [ ] Database connection via Drizzle ORM + connection pooling setup
- [ ] Export shared types: `EntityContext`, `ApiResponse`, `ServiceResult`, `AppError`
- [ ] Export shared validators: `paginationSchema`, `uuidParamSchema`

**Day 3-4: Auth & Middleware**
- [ ] Clerk integration: sign-in, sign-up, session management
- [ ] Organizations + Users webhook sync from Clerk (Svix signature verification)
- [ ] `withAuth` middleware (Clerk session verification)
- [ ] `withEntityContext` middleware (entity resolution from header/cookie)
- [ ] `withRateLimit` middleware (Redis-based, per-user, per-endpoint)
- [ ] Request ID middleware (`X-Request-ID` generation)
- [ ] Response envelope middleware (standardize `ApiResponse<T>` format)
- [ ] `GET /api/health` endpoint (unauthenticated, checks DB + Redis + Typesense)

**Day 5: Merge & Handoff**
- [ ] Audit service stub: `auditService.log(ctx, payload)` — stores to `audit_log` table
- [ ] Verify all S2-S6 can rebase on main and run `pnpm typecheck` clean
- [ ] Update STREAM_1_STATUS.md

### Providing to Other Streams This Week
- Auth middleware (`withEntityContext`, `withRateLimit`) — S2-S6 need for protected routes
- Database connection + Drizzle client setup — S2-S6 need for service implementations
- Shared types (`EntityContext`, `ApiResponse`, `ServiceResult`) — S2-S6 consume
- Shared validators (`paginationSchema`, `uuidParamSchema`) — S2-S6 extend
- Base project running at `localhost:3000` — S6 needs for dashboard shell
- Audit service — S2-S6 call `auditService.log()` on mutations

### Needs From Other Streams
- Nothing this week

---

## Log

| Date | Summary |
|------|---------|
| *(start)* | Project initialized, CLAUDE.md and coordination files created |
