import { z } from 'zod';
import { MINUTE_MS, addDays, utcToZonedParts, zonedToUtcMs, type DateString } from '../time';
import { dateStringSchema, idSchema, isoDateTimeSchema } from './common';

/** A pomodoro cycle (`FOCUS`) or one of its breaks. */
export const FOCUS_KINDS = ['FOCUS', 'SHORT_BREAK', 'LONG_BREAK'] as const;
export const focusKindSchema = z.enum(FOCUS_KINDS);
export type FocusKind = z.infer<typeof focusKindSchema>;

/** Classic pomodoro: 25 min of focus, 5 min breaks, a 15 min break after every 4 cycles. */
export const FOCUS_MINUTES: Record<FocusKind, number> = {
  FOCUS: 25,
  SHORT_BREAK: 5,
  LONG_BREAK: 15,
};
export const LONG_BREAK_EVERY = 4;
export const MAX_FOCUS_MINUTES = 120;
/** Longest range one focus report may cover. */
export const MAX_REPORT_DAYS = 31;

export const startFocusSchema = z.object({
  kind: focusKindSchema,
  /** The task worked on in a FOCUS cycle (breaks have none). */
  taskId: idSchema.nullish(),
  /** Defaults to `FOCUS_MINUTES[kind]`. */
  plannedMinutes: z.number().int().min(1).max(MAX_FOCUS_MINUTES).optional(),
});
export type StartFocusInput = z.infer<typeof startFocusSchema>;

export const finishFocusSchema = z.object({
  /** True when the user stopped before the timer ran out. */
  interrupted: z.boolean(),
});
export type FinishFocusInput = z.infer<typeof finishFocusSchema>;

export const focusSessionSchema = z.object({
  id: idSchema,
  kind: focusKindSchema,
  taskId: idSchema.nullable(),
  taskTitle: z.string().nullable(),
  plannedMinutes: z.number().int(),
  startedAt: isoDateTimeSchema,
  /** `null` while the timer is running. */
  endedAt: isoDateTimeSchema.nullable(),
  interrupted: z.boolean(),
});
export type FocusSession = z.infer<typeof focusSessionSchema>;

/** `GET /focus/active`: wrapped so "no running timer" is a regular JSON body. */
export const activeFocusSchema = z.object({ session: focusSessionSchema.nullable() });
export type ActiveFocus = z.infer<typeof activeFocusSchema>;

export const focusReportQuerySchema = z.object({
  from: dateStringSchema.optional(),
  to: dateStringSchema.optional(),
});

export const focusReportSchema = z.object({
  from: dateStringSchema,
  to: dateStringSchema,
  /** Minutes of FOCUS actually done (interrupted cycles count the time they lasted). */
  focusMinutes: z.number().int().nonnegative(),
  /** FOCUS cycles that ran to the end. */
  cycles: z.number().int().nonnegative(),
  interruptions: z.number().int().nonnegative(),
  days: z.array(
    z.object({
      date: dateStringSchema,
      focusMinutes: z.number().int().nonnegative(),
      cycles: z.number().int().nonnegative(),
    }),
  ),
  /** Where the focus time went, most minutes first. `taskId: null` = focus without a task. */
  tasks: z.array(
    z.object({
      taskId: idSchema.nullable(),
      title: z.string(),
      focusMinutes: z.number().int().nonnegative(),
      cycles: z.number().int().nonnegative(),
      estimatedMinutes: z.number().int().nullable(),
    }),
  ),
});
export type FocusReport = z.infer<typeof focusReportSchema>;

/** Instant (ms) the session's timer runs out. */
export function focusPlannedEnd(session: { startedAt: string | Date; plannedMinutes: number }) {
  return new Date(session.startedAt).getTime() + session.plannedMinutes * MINUTE_MS;
}

/** Milliseconds left on a running timer, never negative. */
export function focusRemainingMs(
  session: { startedAt: string | Date; plannedMinutes: number },
  now: number,
): number {
  return Math.max(0, focusPlannedEnd(session) - now);
}

/** What comes after a finished session: a break after focus (long every 4th), focus after a break. */
export function nextFocusKind(finished: FocusKind, cyclesToday: number): FocusKind {
  if (finished !== 'FOCUS') return 'FOCUS';
  return cyclesToday > 0 && cyclesToday % LONG_BREAK_EVERY === 0 ? 'LONG_BREAK' : 'SHORT_BREAK';
}

export interface FocusSessionRecord {
  kind: FocusKind;
  taskId: string | null;
  taskTitle: string | null;
  estimatedMinutes: number | null;
  plannedMinutes: number;
  startedAt: Date;
  endedAt: Date | null;
  interrupted: boolean;
}

/** Whole minutes a session lasted (a running one counts until `now`), capped at the plan. */
export function focusSessionMinutes(session: FocusSessionRecord, now: number): number {
  const start = session.startedAt.getTime();
  const end = Math.min(session.endedAt?.getTime() ?? now, focusPlannedEnd(session));
  return Math.max(0, Math.round((end - start) / MINUTE_MS));
}

/** Sums focus sessions per local day and per task, for the days `from`..`to` (inclusive). */
export function buildFocusReport(
  sessions: readonly FocusSessionRecord[],
  options: { from: DateString; to: DateString; timezone: string; now: number },
): FocusReport {
  const days = new Map<DateString, { focusMinutes: number; cycles: number }>();
  for (let date = options.from; date <= options.to; date = addDays(date, 1)) {
    days.set(date, { focusMinutes: 0, cycles: 0 });
  }
  const tasks = new Map<string, FocusReport['tasks'][number]>();
  let focusMinutes = 0;
  let cycles = 0;
  let interruptions = 0;

  for (const session of sessions) {
    if (session.kind !== 'FOCUS') continue;
    const day = days.get(utcToZonedParts(session.startedAt, options.timezone).date);
    if (!day) continue;
    const minutes = focusSessionMinutes(session, options.now);
    const completed = session.endedAt !== null && !session.interrupted;
    day.focusMinutes += minutes;
    focusMinutes += minutes;
    if (completed) {
      day.cycles += 1;
      cycles += 1;
    }
    if (session.interrupted) interruptions += 1;

    const key = session.taskId ?? '';
    const entry = tasks.get(key) ?? {
      taskId: session.taskId,
      title: session.taskTitle ?? 'Sem tarefa',
      focusMinutes: 0,
      cycles: 0,
      estimatedMinutes: session.estimatedMinutes,
    };
    entry.focusMinutes += minutes;
    if (completed) entry.cycles += 1;
    tasks.set(key, entry);
  }

  return {
    from: options.from,
    to: options.to,
    focusMinutes,
    cycles,
    interruptions,
    days: [...days].map(([date, value]) => ({ date, ...value })),
    tasks: [...tasks.values()].sort((a, b) => b.focusMinutes - a.focusMinutes),
  };
}

/** Start (inclusive) and end (exclusive) instants of the local days `from`..`to`. */
export function focusRangeBounds(from: DateString, to: DateString, timezone: string) {
  return { start: zonedToUtcMs(from, 0, timezone), end: zonedToUtcMs(addDays(to, 1), 0, timezone) };
}
