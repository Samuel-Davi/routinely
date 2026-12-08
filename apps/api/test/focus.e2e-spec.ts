import type { INestApplication } from '@nestjs/common';
import { fromLocalDateTime, type FocusSession } from '@routinely/shared';
import { Clock } from '../src/common/clock';
import type { PrismaService } from '../src/prisma/prisma.service';
import { TaskEstimationWorker } from '../src/tasks/task-estimation.worker';
import { asUser, createTestApp, resetDatabase, type HttpFn } from './test-app';

const TZ = 'America/Manaus';
const at = (local: string) => new Date(fromLocalDateTime(local, TZ));

describe('Focus timer (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: HttpFn;
  let estimation: TaskEstimationWorker;
  const clock = { current: at('2026-12-08T09:00'), now: () => clock.current };
  const advance = (minutes: number) => {
    clock.current = new Date(clock.current.getTime() + minutes * 60_000);
  };

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp((builder) =>
      builder.overrideProvider(Clock).useValue(clock),
    ));
    http = asUser(app);
    estimation = app.get(TaskEstimationWorker);
  });
  beforeEach(async () => {
    await estimation.idle();
    await resetDatabase(prisma);
    clock.current = at('2026-12-08T09:00');
  });
  afterAll(() => app.close());

  async function createTask(title: string) {
    const task = await http()
      .post('/tasks')
      .send({ title, priority: 'HIGH', deadline: at('2026-12-10T18:00').toISOString() })
      .expect(201);
    await estimation.idle();
    return task.body as { id: string };
  }

  const start = async (body: object) =>
    (await http().post('/focus/sessions').send(body).expect(201)).body as FocusSession;

  it('runs a cycle, survives a reload and closes itself once the time is up', async () => {
    const task = await createTask('Relatório');
    expect((await http().get('/focus/active').expect(200)).body).toEqual({ session: null });

    const session = await start({ kind: 'FOCUS', taskId: task.id });
    expect(session).toMatchObject({
      kind: 'FOCUS',
      taskId: task.id,
      taskTitle: 'Relatório',
      plannedMinutes: 25,
      endedAt: null,
    });

    advance(10);
    const active = await http().get('/focus/active').expect(200);
    expect(active.body.session.id).toBe(session.id);

    // Nobody came back: 30 min later the cycle is closed as completed at its planned end.
    advance(20);
    expect((await http().get('/focus/active').expect(200)).body).toEqual({ session: null });
    const report = await http().get('/focus/report').expect(200);
    expect(report.body).toMatchObject({
      from: '2026-12-08',
      to: '2026-12-08',
      focusMinutes: 25,
      cycles: 1,
      interruptions: 0,
      tasks: [{ taskId: task.id, title: 'Relatório', focusMinutes: 25, cycles: 1 }],
    });
  });

  it('counts an interrupted cycle by the time it lasted, and starting another stops the first', async () => {
    const first = await start({ kind: 'FOCUS' });
    advance(10);
    const stopped = await http()
      .patch(`/focus/sessions/${first.id}`)
      .send({ interrupted: true })
      .expect(200);
    expect(stopped.body).toMatchObject({
      interrupted: true,
      endedAt: at('2026-12-08T09:10').toISOString(),
    });

    const breakTime = await start({ kind: 'SHORT_BREAK', plannedMinutes: 5 });
    advance(2);
    const second = await start({ kind: 'FOCUS', plannedMinutes: 50 });
    expect(second.plannedMinutes).toBe(50);
    const closed = await prisma.focusSession.findUniqueOrThrow({ where: { id: breakTime.id } });
    expect(closed.interrupted).toBe(true);

    const report = await http().get('/focus/report').expect(200);
    expect(report.body).toMatchObject({ focusMinutes: 10, cycles: 0, interruptions: 1 });
  });

  it('a late "interrupted" after the time is up still counts as completed', async () => {
    const session = await start({ kind: 'FOCUS' });
    advance(40);
    const finished = await http()
      .patch(`/focus/sessions/${session.id}`)
      .send({ interrupted: true })
      .expect(200);
    expect(finished.body).toMatchObject({
      interrupted: false,
      endedAt: at('2026-12-08T09:25').toISOString(),
    });
  });

  it("rejects someone else's task, a backwards range and a range too long", async () => {
    await http()
      .post('/focus/sessions')
      .send({ kind: 'FOCUS', taskId: '00000000-0000-4000-8000-000000000999' })
      .expect(404);
    await http().get('/focus/report?from=2026-12-08&to=2026-12-01').expect(400);
    await http().get('/focus/report?from=2026-11-01&to=2026-12-08').expect(400);
    const week = await http().get('/focus/report?from=2026-12-07&to=2026-12-13').expect(200);
    expect(week.body.days).toHaveLength(7);
  });
});
