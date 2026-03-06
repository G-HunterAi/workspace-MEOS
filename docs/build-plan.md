# 6-Stream Parallel Build Plan — Multi-Entity OS

## Overview

8-week sprint to MVP. 6 parallel development streams, each assigned to a dedicated Claude Code
terminal. Streams have defined dependencies and synchronization points.

---

## Terminal Assignments

| Terminal | Stream | Owner Focus              | Color Code |
|----------|--------|--------------------------|------------|
| T1       | S1     | Foundation & Auth        | 🔵 Blue    |
| T2       | S2     | Accounting Engine        | 🟢 Green   |
| T3       | S3     | Compliance & Documents   | 🟡 Yellow  |
| T4       | S4     | HR & People              | 🟣 Purple  |
| T5       | S5     | Banking & Transactions   | 🟠 Orange  |
| T6       | S6     | Reporting & Dashboard    | 🔴 Red     |

---

## Week 1 — Scaffolding & Core Schemas

### 🔵 T1: Foundation
- [ ] Initialize Turborepo with `apps/web`, `packages/*`
- [ ] Docker Compose: PostgreSQL 16 + Redis 7
- [ ] Next.js 15 setup with App Router, TypeScript strict
- [ ] Tailwind CSS 4 + shadcn/ui installation
- [ ] Clerk integration: sign-in, sign-up, session management
- [ ] Organizations table + Clerk webhook sync
- [ ] Users table + Clerk webhook sync
- [ ] `org_memberships` table + basic middleware
- **Deliverable:** Running app with auth, org created on signup

### 🟢 T2: Accounting
- [ ] **Pre-auth:** Define Drizzle schema for `accounts`, `journal_entries`, `journal_lines`, `fiscal_periods` in `packages/db/src/schema/accounting.ts`
- [ ] **Pre-auth:** Create Zod validators in `packages/validators/src/accounting.ts` — `createAccountSchema`, `updateAccountSchema`, `accountFilterSchema`
- [ ] **Pre-auth:** Design default Chart of Accounts templates as JSON fixtures (LLC, C-Corp, S-Corp, Nonprofit)
- [ ] **Pre-auth:** Write unit tests for validators (no DB needed)
- [ ] **Pre-auth:** Create SQL migration `003_accounting.sql`
- [ ] Chart of Accounts schema + Drizzle model
- [ ] Default CoA templates (LLC, C-Corp, S-Corp, Nonprofit)
- [ ] Account CRUD service layer
- [ ] Account CRUD API routes with validation
- [ ] Hierarchical account tree query
- **Deliverable:** Account management API, tested

### 🟡 T3: Compliance & Docs
- [ ] **Pre-auth:** Define Drizzle schema for `documents`, `document_versions`, `compliance_filings` in `packages/db/src/schema/`
- [ ] **Pre-auth:** Create Zod validators for document upload/metadata/filters
- [ ] **Pre-auth:** Write S3/R2 client utility with presigned URL generation (uses env vars, no auth needed)
- [ ] **Pre-auth:** Create file type validation + size limit utilities
- [ ] **Pre-auth:** Write unit tests for validators and file utilities
- [ ] **Pre-auth:** Create SQL migration `004_compliance_documents.sql`
- [ ] Documents table schema + Drizzle model
- [ ] S3/R2 integration: presigned upload/download
- [ ] Document upload API (multipart)
- [ ] Document metadata CRUD
- [ ] File type validation + virus scan hook placeholder
- **Deliverable:** Document upload/download working end-to-end

### 🟣 T4: HR
- [ ] **Pre-auth:** Define Drizzle schema for `people`, `departments`, `compensation_history` in `packages/db/src/schema/people.ts`
- [ ] **Pre-auth:** Create Zod validators for people CRUD + filters
- [ ] **Pre-auth:** Write unit tests for validators
- [ ] **Pre-auth:** Create SQL migration `005_hr_people.sql`
- [ ] People table schema + Drizzle model
- [ ] People CRUD service layer
- [ ] People CRUD API routes
- [ ] People list with filters (status, department, entity)
- **Deliverable:** People management API, tested

### 🟠 T5: Banking
- [ ] **Pre-auth:** Define Drizzle schema for `bank_accounts`, `bank_transactions`, `reconciliations` in `packages/db/src/schema/banking.ts`
- [ ] **Pre-auth:** Create Zod validators for banking CRUD + transaction filters
- [ ] **Pre-auth:** Write Plaid client utility skeleton (env vars only, no auth dependency)
- [ ] **Pre-auth:** Write unit tests for validators
- [ ] **Pre-auth:** Create SQL migration `006_banking.sql`
- [ ] Bank accounts table schema + Drizzle model
- [ ] Bank transactions table schema
- [ ] Manual transaction entry API
- [ ] Bank account CRUD
- **Deliverable:** Bank account + manual transaction API

