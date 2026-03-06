import { NextResponse } from 'next/server';
import { withOrgContext } from '@/lib/middleware';
import { notificationService } from '@/lib/services/notification.service';
import { updateNotificationPreferenceSchema } from '@meos/validators';
import { successResponse, errorResponse } from '@meos/types';
import type { EntityContext } from '@meos/types';

// GET /api/v1/notifications/preferences — Get user's notification preferences
export const GET = withOrgContext(
  async (_req: Request, ctx: EntityContext) => {
    const result = await notificationService.getPreferences(ctx);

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

// PUT /api/v1/notifications/preferences — Update a notification preference
export const PUT = withOrgContext(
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

    const parseResult = updateNotificationPreferenceSchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Validation failed', 400, parseResult.error.flatten()),
        { status: 400 },
      );
    }

    const result = await notificationService.updatePreference(ctx, parseResult.data);

    if (!result.success) {
      return NextResponse.json(
        errorResponse(result.error.code, result.error.message),
        { status: result.error.statusCode },
      );
    }

    return NextResponse.json(successResponse(result.data));
  },
  { permissions: ['notifications:write'] },
);
