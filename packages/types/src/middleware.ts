import type { EntityContext, Permission } from './entity-context';

// Next.js types will be available at runtime; keep this decoupled
export interface MiddlewareOptions {
  permissions?: Permission[];
  anyPermission?: Permission[];
  orgLevelOnly?: boolean;
  rateLimit?: {
    maxRequests: number;
    windowSeconds: number;
  };
  idempotency?: {
    required: boolean;
    ttlHours?: number;
  };
}

export type ProtectedRouteContext = {
  params: Promise<Record<string, string>>;
};

// The handler signature for protected routes
export type ProtectedHandler = (
  req: Request,
  ctx: EntityContext,
  routeContext: ProtectedRouteContext,
) => Promise<Response>;
