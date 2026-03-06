import { NextResponse } from 'next/server';
import { withEntityContext } from '@/lib/middleware';
import { entityMembershipService } from '@/lib/services/entity-membership.service';
import { updateEntityMemberRoleSchema, uuidSchema } from '@meos/validators';
import { successResponse, errorResponse } from '@meos/types';
import { RATE_LIMIT_STRICT } from '@meos/config';
import type { EntityContext, ProtectedRouteContext } from '@meos/types';

// PATCH /api/v1/entities/:id/members/:memberId — Update member role
export const PATCH = withEntityContext(
  async (req: Request, ctx: EntityContext, routeCtx: ProtectedRouteContext) => {
    const params = await routeCtx.params;
    const memberIdResult = uuidSchema.safeParse(params.memberId);
    if (!memberIdResult.success) {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Invalid member ID'),
        { status: 400 },
      );
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        errorResponse('BAD_REQUEST', 'Invalid or malformed JSON body'),
        { status: 400 },
      );
    }

    const parseResult = updateEntityMemberRoleSchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Validation failed', 400, parseResult.error.flatten()),
        { status: 400 },
      );
    }

    const result = await entityMembershipService.updateRole(
      ctx,
      memberIdResult.data,
      parseResult.data.role,
    );

    if (!result.success) {
      return NextResponse.json(
        errorResponse(result.error.code, result.error.message),
        { status: result.error.statusCode },
      );
    }

    return NextResponse.json(successResponse(result.data));
  },
  { permissions: ['entities:write'], rateLimit: RATE_LIMIT_STRICT },
);

// DELETE /api/v1/entities/:id/members/:memberId — Remove member
export const DELETE = withEntityContext(
  async (_req: Request, ctx: EntityContext, routeCtx: ProtectedRouteContext) => {
    const params = await routeCtx.params;
    const memberIdResult = uuidSchema.safeParse(params.memberId);
    if (!memberIdResult.success) {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Invalid member ID'),
        { status: 400 },
      );
    }

    const result = await entityMembershipService.remove(ctx, memberIdResult.data);

    if (!result.success) {
      return NextResponse.json(
        errorResponse(result.error.code, result.error.message),
        { status: result.error.statusCode },
      );
    }

    return NextResponse.json(successResponse(result.data));
  },
  { permissions: ['entities:delete'], rateLimit: RATE_LIMIT_STRICT },
);
