'use client';

import {
  DndContext,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { QUADRANTS, suggestQuadrant, type Quadrant, type Task } from '@routinely/shared';
import Link from 'next/link';
import { useMemo } from 'react';
import {
  Badge,
  Button,
  Icon,
  Menu,
  MenuItem,
  MenuSeparator,
  toneStyle,
  useToast,
} from '@/components/ui';
import { useNow } from '@/features/calendar/use-calendar-clock';
import { useUpdateTask } from '@/features/tasks/api';
import { errorMessage } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { QUADRANT_HINT, QUADRANT_LABEL, QUADRANT_TONE, PRIORITY_LABEL } from '@/lib/labels';
import { useAppDispatch } from '@/lib/store/hooks';
import { panelOpened } from '@/lib/store/ui-slice';

/** Drop target id for tasks not placed yet. */
const INBOX = 'INBOX';
type Zone = Quadrant | typeof INBOX;

interface MatrixBoardProps {
  /** Open tasks (not done). */
  tasks: Task[];
  timezone: string;
}

/**
 * Eisenhower matrix of the open tasks: drag a card between quadrants (or use its menu).
 * "Fazer agora" and "Agendar" go into the routine; "Delegar" and "Cortar" stay out of it.
 */
export function MatrixBoard({ tasks, timezone }: MatrixBoardProps) {
  const update = useUpdateTask();
  const toast = useToast();
  // null until mounted (no clock during SSR): suggestions appear on the client only.
  const now = useNow();

  const byZone = useMemo(() => {
    const zones: Record<Zone, Task[]> = {
      DO: [],
      SCHEDULE: [],
      DELEGATE: [],
      ELIMINATE: [],
      INBOX: [],
    };
    for (const task of tasks) zones[task.quadrant ?? INBOX].push(task);
    return zones;
  }, [tasks]);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );

  const move = (task: Task, quadrant: Quadrant) => {
    if (task.quadrant === quadrant) return;
    update.mutate(
      { id: task.id, input: { quadrant } },
      {
        onError: (error) => toast.error(errorMessage(error, 'Não foi possível mover a tarefa.')),
      },
    );
  };

  const applySuggestions = () => {
    const at = Date.now();
    for (const task of byZone.INBOX) move(task, suggestQuadrant(task, at));
  };

  const planned = byZone.DO.length + byZone.SCHEDULE.length + byZone.INBOX.length;
  const outside = byZone.DELEGATE.length + byZone.ELIMINATE.length;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragEnd={({ active, over }) => {
        const task = active.data.current?.task as Task | undefined;
        if (!task || !over || over.id === INBOX) return;
        move(task, over.id as Quadrant);
      }}
      accessibility={{
        screenReaderInstructions: {
          draggable: 'Para mover pelo teclado, use o menu do cartão e escolha o quadrante.',
        },
        announcements: {
          onDragStart: () => 'Tarefa selecionada para mover.',
          onDragOver: ({ over }) =>
            over && over.id !== INBOX ? `Sobre ${QUADRANT_LABEL[over.id as Quadrant]}.` : undefined,
          onDragEnd: ({ over }) =>
            over && over.id !== INBOX
              ? `Tarefa movida para ${QUADRANT_LABEL[over.id as Quadrant]}.`
              : 'Tarefa solta fora da matriz.',
          onDragCancel: () => 'Movimento cancelado.',
        },
      }}
    >
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1">
          <div className="mb-2 hidden grid-cols-[1.5rem_1fr_1fr] gap-3 text-caption font-medium text-label-tertiary sm:grid">
            <span />
            <span className="text-center">Urgente</span>
            <span className="text-center">Sem pressa</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-[1.5rem_1fr_1fr]">
            <AxisLabel>Importante</AxisLabel>
            <QuadrantZone quadrant="DO" tasks={byZone.DO} onMove={move} timezone={timezone} />
            <QuadrantZone
              quadrant="SCHEDULE"
              tasks={byZone.SCHEDULE}
              onMove={move}
              timezone={timezone}
            />
            <AxisLabel>Pouco importante</AxisLabel>
            <QuadrantZone
              quadrant="DELEGATE"
              tasks={byZone.DELEGATE}
              onMove={move}
              timezone={timezone}
            />
            <QuadrantZone
              quadrant="ELIMINATE"
              tasks={byZone.ELIMINATE}
              onMove={move}
              timezone={timezone}
            />
          </div>
        </div>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-6 lg:w-80">
          <section aria-labelledby="week-plan" className="rounded-card bg-surface p-4 shadow-card">
            <h2 id="week-plan" className="text-headline font-semibold">
              Plano da semana
            </h2>
            <dl className="mt-3 grid grid-cols-2 gap-3">
              <Stat label="Entram na rotina" value={planned} />
              <Stat label="Ficam de fora" value={outside} />
            </dl>
            <p className="mt-3 text-footnote text-label-secondary">
              Fazer agora e Agendar entram na rotina. Delegar e Cortar saem dela na próxima vez que
              você replanejar.
            </p>
            <Link
              href="/"
              className="pressable mt-3 inline-flex h-11 items-center gap-2 rounded-control text-body font-medium text-accent-text"
            >
              Ver a semana
              <Icon name="arrow-right" size={18} />
            </Link>
          </section>

          {byZone.INBOX.length > 0 ? (
            <InboxZone
              tasks={byZone.INBOX}
              now={now}
              onMove={move}
              onApplySuggestions={applySuggestions}
              timezone={timezone}
            />
          ) : null}
        </aside>
      </div>
    </DndContext>
  );
}

