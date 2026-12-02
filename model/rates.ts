/** Hourly rates (DKK) on projects and tasks, and what the worked time is worth. Pure. */
import type { Project, Task } from './entities';
import type { MonthSummary } from './summary';

/** Highest rate accepted, a guard against typos. */
export const RATE_MAX = 100_000;

export type RateProblem = 'format' | 'tooHigh';

const RATE_PATTERN = /^\d+([.,]\d{1,2})?$/;

/** Problem with a typed rate, or null. Empty is fine (no rate). Accepts `850`, `850,5`, `850.50`. */
export const rateProblem = (text: string): RateProblem | null => {
  const value = text.trim();
  if (!value) return null;
  if (!RATE_PATTERN.test(value)) return 'format';
  return Number(value.replace(',', '.')) > RATE_MAX ? 'tooHigh' : null;
};

/** The typed rate as a number, or null when empty or invalid. */
export const parseRate = (text: string): number | null =>
  text.trim() && !rateProblem(text) ? Number(text.trim().replace(',', '.')) : null;

/** A task's own rate wins; otherwise the project's. */
export const effectiveRate = (project: Pick<Project, 'hourlyRate'> | undefined, task?: Pick<Task, 'hourlyRate'>): number | null =>
  task?.hourlyRate ?? project?.hourlyRate ?? null;

/**
 * What `ms` of work is worth at `rate`, rounded to øre. Counts whole minutes, like the durations
 * shown next to it (`formatDuration`), so 7:30 at 800 is always exactly 6000.
 */
export const amountFor = (ms: number, rate: number): number => Math.round((Math.floor(Math.max(0, ms) / 60_000) * rate * 100) / 60) / 100;

export interface TaskAmount {
  taskId: string | null;
  rate: number | null;
  /** `null` when there is no rate. */
  amount: number | null;
}

export interface ProjectAmount {
  projectId: string | null;
  tasks: TaskAmount[];
  /** Sum of the priced tasks; `null` when none is priced (and always for unassigned). */
  amount: number | null;
  /** Worked time without a rate. */
  unpricedMs: number;
}

export interface MonthAmounts {
  /** Same order as `MonthSummary.rows`. */
  rows: ProjectAmount[];
  total: number;
  /** Assigned time without a rate (unassigned time isn't counted here). */
  unpricedMs: number;
}

/** Prices a month: each project/task row at its effective rate. */
export const monthAmounts = (summary: MonthSummary, projects: readonly Project[], tasks: readonly Task[]): MonthAmounts => {
  const projectById = new Map(projects.map(p => [p.id, p]));
  const taskById = new Map(tasks.map(t => [t.id, t]));
  const rows = summary.rows.map((row): ProjectAmount => {
    if (row.projectId === null) return { projectId: null, tasks: [], amount: null, unpricedMs: 0 };
    const project = projectById.get(row.projectId);
    const priced = row.tasks.map((t): TaskAmount & { ms: number } => {
      const rate = effectiveRate(project, t.taskId ? taskById.get(t.taskId) : undefined);
      return { taskId: t.taskId, rate, amount: rate === null ? null : amountFor(t.total, rate), ms: t.total };
    });
    const amounts = priced.flatMap(t => (t.amount === null ? [] : [t.amount]));
    return {
      projectId: row.projectId,
      tasks: priced.map(({ ms: _ms, ...t }) => t),
      amount: amounts.length ? Math.round(amounts.reduce((a, b) => a + b, 0) * 100) / 100 : null,
      unpricedMs: priced.filter(t => t.amount === null).reduce((sum, t) => sum + t.ms, 0),
    };
  });
  return {
    rows,
    total: Math.round(rows.reduce((sum, r) => sum + (r.amount ?? 0), 0) * 100) / 100,
    unpricedMs: rows.reduce((sum, r) => sum + r.unpricedMs, 0),
  };
};
