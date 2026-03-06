export type AuditAction =
  | 'create'
  | 'update'
  | 'delete'
  | 'post'
  | 'void'
  | 'reconcile'
  | 'export'
  | 'login'
  | 'logout'
  | 'impersonate'
  | 'stop_impersonate';

export interface AuditPayload {
  action: AuditAction;
  resourceType: string;
  resourceId: string;
  changes?: {
    before: Record<string, unknown>;
    after: Record<string, unknown>;
  };
  metadata?: Record<string, unknown>;
}
