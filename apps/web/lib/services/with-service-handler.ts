import { type ServiceResult, AppError, err } from '@meos/types';

/**
 * Shared error handler for service methods.
 * Wraps a service operation with consistent error logging and fallback.
 */
export async function withServiceHandler<T>(
  serviceName: string,
  method: string,
  handler: () => Promise<ServiceResult<T>>,
): Promise<ServiceResult<T>> {
  try {
    return await handler();
  } catch (error) {
    console.error(`[${serviceName}.${method}] Error:`, error);
    return err(AppError.internal(`Failed to ${method}`));
  }
}
