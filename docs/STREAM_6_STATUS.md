# STREAM_6_STATUS.md — Reporting & Dashboard

> Updated by Terminal 6 at the end of each work block.

---

## Current Week: 1

### Completed
- [ ] *(nothing yet — waiting for S1 auth middleware)*

### Blocked
- S1 must deliver auth middleware and base layout
- Real data from S2-S5 not available until their schemas are merged (Week 1-2)
- **BUT**: Pre-auth work below can proceed immediately

### Next — Pre-Auth (Days 1-3, no S1 dependency)
- [ ] Create `DashboardWidget` base component with loading/error/empty states
- [ ] Build widget framework with TypeScript interfaces:
  - `WidgetProps<T>` — generic data contract for all widgets
  - `WidgetConfig` — layout position, size, refresh interval
  - `WidgetState` — loading, error, data, lastUpdated
- [ ] Create mock data generators using `@faker-js/faker`:
  - Entity count mock data
  - Revenue/expense mock data
  - Cash balance mock data
  - Headcount mock data
  - Recent activity mock data
- [ ] Write Storybook stories for all widget components (loading, error, data, empty states)
- [ ] Design responsive CSS grid layout for dashboard (no API dependency)
- [ ] Create entity selector component (header dropdown, reads from context)
- [ ] Create service stubs: `dashboard.service.ts`, `report.service.ts`

### Next — Post-Auth (Days 3-5, after S1 delivers)
- [ ] Wire entity selector to real entity list API
- [ ] Placeholder widgets with real entity count from `/api/v1/entities`
- [ ] Wire up to real data as S2-S5 APIs become available
- [ ] Dashboard layout integrated into S1's `(dashboard)/layout.tsx`

### Providing to Other Streams This Week
- Entity selector component — S1 will integrate into dashboard layout
- Widget framework — establishes pattern for all dashboard widgets
- `DashboardWidget` component — reusable across all modules

### Needs From Other Streams
- S1: Auth middleware, dashboard layout shell, EntityContext type
- S2-S5: Data schemas (can use placeholder/mock data until available)

---

## Log

| Date | Summary |
|------|---------|
| *(start)* | Waiting for S1 Week 1 completion — starting pre-auth work |