### 🔴 T6: Reporting
- [ ] **Pre-auth:** Create `DashboardWidget` base component with loading/error/empty states
- [ ] **Pre-auth:** Build widget framework with TypeScript interfaces for widget props + data contracts
- [ ] **Pre-auth:** Create mock data generators for all widget types (uses `@faker-js/faker`)
- [ ] **Pre-auth:** Write Storybook stories for widget components
- [ ] **Pre-auth:** Design responsive grid layout CSS (no API dependency needed)
- [ ] Dashboard layout component (responsive grid)
- [ ] Widget framework: base `DashboardWidget` component
- [ ] Placeholder widgets: entity count, document count, people count
- [ ] Entity selector component (global context switcher)
- **Deliverable:** Dashboard shell with entity switching

### Sync Point: End of Week 1
- ✅ T1 must deliver auth middleware before T2-T5 can wire up protected routes
- ✅ All streams have their core schemas merged to `main`

---

## Week 2 — Entity System & Module Foundations

### 🔵 T1: Foundation
- [ ] Entities table + CRUD service + API
- [ ] Entity context middleware (`withEntityContext`)
- [ ] Entity switching: cookie + header based
- [ ] Entity membership management
- [ ] Sidebar navigation with entity selector
- [ ] Entity creation wizard (multi-step form)
- **Deliverable:** Full entity CRUD with context switching

### 🟢 T2: Accounting
- [ ] Fiscal periods schema + CRUD
- [ ] Journal entry schema + service
- [ ] Journal lines with double-entry validation
- [ ] Journal entry creation form
- [ ] Draft → Post → Void lifecycle
- **Deliverable:** Working journal entry system

### 🟡 T3: Compliance & Docs
- [ ] Document versioning system
- [ ] Folder/category structure
- [ ] Document list UI with filters
- [ ] Document detail page with preview
- [ ] Bulk upload support
- **Deliverable:** Document management UI complete

### 🟣 T4: HR
- [ ] People detail page
- [ ] People create/edit forms
- [ ] Org chart data model (manager → reports)
- [ ] Basic org chart visualization (tree component)
- **Deliverable:** People management UI with org chart

### 🟠 T5: Banking
- [ ] Plaid integration: Link token + public token exchange
- [ ] Plaid account sync: pull accounts + balances
- [ ] Transaction sync: initial historical pull
- [ ] Bank account connection flow UI
- **Deliverable:** Plaid bank linking working

### 🔴 T6: Reporting
- [ ] Entity-level KPI calculations (SQL aggregates)
- [ ] Revenue/expense widget
- [ ] Cash balance widget
- [ ] Headcount widget
- [ ] Recent activity feed widget
- **Deliverable:** Live dashboard with real entity data

### Sync Point: End of Week 2
- ✅ T1 entity context middleware consumed by all streams
- ✅ T2 CoA available for T5 GL account linking

---

## Week 3 — RBAC, Ledgers & Search

### 🔵 T1: Foundation
- [ ] Full RBAC system: org roles + entity roles
- [ ] Permission middleware with granular checks
- [ ] Role management UI (org-level + entity-level)
- [ ] Permission-gated navigation (hide unauthorized items)
- [ ] Invitation system with role assignment
- **Deliverable:** Complete RBAC with UI

### 🟢 T2: Accounting
- [ ] General ledger view (account activity over time)
- [ ] Trial balance report
- [ ] Period close process
- [ ] Account balance calculations (running balances)
- **Deliverable:** GL and trial balance functional

### 🟡 T3: Compliance & Docs
- [ ] Compliance filings schema + CRUD
- [ ] Filing deadline tracking
- [ ] Compliance calendar UI (month/quarter view)
- [ ] Jurisdiction-specific filing templates
- **Deliverable:** Compliance calendar with deadlines

### 🟣 T4: HR
- [ ] Payroll schema: pay periods, payroll runs, line items
- [ ] Pay period management
- [ ] Payroll run creation + draft workflow
- [ ] Basic payroll calculation framework
- **Deliverable:** Payroll data model + management UI

### 🟠 T5: Banking
- [ ] Transaction categorization engine
- [ ] Category rules (auto-match by description/amount)
- [ ] Transaction list UI with filters
- [ ] Bulk categorization UI
- **Deliverable:** Transaction management with categorization

