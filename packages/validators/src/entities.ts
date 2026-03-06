import { z } from 'zod';
import {
  ENTITY_TYPES,
  ENTITY_STATUSES,
} from '@meos/types';
import { uuidSchema, nameSchema, addressSchema, versionSchema } from './common';

export const createEntitySchema = z.object({
  name: nameSchema,
  legalName: nameSchema,
  entityType: z.enum(ENTITY_TYPES),
  jurisdiction: z.string().trim().min(1).max(100),
  formationDate: z.coerce.date().optional(),
  einLast4: z.string().max(4).optional(),
  stateId: z.string().max(50).optional(),
  registeredAgent: z.string().max(255).optional(),
  principalAddress: addressSchema.optional(),
  mailingAddress: addressSchema.optional(),
  fiscalYearEnd: z.number().int().min(1).max(12).default(12),
  defaultCurrency: z.string().length(3).default('USD'),
  parentEntityId: uuidSchema.optional(),
  settings: z.record(z.unknown()).optional(),
}).strict();

export type CreateEntityInput = z.infer<typeof createEntitySchema>;

export const updateEntitySchema = createEntitySchema
  .partial()
  .merge(versionSchema)
  .strict();

export type UpdateEntityInput = z.infer<typeof updateEntitySchema>;

export const entityFilterSchema = z.object({
  status: z.enum(ENTITY_STATUSES).optional(),
  entityType: z.enum(ENTITY_TYPES).optional(),
  parentEntityId: uuidSchema.optional(),
  search: z.string().max(255).optional(),
});

export type EntityFilterInput = z.infer<typeof entityFilterSchema>;
