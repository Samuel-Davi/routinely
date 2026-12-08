import { z } from 'zod';
import {
  estimationSourceSchema,
  estimationStatusSchema,
  prioritySchema,
  quadrantSchema,
  taskStatusSchema,
} from '../enums';
import { gridMinutesSchema, idSchema, isoDateTimeSchema } from './common';

export const MAX_ESTIMATED_MINUTES = 40 * 60;

export const complexitySchema = z.number().int().min(1).max(5);
export const estimatedMinutesSchema = gridMinutesSchema(15, MAX_ESTIMATED_MINUTES);
/** Who a delegated task was handed to (free text: a name, a team, a service). */
export const delegatedToSchema = z.string().trim().max(80, 'Máximo de 80 caracteres');

const taskFields = {
  title: z.string().trim().min(1, 'Informe um título').max(120, 'Máximo de 120 caracteres'),
  description: z.string().trim().max(2000, 'Máximo de 2000 caracteres').default(''),
  priority: prioritySchema,
  deadline: isoDateTimeSchema,
  commitmentId: idSchema.nullish(),
  quadrant: quadrantSchema.nullish(),
  delegatedTo: delegatedToSchema.nullish(),
};

export const createTaskSchema = z.object(taskFields);
export type CreateTaskInput = z.infer<typeof createTaskSchema>;

/** Manual override of the AI-generated fields. */
export const taskEstimateOverrideSchema = z.object({
  complexity: complexitySchema,
  estimatedMinutes: estimatedMinutesSchema,
  splittable: z.boolean(),
});
export type TaskEstimateOverride = z.infer<typeof taskEstimateOverrideSchema>;

export const updateTaskSchema = z
  .object({
    title: taskFields.title,
    description: z.string().trim().max(2000, 'Máximo de 2000 caracteres'),
    priority: prioritySchema,
    deadline: isoDateTimeSchema,
    commitmentId: idSchema.nullable(),
    status: taskStatusSchema,
    estimate: taskEstimateOverrideSchema,
    quadrant: quadrantSchema.nullable(),
    delegatedTo: delegatedToSchema.nullable(),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Nada para atualizar');
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;

export const taskSchema = z.object({
  id: idSchema,
  title: z.string(),
  description: z.string(),
  priority: prioritySchema,
  deadline: isoDateTimeSchema,
  commitmentId: idSchema.nullable(),
  status: taskStatusSchema,
  /**
   * `null` until the user (or the triage) places the task in the matrix. Defaults keep a web
   * build working against an API that does not send these fields yet.
   */
  quadrant: quadrantSchema.nullable().default(null),
  delegatedTo: z.string().nullable().default(null),
  complexity: complexitySchema.nullable(),
  estimatedMinutes: z.number().int().nullable(),
  splittable: z.boolean().nullable(),
  aiRationale: z.string().nullable(),
  estimationStatus: estimationStatusSchema,
  estimationSource: estimationSourceSchema.nullable(),
  /** Minutes of this task's blocks in the active routine that were marked as done. */
  completedMinutes: z.number().int().nonnegative(),
  /** Minutes of all this task's blocks in the active routine (done or not). */
  scheduledMinutes: z.number().int().nonnegative(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export type Task = z.infer<typeof taskSchema>;

/**
 * Share of the task already done, from 0 to 1: completed block minutes over the task's
 * total effort (the estimate, or the scheduled time when that is larger). A finished task
 * is always 1. `null` when there is nothing to measure yet (no estimate and no blocks).
 */
export function taskProgress(
  task: Pick<Task, 'status' | 'estimatedMinutes' | 'completedMinutes' | 'scheduledMinutes'>,
): number | null {
  if (task.status === 'DONE') return 1;
  const total = Math.max(task.estimatedMinutes ?? 0, task.scheduledMinutes);
  if (total === 0) return null;
  return Math.min(1, task.completedMinutes / total);
}
