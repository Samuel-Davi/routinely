'use client';

import {
  FOCUS_MINUTES,
  addDays,
  focusPlannedEnd,
  focusRemainingMs,
  isPlannable,
  nextFocusKind,
  startOfWeek,
  utcToZonedParts,
  type FocusKind,
  type FocusReport,
  type FocusSession,
  type Task,
} from '@routinely/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PageHeader } from '@/components/shell/app-shell';
import { Badge, Button, ErrorState, Icon, Skeleton, useToast } from '@/components/ui';
import { useNow } from '@/features/calendar/use-calendar-clock';
import { useTimezone } from '@/features/preferences/api';
import { useActiveRoutine } from '@/features/routine/api';
import { useTasks } from '@/features/tasks/api';
import { errorMessage } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { useAppDispatch, useAppSelector } from '@/lib/store/hooks';
import { focusTaskPicked, selectFocusTaskId } from '@/lib/store/ui-slice';
import { useActiveFocus, useFinishFocus, useFocusReport, useStartFocus } from './api';
import {
  KIND_LABEL,
  askNotificationPermission,
  formatMinutes,
  formatTimer,
  notifyIfHidden,
  playChime,
} from './timer';

const WEEKDAY = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

interface TodayTask {
  task: Task;
  /** Minutes of this task's blocks today in the active routine (0 = not on today's plan). */
  plannedToday: number;
}

/**
 * "Meu dia em foco": a pomodoro timer for the tasks of the day, and where the time went.
 * The server keeps the running timer, so it survives reloads and other devices.
 */
export function FocusScreen() {
  const timezone = useTimezone();
  const now = useNow(250);
  const today = now === null ? null : utcToZonedParts(now, timezone).date;
  const weekStart = today ? startOfWeek(today) : null;

  const active = useActiveFocus();
  const tasks = useTasks();
  const routine = useActiveRoutine();
  const todayReport = useFocusReport(today ?? '', today ?? '');
  const weekReport = useFocusReport(weekStart ?? '', weekStart ? addDays(weekStart, 6) : '');

  const todayTasks = useMemo<TodayTask[]>(() => {
    if (!today) return [];
    const planned = new Map<string, number>();
    for (const block of routine.data?.blocks ?? []) {
      if (utcToZonedParts(Date.parse(block.start), timezone).date !== today) continue;
      const minutes = (Date.parse(block.end) - Date.parse(block.start)) / 60_000;
      planned.set(block.taskId, (planned.get(block.taskId) ?? 0) + minutes);
    }
    return (tasks.data ?? [])
      .filter(isPlannable)
      .map((task) => ({ task, plannedToday: planned.get(task.id) ?? 0 }))
      .sort(
        (a, b) =>
          Number(b.plannedToday > 0) - Number(a.plannedToday > 0) ||
          a.task.deadline.localeCompare(b.task.deadline),
      );
  }, [tasks.data, routine.data, today, timezone]);

  return (
    <>
      <PageHeader
        title="Foco"
        description="Ciclos de 25 minutos com pausas. Escolha a tarefa, rode o ciclo e veja para onde foi o seu tempo."
      />
      <TodayStats report={todayReport.data} />
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {active.isError ? (
          <ErrorState message={errorMessage(active.error)} onRetry={() => void active.refetch()} />
        ) : active.isPending || now === null ? (
          <Skeleton className="h-96 rounded-card" />
        ) : (
          <TimerCard
            session={active.data}
            now={now}
            todayTasks={todayTasks}
            cyclesToday={todayReport.data?.cycles ?? 0}
          />
        )}
        <TodayTasksCard items={todayTasks} loading={tasks.isPending} />
      </div>
      <WeekReport report={weekReport.data} today={today} />
    </>
  );
}

