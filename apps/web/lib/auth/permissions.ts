import type { OrgRole, EntityRole, Permission } from '@meos/types';

/**
 * Role-to-permission mapping.
 * Permissions are additive: org role provides base, entity role adds module-specific.
 */

const ORG_ROLE_PERMISSIONS: Record<OrgRole, Permission[]> = {
  owner: [
    'entities:read', 'entities:write', 'entities:delete',
    'admin:read', 'admin:write', 'admin:impersonate',
    'notifications:read', 'notifications:write',
  ],
  admin: [
    'entities:read', 'entities:write', 'entities:delete',
    'admin:read',
    'notifications:read', 'notifications:write',
  ],
  member: [
    'entities:read',
    'notifications:read',
    'notifications:write',
  ],
  viewer: [
    'entities:read',
    'notifications:read',
    'notifications:write',
  ],
};

const ENTITY_ROLE_PERMISSIONS: Record<EntityRole, Permission[]> = {
  entity_admin: [
    'accounts:read', 'accounts:write',
    'journals:read', 'journals:write', 'journals:post', 'journals:void',
    'documents:read', 'documents:write', 'documents:delete',
    'compliance:read', 'compliance:write', 'compliance:submit', 'compliance:auto-generate',
    'people:read', 'people:write', 'people:delete', 'people:terminate', 'people:transfer',
    'banking:read', 'banking:write', 'banking:reconcile', 'banking:link', 'banking:disconnect',
    'reports:read', 'reports:write', 'reports:export',
    'intercompany:read', 'intercompany:write', 'intercompany:eliminate',
    'departments:read', 'departments:write', 'departments:delete',
    'fiscal-periods:read', 'fiscal-periods:write', 'fiscal-periods:close', 'fiscal-periods:reopen',
  ],
  accountant: [
    'accounts:read', 'accounts:write',
    'journals:read', 'journals:write', 'journals:post',
    'banking:read', 'banking:reconcile',
    'reports:read', 'reports:export',
    'intercompany:read',
    'fiscal-periods:read', 'fiscal-periods:write', 'fiscal-periods:close', 'fiscal-periods:reopen',
  ],
  compliance_officer: [
    'documents:read', 'documents:write',
    'compliance:read', 'compliance:write', 'compliance:submit', 'compliance:auto-generate',
    'reports:read',
  ],
  hr_manager: [
    'people:read', 'people:write', 'people:terminate', 'people:transfer',
    'departments:read', 'departments:write',
    'reports:read',
  ],
  viewer: [
    'accounts:read',
    'journals:read',
    'documents:read',
    'compliance:read',
    'people:read',
    'banking:read',
    'reports:read',
    'intercompany:read',
    'departments:read',
    'fiscal-periods:read',
  ],
};

/**
 * Resolve the full permission set for a user based on their org + entity roles.
 * Permissions are additive (union of both sets).
 */
export function resolvePermissions(orgRole: OrgRole, entityRole: EntityRole): Permission[] {
  const orgPerms = ORG_ROLE_PERMISSIONS[orgRole] ?? [];
  const entityPerms = ENTITY_ROLE_PERMISSIONS[entityRole] ?? [];

  // Deduplicate
  return [...new Set([...orgPerms, ...entityPerms])];
}

/**
 * Check if a permission set includes a specific permission.
 */
export function hasPermission(permissions: Permission[], required: Permission): boolean {
  return permissions.includes(required);
}

/**
 * Check if a permission set includes ALL of the required permissions.
 */
export function hasAllPermissions(permissions: Permission[], required: Permission[]): boolean {
  return required.every((p) => permissions.includes(p));
}

/**
 * Check if a permission set includes ANY of the required permissions.
 */
export function hasAnyPermission(permissions: Permission[], required: Permission[]): boolean {
  return required.some((p) => permissions.includes(p));
}
