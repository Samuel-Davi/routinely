'use client';

import type { Task } from '@routinely/shared';
import { useMemo, useState } from 'react';
import { PageHeader } from '@/components/shell/app-shell';
import {
  Button,
  ConfirmSheet,
  EmptyState,
  ErrorState,
  LoadingRegion,
  SegmentedControl,
  Select,
  Skeleton,
  useToast,
} from '@/components/ui';
import { useCommitments } from '@/features/commitments/api';
import { DelegateSheet } from '@/features/matrix/delegate-sheet';
import { DumpSheet } from '@/features/matrix/dump-sheet';
import { MatrixBoard } from '@/features/matrix/matrix-board';
import { useTimezone } from '@/features/preferences/api';
import { errorMessage } from '@/lib/api-client';
import { useAppDispatch, useAppSelector } from '@/lib/store/hooks';
import {
  panelClosed,
  panelOpened,
  selectPanel,
  selectTaskCommitmentFilter,
  selectTasksView,
  taskCommitmentFilterSet,
  tasksViewSet,
  type TasksView,
} from '@/lib/store/ui-slice';
import { useDeleteTask, useReestimateTask, useTasks, useUpdateTask } from './api';
import { TaskCard } from './task-card';
import { TaskFormSheet } from './task-form';

type Tab = 'open' | 'done';

