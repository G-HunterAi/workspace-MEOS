import { NextResponse } from 'next/server';
import { withEntityContext } from '@/lib/middleware';
import { accountingService } from '@/lib/services/accounting.service';
import { createJournalEntrySchema, journalEntryFilterSchema, paginationSchema } from '@meos/validators';
import { successResponse, errorResponse, paginatedResponse } from '@meos/types';
import { RATE_LIMIT_STRICT } from '@meos/config';
import type { EntityContext } from '@meos/types';

export const GET = withEntityContext(
  async (req: Request, ctx: EntityContext) => {
    const url = new URL(req.url);
    const params = Object.fromEntries(url.searchParams);

    const filterResult = journalEntryFilterSchema.safeParse(params);
    if (!filterResult.success) {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Invalid filters', 400, filterResult.error.flatten()),
        { status: 400 },
      );
    }

    const paginationResult = paginationSchema.safeParse(params);
    if (!paginationResult.success) {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Invalid pagination', 400, paginationResult.error.flatten()),
        { status: 400 },
      );
    }

    const result = await accountingService.listJournalEntries(ctx, filterResult.data, paginationResult.data);
    if (!result.success) {
      return NextResponse.json(
        errorResponse(result.error.code, result.error.message),
        { status: result.error.statusCode },
      );
    }

    return NextResponse.json(
      paginatedResponse(result.data.items, {
        page: paginationResult.data.page,
        pageSize: paginationResult.data.pageSize,
        total: result.data.total,
      }),
    );
  },
  { permissions: ['journals:read'] },
);

export const POST = withEntityContext(
  async (req: Request, ctx: EntityContext) => {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Invalid JSON body', 400),
        { status: 400 },
      );
    }

    const parseResult = createJournalEntrySchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Invalid journal entry data', 400, parseResult.error.flatten()),
        { status: 400 },
      );
    }

    const result = await accountingService.createJournalEntry(ctx, parseResult.data);
    if (!result.success) {
      return NextResponse.json(
        errorResponse(result.error.code, result.error.message),
        { status: result.error.statusCode },
      );
    }

    return NextResponse.json(successResponse(result.data), { status: 201 });
  },
  { permissions: ['journals:write'], rateLimit: RATE_LIMIT_STRICT, idempotency: { required: true } },
);
