export interface ApiResponse<T = unknown> {
  data: T | null;
  error: ApiError | null;
  meta: ApiMeta | null;
}

export interface ApiError {
  code: string;
  message: string;
  details?: unknown;
  requestId?: string;
}

export interface ApiMeta {
  page?: number;
  pageSize?: number;
  total?: number;
  totalPages?: number;
  cursor?: string;
  nextCursor?: string;
  [key: string]: unknown;
}

// Helper to create success responses
export function successResponse<T>(data: T, meta?: ApiMeta): ApiResponse<T> {
  return { data, error: null, meta: meta ?? null };
}

// Helper to create error responses
export function errorResponse(
  code: string,
  message: string,
  statusCode?: number,
  details?: unknown,
): ApiResponse<never> {
  return {
    data: null,
    error: { code, message, details },
    meta: null,
  };
}

// Helper to create paginated responses
export function paginatedResponse<T>(
  data: T[],
  meta: { page: number; pageSize: number; total: number },
): ApiResponse<T[]> {
  return {
    data,
    error: null,
    meta: {
      ...meta,
      totalPages: Math.ceil(meta.total / meta.pageSize),
    },
  };
}

// Helper for cursor-based paginated responses
export function cursorResponse<T>(
  data: T[],
  meta: { cursor?: string; nextCursor?: string; pageSize: number },
): ApiResponse<T[]> {
  return {
    data,
    error: null,
    meta,
  };
}
