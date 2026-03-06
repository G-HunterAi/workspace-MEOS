import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { db } from '@meos/db';
import { users, orgMemberships, entityMemberships, entities, organizations } from '@meos/db/src/schema';
import { eq, and, isNull } from 'drizzle-orm';
import type { EntityContext, Permission, MiddlewareOptions, ProtectedHandler, ProtectedRouteContext } from '@meos/types';
import { errorResponse } from '@meos/types';
import { getRequestId, withRequestId } from './request-id';
import { checkRateLimit, rateLimitHeaders } from './rate-limit';
import { resolvePermissions } from '@/lib/auth/permissions';
import { idempotencyService } from '@/lib/services/idempotency.service';

const ENTITY_ID_HEADER = 'x-entity-id';
const ENTITY_ID_COOKIE = 'meos-entity-id';
const IDEMPOTENCY_KEY_HEADER = 'idempotency-key';

/**
 * Main middleware wrapper for protected API routes.
 * Resolves Clerk auth -> org membership -> entity context -> permissions.
 *
 * Usage:
 *   export const GET = withEntityContext(handler, { permissions: ['accounts:read'] });
 */
export function withEntityContext(
  handler: ProtectedHandler,
  options: MiddlewareOptions = {},
) {
  return async (req: Request, routeContext: ProtectedRouteContext): Promise<Response> => {
    const requestId = getRequestId(req);

    try {
      // 1. Authenticate via Clerk
      const { userId: clerkUserId, orgId: clerkOrgId } = await auth();

      if (!clerkUserId) {
        return NextResponse.json(
          errorResponse('UNAUTHORIZED', 'Authentication required'),
          { status: 401, headers: { 'x-request-id': requestId } },
        );
      }

      // 2. Look up internal user
      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.clerkUserId, clerkUserId))
        .limit(1);

      if (!user) {
        return NextResponse.json(
          errorResponse('UNAUTHORIZED', 'User not found. Please complete onboarding.'),
          { status: 401, headers: { 'x-request-id': requestId } },
        );
      }

      // 3. Rate limiting (by user ID)
      if (options.rateLimit) {
        const rateLimitResult = await checkRateLimit(
          `user:${user.id}`,
          options.rateLimit,
        );

        if (!rateLimitResult.allowed) {
          const headers = rateLimitHeaders(rateLimitResult, options.rateLimit);
          return NextResponse.json(
            errorResponse('RATE_LIMITED', 'Too many requests'),
            { status: 429, headers: { ...headers, 'x-request-id': requestId } },
          );
        }
      }

      // 4. Idempotency check (before org resolution — early return if replayed)
      const idempotencyKey = options.idempotency
        ? req.headers.get(IDEMPOTENCY_KEY_HEADER)
        : null;

      if (options.idempotency?.required && !idempotencyKey) {
        return NextResponse.json(
          errorResponse('BAD_REQUEST', `Missing required ${IDEMPOTENCY_KEY_HEADER} header`),
          { status: 400, headers: { 'x-request-id': requestId } },
        );
      }

      // 5. Resolve organization
      if (!clerkOrgId) {
        return NextResponse.json(
          errorResponse('BAD_REQUEST', 'No organization selected. Set an active organization.'),
          { status: 400, headers: { 'x-request-id': requestId } },
        );
      }

      const [org] = await db
        .select()
        .from(organizations)
        .where(and(eq(organizations.clerkOrgId, clerkOrgId), isNull(organizations.deletedAt)))
        .limit(1);

      if (!org) {
        return NextResponse.json(
          errorResponse('NOT_FOUND', 'Organization not found'),
          { status: 404, headers: { 'x-request-id': requestId } },
        );
      }

      // 6. Resolve org membership + role
      const [orgMembership] = await db
        .select()
        .from(orgMemberships)
        .where(and(
          eq(orgMemberships.organizationId, org.id),
          eq(orgMemberships.userId, user.id),
        ))
        .limit(1);

      if (!orgMembership) {
        return NextResponse.json(
          errorResponse('FORBIDDEN', 'You are not a member of this organization'),
          { status: 403, headers: { 'x-request-id': requestId } },
        );
      }

      // 7. Idempotency replay — return cached response if key was already used
      if (idempotencyKey) {
        const url = new URL(req.url);
        const cached = await idempotencyService.check(
          idempotencyKey,
          org.id,
          user.id,
          `${req.method} ${url.pathname}`,
        );
        if (cached) {
          return NextResponse.json(cached.responseBody, {
            status: cached.responseStatus,
            headers: {
              'x-request-id': requestId,
              'x-idempotency-replay': 'true',
            },
          });
        }
      }

      // 8. For org-level-only endpoints, skip entity resolution
      if (options.orgLevelOnly) {
        const ctx: EntityContext = {
          organizationId: org.id,
          entityId: '',
          userId: user.id,
          orgRole: orgMembership.role,
          entityRole: 'viewer',
          permissions: resolvePermissions(orgMembership.role, 'viewer'),
          entity: {
            id: '',
            organizationId: org.id,
            name: org.name,
            legalName: org.name,
            entityType: 'llc',
            status: 'active',
            jurisdiction: '',
            defaultCurrency: org.defaultCurrency,
            fiscalYearEnd: 12,
            settings: {},
          },
        };

        return handler(req, ctx, routeContext);
      }

      // 9. Resolve entity from header or cookie
      const entityId =
        req.headers.get(ENTITY_ID_HEADER) ??
        parseCookie(req.headers.get('cookie'), ENTITY_ID_COOKIE);

      if (!entityId) {
        return NextResponse.json(
          errorResponse('BAD_REQUEST', 'No entity selected. Set X-Entity-Id header or meos-entity-id cookie.'),
          { status: 400, headers: { 'x-request-id': requestId } },
        );
      }

      // 10. Look up entity (must belong to same org)
      const [entity] = await db
        .select()
        .from(entities)
        .where(and(
          eq(entities.id, entityId),
          eq(entities.organizationId, org.id),
          isNull(entities.deletedAt),
        ))
        .limit(1);

      if (!entity) {
        return NextResponse.json(
          errorResponse('NOT_FOUND', 'Entity not found or does not belong to this organization'),
          { status: 404, headers: { 'x-request-id': requestId } },
        );
      }

      // 11. Resolve entity membership + role
      const [entityMembership] = await db
        .select()
        .from(entityMemberships)
        .where(and(
          eq(entityMemberships.entityId, entity.id),
          eq(entityMemberships.userId, user.id),
        ))
        .limit(1);

      // Org admins/owners can access all entities even without explicit membership
      const entityRole = entityMembership?.role ?? (
        ['owner', 'admin'].includes(orgMembership.role) ? 'entity_admin' : null
      );

      if (!entityRole) {
        return NextResponse.json(
          errorResponse('FORBIDDEN', 'You do not have access to this entity'),
          { status: 403, headers: { 'x-request-id': requestId } },
        );
      }

      // 12. Resolve permissions
      const permissions = resolvePermissions(orgMembership.role, entityRole);

      // 13. Check required permissions
      if (options.permissions?.length) {
        const hasAll = options.permissions.every((p) => permissions.includes(p));
        if (!hasAll) {
          return NextResponse.json(
            errorResponse('FORBIDDEN', 'Insufficient permissions'),
            { status: 403, headers: { 'x-request-id': requestId } },
          );
        }
      }

      if (options.anyPermission?.length) {
        const hasAny = options.anyPermission.some((p) => permissions.includes(p));
        if (!hasAny) {
          return NextResponse.json(
            errorResponse('FORBIDDEN', 'Insufficient permissions'),
            { status: 403, headers: { 'x-request-id': requestId } },
          );
        }
      }

      // 14. Build EntityContext
      const ctx: EntityContext = {
        organizationId: org.id,
        entityId: entity.id,
        userId: user.id,
        orgRole: orgMembership.role,
        entityRole,
        permissions,
        entity: {
          id: entity.id,
          organizationId: entity.organizationId,
          name: entity.name,
          legalName: entity.legalName,
          entityType: entity.entityType,
          status: entity.status,
          jurisdiction: entity.jurisdiction,
          defaultCurrency: entity.defaultCurrency,
          fiscalYearEnd: entity.fiscalYearEnd ?? 12,
          settings: (entity.settings as Record<string, unknown>) ?? {},
        },
      };

      // 15. Call the handler
      const response = await handler(req, ctx, routeContext);

      // 16. Store idempotency result (fire-and-forget, non-blocking)
      if (idempotencyKey && response.status < 500) {
        const url = new URL(req.url);
        const clonedResponse = response.clone();
        clonedResponse.json().then((body) => {
          idempotencyService.store(
            idempotencyKey,
            org.id,
            user.id,
            `${req.method} ${url.pathname}`,
            response.status,
            body,
            options.idempotency?.ttlHours,
          ).catch(() => {});
        }).catch(() => {});
      }

      // 17. Add request ID to response
      const newHeaders = new Headers(response.headers);
      withRequestId(newHeaders, requestId);

      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: newHeaders,
      });
    } catch (error) {
      console.error('[withEntityContext] Unhandled error:', error);
      return NextResponse.json(
        errorResponse('INTERNAL_ERROR', 'An unexpected error occurred'),
        { status: 500, headers: { 'x-request-id': requestId } },
      );
    }
  };
}

/**
 * Lightweight wrapper for org-level endpoints that don't need entity context.
 */
export function withOrgContext(
  handler: ProtectedHandler,
  options: Omit<MiddlewareOptions, 'orgLevelOnly'> = {},
) {
  return withEntityContext(handler, { ...options, orgLevelOnly: true });
}

// -- Helpers --

function parseCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  return match?.[1] ?? null;
}
