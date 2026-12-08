'use client';

import type { Task } from '@routinely/shared';
import { useState, type FormEvent } from 'react';
import { Button, Input, Sheet, useToast } from '@/components/ui';
import { useUpdateTask } from '@/features/tasks/api';
import { errorMessage } from '@/lib/api-client';

interface DelegateSheetProps {
  task: Task | undefined;
  onClose: () => void;
}

/** Who a delegated task was handed to. Mounted per task, so the field starts from its value. */
export function DelegateSheet({ task, onClose }: DelegateSheetProps) {
  return (
    <Sheet
      open={task !== undefined}
      onClose={onClose}
      title="Para quem delegar?"
      description={task ? `"${task.title}" fica fora da sua rotina.` : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" form="delegate-form">
            Salvar
          </Button>
        </>
      }
    >
      {task ? <DelegateForm key={task.id} task={task} onDone={onClose} /> : null}
    </Sheet>
  );
}

function DelegateForm({ task, onDone }: { task: Task; onDone: () => void }) {
  const [name, setName] = useState(task.delegatedTo ?? '');
  const update = useUpdateTask();
  const toast = useToast();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    update.mutate(
      { id: task.id, input: { delegatedTo: name.trim() || null } },
      { onError: (error) => toast.error(errorMessage(error, 'Não foi possível salvar.')) },
    );
    onDone();
  };

  return (
    <form id="delegate-form" onSubmit={submit}>
      <Input
        label="Responsável"
        data-autofocus
        maxLength={80}
        placeholder="Nome de uma pessoa, equipe ou serviço"
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
    </form>
  );
}
