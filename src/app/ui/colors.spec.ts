import { Project, Task } from '@loopme/model';
import { describe, expect, it } from 'vitest';
import { projectColors, swatch, taskShades } from './colors';

const project = (id: string, color: Project['color'] = null): Project => ({
  id,
  name: id,
  color,
  hourlyRate: null,
  archived: false,
  order: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
});
const task = (id: string, projectId: string, created: number, name = id): Task => ({
  id,
  projectId,
  name,
  defaultHours: null,
  hourlyRate: null,
  archived: false,
  createdAt: new Date(created),
  updatedAt: new Date(created),
});

describe('colors', () => {
  it("uses a project's own color, else one by position by name", () => {
    const colors = projectColors([project('a'), project('b', 'red'), project('c')]);
    expect([...colors.values()]).toEqual(['blue', 'red', 'pink']);
  });

  it('keeps the fallback colors when the projects are rearranged', () => {
    const colors = projectColors([project('c'), project('b', 'red'), project('a')]);
    expect(colors.get('a')).toBe('blue');
    expect(colors.get('c')).toBe('pink');
  });

  it('gives tasks shades 1, 2, 3, 1 by creation order within each project', () => {
    const shades = taskShades([
      task('t4', 'acme', 4, 'A'),
      task('t1', 'acme', 1, 'Z'),
      task('x1', 'beta', 2),
      task('t3', 'acme', 3),
      task('t2', 'acme', 2),
    ]);
    expect(['t1', 't2', 't3', 't4'].map(id => shades.get(id))).toEqual([1, 2, 3, 1]);
    expect(shades.get('x1')).toBe(1);
  });

  it('steps shades with the theme tokens, and leaves shade 0 as the project color', () => {
    expect(swatch('blue')).toBe('var(--color-project-blue)');
    expect(swatch('blue', 1)).toBe(
      'oklch(from var(--color-project-blue) clamp(var(--shade-l-min), calc(l + var(--shade-1-l)), var(--shade-l-max)) c calc(h + var(--shade-1-h)))',
    );
    expect(swatch('red', 3)).toContain('var(--shade-3-h)');
    expect(swatch('red', 4)).toBe(swatch('red', 1));
  });
});
