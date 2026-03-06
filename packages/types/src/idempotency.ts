export interface IdempotencyConfig {
  required: boolean;
  ttlHours: number;
}

export interface IdempotencyRecord {
  key: string;
  organizationId: string;
  userId: string;
  endpoint: string;
  responseStatus: number;
  responseBody: unknown;
  createdAt: Date;
  expiresAt: Date;
}
