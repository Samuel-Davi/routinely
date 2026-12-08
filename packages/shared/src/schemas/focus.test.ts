import { describe, expect, it } from 'vitest';
import {
  buildFocusReport,
  focusRangeBounds,
  focusRemainingMs,
  focusSessionMinutes,
  nextFocusKind,
  startFocusSchema,
  type FocusSessionRecord,
} from '../index';

const TZ = 'America/Manaus'; // UTC-4
const at = (iso: string) => new Date(iso);

function session(overrides: Partial<FocusSessionRecord>): FocusSessionRecord {
  return {
    kind: 'FOCUS',
    taskId: 'task-a',
    taskTitle: 'Relatório',
    estimatedMinutes: 90,
    plannedMinutes: 25,
    startedAt: at('2026-12-08T13:00:00.000Z'),
    endedAt: at('2026-12-08T13:25:00.000Z'),
    interrupted: false,
    ...overrides,
  };
}

describe('focus timer helpers', () => {
  it('counts the time left and never goes negative', () => {
    const running = { startedAt: '2026-12-08T13:00:00.000Z', plannedMinutes: 25 };
    expect(focusRemainingMs(running, Date.parse('2026-12-08T13:10:00.000Z'))).toBe(15 * 60_000);
    expect(focusRemainingMs(running, Date.parse('2026-12-08T14:00:00.000Z'))).toBe(0);
  });

  it('suggests a short break, a long one every 4th cycle, then focus again', () => {
    expect(nextFocusKind('FOCUS', 1)).toBe('SHORT_BREAK');
    expect(nextFocusKind('FOCUS', 4)).toBe('LONG_BREAK');
    expect(nextFocusKind('FOCUS', 8)).toBe('LONG_BREAK');
    expect(nextFocusKind('SHORT_BREAK', 1)).toBe('FOCUS');
    expect(nextFocusKind('LONG_BREAK', 4)).toBe('FOCUS');
  });

  it('measures a session up to its end, a running one up to now, never past the plan', () => {
    expect(focusSessionMinutes(session({}), 0)).toBe(25);
    const now = Date.parse('2026-12-08T13:12:00.000Z');
    expect(focusSessionMinutes(session({ endedAt: null }), now)).toBe(12);
    expect(focusSessionMinutes(session({ endedAt: at('2026-12-08T15:00:00.000Z') }), 0)).toBe(25);
  });

  it('validates the start input', () => {
    expect(startFocusSchema.safeParse({ kind: 'FOCUS' }).success).toBe(true);
    expect(startFocusSchema.safeParse({ kind: 'FOCUS', plannedMinutes: 0 }).success).toBe(false);
    expect(startFocusSchema.safeParse({ kind: 'NAP' }).success).toBe(false);
  });

  it('turns local days into instants', () => {
    expect(focusRangeBounds('2026-12-08', '2026-12-08', TZ)).toEqual({
      start: Date.parse('2026-12-08T04:00:00.000Z'),
      end: Date.parse('2026-12-09T04:00:00.000Z'),
    });
  });
});

describe('buildFocusReport', () => {
  const options = { from: '2026-12-07', to: '2026-12-08', timezone: TZ, now: 0 };

  it('sums focus per local day and per task, ignoring breaks', () => {
    const report = buildFocusReport(
      [
        session({}),
        session({
          startedAt: at('2026-12-08T13:30:00.000Z'),
          endedAt: at('2026-12-08T13:40:00.000Z'),
          interrupted: true,
        }),
        session({ kind: 'SHORT_BREAK', plannedMinutes: 5, taskId: null, taskTitle: null }),
        // 23:30 on the 7th in Manaus, although already the 8th in UTC.
        session({
          taskId: null,
          taskTitle: null,
          estimatedMinutes: null,
          startedAt: at('2026-12-08T03:30:00.000Z'),
          endedAt: at('2026-12-08T03:55:00.000Z'),
        }),
      ],
      options,
    );
    expect(report).toMatchObject({ focusMinutes: 60, cycles: 2, interruptions: 1 });
    expect(report.days).toEqual([
      { date: '2026-12-07', focusMinutes: 25, cycles: 1 },
      { date: '2026-12-08', focusMinutes: 35, cycles: 1 },
    ]);
    expect(report.tasks).toEqual([
      { taskId: 'task-a', title: 'Relatório', focusMinutes: 35, cycles: 1, estimatedMinutes: 90 },
      { taskId: null, title: 'Sem tarefa', focusMinutes: 25, cycles: 1, estimatedMinutes: null },
    ]);
  });

  it('skips sessions outside the range', () => {
    const report = buildFocusReport(
      [session({ startedAt: at('2026-12-01T13:00:00.000Z') })],
      options,
    );
    expect(report.focusMinutes).toBe(0);
    expect(report.tasks).toEqual([]);
  });
});
