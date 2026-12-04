import { afterNextRender, Component, computed, effect, ElementRef, inject, Injector, input, signal, viewChildren } from '@angular/core';
import { moveProject, parseRate, Project, projectNameProblem, ProjectColor, rateProblem, RepoRule, Task } from '@loopme/model';
import { TranslatePipe } from '@ngx-translate/core';
import { ProjectsService } from '../data/projects.service';
import { LanguageService } from '../i18n/language.service';
import { formatClock } from '../ui/clock-time';
import { formatAmount, formatRateInput } from '../ui/format';
import { PROJECT_COLORS, taskShades } from '../ui/colors';
import { Marker } from '../ui/marker';
import { ToastService } from '../ui/toast.service';
import { RepoRules } from './repo-rules';
import { TaskForm, TaskFormValue } from './task-form';

/** One project: rename, color, hourly rate, archive, its tasks and its GitHub repos. Archive and restore offer Undo. */
@Component({
  selector: 'app-project-card',
  imports: [TranslatePipe, Marker, TaskForm, RepoRules],
  templateUrl: './project-card.html',
  host: { class: 'block rounded-lg border border-line bg-surface p-6' },
})
export class ProjectCard {
  readonly project = input.required<Project>();
  /** The color to show (falls back to one by position when the project has none). */
  readonly color = input.required<ProjectColor>();
  readonly projects = input.required<Project[]>();
  readonly tasks = input.required<Task[]>();
  /** All repo → project/task rules. */
  readonly repoRules = input.required<RepoRule[]>();

  readonly #service = inject(ProjectsService);
  readonly #toasts = inject(ToastService);
  readonly #locale = inject(LanguageService).locale;
  readonly #injector = inject(Injector);

  protected readonly colors = PROJECT_COLORS;
  /** Each task's shade of the project color, shown next to its name. */
  protected readonly shades = computed(() => taskShades(this.tasks()));
  protected readonly clock = formatClock;
  protected readonly renaming = signal(false);
  protected readonly name = signal('');
  /** `'new'`, a task id being edited, or null. */
  protected readonly taskForm = signal<string | null>(null);
  protected readonly showArchivedTasks = signal(false);
  protected readonly busy = signal(false);
  /** Translation key. */
  protected readonly error = signal<string | null>(null);

  protected readonly ownTasks = computed(() => this.tasks().filter(t => t.projectId === this.project().id));
  protected readonly activeTasks = computed(() => this.ownTasks().filter(t => !t.archived));
  protected readonly archivedTasks = computed(() => this.ownTasks().filter(t => t.archived));
  /** Active projects' ids in the shown order; only active projects are rearranged. */
  readonly #activeIds = computed(() =>
    this.projects()
      .filter(p => !p.archived)
      .map(p => p.id),
  );
  /** The move up / move down buttons, with whether each can move from where the project is. */
  protected readonly moves = computed(() => {
    const ids = this.#activeIds();
    const at = ids.indexOf(this.project().id);
    return [
      { step: -1 as const, icon: 'arrow_upward', label: 'projects.moveUp', disabled: at <= 0 },
      { step: 1 as const, icon: 'arrow_downward', label: 'projects.moveDown', disabled: at < 0 || at >= ids.length - 1 },
    ];
  });
  protected readonly moveButtons = viewChildren<ElementRef<HTMLButtonElement>>('moveButton');
  protected readonly nameProblem = computed(() => projectNameProblem(this.name(), this.projects(), this.project().id));

  /** The stored rate as field text. A computed, so saving another field doesn't reset what's typed. */
  readonly #storedRate = computed(() => formatRateInput(this.project().hourlyRate, this.#locale()));
  /** The rate field's text; follows the stored rate (and language) until edited. */
  protected readonly rate = signal('');
  protected readonly rateLeft = signal(false);
  protected readonly rateError = computed(() => rateProblem(this.rate()));
  protected readonly rateChanged = computed(() => !this.rateError() && parseRate(this.rate()) !== this.project().hourlyRate);

  /** `DKK 850.00` for a task's own rate. */
  protected readonly amount = (value: number): string => formatAmount(value, this.#locale());

  constructor() {
    effect(() => {
      this.rate.set(this.#storedRate());
      this.rateLeft.set(false);
    });
  }

  protected readonly startRename = (): void => {
    this.name.set(this.project().name);
    this.renaming.set(true);
  };

  readonly #run = async (action: () => Promise<unknown>): Promise<boolean> => {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
      return true;
    } catch {
      this.error.set('projects.errors.save');
      return false;
    } finally {
      this.busy.set(false);
    }
  };

  protected readonly saveName = async (event: Event): Promise<void> => {
    event.preventDefault();
    if (this.nameProblem() || this.busy()) return;
    if (await this.#run(() => this.#service.updateProject(this.project().id, { name: this.name() }))) this.renaming.set(false);
  };

  protected readonly setColor = (color: ProjectColor): Promise<boolean> =>
    this.#run(() => this.#service.updateProject(this.project().id, { color }));

  protected readonly saveRate = async (event: Event): Promise<void> => {
    event.preventDefault();
    this.rateLeft.set(true);
    if (this.rateError() || this.busy() || !this.rateChanged()) return;
    await this.#run(() => this.#service.updateProject(this.project().id, { hourlyRate: parseRate(this.rate()) }));
  };

  protected readonly resetRate = (): void => {
    this.rate.set(this.#storedRate());
    this.rateLeft.set(false);
  };

  protected readonly setArchived = async (archived: boolean): Promise<void> => {
    const { id, name } = this.project();
    if (await this.#run(() => this.#service.updateProject(id, { archived }))) {
      this.#toasts.show({
        message: archived ? 'projects.archivedToast' : 'projects.restoredToast',
        params: { name },
        actionLabel: 'weekView.undo',
        action: () => this.#service.updateProject(id, { archived: !archived }),
      });
    }
  };

  /**
   * Moves the project one step up or down. Archived ones keep their place after the active ones.
   * Focus stays on the arrow (or the other one, once this end is reached) after the list re-renders.
   */
  protected readonly move = async (step: -1 | 1): Promise<void> => {
    const ids = moveProject(this.#activeIds(), this.project().id, step);
    const archived = this.projects()
      .filter(p => p.archived)
      .map(p => p.id);
    if (await this.#run(() => this.#service.reorderProjects([...ids, ...archived], this.projects()))) {
      afterNextRender(
        () => {
          const [up, down] = this.moveButtons().map(b => b.nativeElement);
          const wanted = step < 0 ? up : down;
          (wanted?.disabled ? (step < 0 ? down : up) : wanted)?.focus();
        },
        { injector: this.#injector },
      );
    }
  };

  protected readonly saveTask = async (value: TaskFormValue): Promise<void> => {
    const editing = this.taskForm();
    const ok = await this.#run(() =>
      editing && editing !== 'new' ? this.#service.updateTask(editing, value) : this.#service.createTask(this.project().id, value),
    );
    if (ok) this.taskForm.set(null);
  };

  protected readonly setTaskArchived = async (task: Task, archived: boolean): Promise<void> => {
    if (await this.#run(() => this.#service.updateTask(task.id, { archived }))) {
      this.#toasts.show({
        message: archived ? 'projects.archivedToast' : 'projects.restoredToast',
        params: { name: task.name },
        actionLabel: 'weekView.undo',
        action: () => this.#service.updateTask(task.id, { archived: !archived }),
      });
    }
  };
}
