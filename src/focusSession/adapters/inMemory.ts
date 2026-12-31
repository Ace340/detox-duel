import type {
  AccountSessions,
  Clock,
  EndedSession,
  FocusSessionDeps,
  MissingPermissions,
} from '../types';

/** In-memory adapters for every seam, with controls for tests. */
export function inMemoryDeps(startTime: number) {
  let now = startTime;
  let nextId = 1;
  const wakes = new Set<{ time: number; callback: () => void }>();

  const saved = new Map<string, AccountSessions>();
  const uploaded: Array<{ userId: string; session: EndedSession }> = [];
  const controls = {
    saved,
    uploaded,
    online: true,
    missingPermissions: null as MissingPermissions | null,
    blockedApps: [] as string[],
    reminders: new Set<string>(),
    /** Moves the clock and, unless the app is closed, fires due wake-ups. */
    advanceMinutes(minutes: number, { appOpen = true } = {}) {
      now += minutes * 60_000;
      if (!appOpen) return;
      for (const wake of [...wakes]) {
        if (wake.time <= now) {
          wakes.delete(wake);
          wake.callback();
        }
      }
    },
  };

  const clock: Clock = {
    now: () => now,
    wakeAt(time, callback) {
      const wake = { time, callback };
      wakes.add(wake);
      return () => wakes.delete(wake);
    },
  };

  const deps: FocusSessionDeps = {
    clock,
    newId: () => `session-${nextId++}`,
    store: {
      load: async (userId) =>
        structuredCloneJson(saved.get(userId)) ?? { active: null, ended: [], celebrateId: null },
      save: async (userId, sessions) => {
        saved.set(userId, structuredCloneJson(sessions)!);
      },
    },
    uploads: {
      send: async (userId, session) => {
        if (!controls.online) return false;
        uploaded.push({ userId, session });
        return true;
      },
    },
    blocking: {
      start: async (_userId, _sessionId, apps) => {
        if (controls.missingPermissions) {
          return { ok: false, missing: controls.missingPermissions };
        }
        controls.blockedApps = apps;
        return { ok: true };
      },
      stop: async () => {
        controls.blockedApps = [];
      },
    },
    reminders: {
      scheduleHalfway: async () => {
        const id = `reminder-${nextId++}`;
        controls.reminders.add(id);
        return id;
      },
      cancel: async (id) => {
        controls.reminders.delete(id);
      },
    },
  };

  return { deps, controls };
}

function structuredCloneJson<T>(value: T | undefined): T | undefined {
  return value === undefined ? undefined : (JSON.parse(JSON.stringify(value)) as T);
}
