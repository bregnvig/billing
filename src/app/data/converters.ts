import { DocumentData, FirestoreDataConverter, QueryDocumentSnapshot, SnapshotOptions, Timestamp } from 'firebase/firestore';
import { CommitDay, DefaultHours, Device, IsoDate, Period, Project, RepoRule, Task, TimeEntry } from '@loopme/model';

const toTimestamp = (d: Date | null) => (d ? Timestamp.fromDate(d) : null);
const toDate = (t: unknown) => (t instanceof Timestamp ? t.toDate() : null);

const auditToFirestore = (m: { createdAt: Date; updatedAt: Date }) => ({
  createdAt: Timestamp.fromDate(m.createdAt),
  updatedAt: Timestamp.fromDate(m.updatedAt),
});
const auditFromFirestore = (data: DocumentData) => ({
  createdAt: toDate(data['createdAt'])!,
  updatedAt: toDate(data['updatedAt'])!,
});

/** Older documents have no rate. */
const rateFromFirestore = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export const projectConverter: FirestoreDataConverter<Project> = {
  toFirestore: ({ id: _id, ...p }: Project): DocumentData => ({ ...p, ...auditToFirestore(p) }),
  fromFirestore: (snapshot: QueryDocumentSnapshot, options?: SnapshotOptions): Project => {
    const data = snapshot.data(options);
    return {
      id: snapshot.id,
      name: data['name'],
      color: data['color'] ?? null,
      hourlyRate: rateFromFirestore(data['hourlyRate']),
      archived: data['archived'] ?? false,
      // Older documents have no order.
      order: typeof data['order'] === 'number' ? data['order'] : null,
      ...auditFromFirestore(data),
    };
  },
};

export const taskConverter: FirestoreDataConverter<Task> = {
  toFirestore: ({ id: _id, ...t }: Task): DocumentData => ({ ...t, ...auditToFirestore(t) }),
  fromFirestore: (snapshot: QueryDocumentSnapshot, options?: SnapshotOptions): Task => {
    const data = snapshot.data(options);
    return {
      id: snapshot.id,
      projectId: data['projectId'],
      name: data['name'],
      defaultHours: isDefaultHours(data['defaultHours']) ? data['defaultHours'] : null,
      hourlyRate: rateFromFirestore(data['hourlyRate']),
      archived: data['archived'] ?? false,
      ...auditFromFirestore(data),
    };
  },
};

const isDefaultHours = (v: unknown): v is DefaultHours =>
  !!v && typeof (v as DefaultHours).start === 'number' && typeof (v as DefaultHours).end === 'number';

export const periodToFirestore = (p: Period): DocumentData => ({
  id: p.id,
  start: Timestamp.fromDate(p.start),
  end: toTimestamp(p.end),
  type: p.type,
  source: p.source,
  ...(p.assignedBy && { assignedBy: p.assignedBy }),
});

const periodFromFirestore = (data: DocumentData): Period => ({
  id: data['id'],
  start: toDate(data['start'])!,
  end: toDate(data['end']),
  type: data['type'] ?? 'work',
  source: data['source'],
  ...(data['assignedBy'] === 'commits' && { assignedBy: 'commits' as const }),
});

export const timeEntryConverter: FirestoreDataConverter<TimeEntry> = {
  toFirestore: ({ id: _id, ...e }: TimeEntry): DocumentData => ({
    ...e,
    periods: e.periods.map(periodToFirestore),
    ...auditToFirestore(e),
  }),
  fromFirestore: (snapshot: QueryDocumentSnapshot, options?: SnapshotOptions): TimeEntry => {
    const data = snapshot.data(options);
    const periods = ((data['periods'] ?? []) as DocumentData[])
      .map(periodFromFirestore)
      .sort((a, b) => a.start.getTime() - b.start.getTime());
    return {
      id: snapshot.id,
      date: data['date'],
      projectId: data['projectId'] ?? null,
      taskId: data['taskId'] ?? null,
      periods,
      note: data['note'] ?? null,
      ...auditFromFirestore(data),
    };
  },
};

/** Devices are written only by Cloud Functions, so this converter only reads. */
export const deviceConverter: FirestoreDataConverter<Device> = {
  toFirestore: (): DocumentData => {
    throw new Error('Devices are managed by Cloud Functions (createDevice / revokeDevice).');
  },
  fromFirestore: (snapshot: QueryDocumentSnapshot, options?: SnapshotOptions): Device => {
    const data = snapshot.data(options);
    return {
      id: snapshot.id,
      name: data['name'],
      createdAt: toDate(data['createdAt']) ?? new Date(),
      lastSeenAt: toDate(data['lastSeenAt']),
      revokedAt: toDate(data['revokedAt']),
    };
  },
};

export const repoRuleConverter: FirestoreDataConverter<RepoRule> = {
  toFirestore: ({ id: _id, ...r }: RepoRule): DocumentData => ({ ...r, ...auditToFirestore(r) }),
  fromFirestore: (snapshot: QueryDocumentSnapshot, options?: SnapshotOptions): RepoRule => {
    const data = snapshot.data(options);
    return {
      id: snapshot.id,
      repo: data['repo'],
      projectId: data['projectId'],
      taskId: data['taskId'] ?? null,
      ...auditFromFirestore(data),
    };
  },
};

/** Commit days are written only by Cloud Functions (`assignFromCommits`), so this converter only reads. */
export const commitDayConverter: FirestoreDataConverter<CommitDay> = {
  toFirestore: (): DocumentData => {
    throw new Error('Commit days are written by Cloud Functions (assignFromCommits).');
  },
  fromFirestore: (snapshot: QueryDocumentSnapshot, options?: SnapshotOptions): CommitDay => {
    const data = snapshot.data(options);
    return {
      id: snapshot.id as IsoDate,
      commits: ((data['commits'] ?? []) as DocumentData[]).map(c => ({ repo: c['repo'], sha: c['sha'], at: toDate(c['at'])! })),
      fetchedAt: toDate(data['fetchedAt']) ?? new Date(),
    };
  },
};
