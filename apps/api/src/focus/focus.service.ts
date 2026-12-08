import { Injectable } from '@nestjs/common';
import {
  FOCUS_MINUTES,
  MAX_REPORT_DAYS,
  addDays,
  buildFocusReport,
  focusPlannedEnd,
  focusRangeBounds,
  utcToZonedParts,
  type ActiveFocus,
  type DateString,
  type FinishFocusInput,
  type FocusReport,
  type FocusSession,
  type StartFocusInput,
} from '@routinely/shared';
import { AppError } from '../common/app-error';
import { Clock } from '../common/clock';
import { CurrentUser } from '../common/current-user';
import { PreferencesService } from '../preferences/preferences.service';
import { toFocusRecord, toFocusSessionDto } from './focus.mapper';
import { FocusRepository, type FocusSessionRow } from './focus.repository';

@Injectable()
export class FocusService {
  constructor(
    private readonly repository: FocusRepository,
    private readonly currentUser: CurrentUser,
    private readonly preferences: PreferencesService,
    private readonly clock: Clock,
  ) {}

  /** The running timer, if any. A timer whose time ran out while nobody watched counts as done. */
  async active(): Promise<ActiveFocus> {
    const running = await this.settleRunning();
    return { session: running ? toFocusSessionDto(running) : null };
  }

  /** Starts a timer. A timer still running is stopped first (only one runs at a time). */
  async start(input: StartFocusInput): Promise<FocusSession> {
    const userId = this.currentUser.id;
    const taskId = input.kind === 'FOCUS' ? (input.taskId ?? null) : null;
    if (taskId && !(await this.repository.taskExists(userId, taskId))) {
      throw AppError.notFound('Tarefa');
    }
    const running = await this.settleRunning();
    const now = this.clock.now();
    if (running) await this.repository.finish(running.id, now, true);
    const row = await this.repository.create(userId, {
      kind: input.kind,
      taskId,
      plannedMinutes: input.plannedMinutes ?? FOCUS_MINUTES[input.kind],
      startedAt: now,
    });
    return toFocusSessionDto(row);
  }

  /**
   * Ends a timer. It never ends after its planned end; once the time is up it counts as
   * completed even if the client says "interrupted" late. Ending twice is harmless.
   */
  async finish(id: string, input: FinishFocusInput): Promise<FocusSession> {
    const row = await this.repository.findById(this.currentUser.id, id);
    if (!row) throw AppError.notFound('Sessão de foco');
    if (!row.endedAt) {
      const now = this.clock.now().getTime();
      const plannedEnd = focusPlannedEnd(row);
      const timeUp = now >= plannedEnd;
      await this.repository.finish(
        row.id,
        new Date(Math.min(now, plannedEnd)),
        input.interrupted && !timeUp,
      );
    }
    const updated = await this.repository.findById(this.currentUser.id, id);
    return toFocusSessionDto(updated ?? row);
  }

  /** Focus time per day and per task over local days `from`..`to` (default: today). */
  async report(range: { from?: DateString; to?: DateString }): Promise<FocusReport> {
    const userId = this.currentUser.id;
    const { timezone } = await this.preferences.getFor(userId);
    const now = this.clock.now().getTime();
    const today = utcToZonedParts(now, timezone).date;
    const from = range.from ?? range.to ?? today;
    const to = range.to ?? from;
    if (to < from) throw new AppError('INVALID_RANGE', 'O fim do período vem antes do início.');
    if (addDays(from, MAX_REPORT_DAYS - 1) < to) {
      throw new AppError('RANGE_TOO_LONG', `O período tem no máximo ${MAX_REPORT_DAYS} dias.`);
    }
    await this.settleRunning();
    const bounds = focusRangeBounds(from, to, timezone);
    const rows = await this.repository.startedBetween(
      userId,
      new Date(bounds.start),
      new Date(bounds.end),
    );
    return buildFocusReport(rows.map(toFocusRecord), { from, to, timezone, now });
  }

  /**
   * Closes timers whose time ran out (completed, at their planned end) and stray duplicates,
   * then returns the one still running.
   */
  private async settleRunning(): Promise<FocusSessionRow | null> {
    const now = this.clock.now().getTime();
    let current: FocusSessionRow | null = null;
    for (const row of await this.repository.findRunning(this.currentUser.id)) {
      const plannedEnd = focusPlannedEnd(row);
      if (now >= plannedEnd) {
        await this.repository.finish(row.id, new Date(plannedEnd), false);
      } else if (current) {
        await this.repository.finish(row.id, new Date(now), true);
      } else {
        current = row;
      }
    }
    return current;
  }
}