export function TasksScreen() {
  const dispatch = useAppDispatch();
  const panel = useAppSelector(selectPanel);
  const timezone = useTimezone();
  const commitmentFilter = useAppSelector(selectTaskCommitmentFilter);
  const view = useAppSelector(selectTasksView);
  const { data: commitments = [] } = useCommitments();
  const { data, isPending, isError, error, refetch } = useTasks();
  const update = useUpdateTask();
  const remove = useDeleteTask();
  const reestimate = useReestimateTask();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('open');
  const [deleting, setDeleting] = useState<Task | null>(null);

  const formOpen = panel?.type === 'task-form';
  const editing = formOpen ? data?.find((task) => task.id === panel.taskId) : undefined;
  const openForm = (taskId?: string) => dispatch(panelOpened({ type: 'task-form', taskId }));
  const openDump = () => dispatch(panelOpened({ type: 'task-dump' }));
  const delegating =
    panel?.type === 'delegate' ? data?.find((task) => task.id === panel.taskId) : undefined;

  const { open, done } = useMemo(
    () => ({
      open: data?.filter((task) => task.status !== 'DONE') ?? [],
      done: data?.filter((task) => task.status === 'DONE') ?? [],
    }),
    [data],
  );
  const titleOf = useMemo(
    () => new Map(commitments.map((item) => [item.id, item.title])),
    [commitments],
  );
  // Only commitments that have tasks are worth offering as a filter.
  const linkedIds = useMemo(
    () => [
      ...new Set((data ?? []).flatMap((task) => (task.commitmentId ? [task.commitmentId] : []))),
    ],
    [data],
  );
  const activeFilter =
    commitmentFilter && linkedIds.includes(commitmentFilter) ? commitmentFilter : null;
  const visible = (tab === 'open' ? open : done).filter(
    (task) => !activeFilter || task.commitmentId === activeFilter,
  );
  // Without a filter, tasks are grouped by commitment (only when something is linked).
  const groups = useMemo(() => {
    if (activeFilter || linkedIds.length === 0) return [{ id: null, title: null, tasks: visible }];
    const byCommitment = linkedIds.flatMap((id) => {
      const tasks = visible.filter((task) => task.commitmentId === id);
      return tasks.length > 0 ? [{ id, title: titleOf.get(id) ?? '', tasks }] : [];
    });
    const loose = visible.filter((task) => !task.commitmentId);
    return loose.length > 0
      ? [...byCommitment, { id: 'none', title: 'Sem compromisso', tasks: loose }]
      : byCommitment;
  }, [visible, activeFilter, linkedIds, titleOf]);

  const toggleDone = (task: Task) =>
    update.mutate(
      { id: task.id, input: { status: task.status === 'DONE' ? 'TODO' : 'DONE' } },
      {
        onError: (mutationError) =>
          toast.error(errorMessage(mutationError, 'Não foi possível atualizar a tarefa.')),
      },
    );

  const confirmDelete = () => {
    if (!deleting) return;
    remove.mutate(deleting.id, {
      onSuccess: () => toast.success('Tarefa excluída'),
      onError: (mutationError) =>
        toast.error(errorMessage(mutationError, 'Não foi possível excluir.')),
    });
    setDeleting(null);
  };

  return (
    <>
      <PageHeader
        title="Tarefas"
        description={
          view === 'matrix'
            ? 'Separe o urgente do importante. Fazer agora e Agendar entram na rotina; Delegar e Cortar ficam de fora.'
            : 'O que precisa ser feito, com prioridade e prazo. A IA estima o esforço.'
        }
        actions={
          view === 'matrix' ? (
            <>
              <Button icon="plus" onClick={() => openForm()}>
                Nova tarefa
              </Button>
              <Button variant="primary" icon="sparkles" onClick={openDump}>
                Despejar tarefas
              </Button>
            </>
          ) : (
            <Button variant="primary" icon="plus" onClick={() => openForm()}>
              Nova tarefa
            </Button>
          )
        }
      />

      <SegmentedControl<TasksView>
        label="Visualização"
        value={view}
        onChange={(next) => dispatch(tasksViewSet(next))}
        className="mb-6"
        options={[
          { value: 'list', label: 'Lista' },
          { value: 'matrix', label: 'Matriz' },
        ]}
      />

      {isPending ? (
        <LoadingRegion label="Carregando tarefas">
          <div className="flex flex-col gap-3">
            {[0, 1, 2].map((item) => (
              <Skeleton key={item} className="h-32 rounded-card" />
            ))}
          </div>
        </LoadingRegion>
      ) : isError ? (
        <ErrorState message={errorMessage(error)} onRetry={() => void refetch()} />
      ) : view === 'matrix' ? (
        <MatrixBoard tasks={open} timezone={timezone} />
      ) : data.length === 0 ? (
        <EmptyState
          icon="checklist"
          title="Nenhuma tarefa ainda"
          description="Crie uma tarefa com prazo e prioridade. A IA estima a duração e a rotina encontra o melhor horário."
          action={
            <Button variant="primary" icon="plus" onClick={() => openForm()}>
              Nova tarefa
            </Button>
          }
        />
      ) : (
        <>
          <SegmentedControl
            label="Filtrar tarefas"
            value={tab}
            onChange={setTab}
            className="mb-4"
            options={[
              { value: 'open', label: `Abertas (${open.length})` },
              { value: 'done', label: `Concluídas (${done.length})` },
            ]}
          />
          {linkedIds.length > 0 ? (
            <Select
              label="Compromisso"
              containerClassName="mb-4 max-w-xs"
              value={activeFilter ?? ''}
              onChange={(event) => dispatch(taskCommitmentFilterSet(event.target.value || null))}
            >
              <option value="">Todos</option>
              {linkedIds.map((id) => (
                <option key={id} value={id}>
                  {titleOf.get(id) ?? 'Compromisso'}
                </option>
              ))}
            </Select>
          ) : null}
          {visible.length === 0 ? (
            <EmptyState
              icon={tab === 'open' ? 'check' : 'checklist'}
              title={tab === 'open' ? 'Tudo concluído' : 'Nada concluído ainda'}
              description={
                tab === 'open'
                  ? 'Você não tem tarefas abertas.'
                  : 'As tarefas concluídas aparecem aqui.'
              }
            />
          ) : (
            <div className="flex flex-col gap-6">
              {groups.map((group) => (
                <section key={group.id ?? 'all'} aria-label={group.title ?? undefined}>
                  {group.title ? (
                    <h2 className="mb-2 text-footnote font-semibold text-label-secondary">
                      {group.title}
                    </h2>
                  ) : null}
                  <ul className="flex flex-col gap-3">
                    {group.tasks.map((task) => (
                      <li key={task.id}>
                        <TaskCard
                          task={task}
                          timezone={timezone}
                          commitmentTitle={
                            group.id === null || group.id === 'none'
                              ? titleOf.get(task.commitmentId ?? '')
                              : undefined
                          }
                          onToggleDone={toggleDone}
                          onEdit={(item) => openForm(item.id)}
                          onDelete={setDeleting}
                          onReestimate={(item) => reestimate.mutate(item.id)}
                        />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </>
      )}

      <TaskFormSheet
        open={formOpen}
        onClose={() => dispatch(panelClosed())}
        timezone={timezone}
        task={editing}
      />
      <DumpSheet
        open={panel?.type === 'task-dump'}
        onClose={() => dispatch(panelClosed())}
        timezone={timezone}
      />
      <DelegateSheet task={delegating} onClose={() => dispatch(panelClosed())} />
      <ConfirmSheet
        open={deleting !== null}
        title="Excluir tarefa?"
        description={`"${deleting?.title ?? ''}" e seus blocos na rotina serão removidos. Esta ação não pode ser desfeita.`}
        confirmLabel="Excluir"
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </>
  );
}
