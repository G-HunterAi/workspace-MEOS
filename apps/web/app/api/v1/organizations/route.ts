import { NextResponse } from 'next/server';
import { withOrgContext } from '@/lib/middleware';
import { organizationService } from '@/lib/services/organization.service';
import { updateOrganizationSchema } from '@meos/validators';
import { successResponse, errorResponse } from '@meos/types';
import { RATE_LIMIT_STRICT } from '@meos/config';
import type { EntityContext } from '@meos/types';

// GET /api/v1/organizations — Get current org
export const GET = withOrgContext(
  async (_req: Request, ctx: EntityContext) => {
    const result = await organizationService.getCurrent(ctx);

    if (!result.success) {
      return NextResponse.json(
        errorResponse(result.error.code, result.error.message),
        { status: result.error.statusCode },
      );
    }

    return NextResponse.json(successResponse(result.data));
  },
);

// PATCH /api/v1/organizations — Update current org
export const PATCH = withOrgContext(
  async (req: Request, ctx: EntityContext) => {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        errorResponse('BAD_REQUEST', 'Invalid or malformed JSON body'),
        { status: 400 },
      );
    }

    const parseResult = updateOrganizationSchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Validation failed', 400, parseResult.error.flatten()),
        { status: 400 },
      );
    }

    const result = await organizationService.update(ctx, parseResult.data);

    if (!result.success) {
      return NextResponse.json(
        errorResponse(result.error.code, result.error.message),
        { status: result.error.statusCode },
      );
    }

    return NextResponse.json(successResponse(result.data));
  },
  { permissions: ['admin:write'], rateLimit: RATE_LIMIT_STRICT },
);
