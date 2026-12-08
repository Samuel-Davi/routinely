import type { INestApplication } from '@nestjs/common';
import { fromLocalDateTime, type Routine, type Task } from '@routinely/shared';
import { LLM_PROVIDER } from '../src/ai/llm-provider';
import { Clock } from '../src/common/clock';
import type { PrismaService } from '../src/prisma/prisma.service';
import { RoutinesService } from '../src/routines/routines.service';
import { TaskEstimationWorker } from '../src/tasks/task-estimation.worker';
import { FakeLlmProvider } from '../src/testing/fake-llm-provider';
import { asUser, createTestApp, resetDatabase, type HttpFn } from './test-app';

const TZ = 'America/Manaus';
const iso = (local: string) => new Date(fromLocalDateTime(local, TZ)).toISOString();

describe('Priority matrix (e2e, mocked LLM)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let routines: RoutinesService;
  let estimation: TaskEstimationWorker;
  let http: HttpFn;
  const llm = new FakeLlmProvider();
  // Monday 2026-11-09, 06:00 in Manaus.
  const clock = { now: () => new Date(fromLocalDateTime('2026-11-09T06:00', TZ)) };

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp((builder) =>
      builder.overrideProvider(LLM_PROVIDER).useValue(llm).overrideProvider(Clock).useValue(clock),
    ));
    http = asUser(app);
    routines = app.get(RoutinesService);
    estimation = app.get(TaskEstimationWorker);
  });
  beforeEach(async () => {
    await estimation.idle();
    await routines.idle();
    await resetDatabase(prisma);
    llm.clear();
    llm.calls.length = 0;
    llm.configured = false;
  });
  afterAll(() => app.close());

  async function generate(path = '/routines/generate'): Promise<Routine> {
    await estimation.idle();
    const started = await http().post(path).send({}).expect(202);
    await routines.idle();
    return (await http().get(`/routines/${started.body.id}`).expect(200)).body as Routine;
  }

  it('triages a text dump with the AI, saves nothing, then creates the confirmed tasks', async () => {
    llm.configured = true;
    llm.reply({
      tasks: [
        {
          title: 'Entregar trabalho',
          priority: 'HIGH',
          deadline: '2026-11-10',
          quadrant: 'DO',
          rationale: 'Prazo amanhã.',
        },
        {
          title: 'Levar carro na revisão',
          priority: 'MEDIUM',
          quadrant: 'DELEGATE',
          delegatedTo: 'João',
          rationale: 'Outra pessoa resolve.',
        },
      ],
    });
    const triage = await http()
      .post('/tasks/triage')
      .send({ text: 'entregar trabalho amanhã\npedir pro João levar o carro' })
      .expect(200);
    expect(triage.body).toMatchObject({
      source: 'AI',
      proposals: [
        { title: 'Entregar trabalho', quadrant: 'DO', deadline: iso('2026-11-10T22:00') },
        { title: 'Levar carro na revisão', quadrant: 'DELEGATE', delegatedTo: 'João' },
      ],
    });
    expect((await http().get('/tasks').expect(200)).body).toEqual([]);

    llm.configured = false; // estimates of the new tasks use the heuristic
    const proposals = triage.body.proposals as Task[];
    const created = await http()
      .post('/tasks/bulk')
      .send({
        tasks: proposals.map(({ title, priority, deadline, quadrant, delegatedTo }) => ({
          title,
          priority,
          deadline,
          quadrant,
          delegatedTo,
        })),
      })
      .expect(201);
    expect(created.body.map((task: Task) => [task.quadrant, task.delegatedTo])).toEqual([
      ['DO', null],
      ['DELEGATE', 'João'],
    ]);
  });

  it('triages line by line when the AI is unavailable', async () => {
    const triage = await http().post('/tasks/triage').send({ text: '- a\n- b' }).expect(200);
    expect(triage.body.source).toBe('HEURISTIC');
    expect(triage.body.proposals.map((p: Task) => [p.title, p.quadrant])).toEqual([
      ['a', 'SCHEDULE'],
      ['b', 'SCHEDULE'],
    ]);
    await http().post('/tasks/triage').send({ text: '  ' }).expect(400);
  });

  it('keeps delegated and eliminated tasks out of the routine', async () => {
    const make = async (title: string, quadrant: string | null) =>
      (
        await http()
          .post('/tasks')
          .send({ title, priority: 'HIGH', deadline: iso('2026-11-13T22:00'), quadrant })
          .expect(201)
      ).body as Task;
    const keep = await make('Fazer', 'DO');
    const loose = await make('Sem quadrante', null);
    await make('Delegar', 'DELEGATE');
    await make('Cortar', 'ELIMINATE');

    const routine = await generate();
    expect(new Set(routine.blocks.map((block) => block.taskId))).toEqual(
      new Set([keep.id, loose.id]),
    );

    // Eliminating a planned task asks for a replan, which drops its blocks.
    await http().patch(`/tasks/${keep.id}`).send({ quadrant: 'ELIMINATE' }).expect(200);
    const suggestion = await http().get('/routines/replan-suggestion').expect(200);
    expect(suggestion.body).toMatchObject({ needsReplan: true });
    const replanned = await generate('/routines/replan');
    expect(replanned.blocks.map((block) => block.taskId)).not.toContain(keep.id);
  });
});
