# API Route Structure — Multi-Entity OS

## Base URL
```
/api/v1/
```

## Response Envelope
Every endpoint returns:
```typescript
{
  data: T | null,
  error: { code: string, message: string, details?: any } | null,
  meta: { page?: number, pageSize?: number, total?: number, totalPages?: number, cursor?: string } | null
}
```

## Authentication
All routes (except `/api/health` and webhooks) require Clerk session token via `Authorization: Bearer <token>` header.
Entity context resolved from `x-entity-id` header or cookie.

## Idempotency
Financial mutation endpoints support the `Idempotency-Key` header:
```
POST /api/v1/journal-entries
Idempotency-Key: client-generated-uuid
```
- Required on: journal entries, payments, intercompany transactions, bank reconciliation
- Optional on: all other POST/PATCH/DELETE mutations
- Duplicate requests within 24 hours return the cached response (same status + body)

## Rate Limit Headers
Every response includes:
```
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 97
X-RateLimit-Reset: 1708200000
```

## Optimistic Locking
Endpoints that support concurrent editing require `version` in PATCH requests:
```json
PATCH /api/v1/entities/[id]
{ "name": "Updated Name", "version": 3 }
```
Returns `409 Conflict` if version doesn't match (another user modified the record).

---

## Route Map

### System & Health
```
GET    /api/health                              # Health check (unauthenticated)
GET    /api/v1/status                           # Detailed status (authenticated, admin)
```

Health check response:
```json
{
  "status": "ok",
  "timestamp": "2026-02-17T12:00:00Z",
  "services": { "database": "ok", "redis": "ok", "typesense": "ok" },
  "version": "1.0.0"
}
```

### Organizations & Auth
```
POST   /api/v1/auth/webhook                    # Clerk webhook handler (Svix-verified)
GET    /api/v1/organizations/current            # Get current org
PATCH  /api/v1/organizations/current            # Update org settings
GET    /api/v1/organizations/current/members    # List org members
POST   /api/v1/organizations/current/members    # Invite member
PATCH  /api/v1/organizations/current/members/[id]  # Update member role
DELETE /api/v1/organizations/current/members/[id]  # Remove member
GET    /api/v1/organizations/current/usage      # Plan usage vs limits
POST   /api/v1/organizations/export             # Export all org data (GDPR/portability)
```

### Entities
```
GET    /api/v1/entities                         # List entities (org-scoped)
POST   /api/v1/entities                         # Create entity
GET    /api/v1/entities/[id]                     # Get entity detail
PATCH  /api/v1/entities/[id]                     # Update entity (requires version)
DELETE /api/v1/entities/[id]                     # Soft delete entity
GET    /api/v1/entities/[id]/members             # List entity members
POST   /api/v1/entities/[id]/members             # Add entity member
PATCH  /api/v1/entities/[id]/members/[userId]    # Update entity role
DELETE /api/v1/entities/[id]/members/[userId]    # Remove from entity
GET    /api/v1/entities/[id]/hierarchy           # Get entity tree
GET    /api/v1/entities/[id]/activity            # Activity feed for entity
POST   /api/v1/entities/switch                   # Switch active entity (sets cookie)
```

### Accounting — Chart of Accounts
```
GET    /api/v1/accounts                          # List accounts (entity-scoped)
POST   /api/v1/accounts                          # Create account
GET    /api/v1/accounts/[id]                     # Get account detail
PATCH  /api/v1/accounts/[id]                     # Update account (requires version)
DELETE /api/v1/accounts/[id]                     # Soft delete (if no transactions)
GET    /api/v1/accounts/tree                     # Hierarchical account tree
POST   /api/v1/accounts/import                   # Bulk import from CSV/template
GET    /api/v1/accounts/[id]/balance             # Account balance (with date range)
GET    /api/v1/accounts/[id]/ledger              # Account ledger detail
```

### Accounting — Journal Entries
```
GET    /api/v1/journal-entries                   # List entries (with filters)
POST   /api/v1/journal-entries                   # Create entry (draft) ← Idempotency-Key
POST   /api/v1/journal-entries/bulk              # Bulk create entries (CSV import)
GET    /api/v1/journal-entries/[id]              # Get entry with lines
PATCH  /api/v1/journal-entries/[id]              # Update draft entry (requires version)
DELETE /api/v1/journal-entries/[id]              # Delete draft entry
POST   /api/v1/journal-entries/[id]/post         # Post entry (validates balance)
POST   /api/v1/journal-entries/[id]/void         # Void posted entry
POST   /api/v1/journal-entries/[id]/attachments  # Attach document to entry
GET    /api/v1/journal-entries/[id]/attachments  # List attached documents
```

### Accounting — Recurring Journal Templates
```
GET    /api/v1/journal-templates                 # List recurring templates
POST   /api/v1/journal-templates                 # Create template
GET    /api/v1/journal-templates/[id]            # Get template detail
PATCH  /api/v1/journal-templates/[id]            # Update template
DELETE /api/v1/journal-templates/[id]            # Soft delete template
POST   /api/v1/journal-templates/[id]/run        # Manually trigger template
```

