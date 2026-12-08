import { describe, expect, it } from 'vitest';
import {
  createTasksBulkSchema,
  isPlannable,
  splitTaskLines,
  suggestQuadrant,
  triageInputSchema,
  updateTaskSchema,
} from '../index';

const now = Date.parse('2026-12-07T12:00:00.000Z');
const inDays = (days: number) => new Date(now + days * 24 * 60 * 60_000).toISOString();

describe('suggestQuadrant', () => {
  it.each([
    ['HIGH', 1, 'DO'],
    ['URGENT', 10, 'DO'],
    ['HIGH', 5, 'SCHEDULE'],
    ['MEDIUM', 1, 'DELEGATE'],
    ['LOW', 2, 'DELEGATE'],
    ['MEDIUM', 5, 'ELIMINATE'],
    ['LOW', 30, 'ELIMINATE'],
  ] as const)('%s due in %i days → %s', (priority, days, expected) => {
    expect(suggestQuadrant({ priority, deadline: inDays(days) }, now)).toBe(expected);
  });

  it('treats an overdue task as urgent', () => {
    expect(suggestQuadrant({ priority: 'HIGH', deadline: inDays(-1) }, now)).toBe('DO');
  });
});

describe('isPlannable', () => {
  it('keeps open tasks without a quadrant or in DO/SCHEDULE', () => {
    expect(isPlannable({ status: 'TODO', quadrant: null })).toBe(true);
    expect(isPlannable({ status: 'SCHEDULED', quadrant: 'DO' })).toBe(true);
    expect(isPlannable({ status: 'TODO', quadrant: 'SCHEDULE' })).toBe(true);
  });

  it('drops finished, delegated and eliminated tasks', () => {
    expect(isPlannable({ status: 'DONE', quadrant: 'DO' })).toBe(false);
    expect(isPlannable({ status: 'TODO', quadrant: 'DELEGATE' })).toBe(false);
    expect(isPlannable({ status: 'TODO', quadrant: 'ELIMINATE' })).toBe(false);
  });
});

describe('splitTaskLines', () => {
  it('splits lines and strips bullets, numbers and checkboxes', () => {
    expect(
      splitTaskLines(
        '- pagar boleto\n\n* estudar cálculo\n1. ligar pro banco\n[ ] lavar carro\n  • ler  ',
      ),
    ).toEqual(['pagar boleto', 'estudar cálculo', 'ligar pro banco', 'lavar carro', 'ler']);
  });

  it('caps the number of tasks', () => {
    expect(splitTaskLines(Array.from({ length: 50 }, (_, i) => `t${i}`).join('\n'))).toHaveLength(
      30,
    );
  });
});

describe('matrix schemas', () => {
  it('rejects an empty triage text', () => {
    expect(triageInputSchema.safeParse({ text: '   ' }).success).toBe(false);
  });

  it('accepts a quadrant move and clearing it', () => {
    expect(updateTaskSchema.safeParse({ quadrant: 'DELEGATE', delegatedTo: 'Ana' }).success).toBe(
      true,
    );
    expect(updateTaskSchema.safeParse({ quadrant: null }).success).toBe(true);
    expect(updateTaskSchema.safeParse({ quadrant: 'LATER' }).success).toBe(false);
  });

  it('limits a bulk create to 1..30 tasks', () => {
    const task = { title: 'x', priority: 'LOW', deadline: inDays(3), quadrant: 'SCHEDULE' };
    expect(createTasksBulkSchema.safeParse({ tasks: [] }).success).toBe(false);
    expect(createTasksBulkSchema.safeParse({ tasks: [task] }).success).toBe(true);
    expect(createTasksBulkSchema.safeParse({ tasks: Array(31).fill(task) }).success).toBe(false);
  });
});