function TodayStats({ report }: { report: FocusReport | undefined }) {
  const items = [
    { label: 'Ciclos hoje', value: report ? String(report.cycles) : '–' },
    { label: 'Tempo focado', value: report ? formatMinutes(report.focusMinutes) : '–' },
    { label: 'Interrupções', value: report ? String(report.interruptions) : '–' },
  ];
  return (
    <dl className="grid grid-cols-3 gap-3">
      {items.map((item) => (
        <div key={item.label} className="rounded-card bg-surface px-4 py-3 shadow-card">
          <dt className="text-footnote text-label-secondary">{item.label}</dt>
          <dd className="text-title font-semibold tabular-nums">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

interface TimerCardProps {
  session: FocusSession | null;
  now: number;
  todayTasks: TodayTask[];
  cyclesToday: number;
}

function TimerCard({ session, now, todayTasks, cyclesToday }: TimerCardProps) {
  const dispatch = useAppDispatch();
  const toast = useToast();
  const start = useStartFocus();
  const finish = useFinishFocus();
  const pickedId = useAppSelector(selectFocusTaskId);
  const picked = todayTasks.find((item) => item.task.id === pickedId)?.task ?? null;
  const [justFinished, setJustFinished] = useState<FocusKind | null>(null);
  const finishing = useRef<string | null>(null);

  const remaining = session ? focusRemainingMs(session, now) : 0;
  const total = session ? session.plannedMinutes * 60_000 : FOCUS_MINUTES.FOCUS * 60_000;
  const progress = session ? 1 - remaining / total : 0;

  // Time is up: close the cycle once, with sound and (if the tab is hidden) a notification.
  useEffect(() => {
    if (!session || now < focusPlannedEnd(session) || finishing.current === session.id) return;
    finishing.current = session.id;
    finish.mutate({ id: session.id, input: { interrupted: false } });
    playChime();
    const done = session.kind === 'FOCUS';
    notifyIfHidden(
      done ? 'Ciclo de foco concluído' : 'Pausa encerrada',
      done ? 'Hora de uma pausa.' : 'Pronto para o próximo ciclo?',
    );
    setJustFinished(session.kind);
  }, [session, now, finish]);

  // The tab title shows the countdown while a timer runs.
  useEffect(() => {
    if (!session) return undefined;
    const previous = document.title;
    document.title = `${formatTimer(remaining)} · ${KIND_LABEL[session.kind]}`;
    return () => {
      document.title = previous;
    };
  }, [session, remaining]);

  const begin = (kind: FocusKind) => {
    askNotificationPermission();
    setJustFinished(null);
    start.mutate(
      { kind, taskId: kind === 'FOCUS' ? (picked?.id ?? null) : null },
      { onError: (error) => toast.error(errorMessage(error, 'Não foi possível iniciar.')) },
    );
  };

  const stop = () => {
    if (!session) return;
    finishing.current = session.id;
    finish.mutate(
      { id: session.id, input: { interrupted: true } },
      { onError: (error) => toast.error(errorMessage(error, 'Não foi possível parar.')) },
    );
  };

  // After a focus cycle the count already includes it once the report refreshes.
  const suggestion = justFinished
    ? nextFocusKind(justFinished, justFinished === 'FOCUS' ? Math.max(cyclesToday, 1) : cyclesToday)
    : 'FOCUS';

  return (
    <section
      aria-label="Cronômetro"
      className="flex flex-col items-center rounded-card bg-surface px-6 py-8 shadow-card"
    >
      <Ring progress={progress} kind={session?.kind ?? suggestion}>
        <span
          role="timer"
          aria-live="off"
          aria-label={session ? `Faltam ${formatTimer(remaining)}` : 'Cronômetro parado'}
          className="text-[3.5rem] leading-none font-semibold tracking-[-0.02em] tabular-nums"
        >
          {formatTimer(session ? remaining : FOCUS_MINUTES[suggestion] * 60_000)}
        </span>
        <span className="mt-2 text-footnote font-medium text-label-secondary">
          {KIND_LABEL[session?.kind ?? suggestion]}
        </span>
      </Ring>

      {session ? (
        <>
          <p className="mt-6 text-center text-body text-label">
            {session.kind === 'FOCUS'
              ? (session.taskTitle ?? 'Foco sem tarefa')
              : 'Levante, beba água, olhe para longe.'}
          </p>
          <Button className="mt-4" icon="stop" onClick={stop} loading={finish.isPending}>
            {session.kind === 'FOCUS' ? 'Parar ciclo' : 'Pular pausa'}
          </Button>
        </>
      ) : (
        <>
          {justFinished ? (
            <p role="status" className="mt-6 text-center text-body text-label">
              {justFinished === 'FOCUS'
                ? `Ciclo concluído. Próximo: ${KIND_LABEL[suggestion].toLowerCase()}.`
                : 'Pausa encerrada. Pronto para o próximo ciclo?'}
            </p>
          ) : null}
          <p className="mt-4 text-center text-footnote text-label-secondary">
            {suggestion === 'FOCUS'
              ? picked
                ? `Próximo ciclo: ${picked.title}`
                : 'Escolha uma tarefa em "No que focar", ou comece sem tarefa.'
              : 'Uma pausa curta ajuda a manter o ritmo.'}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button
              variant="primary"
              size="lg"
              icon="play"
              loading={start.isPending}
              onClick={() => begin(suggestion)}
            >
              {suggestion === 'FOCUS'
                ? 'Começar foco'
                : `Começar ${KIND_LABEL[suggestion].toLowerCase()}`}
            </Button>
            {suggestion !== 'FOCUS' ? (
              <Button size="lg" onClick={() => begin('FOCUS')}>
                Pular pausa
              </Button>
            ) : null}
          </div>
          {picked ? (
            <button
              type="button"
              onClick={() => dispatch(focusTaskPicked(null))}
              className="pressable mt-2 h-11 text-footnote text-accent-text"
            >
              Focar sem tarefa
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}

/** Circular progress around the countdown. Static under reduced motion (it only changes value). */
function Ring({
  progress,
  kind,
  children,
}: {
  progress: number;
  kind: FocusKind;
  children: React.ReactNode;
}) {
  const radius = 108;
  const circumference = 2 * Math.PI * radius;
  return (
    <div className="relative grid size-64 place-items-center">
      <svg viewBox="0 0 240 240" className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx="120" cy="120" r={radius} fill="none" strokeWidth="10" className="stroke-fill" />
        <circle
          cx="120"
          cy="120"
          r={radius}
          fill="none"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - Math.min(1, Math.max(0, progress)))}
          className={kind === 'FOCUS' ? 'stroke-accent' : 'stroke-(--tone-green)'}
        />
      </svg>
      <div className="relative flex flex-col items-center">{children}</div>
    </div>
  );
}

function TodayTasksCard({ items, loading }: { items: TodayTask[]; loading: boolean }) {
  const dispatch = useAppDispatch();
  const pickedId = useAppSelector(selectFocusTaskId);
  const planned = items.filter((item) => item.plannedToday > 0);
  const others = items.filter((item) => item.plannedToday === 0).slice(0, 6);

  const row = (item: TodayTask) => {
    const selected = item.task.id === pickedId;
    return (
      <li key={item.task.id}>
        <button
          type="button"
          aria-pressed={selected}
          onClick={() => dispatch(focusTaskPicked(selected ? null : item.task.id))}
          className={cn(
            'pressable flex min-h-11 w-full items-center gap-3 rounded-control px-3 py-2 text-left',
            selected ? 'bg-accent-soft' : 'hover:bg-fill',
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              'grid size-5 shrink-0 place-items-center rounded-full border-2',
              selected ? 'border-accent bg-accent text-on-accent' : 'border-separator',
            )}
          >
            {selected ? <Icon name="check" size={12} /> : null}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-body font-medium text-label">
              {item.task.title}
            </span>
            <span className="text-footnote text-label-secondary">
              {item.plannedToday > 0
                ? `${formatMinutes(item.plannedToday)} na rotina de hoje`
                : item.task.estimatedMinutes
                  ? `estimada em ${formatMinutes(item.task.estimatedMinutes)}`
                  : 'sem estimativa'}
            </span>
          </span>
        </button>
      </li>
    );
  };

  return (
    <section aria-labelledby="focus-tasks" className="rounded-card bg-surface p-4 shadow-card">
      <h2 id="focus-tasks" className="text-headline font-semibold">
        No que focar
      </h2>
      <p className="mt-0.5 text-footnote text-label-secondary">
        A tarefa escolhida entra no próximo ciclo.
      </p>
      {loading ? (
        <Skeleton className="mt-3 h-40 rounded-control" />
      ) : items.length === 0 ? (
        <p className="mt-4 text-footnote text-label-tertiary">
          Nenhuma tarefa aberta. Dá para focar sem tarefa.
        </p>
      ) : (
        <>
          {planned.length > 0 ? (
            <>
              <h3 className="mt-4 mb-1 px-3 text-caption font-semibold text-label-secondary">
                Na rotina de hoje
              </h3>
              <ul className="flex flex-col">{planned.map(row)}</ul>
            </>
          ) : null}
          {others.length > 0 ? (
            <>
              <h3 className="mt-4 mb-1 px-3 text-caption font-semibold text-label-secondary">
                {planned.length > 0 ? 'Outras abertas' : 'Abertas, por prazo'}
              </h3>
              <ul className="flex flex-col">{others.map(row)}</ul>
            </>
          ) : null}
        </>
      )}
    </section>
  );
}

function WeekReport({ report, today }: { report: FocusReport | undefined; today: string | null }) {
  const max = Math.max(60, ...(report?.days.map((day) => day.focusMinutes) ?? []));
  return (
    <section aria-labelledby="focus-week" className="mt-6 rounded-card bg-surface p-5 shadow-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="focus-week" className="text-headline font-semibold">
          Para onde foi seu tempo
        </h2>
        <span className="text-footnote text-label-secondary">
          {report ? `${formatMinutes(report.focusMinutes)} de foco nesta semana` : ''}
        </span>
      </div>
      {!report ? (
        <Skeleton className="mt-4 h-40 rounded-control" />
      ) : (
        <div className="mt-4 grid gap-6 md:grid-cols-2">
          <ol aria-label="Minutos de foco por dia" className="flex h-40 items-end gap-2">
            {report.days.map((day) => {
              const weekday = WEEKDAY[new Date(`${day.date}T12:00:00Z`).getUTCDay()] ?? '';
              return (
                <li
                  key={day.date}
                  className="flex h-full flex-1 flex-col items-center justify-end gap-1"
                >
                  <span className="text-caption text-label-tertiary tabular-nums">
                    {day.focusMinutes > 0 ? formatMinutes(day.focusMinutes) : ''}
                  </span>
                  <span
                    aria-label={`${weekday}: ${formatMinutes(day.focusMinutes)}, ${day.cycles} ciclos`}
                    className={cn(
                      'w-full max-w-10 rounded-t-[6px]',
                      day.date === today ? 'bg-accent' : 'bg-accent-soft',
                    )}
                    style={{ height: `${Math.max(2, (day.focusMinutes / max) * 100)}%` }}
                  />
                  <span
                    className={cn(
                      'text-caption',
                      day.date === today ? 'font-semibold text-label' : 'text-label-secondary',
                    )}
                  >
                    {weekday}
                  </span>
                </li>
              );
            })}
          </ol>
          {report.tasks.length === 0 ? (
            <p className="self-center text-footnote text-label-tertiary">
              Nenhum ciclo nesta semana ainda.
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {report.tasks.slice(0, 6).map((item) => (
                <li key={item.taskId ?? 'none'}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-body text-label">{item.title}</span>
                    <span className="shrink-0 text-footnote text-label-secondary tabular-nums">
                      {formatMinutes(item.focusMinutes)}
                      {item.estimatedMinutes ? ` de ${formatMinutes(item.estimatedMinutes)}` : ''}
                    </span>
                  </div>
                  {item.estimatedMinutes ? (
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-fill">
                      <div
                        className={cn(
                          'h-full rounded-full',
                          item.focusMinutes > item.estimatedMinutes
                            ? 'bg-(--tone-orange)'
                            : 'bg-accent',
                        )}
                        style={{
                          width: `${Math.min(100, (item.focusMinutes / item.estimatedMinutes) * 100)}%`,
                        }}
                      />
                    </div>
                  ) : null}
                  {item.estimatedMinutes && item.focusMinutes > item.estimatedMinutes ? (
                    <Badge tone="orange" className="mt-1">
                      Passou da estimativa
                    </Badge>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