### Accounting — Fiscal Periods
```
GET    /api/v1/fiscal-periods                    # List periods
POST   /api/v1/fiscal-periods                    # Create period
PATCH  /api/v1/fiscal-periods/[id]               # Update period
POST   /api/v1/fiscal-periods/[id]/close         # Close period (pessimistic lock)
POST   /api/v1/fiscal-periods/[id]/reopen        # Reopen period (admin only)
```

### Accounting — Financial Reports
```
GET    /api/v1/reports/trial-balance             # Trial balance
GET    /api/v1/reports/income-statement          # P&L
GET    /api/v1/reports/balance-sheet             # Balance sheet
GET    /api/v1/reports/cash-flow                 # Cash flow statement (indirect method)
GET    /api/v1/reports/general-ledger            # GL detail
GET    /api/v1/reports/consolidated              # Cross-entity consolidated
POST   /api/v1/reports/export                    # Export report (PDF/Excel/CSV)
GET    /api/v1/reports/custom/[id]               # Load saved custom report
POST   /api/v1/reports/custom                    # Save custom report definition
```

### Accounting — Consolidation
```
GET    /api/v1/consolidation/mappings            # List account mappings
POST   /api/v1/consolidation/mappings            # Create/update mapping
DELETE /api/v1/consolidation/mappings/[id]       # Remove mapping
POST   /api/v1/consolidation/run                 # Run consolidation process
```

### Intercompany
```
GET    /api/v1/intercompany                      # List intercompany transactions
POST   /api/v1/intercompany                      # Create intercompany txn ← Idempotency-Key
GET    /api/v1/intercompany/[id]                 # Get detail
POST   /api/v1/intercompany/[id]/eliminate       # Mark as eliminated
GET    /api/v1/intercompany/balances             # Intercompany balance summary
POST   /api/v1/intercompany/reconcile            # Run reconciliation
```

### Compliance
```
GET    /api/v1/compliance/filings                # List filings (entity-scoped)
POST   /api/v1/compliance/filings                # Create filing
GET    /api/v1/compliance/filings/[id]           # Get filing detail
PATCH  /api/v1/compliance/filings/[id]           # Update filing
POST   /api/v1/compliance/filings/[id]/submit    # Mark as filed
GET    /api/v1/compliance/calendar               # Calendar view of deadlines
GET    /api/v1/compliance/overdue                 # All overdue filings (org-wide)
GET    /api/v1/compliance/upcoming               # Upcoming filings (next 90 days)
GET    /api/v1/compliance/filing-types           # List available filing types
POST   /api/v1/compliance/auto-generate          # Auto-generate filings for entity
```

### Documents
```
GET    /api/v1/documents                         # List documents (entity-scoped)
POST   /api/v1/documents                         # Upload document
GET    /api/v1/documents/[id]                    # Get document metadata
PATCH  /api/v1/documents/[id]                    # Update metadata
DELETE /api/v1/documents/[id]                    # Soft delete
GET    /api/v1/documents/[id]/download           # Download file (signed URL)
GET    /api/v1/documents/[id]/versions           # List versions
POST   /api/v1/documents/[id]/versions           # Upload new version
GET    /api/v1/documents/search                  # Full-text search (Typesense)
POST   /api/v1/documents/bulk-upload             # Multi-file upload
```

### HR & People
```
GET    /api/v1/people                            # List people (entity-scoped)
POST   /api/v1/people                            # Add person
POST   /api/v1/people/import                     # Bulk import people (CSV)
GET    /api/v1/people/[id]                       # Get person detail
PATCH  /api/v1/people/[id]                       # Update person (requires version)
DELETE /api/v1/people/[id]                       # Soft delete
GET    /api/v1/people/org-chart                  # Org chart data
GET    /api/v1/people/[id]/documents             # Person's documents
GET    /api/v1/people/[id]/compensation-history  # Compensation history
POST   /api/v1/people/[id]/compensation          # Add compensation change
GET    /api/v1/people/headcount                  # Headcount analytics
POST   /api/v1/people/[id]/terminate             # Process termination
POST   /api/v1/people/[id]/transfer              # Transfer between entities
```

### HR — Departments
```
GET    /api/v1/departments                       # List departments (entity-scoped)
POST   /api/v1/departments                       # Create department
GET    /api/v1/departments/[id]                  # Get department detail
PATCH  /api/v1/departments/[id]                  # Update department
DELETE /api/v1/departments/[id]                  # Soft delete department
```

### Banking
```
GET    /api/v1/bank-accounts                     # List bank accounts
POST   /api/v1/bank-accounts                     # Add bank account
GET    /api/v1/bank-accounts/[id]                # Account detail
PATCH  /api/v1/bank-accounts/[id]                # Update account
DELETE /api/v1/bank-accounts/[id]                # Deactivate account
POST   /api/v1/bank-accounts/[id]/sync           # Trigger Plaid sync
GET    /api/v1/bank-accounts/[id]/transactions   # List transactions
POST   /api/v1/bank-accounts/plaid/link-token    # Get Plaid Link token
POST   /api/v1/bank-accounts/plaid/exchange      # Exchange Plaid public token
POST   /api/v1/bank-accounts/plaid/webhook       # Plaid webhook handler (verified)
```

