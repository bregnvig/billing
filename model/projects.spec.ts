import { describe, expect, it } from 'vitest';
import type { Project, Task } from './entities';
import { defaultHoursProblem, moveProject, projectNameProblem, sortProjects, taskNameProblem, toDefaultHours } from './projects';

const audit = { archived: false, createdAt: new Date(0), updatedAt: new Date(0) };
const projects: Project[] = [{ id: 'a', name: 'Acme', color: 'blue', hourlyRate: null, order: null, ...audit }];
const tasks: Task[] = [{ id: 't', projectId: 'a', name: 'API', defaultHours: null, hourlyRate: null, ...audit }];

describe('project and task validation', () => {
  it('requires a name of at most 60 characters', () => {
    expect(projectNameProblem('  ', projects)).toBe('required');
    expect(projectNameProblem('x'.repeat(61), projects)).toBe('tooLong');
    expect(projectNameProblem('Billing', projects)).toBeNull();
  });

  it('refuses duplicate names, ignoring case and spaces, except for the item itself', () => {
    expect(projectNameProblem(' acme ', projects)).toBe('duplicate');
    expect(projectNameProblem('ACME', projects, 'a')).toBeNull();
    expect(taskNameProblem('api', 'a', tasks)).toBe('duplicate');
    expect(taskNameProblem('api', 'other-project', tasks)).toBeNull();
    expect(taskNameProblem('API', 'a', tasks, 't')).toBeNull();
  });

  it('accepts no default hours, or both ends with the end after the start', () => {
    expect(defaultHoursProblem(null, null)).toBeNull();
    expect(defaultHoursProblem(480, null)).toBe('incomplete');
    expect(defaultHoursProblem(960, 480)).toBe('endBeforeStart');
    expect(defaultHoursProblem(480, 960)).toBeNull();
    expect(toDefaultHours(480, 960)).toEqual({ start: 480, end: 960 });
    expect(toDefaultHours(null, null)).toBeNull();
  });

  it('sorts placed projects by order, then the rest by name', () => {
    const p = (name: string, order: number | null) => ({ name, order });
    expect(sortProjects([p('Zeta', null), p('Lund', 1), p('Alpha', null), p('NES', 0)]).map(x => x.name)).toEqual([
      'NES',
      'Lund',
      'Alpha',
      'Zeta',
    ]);
  });

  it('moves a project one step, and not past either end', () => {
    expect(moveProject(['a', 'b', 'c'], 'c', -1)).toEqual(['a', 'c', 'b']);
    expect(moveProject(['a', 'b', 'c'], 'a', 1)).toEqual(['b', 'a', 'c']);
    expect(moveProject(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c']);
    expect(moveProject(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c']);
  });
});