### 🔴 T6: Reporting
- [ ] Cross-entity comparison views
- [ ] Multi-entity selector for reporting
- [ ] Data aggregation queries across entities
- [ ] Report date range picker
- **Deliverable:** Cross-entity comparison dashboard

### Sync Point: End of Week 3
- ✅ All module schemas finalized — T6 can build comprehensive reports
- ✅ T1 RBAC consumed by all streams for permission gating

### 🧪 Integration Checkpoint: Core Module Verification
- [ ] All 6 streams run `pnpm typecheck` against merged `main` — zero errors
- [ ] API contract tests: each stream validates its API responses against `ApiResponse<T>` envelope
- [ ] Cross-stream data isolation test: create test data in Entity A, verify Entity B sees nothing
- [ ] RBAC integration test: verify permission gating across all protected routes
- [ ] Load baseline: establish performance benchmarks for key queries (< 100ms p95)

---

## Week 4 — Financial Statements, Rules Engine & Workflows

### 🔵 T1: Foundation
- [ ] Audit log system: automatic logging on mutations
- [ ] Audit log viewer UI
- [ ] Session management improvements
- [ ] Rate limiting on all API endpoints
- [ ] Error handling standardization
- **Deliverable:** Audit system + production-grade error handling

### 🟢 T2: Accounting
- [ ] Income statement (P&L) generation
- [ ] Balance sheet generation
- [ ] Cash flow statement generation
- [ ] Financial statement UI with drill-down
- **Deliverable:** Three financial statements

### 🟡 T3: Compliance & Docs
- [ ] Jurisdiction rules engine (filing requirements by entity type + state)
- [ ] Auto-generate filing calendar from entity setup
- [ ] Filing status workflow: upcoming → in_progress → filed
- [ ] Overdue alerts
- **Deliverable:** Automated compliance tracking

### 🟣 T4: HR
- [ ] PTO/leave management schema
- [ ] Leave request + approval workflow
- [ ] Benefits tracking (basic)
- [ ] Department management
- **Deliverable:** Leave management system

### 🟠 T5: Banking
- [ ] Bank reconciliation workflow
- [ ] Reconciliation matching: auto-match transactions to journal entries
- [ ] Reconciliation UI (side-by-side view)
- [ ] Unreconciled items report
- **Deliverable:** Bank reconciliation functional

### 🔴 T6: Reporting
- [ ] Custom report builder (select metrics, filters, grouping)
- [ ] Report save + load
- [ ] Table + chart rendering engine
- [ ] Report sharing (link-based)
- **Deliverable:** Report builder v1

---

## Week 5 — Multi-Currency, E-Sign & Cross-Entity

### 🔵 T1: Foundation
- [ ] Multi-currency support in entity settings
- [ ] Exchange rate table + API integration
- [ ] Notification system: in-app + email
- [ ] Notification preferences per user
- **Deliverable:** Multi-currency + notifications

### 🟢 T2: Accounting
- [ ] Multi-currency journal entries
- [ ] Exchange rate at transaction time
- [ ] Base currency conversion
- [ ] Foreign currency revaluation
- **Deliverable:** Multi-currency accounting

### 🟡 T3: Compliance & Docs
- [ ] E-signature integration (DocuSign or HelloSign)
- [ ] Signature request workflow
- [ ] Signed document archival
- [ ] Document template system (fill-in fields)
- **Deliverable:** E-signature + templates

### 🟣 T4: HR
- [ ] Multi-entity employment (shared employees)
- [ ] Cross-entity transfer workflow
- [ ] Employment history tracking
- [ ] Compensation history
- **Deliverable:** Multi-entity HR

### 🟠 T5: Banking
- [ ] Payment processing via Stripe
- [ ] Payment request generation
- [ ] Outgoing payment workflow
- [ ] Payment → journal entry auto-creation
- **Deliverable:** Payment processing

### 🔴 T6: Reporting
- [ ] Consolidated P&L across entities
- [ ] Consolidated balance sheet
- [ ] Elimination entries in consolidation
- [ ] Consolidation adjustments UI
- **Deliverable:** Consolidated financial reports

### 🧪 Integration Checkpoint: Financial Pipeline
- [ ] End-to-end: Bank transaction → Categorization → Journal entry → GL → Financial statement
- [ ] Multi-currency: Create journal in EUR, verify conversion to base USD on financial reports
- [ ] Cross-entity: Create intercompany transaction between Entity A and Entity B
- [ ] Notification pipeline: Trigger compliance overdue → verify in-app + email notification

