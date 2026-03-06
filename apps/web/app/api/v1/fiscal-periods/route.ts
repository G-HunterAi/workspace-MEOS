import { NextResponse } from 'next/server';
import { withEntityContext } from '@/lib/middleware';
import { accountingService } from '@/lib/services/accounting.service';
import { createFiscalPeriodSchema, fiscalPeriodFilterSchema } from '@meos/validators';
import { successResponse, errorResponse } from '@meos/types';
import { RATE_LIMIT_STRICT } from '@meos/config';
import type { EntityContext } from '@meos/types';

export const GET = withEntityContext(
  async (req: Request, ctx: EntityContext) => {
    const url = new URL(req.url);
    const params = Object.fromEntries(url.searchParams);

    const filterResult = fiscalPeriodFilterSchema.safeParse(params);
    if (!filterResult.success) {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Invalid filters', 400, filterResult.error.flatten()),
        { status: 400 },
      );
    }

    const result = await accountingService.listFiscalPeriods(ctx, filterResult.data);
    if (!result.success) {
      return NextResponse.json(
        errorResponse(result.error.code, result.error.message),
        { status: result.error.statusCode },
      );
    }

    return NextResponse.json(successResponse(result.data));
  },
  { permissions: ['fiscal-periods:read'] },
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

    const parseResult = createFiscalPeriodSchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Invalid fiscal period data', 400, parseResult.error.flatten()),
        { status: 400 },
      );
    }

    const result = await accountingService.createFiscalPeriod(ctx, parseResult.data);
    if (!result.success) {
      return NextResponse.json(
        errorResponse(result.error.code, result.error.message),
        { status: result.error.statusCode },
      );
    }

    return NextResponse.json(successResponse(result.data), { status: 201 });
  },
  { permissions: ['fiscal-periods:write'], rateLimit: RATE_LIMIT_STRICT },
);
