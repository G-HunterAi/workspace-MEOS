import { NextResponse } from 'next/server';
import { withEntityContext } from '@/lib/middleware';
import { accountingService } from '@/lib/services/accounting.service';
import { trialBalanceParamsSchema } from '@meos/validators';
import { successResponse, errorResponse } from '@meos/types';
import type { EntityContext } from '@meos/types';

export const GET = withEntityContext(
  async (req: Request, ctx: EntityContext) => {
    const url = new URL(req.url);
    const params = Object.fromEntries(url.searchParams);

    const parseResult = trialBalanceParamsSchema.safeParse(params);
    if (!parseResult.success) {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Invalid parameters', 400, parseResult.error.flatten()),
        { status: 400 },
      );
    }

    const result = await accountingService.getTrialBalance(ctx, parseResult.data);
    if (!result.success) {
      return NextResponse.json(
        errorResponse(result.error.code, result.error.message),
        { status: result.error.statusCode },
      );
    }

    return NextResponse.json(successResponse(result.data));
  },
  { permissions: ['reports:read'] },
);
