import {
  taskSchema,
  triageResultSchema,
  type CreateTasksBulkInput,
  type TriageInput,
} from '@routinely/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { invalidateRelated, upsert } from '@/features/tasks/api';
import { apiRequest } from '@/lib/api-client';

/** Free text → proposed tasks in the matrix. Saves nothing. */
export function useTriage() {
  return useMutation({
    mutationFn: (input: TriageInput) =>
      apiRequest('/tasks/triage', { method: 'POST', body: input, schema: triageResultSchema }),
  });
}

/** Creates the proposals the user kept. */
export function useCreateTasksBulk() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateTasksBulkInput) =>
      apiRequest('/tasks/bulk', { method: 'POST', body: input, schema: z.array(taskSchema) }),
    onSuccess: (tasks) => tasks.forEach((task) => upsert(queryClient, task)),
    onSettled: () => invalidateRelated(queryClient),
  });
}
