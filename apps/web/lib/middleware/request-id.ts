import { randomUUID } from 'crypto';

const REQUEST_ID_HEADER = 'x-request-id';

/**
 * Get or generate a request ID for tracing.
 * If the incoming request has an X-Request-ID header, use it.
 * Otherwise, generate a new UUID.
 */
export function getRequestId(req: Request): string {
  return req.headers.get(REQUEST_ID_HEADER) ?? randomUUID();
}

/**
 * Add request ID to response headers.
 */
export function withRequestId(headers: Headers, requestId: string): Headers {
  headers.set(REQUEST_ID_HEADER, requestId);
  return headers;
}
