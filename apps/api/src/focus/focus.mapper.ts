import type { FocusSession, FocusSessionRecord } from '@routinely/shared';
import type { FocusSessionRow } from './focus.repository';

export function toFocusSessionDto(row: FocusSessionRow): FocusSession {
  return {
    id: row.id,
    kind: row.kind,
    taskId: row.taskId,
    taskTitle: row.task?.title ?? null,
    plannedMinutes: row.plannedMinutes,
    startedAt: row.startedAt.toISOString(),
    endedAt: row.endedAt?.toISOString() ?? null,
    interrupted: row.interrupted,
  };
}

export function toFocusRecord(row: FocusSessionRow): FocusSessionRecord {
  return {
    kind: row.kind,
    taskId: row.taskId,
    taskTitle: row.task?.title ?? null,
    estimatedMinutes: row.task?.estimatedMinutes ?? null,
    plannedMinutes: row.plannedMinutes,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    interrupted: row.interrupted,
  };
}
