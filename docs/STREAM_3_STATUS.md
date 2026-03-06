# STREAM_3_STATUS.md — Compliance & Documents

> Updated by Terminal 3 at the end of each work block.

---

## Current Week: 1

### Completed
- [ ] *(nothing yet — waiting for S1 auth middleware)*

### Blocked
- S1 must deliver auth middleware and DB connection before protected routes work
- **BUT**: Pre-auth work below can proceed immediately

### Next — Pre-Auth (Days 1-3, no S1 dependency)
- [ ] Define Drizzle schema for `documents`, `document_versions` in `packages/db/src/schema/documents.ts`
- [ ] Define Drizzle schema for `compliance_filings`, `filing_types` in `packages/db/src/schema/compliance.ts`
- [ ] Create Zod validators in `packages/validators/src/documents.ts`:
  - `uploadDocumentSchema`, `updateDocumentSchema`, `documentFilterSchema`
  - File type whitelist, max file size limits
- [ ] Create Zod validators in `packages/validators/src/compliance.ts`:
  - `createFilingSchema`, `updateFilingSchema`, `filingFilterSchema`
- [ ] Write S3/R2 client utility:
  - Presigned upload URL generation
  - Presigned download URL generation
  - File deletion
  - Content-type validation helper
- [ ] Create file type validation + size limit utilities (separate from Zod — binary validation)
- [ ] Write unit tests for all validators and file utilities
- [ ] Create SQL migration `004_compliance_documents.sql`
- [ ] Create service stubs: `document.service.ts`, `compliance.service.ts`

### Next — Post-Auth (Days 3-5, after S1 delivers)
- [ ] Implement document upload API (multipart form handling)
- [ ] Implement document metadata CRUD with entity scoping
- [ ] Implement document download with signed URLs + permission check
- [ ] Wire up audit logging on document/filing mutations

### Providing to Other Streams This Week
- Document upload API — S4 needs this for employee documents later
- Document schema — S2 needs this for attaching docs to journal entries
- Compliance filing schema — S6 needs this for compliance dashboard widgets

### Needs From Other Streams
- S1: Auth middleware, DB connection, EntityContext type, audit service

---

## Log

| Date | Summary |
|------|---------|
| *(start)* | Waiting for S1 Week 1 completion — starting pre-auth work |
