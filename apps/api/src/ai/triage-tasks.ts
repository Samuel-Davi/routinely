import { Injectable, Logger } from '@nestjs/common';
import {
  addDays,
  dayOfWeekOf,
  splitTaskLines,
  timeToMinutes,
  toLocalDateTime,
  triageOutputSchema,
  utcToZonedParts,
  zonedToUtcMs,
  type DateString,
  type Quadrant,
  type TriageOutput,
  type TriageProposal,
  type TriageResult,
} from '@routinely/shared';
import { Clock } from '../common/clock';
import { AiQuotaService } from './ai-quota.service';
import { LlmClient } from './llm-client';
import { isLlmError } from './llm-provider';
import { loadPrompt, renderPrompt, sanitizeForPrompt } from './prompt-loader';

export interface TriageTasksInput {
  userId: string;
  text: string;
  timezone: string;
  /** End of the user's day (`HH:mm`): deadlines land at this time. */
  dayEnd: string;
}

const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
/** Without a deadline in the text: `DO` is due tomorrow, anything else in a week. */
const DEFAULT_DAYS: Record<Quadrant, number> = { DO: 1, SCHEDULE: 7, DELEGATE: 7, ELIMINATE: 7 };

/** Without the AI every line becomes a `SCHEDULE` task: it stays planned until the user moves it. */
export function heuristicTriage(text: string): TriageOutput {
  return {
    tasks: splitTaskLines(text).map((title) => ({
      title,
      priority: 'MEDIUM',
      quadrant: 'SCHEDULE',
      rationale: 'Separada sem IA: confira o quadrante e o prazo.',
    })),
  };
}

/** Model output → proposals with real deadlines (end of the user's day, never in the past). */
export function toProposals(
  output: TriageOutput,
  options: { now: number; timezone: string; dayEnd: string },
): TriageProposal[] {
  const today = utcToZonedParts(options.now, options.timezone).date;
  const endOf = (date: DateString) =>
    zonedToUtcMs(date, timeToMinutes(options.dayEnd), options.timezone);
  return output.tasks.map((task) => {
    let deadline = task.deadline ? endOf(task.deadline) : Number.NaN;
    if (!(deadline > options.now)) deadline = endOf(addDays(today, DEFAULT_DAYS[task.quadrant]));
    const delegatedTo = task.quadrant === 'DELEGATE' ? (task.delegatedTo ?? '').trim() : '';
    return {
      title: task.title.trim(),
      priority: task.priority,
      deadline: new Date(deadline).toISOString(),
      quadrant: task.quadrant,
      delegatedTo: delegatedTo || null,
      rationale: task.rationale.trim(),
    };
  });
}

/** Use case: a free-text dump of things to do → tasks placed in the Eisenhower matrix. */
@Injectable()
export class TaskTriager {
  private readonly logger = new Logger(TaskTriager.name);

  constructor(
    private readonly llm: LlmClient,
    private readonly clock: Clock,
    private readonly quota: AiQuotaService,
  ) {}

  async triage(input: TriageTasksInput): Promise<TriageResult> {
    const now = this.clock.now().getTime();
    const options = { now, timezone: input.timezone, dayEnd: input.dayEnd };
    const heuristic = (): TriageResult => ({
      source: 'HEURISTIC',
      proposals: toProposals(heuristicTriage(input.text), options),
    });

    const decision = await this.quota.acquire(input.userId);
    if (decision !== 'ALLOWED') {
      if (decision !== 'DEMO') this.logger.warn(`triageTasks: ${decision}, using the heuristic`);
      return heuristic();
    }

    const today = utcToZonedParts(now, input.timezone).date;
    try {
      const output = await this.llm.generateStructured({
        name: 'triageTasks',
        system: loadPrompt('triage-tasks.system'),
        prompt: renderPrompt(loadPrompt('triage-tasks.user'), {
          // Keep the line breaks: each line is usually one task.
          text: input.text
            .split(/\r?\n/)
            .map((line) => sanitizeForPrompt(line, 300))
            .filter(Boolean)
            .join('\n'),
          now: toLocalDateTime(now, input.timezone),
          weekday: WEEKDAYS[dayOfWeekOf(today)] ?? '',
        }),
        schema: triageOutputSchema,
      });
      if (output.tasks.length === 0) return heuristic();
      return { source: 'AI', proposals: toProposals(output, options) };
    } catch (error) {
      if (!isLlmError(error)) throw error;
      this.logger.warn(`triageTasks fell back to the heuristic (${error.kind})`);
      return heuristic();
    }
  }
}
