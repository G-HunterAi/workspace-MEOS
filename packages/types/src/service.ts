export type ServiceResult<T> =
  | { success: true; data: T }
  | { success: false; error: AppError };

export class AppError extends Error {
  constructor(
    public code: string,
    public override message: string,
    public statusCode: number = 500,
    public context?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AppError';
  }

  static notFound(resource: string, id: string): AppError {
    return new AppError('NOT_FOUND', `${resource} ${id} not found`, 404);
  }

  static forbidden(action: string): AppError {
    return new AppError('FORBIDDEN', `Not authorized to ${action}`, 403);
  }

  static validation(details: unknown): AppError {
    return new AppError('VALIDATION_ERROR', 'Validation failed', 400, { details });
  }

  static conflict(message: string): AppError {
    return new AppError('CONFLICT', message, 409);
  }

  static rateLimited(retryAfter?: number): AppError {
    return new AppError('RATE_LIMITED', 'Too many requests', 429, { retryAfter });
  }

  static internal(message: string = 'Internal server error'): AppError {
    return new AppError('INTERNAL_ERROR', message, 500);
  }

  static badRequest(message: string): AppError {
    return new AppError('BAD_REQUEST', message, 400);
  }

  static unauthorized(message: string = 'Authentication required'): AppError {
    return new AppError('UNAUTHORIZED', message, 401);
  }

  static staleVersion(resource: string): AppError {
    return new AppError(
      'STALE_VERSION',
      `${resource} has been modified by another user. Please refresh and try again.`,
      409,
    );
  }

  toJSON(): Record<string, unknown> {
    return {
      code: this.code,
      message: this.message,
      statusCode: this.statusCode,
      ...(this.context && { context: this.context }),
    };
  }
}

// Helper functions for working with ServiceResult
export function ok<T>(data: T): ServiceResult<T> {
  return { success: true, data };
}

export function err<T>(error: AppError): ServiceResult<T> {
  return { success: false, error };
}
