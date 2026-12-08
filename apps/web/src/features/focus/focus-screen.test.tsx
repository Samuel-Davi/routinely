import type { FocusReport, FocusSession } from '@routinely/shared';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { makeTask, preferences, uuid } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { API, server } from '@/test/server';
import { FocusScreen } from './focus-screen';

const NOW = new Date('2026-12-08T13:00:00.000Z'); // 09:00 in Manaus
const task = makeTask({ title: 'Relatório mensal', estimatedMinutes: 90 });

function emptyReport(from: string, to: string): FocusReport {
  return { from, to, focusMinutes: 0, cycles: 0, interruptions: 0, days: [], tasks: [] };
}

function world(session: FocusSession | null) {
  const calls = { start: [] as unknown[], finish: [] as unknown[] };
  // Like the API: the running cycle changes when one starts or ends.
  let current = session;
  server.use(
    http.get(`${API}/preferences`, () => HttpResponse.json(preferences)),
    http.get(`${API}/tasks`, () => HttpResponse.json([task])),
    http.get(`${API}/routines/active`, () => HttpResponse.json({ routine: null })),
    http.get(`${API}/focus/active`, () => HttpResponse.json({ session: current })),
    http.get(`${API}/focus/report`, ({ request }) => {
      const url = new URL(request.url);
      return HttpResponse.json(
        emptyReport(url.searchParams.get('from') ?? '', url.searchParams.get('to') ?? ''),
      );
    }),
    http.post(`${API}/focus/sessions`, async ({ request }) => {
      const body = (await request.json()) as { kind: FocusSession['kind']; taskId?: string };
      calls.start.push(body);
      current = {
        id: uuid(),
        kind: body.kind,
        taskId: body.taskId ?? null,
        taskTitle: body.taskId ? task.title : null,
        plannedMinutes: 25,
        startedAt: new Date().toISOString(),
        endedAt: null,
        interrupted: false,
      };
      return HttpResponse.json(current, { status: 201 });
    }),
    http.patch(`${API}/focus/sessions/:id`, async ({ request }) => {
      calls.finish.push(await request.json());
      const ended = { ...(current ?? session), endedAt: new Date().toISOString() };
      current = null;
      return HttpResponse.json(ended);
    }),
  );
  return calls;
}

const running = (overrides: Partial<FocusSession> = {}): FocusSession => ({
  id: uuid(),
  kind: 'FOCUS',
  taskId: task.id,
  taskTitle: task.title,
  plannedMinutes: 25,
  startedAt: new Date(NOW.getTime() - 10 * 60_000).toISOString(),
  endedAt: null,
  interrupted: false,
  ...overrides,
});

describe('FocusScreen', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts a focus cycle on the picked task', async () => {
    const calls = world(null);
    renderWithProviders(<FocusScreen />);
    await userEvent.click(await screen.findByRole('button', { name: /Relatório mensal/ }));
    expect(screen.getByText('Próximo ciclo: Relatório mensal')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Começar foco' }));
    await waitFor(() => expect(calls.start).toEqual([{ kind: 'FOCUS', taskId: task.id }]));
    expect(await screen.findByRole('button', { name: 'Parar ciclo' })).toBeInTheDocument();
  });

  it('shows the time left of a running cycle (it survives reloads) and stops it as interrupted', async () => {
    const calls = world(running());
    renderWithProviders(<FocusScreen />);
    expect(await screen.findByRole('timer')).toHaveTextContent('15:00');
    expect(screen.getByText('Relatório mensal', { selector: 'p' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Parar ciclo' }));
    await waitFor(() => expect(calls.finish).toEqual([{ interrupted: true }]));
  });

  it('closes the cycle when the time is up and suggests a break', async () => {
    const calls = world(
      running({ startedAt: new Date(NOW.getTime() - 24 * 60_000 - 59_000).toISOString() }),
    );
    renderWithProviders(<FocusScreen />);
    expect(await screen.findByRole('timer')).toHaveTextContent('00:01');
    await vi.advanceTimersByTimeAsync(2000);
    await waitFor(() => expect(calls.finish).toEqual([{ interrupted: false }]));
    expect(await screen.findByText('Ciclo concluído. Próximo: pausa curta.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Começar pausa curta' })).toBeInTheDocument();
  });
});
