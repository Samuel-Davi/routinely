'use client';

import {
  MAX_TRIAGE_TEXT,
  QUADRANTS,
  triageInputSchema,
  type Quadrant,
  type TriageProposal,
} from '@routinely/shared';
import { useState } from 'react';
import { Badge, Banner, Button, Select, Sheet, Textarea, useToast } from '@/components/ui';
import { errorMessage } from '@/lib/api-client';
import { QUADRANT_LABEL, QUADRANT_TONE } from '@/lib/labels';
import { useAppDispatch, useAppSelector } from '@/lib/store/hooks';
import { dumpDraftSaved, selectDumpDraft } from '@/lib/store/ui-slice';
import { useCreateTasksBulk, useTriage } from './api';

interface Row extends TriageProposal {
  keep: boolean;
}

interface DumpSheetProps {
  open: boolean;
  onClose: () => void;
  timezone: string;
}

/**
 * "Despeje tudo": a free-text list goes to the AI, which proposes tasks already placed in the
 * matrix. The user reviews (keeps, renames, moves) before anything is saved.
 */
export function DumpSheet({ open, onClose, timezone }: DumpSheetProps) {
  const dispatch = useAppDispatch();
  const text = useAppSelector(selectDumpDraft);
  const triage = useTriage();
  const create = useCreateTasksBulk();
  const toast = useToast();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [source, setSource] = useState<'AI' | 'HEURISTIC'>('AI');
  const [error, setError] = useState<string>();

  const close = () => {
    setRows(null);
    setError(undefined);
    onClose();
  };

  const organize = () => {
    const parsed = triageInputSchema.safeParse({ text });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    setError(undefined);
    triage.mutate(parsed.data, {
      onSuccess: (result) => {
        setSource(result.source);
        setRows(result.proposals.map((proposal) => ({ ...proposal, keep: true })));
      },
      onError: (mutationError) =>
        toast.error(errorMessage(mutationError, 'Não foi possível organizar a lista.')),
    });
  };

  const patch = (index: number, change: Partial<Row>) =>
    setRows(
      (current) =>
        current?.map((row, position) => (position === index ? { ...row, ...change } : row)) ?? null,
    );

  const kept = rows?.filter((row) => row.keep && row.title.trim() !== '') ?? [];

  const save = () => {
    create.mutate(
      {
        tasks: kept.map((row) => ({
          title: row.title.trim(),
          description: '',
          priority: row.priority,
          deadline: row.deadline,
          quadrant: row.quadrant,
          delegatedTo: row.quadrant === 'DELEGATE' ? row.delegatedTo : null,
        })),
      },
      {
        onSuccess: (tasks) => {
          toast.success(tasks.length === 1 ? '1 tarefa criada' : `${tasks.length} tarefas criadas`);
          dispatch(dumpDraftSaved(''));
          close();
        },
        onError: (mutationError) =>
          toast.error(errorMessage(mutationError, 'Não foi possível criar as tarefas.')),
      },
    );
  };

  const formatDeadline = (iso: string) =>
    new Intl.DateTimeFormat('pt-BR', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: timezone,
    }).format(new Date(iso));

  if (rows === null) {
    return (
      <Sheet
        open={open}
        onClose={close}
        title="Despejar tarefas"
        description="Escreva tudo o que tem para fazer, uma coisa por linha. A IA separa em fazer agora, agendar, delegar e cortar. Nada é salvo antes da sua revisão."
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              Cancelar
            </Button>
            <Button variant="primary" icon="sparkles" loading={triage.isPending} onClick={organize}>
              Organizar
            </Button>
          </>
        }
      >
        <Textarea
          label="O que você tem para fazer"
          data-autofocus
          rows={10}
          maxLength={MAX_TRIAGE_TEXT}
          placeholder={
            'entregar trabalho de cálculo amanhã\nacademia 3x na semana\npedir pro João levar o carro na revisão\nver a série nova'
          }
          value={text}
          error={error}
          hint="Prazos e nomes ajudam: “sexta”, “dia 15”, “pedir pra Ana”."
          onChange={(event) => dispatch(dumpDraftSaved(event.target.value))}
        />
      </Sheet>
    );
  }

  return (
    <Sheet
      open={open}
      onClose={close}
      title="Revise antes de salvar"
      description="Desmarque o que não quer criar e ajuste o quadrante se precisar."
      footer={
        <>
          <Button variant="ghost" onClick={() => setRows(null)}>
            Voltar
          </Button>
          <Button
            variant="primary"
            loading={create.isPending}
            disabled={kept.length === 0}
            onClick={save}
          >
            {kept.length === 1 ? 'Criar 1 tarefa' : `Criar ${kept.length} tarefas`}
          </Button>
        </>
      }
    >
      {source === 'HEURISTIC' ? (
        <div className="mb-4">
          <Banner tone="warning" title="Organizado sem IA">
            A IA não está disponível agora. Cada linha virou uma tarefa em Agendar, com prazo de uma
            semana.
          </Banner>
        </div>
      ) : null}
      <ul className="flex flex-col gap-3">
        {rows.map((row, index) => (
          <li
            key={index}
            className="flex gap-3 rounded-control border border-separator p-3 data-[off=true]:opacity-50"
            data-off={!row.keep}
          >
            <input
              type="checkbox"
              aria-label={`Criar "${row.title}"`}
              className="mt-3 size-4.5 shrink-0 accent-(--accent)"
              checked={row.keep}
              onChange={(event) => patch(index, { keep: event.target.checked })}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <input
                aria-label="Título"
                className="h-11 w-full rounded-control bg-fill px-3 text-body font-medium text-label focus:bg-surface focus:outline-2 focus:outline-accent-text"
                maxLength={120}
                value={row.title}
                onChange={(event) => patch(index, { title: event.target.value })}
              />
              <div className="flex flex-wrap items-end gap-2">
                <Select
                  label="Quadrante"
                  containerClassName="w-44"
                  value={row.quadrant}
                  onChange={(event) => patch(index, { quadrant: event.target.value as Quadrant })}
                >
                  {QUADRANTS.map((quadrant) => (
                    <option key={quadrant} value={quadrant}>
                      {QUADRANT_LABEL[quadrant]}
                    </option>
                  ))}
                </Select>
                <Badge tone={QUADRANT_TONE[row.quadrant]} icon="clock" className="mb-2.5">
                  {formatDeadline(row.deadline)}
                </Badge>
                {row.quadrant === 'DELEGATE' && row.delegatedTo ? (
                  <Badge className="mb-2.5">para {row.delegatedTo}</Badge>
                ) : null}
              </div>
              {row.rationale ? (
                <p className="text-footnote text-label-secondary">{row.rationale}</p>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
