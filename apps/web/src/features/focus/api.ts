import {
  activeFocusSchema,
  focusReportSchema,
  focusSessionSchema,
  type FinishFocusInput,
  type FocusSession,
  type StartFocusInput,
} from '@routinely/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-client';

/** The running timer (the server is the source of truth, so a reload picks it up again). */
export function useActiveFocus() {
  return useQuery({
    queryKey: queryKeys.focus.active,
    queryFn: async ({ signal }) =>
      (await apiRequest('/focus/active', { schema: activeFocusSchema, signal })).session,
  });
}

export function useFocusReport(from: string, to: string) {
  return useQuery({
    queryKey: queryKeys.focus.report(from, to),
    // The range is known only on the client (it depends on "today").
    enabled: from !== '' && to !== '',
    queryFn: ({ signal }) =>
      apiRequest(`/focus/report?from=${from}&to=${to}`, { schema: focusReportSchema, signal }),
  });
}

export function useStartFocus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: StartFocusInput) =>
      apiRequest('/focus/sessions', { method: 'POST', body: input, schema: focusSessionSchema }),
    onSuccess: (session) => queryClient.setQueryData(queryKeys.focus.active, session),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.focus.all }),
  });
}

export function useFinishFocus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: FinishFocusInput }) =>
      apiRequest(`/focus/sessions/${id}`, {
        method: 'PATCH',
        body: input,
        schema: focusSessionSchema,
      }),
    // The timer stops on screen at once; the server confirms how it ended.
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: queryKeys.focus.active });
      const previous = queryClient.getQueryData<FocusSession | null>(queryKeys.focus.active);
      queryClient.setQueryData(queryKeys.focus.active, null);
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(queryKeys.focus.active, context.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.focus.all }),
  });
}