function AxisLabel({ children }: { children: string }) {
  return (
    <span className="hidden items-center justify-center sm:flex">
      <span className="-rotate-90 whitespace-nowrap text-caption font-medium text-label-tertiary">
        {children}
      </span>
    </span>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-control bg-fill px-3 py-2">
      <dt className="text-caption text-label-secondary">{label}</dt>
      <dd className="text-title font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

interface ZoneProps {
  tasks: Task[];
  onMove: (task: Task, quadrant: Quadrant) => void;
  timezone: string;
}

function QuadrantZone({ quadrant, tasks, onMove, timezone }: ZoneProps & { quadrant: Quadrant }) {
  const { setNodeRef, isOver } = useDroppable({ id: quadrant });
  const headingId = `quadrant-${quadrant}`;
  return (
    <section
      ref={setNodeRef}
      aria-labelledby={headingId}
      style={toneStyle(QUADRANT_TONE[quadrant])}
      className={cn(
        'flex min-h-48 flex-col rounded-card bg-surface p-3 shadow-card ring-2 ring-transparent transition-[box-shadow] duration-150',
        isOver && 'ring-(--tone)',
      )}
    >
      <header className="mb-2 flex items-baseline justify-between gap-2 px-1">
        <div className="min-w-0">
          <h2 id={headingId} className="flex items-center gap-2 text-headline font-semibold">
            <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full bg-(--tone)" />
            {QUADRANT_LABEL[quadrant]}
          </h2>
          <p className="text-footnote text-label-secondary">{QUADRANT_HINT[quadrant]}</p>
        </div>
        <span className="text-footnote font-medium text-label-tertiary tabular-nums">
          {tasks.length}
        </span>
      </header>
      {tasks.length === 0 ? (
        <p className="m-auto px-2 py-6 text-center text-footnote text-label-tertiary">
          Arraste tarefas para cá
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {tasks.map((task) => (
            <li key={task.id}>
              <MatrixCard task={task} onMove={onMove} timezone={timezone} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function InboxZone({
  tasks,
  now,
  onMove,
  onApplySuggestions,
  timezone,
}: ZoneProps & { now: number | null; onApplySuggestions: () => void }) {
  const { setNodeRef } = useDroppable({ id: INBOX });
  return (
    <section
      ref={setNodeRef}
      aria-labelledby="matrix-inbox"
      className="rounded-card bg-surface p-4 shadow-card"
    >
      <h2 id="matrix-inbox" className="text-headline font-semibold">
        Fora da matriz
      </h2>
      <p className="mt-1 text-footnote text-label-secondary">
        Ainda entram na rotina. A sugestão vem da prioridade e do prazo.
      </p>
      <Button size="sm" icon="sparkles" className="mt-3" onClick={onApplySuggestions}>
        Aplicar sugestões ({tasks.length})
      </Button>
      <ul className="mt-3 flex flex-col gap-2">
        {tasks.map((task) => (
          <li key={task.id}>
            <MatrixCard
              task={task}
              onMove={onMove}
              timezone={timezone}
              suggestion={now === null ? undefined : suggestQuadrant(task, now)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

interface CardProps {
  task: Task;
  onMove: (task: Task, quadrant: Quadrant) => void;
  timezone: string;
  /** Shown on tasks not placed yet. */
  suggestion?: Quadrant;
}

function MatrixCard({ task, onMove, timezone, suggestion }: CardProps) {
  const dispatch = useAppDispatch();
  // Pointer drag only: by keyboard (and for screen readers) moves go through the card's menu.
  const { listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: task.id,
    data: { task },
  });

  const deadline = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: timezone,
  }).format(new Date(task.deadline));

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      style={
        transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined
      }
      className={cn(
        'relative flex touch-manipulation items-start gap-2 rounded-control border border-separator bg-surface-raised py-2 pr-1 pl-3',
        'cursor-grab select-none active:cursor-grabbing',
        isDragging
          ? 'z-50 scale-[1.02] shadow-float'
          : 'transition-transform duration-150 active:scale-[0.98]',
      )}
    >
      <div className="min-w-0 flex-1 py-0.5">
        <p className="text-body font-medium text-label">{task.title}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-footnote text-label-secondary">
          <span>{deadline}</span>
          <span aria-hidden="true">·</span>
          <span>{PRIORITY_LABEL[task.priority]}</span>
          {task.delegatedTo ? (
            <>
              <span aria-hidden="true">·</span>
              <span>para {task.delegatedTo}</span>
            </>
          ) : null}
        </p>
        {suggestion ? (
          <Badge tone={QUADRANT_TONE[suggestion]} className="mt-1.5">
            Sugestão: {QUADRANT_LABEL[suggestion]}
          </Badge>
        ) : null}
      </div>
      {/* Pointer events here must not start a drag. */}
      <div
        onPointerDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <Menu label={`Mover "${task.title}"`}>
          {(close) => (
            <>
              {QUADRANTS.map((quadrant) => (
                <MenuItem
                  key={quadrant}
                  checked={task.quadrant === quadrant}
                  onSelect={() => {
                    close();
                    onMove(task, quadrant);
                  }}
                >
                  {QUADRANT_LABEL[quadrant]}
                </MenuItem>
              ))}
              {task.quadrant === 'DELEGATE' ? (
                <>
                  <MenuSeparator />
                  <MenuItem
                    icon="edit"
                    onSelect={() => {
                      close();
                      dispatch(panelOpened({ type: 'delegate', taskId: task.id }));
                    }}
                  >
                    {task.delegatedTo ? 'Trocar responsável' : 'Definir responsável'}
                  </MenuItem>
                </>
              ) : null}
            </>
          )}
        </Menu>
      </div>
    </div>
  );
}
