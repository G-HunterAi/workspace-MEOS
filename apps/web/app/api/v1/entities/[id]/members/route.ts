import { NextResponse } from 'next/server';
import { withEntityContext } from '@/lib/middleware';
import { entityMembershipService } from '@/lib/services/entity-membership.service';
import { addEntityMemberSchema } from '@meos/validators';
import { successResponse, errorResponse } from '@meos/types';
import { RATE_LIMIT_STRICT } from '@meos/config';
import type { EntityContext } from '@meos/types';

// GET /api/v1/entities/:id/members — List entity members
export const GET = withEntityContext(
  async (_req: Request, ctx: EntityContext) => {
    const result = await entityMembershipService.list(ctx);

    if (!result.success) {
      return NextResponse.json(
        errorResponse(result.error.code, result.error.message),
        { status: result.error.statusCode },
      );
    }

    return NextResponse.json(successResponse(result.data));
  },
  { permissions: ['entities:read'] },
);

// POST /api/v1/entities/:id/members — Add member to entity
export const POST = withEntityContext(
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

    const parseResult = addEntityMemberSchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Validation failed', 400, parseResult.error.flatten()),
        { status: 400 },
      );
    }

    const result = await entityMembershipService.add(
      ctx,
      parseResult.data.userId,
      parseResult.data.role,
    );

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
