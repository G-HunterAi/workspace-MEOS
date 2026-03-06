import { NextResponse } from 'next/server';
import { withOrgContext } from '@/lib/middleware';
import { notificationService } from '@/lib/services/notification.service';
import { successResponse, errorResponse } from '@meos/types';
import type { EntityContext } from '@meos/types';

// POST /api/v1/notifications/read-all — Mark all as read
export const POST = withOrgContext(
  async (_req: Request, ctx: EntityContext) => {
    const result = await notificationService.markAllRead(ctx);

    if (!result.success) {
      return NextResponse.json(
        errorResponse(result.error.code, result.error.message),
        { status: result.error.statusCode },
      );
    }

    return NextResponse.json(successResponse(result.data));
  },
  { permissions: ['notifications:read'] },
);
