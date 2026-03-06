import { relations, sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  timestamp,
  jsonb,
  integer,
  boolean,
  date,
  uniqueIndex,
  index,
  numeric,
} from 'drizzle-orm/pg-core';
import {
  entityTypeEnum,
  entityStatusEnum,
  orgRoleEnum,
  entityRoleEnum,
  notificationChannelEnum,
} from './enums';

// ── Supported Currencies (reference table) ──

export const supportedCurrencies = pgTable('supported_currencies', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
  symbol: text('symbol').notNull(),
  decimalPlaces: integer('decimal_places').notNull().default(2),
  isActive: boolean('is_active').default(true),
});

// ── Plan Limits ──

export const planLimits = pgTable('plan_limits', {
  plan: text('plan').primaryKey(),
  displayName: text('display_name').notNull(),
  maxEntities: integer('max_entities').notNull().default(3),
  maxUsers: integer('max_users').notNull().default(5),
  maxDocumentsGb: numeric('max_documents_gb', { precision: 10, scale: 2 }).notNull().default('1.00'),
  maxBankAccounts: integer('max_bank_accounts').notNull().default(3),
  features: text('features').array().default([]),
  priceMonthyCents: integer('price_monthly_cents').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
});

// ── Organizations ──

export const organizations = pgTable('organizations', {
  id: uuid('id').primaryKey().defaultRandom(),
  clerkOrgId: text('clerk_org_id').unique().notNull(),
  name: text('name').notNull(),
  slug: text('slug').unique().notNull(), // citext in pg
  plan: text('plan').notNull().default('starter').references(() => planLimits.plan),
  settings: jsonb('settings').default({}),
  defaultCurrency: text('default_currency').notNull().default('USD').references(() => supportedCurrencies.code),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, (table) => [
  index('idx_organizations_clerk').on(table.clerkOrgId),
  index('idx_organizations_slug').on(table.slug),
]);

// ── Users ──

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  clerkUserId: text('clerk_user_id').unique().notNull(),
  email: text('email').notNull(), // citext in pg
  fullName: text('full_name').notNull(),
  avatarUrl: text('avatar_url'),
  timezone: text('timezone').default('America/New_York'),
  locale: text('locale').default('en-US'),
  preferences: jsonb('preferences').default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, (table) => [
  index('idx_users_clerk').on(table.clerkUserId),
  index('idx_users_email').on(table.email),
]);

// ── Org Memberships ──

export const orgMemberships = pgTable('org_memberships', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  role: orgRoleEnum('role').notNull().default('member'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (table) => [
  uniqueIndex('idx_org_members_unique').on(table.organizationId, table.userId),
  index('idx_org_members_org').on(table.organizationId),
  index('idx_org_members_user').on(table.userId),
]);

// ── Entities ──

export const entities = pgTable('entities', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  legalName: text('legal_name').notNull(),
  entityType: entityTypeEnum('entity_type').notNull(),
  status: entityStatusEnum('status').notNull().default('active'),
  jurisdiction: text('jurisdiction').notNull(),
  formationDate: date('formation_date'),
  einEncrypted: text('ein_encrypted'), // bytea in pg, stored as base64 text
  einLast4: text('ein_last4'),
  stateId: text('state_id'),
  registeredAgent: text('registered_agent'),
  principalAddress: jsonb('principal_address'),
  mailingAddress: jsonb('mailing_address'),
  fiscalYearEnd: integer('fiscal_year_end').default(12),
  defaultCurrency: text('default_currency').notNull().default('USD').references(() => supportedCurrencies.code),
  parentEntityId: uuid('parent_entity_id'),
  settings: jsonb('settings').default({}),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
  createdBy: uuid('created_by').references(() => users.id),
  updatedBy: uuid('updated_by').references(() => users.id),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, (table) => [
  uniqueIndex('idx_entities_unique_name')
    .on(table.organizationId, table.name)
    .where(sql`deleted_at IS NULL`),
  index('idx_entities_org').on(table.organizationId),
  index('idx_entities_parent').on(table.parentEntityId),
  index('idx_entities_type').on(table.organizationId, table.entityType),
  index('idx_entities_status').on(table.organizationId, table.status),
]);

// ── Entity Memberships ──

export const entityMemberships = pgTable('entity_memberships', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  entityId: uuid('entity_id').notNull().references(() => entities.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  role: entityRoleEnum('role').notNull().default('viewer'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (table) => [
  uniqueIndex('idx_entity_members_unique').on(table.entityId, table.userId),
  index('idx_entity_members_entity').on(table.entityId),
  index('idx_entity_members_user').on(table.userId),
  index('idx_entity_members_org').on(table.organizationId),
]);

// ── Audit Log (Immutable) ──

export const auditLog = pgTable('audit_log', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id),
  entityId: uuid('entity_id').references(() => entities.id),
  userId: uuid('user_id').references(() => users.id),
  impersonatedBy: uuid('impersonated_by').references(() => users.id),
  action: text('action').notNull(),
  resourceType: text('resource_type').notNull(),
  resourceId: uuid('resource_id'),
  changes: jsonb('changes'),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  requestId: text('request_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (table) => [
  index('idx_audit_org').on(table.organizationId),
  index('idx_audit_entity').on(table.organizationId, table.entityId),
  index('idx_audit_user').on(table.userId),
  index('idx_audit_resource').on(table.resourceType, table.resourceId),
  index('idx_audit_request').on(table.requestId),
]);

// ── Notifications ──

export const notifications = pgTable('notifications', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id),
  userId: uuid('user_id').notNull().references(() => users.id),
  entityId: uuid('entity_id').references(() => entities.id),
  title: text('title').notNull(),
  body: text('body').notNull(),
  type: text('type').notNull(),
  isRead: boolean('is_read').default(false),
  actionUrl: text('action_url'),
  metadata: jsonb('metadata').default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  readAt: timestamp('read_at', { withTimezone: true }),
}, (table) => [
  index('idx_notifications_user').on(table.userId, table.isRead),
  index('idx_notifications_org').on(table.organizationId),
]);

