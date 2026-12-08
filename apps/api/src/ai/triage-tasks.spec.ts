import type { AppConfig } from '../config/config.module';
import { FakeLlmProvider } from '../testing/fake-llm-provider';
import type { AiQuotaService } from './ai-quota.service';
import { LlmClient } from './llm-client';
import { LlmError } from './llm-provider';
import { TaskTriager, heuristicTriage, toProposals } from './triage-tasks';

// Monday 2026-12-07, 08:00 in Manaus (UTC-4).
const now = new Date('2026-12-07T12:00:00.000Z');
const input = {
  userId: 'user-1',
  text: '- entregar trabalho amanhã\n- ver série',
  timezone: 'America/Manaus',
  dayEnd: '22:00',
};
const options = { now: now.getTime(), timezone: 'America/Manaus', dayEnd: '22:00' };
const quota = { decision: 'ALLOWED' as string };

function setup() {
  const provider = new FakeLlmProvider();
  const client = new LlmClient(
    provider,
    { LLM_MAX_ATTEMPTS: 3, LLM_BACKOFF_BASE_MS: 0 } as AppConfig,
    { sleep: async () => undefined, random: () => 0 },
  );
  const triager = new TaskTriager(client, { now: () => now }, {
    acquire: async () => quota.decision,
  } as unknown as AiQuotaService);
  return { provider, triager };
}

beforeEach(() => {
  quota.decision = 'ALLOWED';
});

describe('toProposals', () => {
  it('puts a given deadline at the end of that local day', () => {
    const [proposal] = toProposals(
      {
        tasks: [
          {
            title: ' Entregar ',
            priority: 'HIGH',
            deadline: '2026-12-08',
            quadrant: 'DO',
            rationale: 'x',
          },
        ],
      },
      options,
    );
    expect(proposal).toEqual({
      title: 'Entregar',
      priority: 'HIGH',
      deadline: '2026-12-09T02:00:00.000Z',
      quadrant: 'DO',
      delegatedTo: null,
      rationale: 'x',
    });
  });

  it('defaults a missing or past deadline: DO tomorrow, the rest in a week', () => {
    const proposals = toProposals(
      {
        tasks: [
          { title: 'a', priority: 'URGENT', quadrant: 'DO', rationale: '' },
          {
            title: 'b',
            priority: 'LOW',
            deadline: '2026-12-01',
            quadrant: 'ELIMINATE',
            rationale: '',
          },
        ],
      },
      options,
    );
    expect(proposals.map((p) => p.deadline)).toEqual([
      '2026-12-09T02:00:00.000Z',
      '2026-12-15T02:00:00.000Z',
    ]);
  });

  it('keeps delegatedTo only for delegated tasks', () => {
    const proposals = toProposals(
      {
        tasks: [
          {
            title: 'a',
            priority: 'LOW',
            quadrant: 'DELEGATE',
            delegatedTo: ' João ',
            rationale: '',
          },
          { title: 'b', priority: 'LOW', quadrant: 'DO', delegatedTo: 'Ana', rationale: '' },
        ],
      },
      options,
    );
    expect(proposals.map((p) => p.delegatedTo)).toEqual(['João', null]);
  });
});

describe('heuristicTriage', () => {
  it('turns each line into a SCHEDULE task', () => {
    expect(heuristicTriage('- a\n\n- b').tasks.map((t) => [t.title, t.quadrant])).toEqual([
      ['a', 'SCHEDULE'],
      ['b', 'SCHEDULE'],
    ]);
  });
});

describe('TaskTriager', () => {
  it('returns the AI proposals and sends the local date and weekday', async () => {
    const { provider, triager } = setup();
    provider.reply({
      tasks: [
        {
          title: 'Entregar trabalho',
          priority: 'HIGH',
          deadline: '2026-12-08',
          quadrant: 'DO',
          rationale: 'Prazo.',
        },
        { title: 'Ver série', priority: 'LOW', quadrant: 'ELIMINATE', rationale: 'Lazer.' },
      ],
    });
    const result = await triager.triage(input);
    expect(result.source).toBe('AI');
    expect(result.proposals.map((p) => p.quadrant)).toEqual(['DO', 'ELIMINATE']);
    expect(provider.calls[0]?.prompt).toContain('2026-12-07T08:00, segunda');
    expect(provider.calls[0]?.prompt).toContain('- entregar trabalho amanhã\n- ver série');
  });

  it('falls back to the heuristic when the AI fails', async () => {
    const { provider, triager } = setup();
    provider.reply(...Array(3).fill(new LlmError('OVERLOADED', 'busy')));
    const result = await triager.triage(input);
    expect(result.source).toBe('HEURISTIC');
    expect(result.proposals.map((p) => p.title)).toEqual(['entregar trabalho amanhã', 'ver série']);
  });

  it('falls back when the AI returns no tasks', async () => {
    const { provider, triager } = setup();
    provider.reply({ tasks: [] });
    expect((await triager.triage(input)).source).toBe('HEURISTIC');
  });

  it('skips the AI for the demo account or when out of quota', async () => {
    const { provider, triager } = setup();
    quota.decision = 'DEMO';
    expect((await triager.triage(input)).source).toBe('HEURISTIC');
    expect(provider.calls).toHaveLength(0);
  });
});
