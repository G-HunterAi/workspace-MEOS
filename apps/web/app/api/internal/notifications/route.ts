import { NextResponse } from 'next/server';
import { withEntityContext } from '@/lib/middleware';
import { notificationService } from '@/lib/services/notification.service';
import { createNotificationSchema } from '@meos/validators';
import { successResponse, errorResponse } from '@meos/types';
import type { EntityContext } from '@meos/types';

// POST /api/internal/notifications — Create notification (internal use by other streams)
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

    const parseResult = createNotificationSchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json(
        errorResponse('VALIDATION_ERROR', 'Validation failed', 400, parseResult.error.flatten()),
        { status: 400 },
      );
    }

    const result = await notificationService.create(ctx, parseResult.data);

    if (!result.success) {
      return NextResponse.json(
        errorResponse(result.error.code, result.error.message),
        { status: result.error.statusCode },
      );
    }

    return NextResponse.json(successResponse(result.data), { status: 201 });
  },
);