---

## Week 6 — Intercompany, Alerts & Export

### 🔵 T1: Foundation
- [ ] Global search: Typesense integration
- [ ] Search indexing pipeline for all modules
- [ ] Search UI: global search bar + results page
- [ ] Keyboard shortcuts system
- **Deliverable:** Global search

### 🟢 T2: Accounting
- [ ] Intercompany transaction engine
- [ ] Automatic elimination entries
- [ ] Intercompany balance tracking
- [ ] Intercompany reconciliation
- **Deliverable:** Intercompany accounting

### 🟡 T3: Compliance & Docs
- [ ] Automated compliance alerts (email + in-app)
- [ ] Compliance dashboard with risk scoring
- [ ] Document expiry alerts
- [ ] Compliance report generator
- **Deliverable:** Proactive compliance system

### 🟣 T4: HR
- [ ] Onboarding workflow builder
- [ ] Offboarding checklist system
- [ ] Task assignment + tracking
- [ ] Welcome email automation
- **Deliverable:** Onboarding/offboarding

### 🟠 T5: Banking
- [ ] Intercompany fund transfer workflow
- [ ] Transfer → dual journal entry creation
- [ ] Cash position dashboard (all entities)
- [ ] Cash flow forecasting (basic)
- **Deliverable:** Intercompany transfers + cash management

### 🔴 T6: Reporting
- [ ] Export engine: PDF via Puppeteer
- [ ] Export engine: Excel via ExcelJS
- [ ] Export engine: CSV
- [ ] Branded report templates
- **Deliverable:** Multi-format export

### Sync Point: End of Week 6
- ✅ T2 + T5 intercompany transactions synchronized
- ✅ All module data flowing to T6 reporting

### 🧪 Integration Checkpoint: Intercompany & Consolidation
- [ ] S2 ↔ S5: Intercompany fund transfer creates matching journal entries in both entities
- [ ] Elimination entries correctly remove intercompany balances from consolidated reports
- [ ] Export pipeline: Generate consolidated P&L as PDF, Excel, CSV — verify all formats
- [ ] Search: Create records across all modules, verify Typesense returns correct results

---

## Week 7 — Polish, Performance & Integration

### 🔵 T1: Foundation
- [ ] Performance optimization: query analysis, N+1 fixes
- [ ] Redis caching layer for hot queries
- [ ] CSP headers, security hardening
- [ ] SSO/SAML foundation (Clerk Enterprise)
- **Deliverable:** Production-grade security + performance

### 🟢 T2: Accounting
- [ ] Reconciliation tools polish
- [ ] Accountant export (QuickBooks/Xero format)
- [ ] Audit trail for all accounting entries
- [ ] Year-end close workflow
- **Deliverable:** Accountant-ready system

### 🟡 T3: Compliance & Docs
- [ ] Document OCR pipeline (Tesseract/cloud)
- [ ] Full-text search across document content
- [ ] Document tagging + AI categorization placeholder
- [ ] Compliance reporting for regulators
- **Deliverable:** Smart document management

### 🟣 T4: HR
- [ ] Tax withholding framework (federal/state)
- [ ] Payroll calculation engine
- [ ] Pay stub generation
- [ ] Compensation analysis reporting
- **Deliverable:** Payroll calculations

### 🟠 T5: Banking
- [ ] Cash flow forecasting (ML-ready)
- [ ] Vendor payment management
- [ ] Banking reports
- [ ] Dashboard widgets for cash position
- **Deliverable:** Banking dashboard

### 🔴 T6: Reporting
- [ ] Scheduled reports (cron-based)
- [ ] Email report delivery
- [ ] Report favorites + recent
- [ ] Report access control (entity-level)
- **Deliverable:** Automated reporting

---

## Week 8 — Integration Testing, E2E & Launch Prep

### ALL STREAMS — Collaborative Sprint

#### Testing (All Terminals)
- [ ] Unit test coverage to 80%+ on services
- [ ] Integration tests for all API routes
- [ ] E2E tests for critical flows (Playwright):
  - Sign up → Create org → Create entity → Switch entity
  - Create account → Journal entry → Post → View on GL
  - Upload document → Attach to filing → Submit filing
  - Add employee → Assign to entity → Create payroll
  - Link bank → Sync transactions → Reconcile → Match to journal
  - Dashboard → Cross-entity report → Export PDF

