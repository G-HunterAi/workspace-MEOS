import { NextResponse } from 'next/server';
import { withEntityContext } from '@/lib/middleware';
import { accountingService } from '@/lib/services/accounting.service';
import { updateAccountSchema } from '@meos/validators';
import { successResponse, errorResponse } from '@meos/types';
import { RATE_LIMIT_STRICT } from '@meos/config';
import type { EntityContext, ProtectedRouteContext } from '@meos/types';

export const GET = withEntityContext(
  async (req: Request, ctx: EntityContext, routeContext: ProtectedRouteContext) => {
    const params = await routeContext.params;
    const id = params.id!;

    const result = await accountingService.getAccountById(ctx, id);
    if (!result.success) {
      return NextResponse.json(
        errorResponse(result.error.code, result.error.message),
        { status: result.error.statusCode },
      );
    }

    return NextResponse.json(successResponse(result.data));
  },
  { permissions: ['accounts:read'] },
);

export const PATCH = withEntityContext(
  async (req: Request, ctx: EntityContext, routeContext: ProtectedRouteContext) => {
    const params = await routeContext.params;
    const id = params.id!;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Invalid JSON body', 400),
        { status: 400 },
      );
    }

    const parseResult = updateAccountSchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Invalid account data', 400, parseResult.error.flatten()),
        { status: 400 },
      );
    }

    const result = await accountingService.updateAccount(ctx, id, parseResult.data);
    if (!result.success) {
      return NextResponse.json(
        errorResponse(result.error.code, result.error.message),
        { status: result.error.statusCode },
      );
    }

    return NextResponse.json(successResponse(result.data));
  },
  { permissions: ['accounts:write'], rateLimit: RATE_LIMIT_STRICT },
);

export const DELETE = withEntityContext(
  async (req: Request, ctx: EntityContext, routeContext: ProtectedRouteContext) => {
    const params = await routeContext.params;
    const id = params.id!;

    const result = await accountingService.deleteAccount(ctx, id);
    if (!result.success) {
      return NextResponse.json(
        errorResponse(result.error.code, result.error.message),
        { status: result.error.statusCode },
      );
    }

    return NextResponse.json(successResponse(result.data));
  },
  { permissions: ['accounts:write'], rateLimit: RATE_LIMIT_STRICT },
);
