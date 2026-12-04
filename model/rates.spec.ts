import { describe, expect, it } from 'vitest';
import type { Project, Task, TimeEntry } from './entities';
import { amountFor, effectiveRate, monthAmounts, parseRate, rateProblem } from './rates';
import { monthSummary } from './summary';

const audit = { archived: false, createdAt: new Date(0), updatedAt: new Date(0) };
const project = (id: string, hourlyRate: number | null): Project => ({ id, name: id, color: null, hourlyRate, order: null, ...audit });
const task = (id: string, projectId: string, hourlyRate: number | null): Task => ({
  id,
  projectId,
  name: id,
  defaultHours: null,
  hourlyRate,
  ...audit,
});
const entry = (projectId: string | null, taskId: string | null, hours: number): TimeEntry => ({
  id: `2026-11-05_${projectId ?? ''}_${taskId ?? ''}`,
  date: '2026-11-05',
  projectId,
  taskId,
  periods: [{ id: 'p', start: new Date(2026, 10, 5, 8), end: new Date(2026, 10, 5, 8, hours * 60), type: 'work', source: 'manual' }],
  note: null,
  ...audit,
});

describe('rate input', () => {
  it('accepts whole numbers and up to two decimals with comma or point, and empty', () => {
    expect(rateProblem('')).toBeNull();
    expect(rateProblem(' 850 ')).toBeNull();
    expect(rateProblem('850,5')).toBeNull();
    expect(rateProblem('850.50')).toBeNull();
    expect(rateProblem('850,505')).toBe('format');
    expect(rateProblem('-5')).toBe('format');
    expect(rateProblem('1.250')).toBe('format');
    expect(rateProblem('abc')).toBe('format');
    expect(rateProblem('100001')).toBe('tooHigh');
  });

  it('parses to a number, or null', () => {
    expect(parseRate('850,5')).toBe(850.5);
    expect(parseRate('')).toBeNull();
    expect(parseRate('x')).toBeNull();
  });
});

describe('amounts', () => {
  it('lets a task rate override the project rate', () => {
    expect(effectiveRate({ hourlyRate: 800 }, { hourlyRate: 1000 })).toBe(1000);
    expect(effectiveRate({ hourlyRate: 800 }, { hourlyRate: null })).toBe(800);
    expect(effectiveRate({ hourlyRate: null })).toBeNull();
    expect(effectiveRate(undefined)).toBeNull();
  });

  it('counts whole minutes and rounds to øre', () => {
    expect(amountFor(7.5 * 3_600_000, 800)).toBe(6000);
    expect(amountFor(7.5 * 3_600_000 + 59_999, 800)).toBe(6000);
    expect(amountFor(60_000, 1000)).toBe(16.67);
  });

  it('prices a month per task, sums priced rows and reports unpriced time', () => {
    const projects = [project('acme', 800), project('free', null)];
    const tasks = [task('api', 'acme', 1000), task('docs', 'acme', null), task('x', 'free', null)];
    const entries = [
      entry('acme', 'api', 2),
      entry('acme', 'docs', 1),
      entry('acme', null, 0.5),
      entry('free', 'x', 3),
      entry(null, null, 4),
    ];
    const result = monthAmounts(monthSummary(entries, '2026-11-01', new Date(2026, 11, 1)), projects, tasks);

    const acme = result.rows.find(r => r.projectId === 'acme')!;
    expect(acme.tasks).toEqual([
      { taskId: 'api', rate: 1000, amount: 2000 },
      { taskId: 'docs', rate: 800, amount: 800 },
      { taskId: null, rate: 800, amount: 400 },
    ]);
    expect(acme.amount).toBe(3200);
    expect(result.rows.find(r => r.projectId === 'free')).toMatchObject({ amount: null, unpricedMs: 3 * 3_600_000 });
    expect(result.rows.find(r => r.projectId === null)).toMatchObject({ amount: null, unpricedMs: 0 });
    expect(result.total).toBe(3200);
    expect(result.unpricedMs).toBe(3 * 3_600_000);
  });
});
