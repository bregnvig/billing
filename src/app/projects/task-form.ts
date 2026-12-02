import { afterNextRender, Component, computed, ElementRef, inject, input, OnInit, output, signal, viewChild } from '@angular/core';
import { form, FormField, validate } from '@angular/forms/signals';
import { DefaultHours, defaultHoursProblem, parseRate, rateProblem, Task, taskNameProblem, toDefaultHours } from '@loopme/model';
import { TranslatePipe } from '@ngx-translate/core';
import { LanguageService } from '../i18n/language.service';
import { formatClock, parseClock } from '../ui/clock-time';
import { formatRateInput } from '../ui/format';

export interface TaskFormValue {
  name: string;
  defaultHours: DefaultHours | null;
  /** `null` = use the project's rate. */
  hourlyRate: number | null;
}

/** Inline form to add or edit a task: name, optional default hours (pre-fill for manual periods) and optional hourly rate. */
@Component({
  selector: 'app-task-form',
  imports: [FormField, TranslatePipe],
  templateUrl: './task-form.html',
  host: { class: 'block' },
})
export class TaskForm implements OnInit {
  readonly projectId = input.required<string>();
  /** All tasks, for the duplicate-name check. */
  readonly tasks = input.required<Task[]>();
  /** The task being edited; omit to add a new one. */
  readonly task = input<Task>();
  /** Shown as the rate field's placeholder: what an empty rate falls back to. */
  readonly projectRate = input<number | null>(null);
  readonly busy = input(false);
  readonly saved = output<TaskFormValue>();
  readonly cancelled = output<void>();

  readonly #locale = inject(LanguageService).locale;
  protected readonly ratePlaceholder = computed(() => formatRateInput(this.projectRate(), this.#locale()));

  readonly #model = signal({ name: '', start: '', end: '', rate: '' });
  protected readonly fields = form(this.#model, path => {
    validate(path.name, ({ value }) => {
      const problem = taskNameProblem(value(), this.projectId(), this.tasks(), this.task()?.id);
      return problem ? { kind: problem, message: `projects.errors.name.${problem}` } : null;
    });
    validate(path.start, ({ value }) =>
      value() && parseClock(value()) === null ? { kind: 'format', message: 'projects.errors.format' } : null,
    );
    validate(path.end, ({ value, valueOf }) => {
      if (value() && parseClock(value()) === null) return { kind: 'format', message: 'projects.errors.format' };
      const start = valueOf(path.start) ? parseClock(valueOf(path.start)) : null;
      const end = value() ? parseClock(value()) : null;
      const problem = defaultHoursProblem(start, end);
      return problem ? { kind: problem, message: `projects.errors.hours.${problem}` } : null;
    });
    validate(path.rate, ({ value }) => {
      const problem = rateProblem(value());
      return problem ? { kind: problem, message: `projects.errors.rate.${problem}` } : null;
    });
  });

  protected readonly nameInput = viewChild.required<ElementRef<HTMLInputElement>>('nameInput');

  constructor() {
    afterNextRender(() => this.nameInput().nativeElement.focus());
  }

  ngOnInit(): void {
    const task = this.task();
    if (task) {
      this.#model.set({
        name: task.name,
        start: task.defaultHours ? formatClock(task.defaultHours.start) : '',
        end: task.defaultHours ? formatClock(task.defaultHours.end) : '',
        rate: formatRateInput(task.hourlyRate, this.#locale()),
      });
    }
  }

  /** On blur: `830` → `08:30`. */
  protected readonly normalize = (field: 'start' | 'end'): void => {
    const minutes = parseClock(this.#model()[field]);
    if (minutes !== null) this.#model.update(m => ({ ...m, [field]: formatClock(minutes) }));
  };

  protected readonly submit = (event: Event): void => {
    event.preventDefault();
    this.fields.name().markAsTouched();
    this.fields.end().markAsTouched();
    this.fields.rate().markAsTouched();
    if (!this.fields().valid() || this.busy()) return;
    const { name, start, end, rate } = this.#model();
    this.saved.emit({
      name,
      defaultHours: toDefaultHours(start ? parseClock(start) : null, end ? parseClock(end) : null),
      hourlyRate: parseRate(rate),
    });
  };

  protected readonly onKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.cancelled.emit();
    }
  };
}
