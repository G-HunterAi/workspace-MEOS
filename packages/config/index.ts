// ── Application Constants ──

export const APP_NAME = 'Multi-Entity OS';
export const APP_VERSION = '0.1.0';

// ── Pagination Defaults ──

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

// ── Rate Limiting Defaults ──

export const RATE_LIMIT_DEFAULT = {
  maxRequests: 60,
  windowSeconds: 60,
} as const;

export const RATE_LIMIT_STRICT = {
  maxRequests: 10,
  windowSeconds: 60,
} as const;

export const RATE_LIMIT_AUTH = {
  maxRequests: 5,
  windowSeconds: 300,
} as const;

// ── Cache TTLs (seconds) ──

export const CACHE_TTL = {
  entityContext: 5 * 60,       // 5 minutes
  userPermissions: 5 * 60,    // 5 minutes
  dashboard: 5 * 60,          // 5 minutes
  chartOfAccounts: 30 * 60,   // 30 minutes
  planLimits: 60 * 60,        // 1 hour
  exchangeRate: 60 * 60,      // 1 hour
  idempotency: 24 * 60 * 60,  // 24 hours
} as const;

// ── Financial Constants ──

export const MONEY_PRECISION = 19;
export const MONEY_SCALE = 4;
export const MIN_JOURNAL_LINES = 2;

// ── File Upload Limits ──

export const MAX_FILE_SIZE_MB = 50;
export const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;
export const ALLOWED_FILE_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', // .docx
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',       // .xlsx
  'text/csv',
  'text/plain',
] as const;

// ── Plan Feature Flags ──

export const PLAN_FEATURES = {
  starter: ['accounting', 'compliance', 'documents'],
  growth: ['accounting', 'compliance', 'documents', 'hr', 'banking', 'reporting'],
  business: [
    'accounting', 'compliance', 'documents', 'hr', 'banking', 'reporting',
    'intercompany', 'esignature', 'api_access',
  ],
  enterprise: [
    'accounting', 'compliance', 'documents', 'hr', 'banking', 'reporting',
    'intercompany', 'esignature', 'api_access', 'sso', 'audit_export', 'custom_roles',
  ],
} as const;

// ── Application Defaults ──

export const DEFAULT_CURRENCY = 'USD';
export const DEFAULT_TIMEZONE = 'America/New_York';
export const DEFAULT_LOCALE = 'en-US';
export const DEFAULT_EMAIL_FROM = 'Multi-Entity OS <noreply@example.com>';
