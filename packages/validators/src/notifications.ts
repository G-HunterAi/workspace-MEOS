import { z } from 'zod';
import { NOTIFICATION_CHANNELS } from '@meos/types';
import { uuidSchema } from './common';

export const createNotificationSchema = z.object({
  userId: uuidSchema,
  entityId: uuidSchema.optional(),
  title: z.string().trim().min(1).max(255),
  body: z.string().trim().min(1).max(2000),
  type: z.string().trim().min(1).max(100),
  actionUrl: z.string().url().optional(),
  metadata: z.record(z.unknown()).optional(),
}).strict();

export type CreateNotificationInput = z.infer<typeof createNotificationSchema>;

export const updateNotificationPreferenceSchema = z.object({
  notificationType: z.string().trim().min(1).max(100),
  channel: z.enum(NOTIFICATION_CHANNELS),
}).strict();

export type UpdateNotificationPreferenceInput = z.infer<typeof updateNotificationPreferenceSchema>;

export const markNotificationReadSchema = z.object({
  ids: z.array(uuidSchema).min(1).max(100),
}).strict();

export type MarkNotificationReadInput = z.infer<typeof markNotificationReadSchema>;