### Bank Transactions
```
GET    /api/v1/transactions                      # List all transactions
POST   /api/v1/transactions                      # Manual transaction entry
GET    /api/v1/transactions/[id]                 # Transaction detail
PATCH  /api/v1/transactions/[id]                 # Update/categorize
POST   /api/v1/transactions/[id]/reconcile       # Reconcile transaction
POST   /api/v1/transactions/bulk-categorize      # Bulk categorization
GET    /api/v1/transactions/rules                # List categorization rules
POST   /api/v1/transactions/rules                # Create rule
GET    /api/v1/transactions/duplicates           # List potential duplicate transactions
```

### Bank Reconciliation
```
GET    /api/v1/reconciliations                   # List reconciliation sessions
POST   /api/v1/reconciliations                   # Start new reconciliation
GET    /api/v1/reconciliations/[id]              # Get reconciliation detail
PATCH  /api/v1/reconciliations/[id]              # Update reconciliation
POST   /api/v1/reconciliations/[id]/complete     # Mark as completed
POST   /api/v1/reconciliations/[id]/void         # Void reconciliation
GET    /api/v1/reconciliations/[id]/unmatched    # List unmatched items
```

### Notifications
```
GET    /api/v1/notifications                     # List notifications
PATCH  /api/v1/notifications/[id]/read           # Mark as read
POST   /api/v1/notifications/mark-all-read       # Mark all as read
GET    /api/v1/notifications/unread-count         # Unread count
DELETE /api/v1/notifications/[id]                # Dismiss notification
GET    /api/v1/notifications/preferences         # Get notification preferences
PATCH  /api/v1/notifications/preferences         # Update notification preferences
```

### Search
```
GET    /api/v1/search                            # Global search across all modules
GET    /api/v1/search/entities                   # Search entities
GET    /api/v1/search/documents                  # Search documents
GET    /api/v1/search/people                     # Search people
GET    /api/v1/search/transactions               # Search transactions
GET    /api/v1/search/accounts                   # Search chart of accounts
```

### Admin
```
GET    /api/v1/admin/stats                       # System-wide statistics
GET    /api/v1/admin/audit-log                   # Audit log viewer (cursor pagination)
GET    /api/v1/admin/audit-log/export            # Export audit log
POST   /api/v1/admin/impersonate/[userId]        # Impersonate user (owner only)
POST   /api/v1/admin/stop-impersonation          # Stop impersonation
GET    /api/v1/admin/usage                       # Plan usage & limits
```

---

## Middleware Stack

Every API request passes through (in order):
1. **Rate Limiter** — Redis-based, per-user, per-endpoint. Returns `X-RateLimit-*` headers.
2. **Request ID** — Generates `X-Request-ID` for correlation across logs and audit entries.
3. **Auth** — Clerk session verification (skipped for `/api/health` and webhook endpoints).
4. **Org Context** — Resolve organization from Clerk session.
5. **Entity Context** — Resolve entity from header/cookie, verify membership.
6. **Permission Check** — Verify user has required permission for this entity.
7. **Request Validation** — Zod schema validation (body, params, query).
8. **Idempotency Check** — For financial endpoints with `Idempotency-Key` header.
9. **Handler** — Business logic.
10. **Response Envelope** — Wrap in standard format with rate limit headers.
11. **Audit Log** — Log mutation operations with request ID, user, impersonation context.

## Query Parameter Conventions
```
?page=1&pageSize=25          # Offset pagination (default, most endpoints)
?cursor=eyJ...&limit=25     # Cursor pagination (audit_log, transactions — high-volume)
?sort=created_at&order=desc  # Sorting
?search=term                 # Text search
?status=active,draft         # Filter (comma-separated)
?from=2024-01-01&to=2024-12-31  # Date range
?include=lines,account       # Eager load relations (whitelisted per endpoint)
?version=3                   # Optimistic locking version for PATCH requests
```

### Include Parameter Whitelist
Each endpoint defines allowed includes. Invalid includes are silently ignored:
```
/journal-entries/[id]?include=lines,attachments     # Allowed: lines, attachments, account
/people/[id]?include=documents,compensation         # Allowed: documents, compensation, department
/accounts/[id]?include=children,balance             # Allowed: children, balance, recentEntries
```

## Error Code Registry
Standard error codes returned in the `error.code` field:
```
VALIDATION_ERROR       400    Request body/params failed Zod validation
UNAUTHORIZED           401    Missing or invalid authentication token
FORBIDDEN              403    Authenticated but insufficient permissions
NOT_FOUND              404    Resource not found (or not accessible)
CONFLICT               409    Duplicate resource or version mismatch
RATE_LIMITED           429    Too many requests
PERIOD_CLOSED          422    Cannot modify entries in a closed fiscal period
JOURNAL_UNBALANCED     422    Journal entry debits != credits
PLAN_LIMIT_EXCEEDED    422    Organization has reached plan limit
PLAID_ERROR            502    Plaid API returned an error
STRIPE_ERROR           502    Stripe API returned an error
INTERNAL_ERROR         500    Unexpected server error
```
