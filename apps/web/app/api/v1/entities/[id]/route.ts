import { NextResponse } from 'next/server';
import { withOrgContext } from '@/lib/middleware';
import { entityService } from '@/lib/services/entity.service';
import { updateEntitySchema, uuidParamSchema } from '@meos/validators';
import { successResponse, errorResponse } from '@meos/types';
import { RATE_LIMIT_STRICT } from '@meos/config';
import type { EntityContext, ProtectedRouteContext } from '@meos/types';

// GET /api/v1/entities/:id
export const GET = withOrgContext(
  async (req: Request, ctx: EntityContext, routeCtx: ProtectedRouteContext) => {
    const params = await routeCtx.params;
    const paramResult = uuidParamSchema.safeParse(params);
    if (!paramResult.success) {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Invalid entity ID'),
        { status: 400 },
      );
    }

    const result = await entityService.getById(ctx, paramResult.data.id);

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

// PATCH /api/v1/entities/:id
export const PATCH = withOrgContext(
  async (req: Request, ctx: EntityContext, routeCtx: ProtectedRouteContext) => {
    const params = await routeCtx.params;
    const paramResult = uuidParamSchema.safeParse(params);
    if (!paramResult.success) {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Invalid entity ID'),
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

    const parseResult = updateEntitySchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Validation failed', 400, parseResult.error.flatten()),
        { status: 400 },
      );
    }

    const result = await entityService.update(ctx, paramResult.data.id, parseResult.data);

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

// DELETE /api/v1/entities/:id
export const DELETE = withOrgContext(
  async (req: Request, ctx: EntityContext, routeCtx: ProtectedRouteContext) => {
    const params = await routeCtx.params;
    const paramResult = uuidParamSchema.safeParse(params);
    if (!paramResult.success) {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Invalid entity ID'),
        { status: 400 },
      );
    }

    const result = await entityService.delete(ctx, paramResult.data.id);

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
