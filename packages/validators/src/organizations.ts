import { z } from 'zod';
import { ORG_ROLES } from '@meos/types';
import { nameSchema, slugSchema, emailSchema } from './common';

export const createOrganizationSchema = z.object({
  name: nameSchema,
  slug: slugSchema,
  defaultCurrency: z.string().length(3).default('USD'),
  settings: z.record(z.unknown()).optional(),
}).strict();

export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;

export const updateOrganizationSchema = createOrganizationSchema.partial().strict();

export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;

export const inviteMemberSchema = z.object({
  email: emailSchema,
  role: z.enum(ORG_ROLES).default('member'),
}).strict();

export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;

export const updateMemberRoleSchema = z.object({
  role: z.enum(ORG_ROLES),
}).strict();

export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleSchema>;
