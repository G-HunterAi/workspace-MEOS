import { NextResponse } from 'next/server';
import { withOrgContext } from '@/lib/middleware';
import { notificationService } from '@/lib/services/notification.service';
import { markNotificationReadSchema } from '@meos/validators';
import { successResponse, errorResponse, paginatedResponse } from '@meos/types';
import type { EntityContext } from '@meos/types';

// GET /api/v1/notifications — List user's notifications
export const GET = withOrgContext(
  async (req: Request, ctx: EntityContext) => {
    const url = new URL(req.url);
    const unreadOnly = url.searchParams.get('unread') === 'true';
    const limit = Math.min(parseInt(url.searchParams.get('pageSize') ?? '25', 10), 100);
    const page = Math.max(parseInt(url.searchParams.get('page') ?? '1', 10), 1);
    const offset = (page - 1) * limit;

    const result = await notificationService.list(ctx, { unreadOnly, limit, offset });

    if (!result.success) {
      return NextResponse.json(
        errorResponse(result.error.code, result.error.message),
        { status: result.error.statusCode },
      );
    }

    return NextResponse.json(
      paginatedResponse(result.data.items, {
        page,
        pageSize: limit,
        total: result.data.total,
      }),
    );
  },
  { permissions: ['notifications:read'] },
);

// PATCH /api/v1/notifications — Mark notifications as read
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

    const parseResult = markNotificationReadSchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Validation failed', 400, parseResult.error.flatten()),
        { status: 400 },
      );
    }

    const result = await notificationService.markRead(ctx, parseResult.data);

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
