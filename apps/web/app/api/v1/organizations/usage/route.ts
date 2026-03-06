import { NextResponse } from 'next/server';
import { withOrgContext } from '@/lib/middleware';
import { organizationService } from '@/lib/services/organization.service';
import { successResponse, errorResponse } from '@meos/types';
import type { EntityContext } from '@meos/types';

// GET /api/v1/organizations/usage — Get plan usage stats
export const GET = withOrgContext(
  async (_req: Request, ctx: EntityContext) => {
    const result = await organizationService.getUsageStats(ctx);

    if (!result.success) {
      return NextResponse.json(
        errorResponse(result.error.code, result.error.message),
        { status: result.error.statusCode },
      );
    }

    return NextResponse.json(successResponse(result.data));
  },
  { permissions: ['admin:read'] },
);
