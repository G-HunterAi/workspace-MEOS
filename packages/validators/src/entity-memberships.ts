import { z } from 'zod';
import { ENTITY_ROLES } from '@meos/types';
import { uuidSchema } from './common';

export const addEntityMemberSchema = z.object({
  userId: uuidSchema,
  role: z.enum(ENTITY_ROLES).default('viewer'),
}).strict();

export type AddEntityMemberInput = z.infer<typeof addEntityMemberSchema>;

export const updateEntityMemberRoleSchema = z.object({
  role: z.enum(ENTITY_ROLES),
}).strict();

export type UpdateEntityMemberRoleInput = z.infer<typeof updateEntityMemberRoleSchema>;
