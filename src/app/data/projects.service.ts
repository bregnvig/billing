import { inject, Injectable } from '@angular/core';
import { COLLECTIONS, Project, ProjectColor, Task } from '@loopme/model';
import { addDoc, collection, doc, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { FIRESTORE } from '../firebase/firebase-data.providers';
import { PROJECT_COLORS } from '../ui/colors';
import { projectsCollection, tasksCollection } from './collections';

export type ProjectPatch = Partial<Pick<Project, 'name' | 'color' | 'hourlyRate' | 'archived'>>;
export type TaskPatch = Partial<Pick<Task, 'name' | 'defaultHours' | 'hourlyRate' | 'archived'>>;

/** Writes to projects and tasks. Read them from `LiveCatalog`.
 * Provided on the lazy shell route (it needs FIRESTORE, which only exists there).
 */
@Injectable()
export class ProjectsService {
  readonly #db = inject(FIRESTORE);

  /**
   * Creates a project with the first palette color not used yet (cycling when all are). Once the
   * projects have been rearranged it goes last; before that it just sorts in by name.
   */
  readonly createProject = async (name: string, existing: readonly Project[]): Promise<Project> => {
    const used = new Set(existing.map(p => p.color));
    const color: ProjectColor = PROJECT_COLORS.find(c => !used.has(c)) ?? PROJECT_COLORS[existing.length % PROJECT_COLORS.length];
    const orders = existing.flatMap(p => (p.order === null ? [] : [p.order]));
    const order = orders.length ? Math.max(...orders) + 1 : null;
    const now = new Date();
    const project: Project = { id: '', name: name.trim(), color, hourlyRate: null, archived: false, order, createdAt: now, updatedAt: now };
    const ref = await addDoc(projectsCollection(this.#db), project);
    return { ...project, id: ref.id };
  };

  readonly updateProject = (id: string, patch: ProjectPatch): Promise<void> =>
    updateDoc(doc(collection(this.#db, COLLECTIONS.projects), id), {
      ...patch,
      ...(patch.name !== undefined && { name: patch.name.trim() }),
      updatedAt: serverTimestamp(),
    });

  /** Saves `ids` as the projects' order (0 first), writing only the ones whose position changed. */
  readonly reorderProjects = (ids: readonly string[], projects: readonly Project[]): Promise<void> => {
    const batch = writeBatch(this.#db);
    const current = new Map(projects.map(p => [p.id, p.order]));
    ids.forEach((id, order) => {
      if (current.get(id) !== order)
        batch.update(doc(collection(this.#db, COLLECTIONS.projects), id), { order, updatedAt: serverTimestamp() });
    });
    return batch.commit();
  };

  readonly createTask = async (
    projectId: string,
    { name, defaultHours, hourlyRate }: Pick<Task, 'name' | 'defaultHours' | 'hourlyRate'>,
  ): Promise<Task> => {
    const now = new Date();
    const task: Task = { id: '', projectId, name: name.trim(), defaultHours, hourlyRate, archived: false, createdAt: now, updatedAt: now };
    const ref = await addDoc(tasksCollection(this.#db), task);
    return { ...task, id: ref.id };
  };

  readonly updateTask = (id: string, patch: TaskPatch): Promise<void> =>
    updateDoc(doc(collection(this.#db, COLLECTIONS.tasks), id), {
      ...patch,
      ...(patch.name !== undefined && { name: patch.name.trim() }),
      updatedAt: serverTimestamp(),
    });
}
