# STREAM_4_STATUS.md — HR & People

> Updated by Terminal 4 at the end of each work block.

---

## Current Week: 1

### Completed
- [ ] *(nothing yet — waiting for S1 auth middleware)*

### Blocked
- S1 must deliver auth middleware and DB connection before protected routes work
- **BUT**: Pre-auth work below can proceed immediately

### Next — Pre-Auth (Days 1-3, no S1 dependency)
- [ ] Define Drizzle schema for `people`, `departments`, `compensation_history` in `packages/db/src/schema/people.ts`
- [ ] Create Zod validators in `packages/validators/src/people.ts`:
  - `createPersonSchema`, `updatePersonSchema`, `personFilterSchema`
  - `createDepartmentSchema`, `updateDepartmentSchema`
  - `compensationChangeSchema`
  - Employment type, status, and pay frequency enums
- [ ] Write unit tests for all validators (pure Zod tests, no DB)
- [ ] Create SQL migration `005_hr_people.sql`
- [ ] Design org chart data model (manager_id → reports relationship, tree traversal)
- [ ] Create service stubs: `people.service.ts`, `payroll.service.ts`

### Next — Post-Auth (Days 3-5, after S1 delivers)
- [ ] Implement People CRUD service layer with entity scoping
- [ ] Implement People CRUD API routes with `withEntityContext` + `withRateLimit`
- [ ] Implement People list with filters (status, department, entity, employment_type)
- [ ] Implement Department CRUD service + API
- [ ] Wire up audit logging on people/department mutations

### Providing to Other Streams This Week
- People schema — S6 needs this for headcount widgets
- People count endpoint — S6 dashboard widget
- Department schema — S6 needs for org reporting

### Needs From Other Streams
- S1: Auth middleware, DB connection, EntityContext type, audit service

---

## Log

| Date | Summary |
|------|---------|
| *(start)* | Waiting for S1 Week 1 completion — starting pre-auth work |
