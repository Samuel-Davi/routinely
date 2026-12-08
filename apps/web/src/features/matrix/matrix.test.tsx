import type { Task } from '@routinely/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { makeTask } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { API, server } from '@/test/server';
import { DumpSheet } from './dump-sheet';
import { MatrixBoard } from './matrix-board';

const TZ = 'America/Manaus';
const quietRoutines = [
  http.get(`${API}/tasks`, () => HttpResponse.json([])),
  http.get(`${API}/routines/replan-suggestion`, () =>
    HttpResponse.json({ needsReplan: false, reasons: [] }),
  ),
  http.get(`${API}/routines/active`, () => HttpResponse.json({ routine: null })),
];

describe('MatrixBoard', () => {
  it('places tasks in their quadrant and keeps unplaced ones aside with a suggestion', () => {
    renderWithProviders(
      <MatrixBoard
        timezone={TZ}
        tasks={[
          makeTask({ title: 'Prova', quadrant: 'DO' }),
          makeTask({ title: 'Carro', quadrant: 'DELEGATE', delegatedTo: 'João' }),
          makeTask({ title: 'Solta', quadrant: null, priority: 'HIGH' }),
        ]}
      />,
    );
    const doZone = screen.getByRole('region', { name: 'Fazer agora' });
    expect(within(doZone).getByText('Prova')).toBeInTheDocument();
    const delegate = screen.getByRole('region', { name: 'Delegar' });
    expect(within(delegate).getByText('para João')).toBeInTheDocument();
    const inbox = screen.getByRole('region', { name: 'Fora da matriz' });
    expect(within(inbox).getByText('Solta')).toBeInTheDocument();
    expect(within(inbox).getByText(/^Sugestão:/)).toBeInTheDocument();
    // DO + SCHEDULE + unplaced enter the routine; DELEGATE + ELIMINATE stay out.
    expect(screen.getByText('Entram na rotina').nextSibling).toHaveTextContent('2');
    expect(screen.getByText('Ficam de fora').nextSibling).toHaveTextContent('1');
  });

  it('moves a task through its menu (keyboard path)', async () => {
    const task = makeTask({ title: 'Ler artigo', quadrant: 'SCHEDULE' });
    let body: unknown;
    server.use(
      ...quietRoutines,
      http.patch(`${API}/tasks/${task.id}`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...task, quadrant: 'ELIMINATE' });
      }),
    );
    renderWithProviders(<MatrixBoard timezone={TZ} tasks={[task]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Mover "Ler artigo"' }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Cortar' }));
    await waitFor(() => expect(body).toEqual({ quadrant: 'ELIMINATE' }));
  });
});

describe('DumpSheet', () => {
  it('organizes the text, lets the user drop a proposal and creates the rest', async () => {
    const proposals = [
      {
        title: 'Entregar trabalho',
        priority: 'HIGH',
        deadline: '2026-12-09T02:00:00.000Z',
        quadrant: 'DO',
        delegatedTo: null,
        rationale: 'Prazo amanhã.',
      },
      {
        title: 'Ver série',
        priority: 'LOW',
        deadline: '2026-12-15T02:00:00.000Z',
        quadrant: 'ELIMINATE',
        delegatedTo: null,
        rationale: 'Lazer.',
      },
    ];
    let created: { tasks: Partial<Task>[] } | undefined;
    server.use(
      ...quietRoutines,
      http.post(`${API}/tasks/triage`, () => HttpResponse.json({ source: 'AI', proposals })),
      http.post(`${API}/tasks/bulk`, async ({ request }) => {
        created = (await request.json()) as { tasks: Partial<Task>[] };
        return HttpResponse.json(
          created.tasks.map((task) => makeTask(task)),
          { status: 201 },
        );
      }),
    );
    const onClose = vi.fn();
    renderWithProviders(<DumpSheet open onClose={onClose} timezone={TZ} />);

    await userEvent.click(screen.getByRole('button', { name: 'Organizar' }));
    expect(await screen.findByText('Escreva pelo menos uma tarefa')).toBeInTheDocument();

    await userEvent.type(
      screen.getByLabelText('O que você tem para fazer'),
      'entregar trabalho amanhã{enter}ver série',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Organizar' }));
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Criar "Ver série"' }));
    await userEvent.click(screen.getByRole('button', { name: 'Criar 1 tarefa' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(created?.tasks).toEqual([
      {
        title: 'Entregar trabalho',
        description: '',
        priority: 'HIGH',
        deadline: '2026-12-09T02:00:00.000Z',
        quadrant: 'DO',
        delegatedTo: null,
      },
    ]);
  });
});
