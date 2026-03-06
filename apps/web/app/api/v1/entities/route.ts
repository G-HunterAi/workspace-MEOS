import { NextResponse } from 'next/server';
import { withEntityContext, withOrgContext } from '@/lib/middleware';
import { entityService } from '@/lib/services/entity.service';
import { createEntitySchema, entityFilterSchema, paginationSchema } from '@meos/validators';
import { successResponse, errorResponse, paginatedResponse } from '@meos/types';
import { RATE_LIMIT_STRICT } from '@meos/config';
import type { EntityContext } from '@meos/types';

// GET /api/v1/entities — List entities (org-level, no entity context needed)
export const GET = withOrgContext(
  async (req: Request, ctx: EntityContext) => {
    const url = new URL(req.url);
    const params = Object.fromEntries(url.searchParams);

    // Validate filters
    const filterResult = entityFilterSchema.safeParse(params);
    if (!filterResult.success) {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Invalid filters', 400, filterResult.error.flatten()),
        { status: 400 },
      );
    }

    // Validate pagination
    const paginationResult = paginationSchema.safeParse(params);
    if (!paginationResult.success) {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Invalid pagination', 400, paginationResult.error.flatten()),
        { status: 400 },
      );
    }

    const result = await entityService.list(ctx, filterResult.data, paginationResult.data);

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
  { permissions: ['entities:read'] },
);

// POST /api/v1/entities — Create entity
export const POST = withOrgContext(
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

    const parseResult = createEntitySchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Validation failed', 400, parseResult.error.flatten()),
        { status: 400 },
      );
    }

    const result = await entityService.create(ctx, parseResult.data);

    if (!result.success) {
      return NextResponse.json(
        errorResponse(result.error.code, result.error.message),
        { status: result.error.statusCode },
      );
    }

    return NextResponse.json(successResponse(result.data), { status: 201 });
  },
  { permissions: ['entities:write'], rateLimit: RATE_LIMIT_STRICT },
);