// ── Notification Preferences ──

export const notificationPreferences = pgTable('notification_preferences', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  notificationType: text('notification_type').notNull(),
  channel: notificationChannelEnum('channel').notNull().default('both'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (table) => [
  uniqueIndex('idx_notification_prefs_unique').on(table.userId, table.notificationType),
]);

// ── Idempotency Keys ──

export const idempotencyKeys = pgTable('idempotency_keys', {
  key: text('key').primaryKey(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id),
  userId: uuid('user_id').notNull().references(() => users.id),
  endpoint: text('endpoint').notNull(),
  responseStatus: integer('response_status').notNull(),
  responseBody: jsonb('response_body').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
}, (table) => [
  index('idx_idempotency_expires').on(table.expiresAt),
]);

// ══════════════════════════════════════════════
// RELATIONS
// ══════════════════════════════════════════════

export const organizationsRelations = relations(organizations, ({ many }) => ({
  memberships: many(orgMemberships),
  entities: many(entities),
  auditLogs: many(auditLog),
}));

export const usersRelations = relations(users, ({ many }) => ({
  orgMemberships: many(orgMemberships),
  entityMemberships: many(entityMemberships),
  notifications: many(notifications),
  notificationPreferences: many(notificationPreferences),
}));

export const orgMembershipsRelations = relations(orgMemberships, ({ one }) => ({
  organization: one(organizations, {
    fields: [orgMemberships.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [orgMemberships.userId],
    references: [users.id],
  }),
}));

export const entitiesRelations = relations(entities, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [entities.organizationId],
    references: [organizations.id],
  }),
  parentEntity: one(entities, {
    fields: [entities.parentEntityId],
    references: [entities.id],
    relationName: 'entityHierarchy',
  }),
  childEntities: many(entities, { relationName: 'entityHierarchy' }),
  memberships: many(entityMemberships),
  createdByUser: one(users, {
    fields: [entities.createdBy],
    references: [users.id],
    relationName: 'entityCreator',
  }),
  updatedByUser: one(users, {
    fields: [entities.updatedBy],
    references: [users.id],
    relationName: 'entityUpdater',
  }),
}));

export const entityMembershipsRelations = relations(entityMemberships, ({ one }) => ({
  organization: one(organizations, {
    fields: [entityMemberships.organizationId],
    references: [organizations.id],
  }),
  entity: one(entities, {
    fields: [entityMemberships.entityId],
    references: [entities.id],
  }),
  user: one(users, {
    fields: [entityMemberships.userId],
    references: [users.id],
  }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(users, {
    fields: [notifications.userId],
    references: [users.id],
  }),
  organization: one(organizations, {
    fields: [notifications.organizationId],
    references: [organizations.id],
  }),
}));