#### Performance
- [ ] Load testing with k6 (100 concurrent users)
- [ ] Database query optimization (EXPLAIN ANALYZE)
- [ ] Bundle analysis + code splitting
- [ ] Image optimization + lazy loading

#### Documentation
- [ ] API documentation (auto-generated from Zod schemas)
- [ ] User guide (key workflows)
- [ ] Admin setup guide
- [ ] Architecture Decision Records (ADRs)

#### Deployment
- [ ] Vercel production setup
- [ ] Neon production database
- [ ] Redis cloud provisioning
- [ ] S3 production bucket + CDN
- [ ] Environment variable configuration
- [ ] Domain + SSL setup
- [ ] Monitoring: Sentry + Vercel Analytics
- [ ] Database backup schedule

---

## Performance Budgets

Every route and page must meet these targets before Week 8 launch:

### API Response Times (p95)
| Operation | Target | Notes |
|-----------|--------|-------|
| List endpoints (paginated) | < 150ms | With standard filters, 25 items per page |
| Get by ID | < 50ms | Single record with eager-loaded relations |
| Create / Update | < 200ms | Including validation + audit log write |
| Financial reports | < 500ms | Single entity, 1-year range |
| Consolidated reports | < 2000ms | Up to 10 entities |
| Full-text search | < 100ms | Via Typesense, not PostgreSQL |
| Dashboard load | < 300ms | All widgets in parallel |

### Frontend Budgets
| Metric | Target |
|--------|--------|
| First Contentful Paint | < 1.2s |
| Largest Contentful Paint | < 2.5s |
| Total Blocking Time | < 200ms |
| Cumulative Layout Shift | < 0.1 |
| JS Bundle (initial) | < 150KB gzipped |
| JS Bundle (per route) | < 50KB gzipped |

### Database Budgets
| Metric | Target |
|--------|--------|
| Query plan: sequential scans on large tables | Zero (must use indexes) |
| Queries per API request | < 5 average |
| Connection pool utilization | < 80% at 100 concurrent users |
| Migration execution time | < 30s per migration |

---

## Risk Registry

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| R1 | S1 auth middleware delayed beyond Week 1 | All streams blocked for protected routes | Medium | Pre-auth work items ensure 60%+ of Week 1 tasks are unblocked |
| R2 | Plaid API sandbox limitations | Banking features untestable | Low | Mock Plaid responses for testing; real integration in staging |
| R3 | Multi-currency rounding errors | Incorrect financial statements | Medium | Use NUMERIC(19,4), test with known-value fixtures from Day 1 |
| R4 | Intercompany S2↔S5 integration conflicts | Week 6 sync deadline missed | Medium | Define interface contract in Week 3, stub implementations in Week 4 |
| R5 | PostgreSQL RLS performance overhead | Slow queries at scale | Low | Benchmark RLS vs app-level scoping in Week 3; have fallback plan |
| R6 | Clerk webhook delivery failures | User/org data out of sync | Medium | Implement webhook retry queue + manual sync endpoint |
| R7 | Week 8 testing reveals cross-stream bugs | Launch delayed | High | Integration checkpoints at Weeks 3, 5, 6 catch issues early |

---

## Cross-Stream Dependency Graph

```
Week 1:  S1 ─── [auth + DB setup] ────────────────────────────────►
         S2 ─── [pre-auth: schemas, validators, migrations] ──► [wire up auth] ──►
         S3 ─── [pre-auth: schemas, S3 client, validators] ───► [wire up auth] ──►
         S4 ─── [pre-auth: schemas, validators, migrations] ──► [wire up auth] ──►
         S5 ─── [pre-auth: schemas, Plaid skeleton, validators] ► [wire up auth] ──►
         S6 ─── [pre-auth: widget framework, mock data] ──────► [wire up auth] ──►

Week 2:  S1 entity context ──► consumed by S2,S3,S4,S5,S6
         S2 CoA API ──► S5 needs for GL account linking

Week 3:  S1 RBAC ──► consumed by S2,S3,S4,S5,S6
         All schemas finalized ──► S6 builds reports
         🧪 Integration Checkpoint: Core Module Verification

Week 5:  S1 multi-currency ──► S2 multi-currency journals
         S4 multi-entity HR ──► S2 intercompany payroll
         🧪 Integration Checkpoint: Financial Pipeline

Week 6:  S2 intercompany ◄──► S5 fund transfers (bidirectional sync)
         S2,S3,S4,S5 data ──► S6 consolidated reports
         🧪 Integration Checkpoint: Intercompany & Consolidation

Week 8:  All streams ──► Final integration testing + launch
```
