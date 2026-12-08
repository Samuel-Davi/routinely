import { z } from 'zod';
import {
  PRIORITY_WEIGHT,
  prioritySchema,
  quadrantSchema,
  type Priority,
  type Quadrant,
} from '../enums';
import { dateStringSchema, isoDateTimeSchema } from './common';
import { createTaskSchema, delegatedToSchema } from './task';

/** Deadline closer than this counts as urgent in the heuristic. */
export const URGENT_WITHIN_MS = 2 * 24 * 60 * 60_000;
/** Most tasks one triage (or one bulk create) may hold. */
export const MAX_TRIAGE_TASKS = 30;
export const MAX_TRIAGE_TEXT = 4000;

/** Quadrants whose tasks stay out of the routine (someone else does them, or nobody does). */
export const UNPLANNED_QUADRANTS: readonly Quadrant[] = ['DELEGATE', 'ELIMINATE'];

/**
 * Deterministic quadrant: urgent when the deadline is near or the priority is `URGENT`;
 * important when the priority is `HIGH` or `URGENT`. Used as the AI fallback and as the
 * suggestion for tasks not yet placed in the matrix.
 */
export function suggestQuadrant(
  task: { priority: Priority; deadline: string | number | Date },
  now: number,
): Quadrant {
  const deadline = new Date(task.deadline).getTime();
  const urgent = task.priority === 'URGENT' || deadline - now <= URGENT_WITHIN_MS;
  const important = PRIORITY_WEIGHT[task.priority] >= PRIORITY_WEIGHT.HIGH;
  if (urgent && important) return 'DO';
  if (important) return 'SCHEDULE';
  return urgent ? 'DELEGATE' : 'ELIMINATE';
}

/** Whether a task enters routine planning: open and not delegated or eliminated. */
export function isPlannable(task: { status: string; quadrant: Quadrant | null }): boolean {
  if (task.status === 'DONE') return false;
  return task.quadrant === null || !UNPLANNED_QUADRANTS.includes(task.quadrant);
}

export const triageInputSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'Escreva pelo menos uma tarefa')
    .max(MAX_TRIAGE_TEXT, `Máximo de ${MAX_TRIAGE_TEXT} caracteres`),
});
export type TriageInput = z.infer<typeof triageInputSchema>;

/** Structured output of the `triageTasks` use case (deadline as a local date the model can read). */
export const triageOutputSchema = z.object({
  tasks: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(120).describe('Título curto da tarefa, em português'),
        priority: prioritySchema.describe('Importância da tarefa'),
        deadline: dateStringSchema
          .optional()
          .describe('Prazo AAAA-MM-DD, só se o texto indicar um; omita se não houver'),
        quadrant: quadrantSchema.describe('Quadrante da matriz de Eisenhower'),
        delegatedTo: delegatedToSchema
          .optional()
          .describe('Para quem delegar, só se o texto disser; omita se não houver'),
        rationale: z.string().max(200).describe('Por que este quadrante, em português'),
      }),
    )
    .max(MAX_TRIAGE_TASKS),
});
export type TriageOutput = z.infer<typeof triageOutputSchema>;

export const TRIAGE_SOURCES = ['AI', 'HEURISTIC'] as const;

/** A task the triage proposes. Nothing is saved until the user confirms (bulk create). */
export const triageProposalSchema = z.object({
  title: z.string(),
  priority: prioritySchema,
  deadline: isoDateTimeSchema,
  quadrant: quadrantSchema,
  delegatedTo: z.string().nullable(),
  rationale: z.string(),
});
export type TriageProposal = z.infer<typeof triageProposalSchema>;

export const triageResultSchema = z.object({
  source: z.enum(TRIAGE_SOURCES),
  proposals: z.array(triageProposalSchema),
});
export type TriageResult = z.infer<typeof triageResultSchema>;

export const createTasksBulkSchema = z.object({
  tasks: z.array(createTaskSchema).min(1, 'Nenhuma tarefa').max(MAX_TRIAGE_TASKS),
});
export type CreateTasksBulkInput = z.infer<typeof createTasksBulkSchema>;

/** One task per non-empty line, bullets and checkboxes removed (heuristic triage). */
export function splitTaskLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^\s*(?:[-*•–]|\d+[.)]|\[[ xX]?\])\s*/, '')
        .replace(/^\s*\[[ xX]?\]\s*/, '')
        .trim(),
    )
    .filter((line) => line.length > 0)
    .map((line) => line.slice(0, 120))
    .slice(0, MAX_TRIAGE_TASKS);
}
