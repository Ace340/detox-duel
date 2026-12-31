import { endsAt, endSession, focusedMinutes, localDay, MINIMUM_FOCUSED_MINUTES, totalMinutes } from './rules';
import type {
  AccountSessions,
  ActiveSession,
  EndedSession,
  FocusSessionDeps,
  FocusSessionSnapshot,
  StartRequest,
  StartResult,
} from './types';

const MAX_KEPT_SESSIONS = 100;

export interface FocusSessions {
  /** Switches to an account's sessions, or to none when signed out. */
  open(userId: string | null): Promise<void>;
  start(request: StartRequest): Promise<StartResult>;
  /** Ends the active session, with credit if it has enough Focused Minutes. */
  finish(): EndedSession | null;
  /** Ends the active session without credit. Resolves once its apps are unblocked. */
  cancel(): Promise<void>;
  /** What finishing right now would earn. */
  previewFinish(): { focusedMinutes: number; earnsCredit: boolean };
  /** Marks the celebration as seen. */
  acknowledge(): void;
  /** Catches up after the app was in the background, and retries uploads. */
  refresh(): void;
  getSnapshot(): FocusSessionSnapshot;
  subscribe(listener: () => void): () => void;
}

export function createFocusSessions(deps: FocusSessionDeps): FocusSessions {
  const { store, uploads, blocking, reminders, clock, newId } = deps;

  let userId: string | null = null;
  /** Null until the account has loaded. Replaced, never mutated. */
  let data: AccountSessions | null = null;
  let snapshot = buildSnapshot(data, clock.now());
  let starting = false;
  let cancelWake = () => {};
  const listeners = new Set<() => void>();

  const saves = createQueue();
  // Blocking calls run in order, so a slow start can never undo a later stop.
  const blockingCalls = createQueue();
  let uploading = false;

  function publish() {
    snapshot = buildSnapshot(data, clock.now());
    listeners.forEach((listener) => listener());
  }

  function commit(next: AccountSessions): Promise<void> {
    const owner = userId!;
    data = next;
    publish();
    return saves(() => store.save(owner, next)).catch(logFailure('save sessions'));
  }

  function watchForEnd() {
    cancelWake();
    cancelWake = data?.active
      ? clock.wakeAt(endsAt(data.active), completeIfDue)
      : () => {};
  }

  function completeIfDue() {
    if (data?.active && clock.now() >= endsAt(data.active)) end('finish');
  }

  function end(intent: 'finish' | 'cancel'): { ended: EndedSession; settled: Promise<unknown> } | null {
    if (!data?.active) return null;
    const { active } = data;
    const ended = endSession(active, clock.now(), intent);
    const saved = commit({
      active: null,
      ended: trim([...data.ended, ended]),
      celebrateId: ended.outcome === 'completed' ? ended.id : data.celebrateId,
    });
    watchForEnd();
    const settled = Promise.all([
      saved,
      stopBlocking(active),
      active.reminderId ? cancelReminder(active.reminderId) : undefined,
    ]);
    void uploadPending();
    return { ended, settled };
  }

  async function stopBlocking(session: ActiveSession) {
    if (session.blockedApps.length === 0) return;
    await blockingCalls(() => blocking.stop()).catch(logFailure('stop blocking'));
  }

  async function startBlocking(owner: string, id: string, apps: string[]) {
    if (apps.length === 0) return { ok: true } as const;
    try {
      return await blockingCalls(() => blocking.start(owner, id, apps));
    } catch (error) {
      // The timer is still useful when blocking is unavailable.
      logFailure('start blocking')(error);
      return { ok: true } as const;
    }
  }

  function cancelReminder(id: string) {
    return reminders.cancel(id).catch(logFailure('cancel reminder'));
  }

  async function scheduleReminder(session: ActiveSession) {
    const reminderId = await reminders
      .scheduleHalfway(session.plannedMinutes)
      .catch(logFailure('schedule reminder'));
    if (!reminderId) return;
    if (data?.active?.id === session.id) {
      await commit({ ...data, active: { ...data.active, reminderId } });
    } else {
      await cancelReminder(reminderId);
    }
  }

  async function uploadPending() {
    if (uploading) return;
    uploading = true;
    const attempted = new Set<string>();
    try {
      for (;;) {
        const owner = userId;
        const next = data?.ended.find((s) => !s.uploaded && !attempted.has(s.id));
        if (!owner || !next) return;
        attempted.add(next.id);
        const sent = await uploads.send(owner, next).catch(logFailure('upload session'));
        // After an account switch the session stays pending; sending it again is safe.
        if (sent && data && userId === owner) {
          void commit({
            ...data,
            ended: trim(data.ended.map((s) => (s.id === next.id ? { ...s, uploaded: true } : s))),
          });
        }
      }
    } finally {
      uploading = false;
    }
  }

  async function open(nextUserId: string | null) {
    if (nextUserId === userId && data) return refresh();

    const previous = data?.active;
    userId = nextUserId;
    data = null;
    watchForEnd();
    publish();
    if (previous) await stopBlocking(previous);
    if (!nextUserId) return;

    let loaded: AccountSessions;
    try {
      // Wait for pending saves so a quick sign-out and back in reads the latest.
      loaded = await saves(() => store.load(nextUserId));
    } catch (error) {
      // Stay not-ready rather than risk overwriting sessions we could not read.
      logFailure('load sessions')(error);
      return;
    }
    if (userId !== nextUserId || data) return;

    data = loaded;
    publish();
    completeIfDue();
    if (data.active) {
      watchForEnd();
      void startBlocking(nextUserId, data.active.id, data.active.blockedApps);
    } else {
      // The app may have closed after a session ended but before it unblocked.
      void blockingCalls(() => blocking.stop()).catch(logFailure('stop blocking'));
    }
    void uploadPending();
  }

  function refresh() {
    if (!data) {
      if (userId) void open(userId);
      return;
    }
    completeIfDue();
    publish();
    void uploadPending();
  }

  return {
    open,
    refresh,

    async start(request) {
      completeIfDue();
      const owner = userId;
      if (!owner || !data) return { ok: false, reason: 'not-ready' };
      if (data.active || starting) return { ok: false, reason: 'already-active' };

      starting = true;
      try {
        const id = newId();
        const blocked = await startBlocking(owner, id, request.blockedApps);
        if (!blocked.ok) return { ok: false, reason: 'permissions', missing: blocked.missing };

        const active: ActiveSession = { id, startedAt: clock.now(), ...request };
        if (userId !== owner || !data) {
          await stopBlocking(active);
          return { ok: false, reason: 'not-ready' };
        }
        // Starting again also dismisses a celebration that was never opened.
        const saved = commit({ ...data, active, celebrateId: null });
        watchForEnd();
        void scheduleReminder(active);
        await saved;
        return { ok: true };
      } finally {
        starting = false;
      }
    },

    finish: () => end('finish')?.ended ?? null,

    async cancel() {
      completeIfDue();
      await end('cancel')?.settled;
    },

    previewFinish() {
      const minutes = data?.active ? focusedMinutes(data.active, clock.now()) : 0;
      return { focusedMinutes: minutes, earnsCredit: minutes >= MINIMUM_FOCUSED_MINUTES };
    },

    acknowledge() {
      if (data?.celebrateId) void commit({ ...data, celebrateId: null });
    },

    getSnapshot: () => snapshot,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function buildSnapshot(data: AccountSessions | null, now: number): FocusSessionSnapshot {
  const completed = data?.ended.filter((s) => s.outcome === 'completed') ?? [];
  const today = completed.filter((s) => s.sessionDay === localDay(now));
  return {
    ready: data !== null,
    active: data?.active ? { ...data.active, endsAt: endsAt(data.active) } : null,
    toCelebrate: completed.find((s) => s.id === data?.celebrateId) ?? null,
    today: { minutes: totalMinutes(today), sessions: today },
    completed,
  };
}

/** Drops the oldest sessions over the limit, but never one still waiting to upload. */
function trim(ended: EndedSession[]): EndedSession[] {
  let excess = ended.length - MAX_KEPT_SESSIONS;
  if (excess <= 0) return ended;
  return ended.filter((session) => !(session.uploaded && excess-- > 0));
}

function createQueue() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const result = last.then(task);
    last = result.catch(() => {});
    return result;
  };
}

function logFailure(action: string) {
  return (error: unknown): undefined => {
    console.error(`[focusSession] Failed to ${action}:`, error);
    return undefined;
  };
}
