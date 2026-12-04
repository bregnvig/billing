import { Project, ProjectColor, Task } from '@loopme/model';

/** The palette keys, in the order projects without a color get them (by position). */
export const PROJECT_COLORS: readonly ProjectColor[] = ['blue', 'orange', 'pink', 'brown', 'green', 'purple', 'yellow', 'red'];

/**
 * Task shades step the project color in oklch: 1 = darker, 2 = lighter and hue +25°, 3 = a bit
 * darker and hue -25°. The steps and the lightness limits are theme tokens (`--shade-*` in
 * styles.scss), clamped so every shade keeps at least 3:1 against the surface in both themes.
 */
const SHADES = 3;

/**
 * Each project's palette key: its own, or one by its position by name, so rearranging the
 * projects doesn't change the colors of those without one.
 */
export const projectColors = (projects: readonly Project[]): Map<string, ProjectColor> => {
  const byName = [...projects].sort((a, b) => a.name.localeCompare(b.name));
  return new Map(byName.map((p, i) => [p.id, p.color ?? PROJECT_COLORS[i % PROJECT_COLORS.length]]));
};

/**
 * Each task's shade of its project's color: 1, 2, 3, 1, … by creation order within the project,
 * so renaming or archiving a task doesn't change the others. Shade 0 is the project itself.
 */
export const taskShades = (tasks: readonly Task[]): Map<string, number> => {
  const shades = new Map<string, number>();
  const count = new Map<string, number>();
  const byAge = [...tasks].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
  for (const task of byAge) {
    const n = count.get(task.projectId) ?? 0;
    shades.set(task.id, (n % SHADES) + 1);
    count.set(task.projectId, n + 1);
  }
  return shades;
};

/** The CSS color for a palette key and shade (0 = the project color). */
export const swatch = (color: ProjectColor, shade = 0): string => {
  if (!shade) return `var(--color-project-${color})`;
  const n = ((shade - 1) % SHADES) + 1;
  return (
    `oklch(from var(--color-project-${color}) ` +
    `clamp(var(--shade-l-min), calc(l + var(--shade-${n}-l)), var(--shade-l-max)) c calc(h + var(--shade-${n}-h)))`
  );
};
