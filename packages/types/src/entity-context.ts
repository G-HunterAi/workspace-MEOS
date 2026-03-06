// S1 OWNS this. All other streams consume it as read-only.

export type OrgRole = 'owner' | 'admin' | 'member' | 'viewer';

export type EntityRole =
  | 'entity_admin'
  | 'accountant'
  | 'compliance_officer'
  | 'hr_manager'
  | 'viewer';

export type Permission =
  | 'entities:read' | 'entities:write' | 'entities:delete'
  | 'accounts:read' | 'accounts:write'
  | 'journals:read' | 'journals:write' | 'journals:post' | 'journals:void'
  | 'documents:read' | 'documents:write' | 'documents:delete'
  | 'compliance:read' | 'compliance:write' | 'compliance:submit' | 'compliance:auto-generate'
  | 'people:read' | 'people:write' | 'people:delete' | 'people:terminate' | 'people:transfer'
  | 'banking:read' | 'banking:write' | 'banking:reconcile' | 'banking:link' | 'banking:disconnect'
  | 'reports:read' | 'reports:write' | 'reports:export'
  | 'intercompany:read' | 'intercompany:write' | 'intercompany:eliminate'
  | 'admin:read' | 'admin:write' | 'admin:impersonate'
  | 'notifications:read' | 'notifications:write'
  | 'departments:read' | 'departments:write' | 'departments:delete'
  | 'fiscal-periods:read' | 'fiscal-periods:write' | 'fiscal-periods:close' | 'fiscal-periods:reopen';

export interface EntityRecord {
  id: string;
  organizationId: string;
  name: string;
  legalName: string;
  entityType: EntityType;
  status: EntityStatus;
  jurisdiction: string;
  defaultCurrency: string;
  fiscalYearEnd: number;
  settings: Record<string, unknown>;
}

export type EntityType =
  | 'llc' | 'c_corp' | 's_corp' | 'partnership' | 'sole_prop'
  | 'trust' | 'nonprofit' | 'foundation' | 'holding_company' | 'foreign_entity';

export type EntityStatus = 'active' | 'inactive' | 'dissolved' | 'pending_formation';

export interface EntityContext {
  organizationId: string;
  entityId: string;
  userId: string;
  orgRole: OrgRole;
  entityRole: EntityRole;
  permissions: Permission[];
  entity: EntityRecord;
  impersonatedBy?: string;
}
