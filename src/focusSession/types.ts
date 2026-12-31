/** Terms used here are defined in GLOSSARY.md. */

export interface ActiveSession {
  id: string;
  startedAt: number;
  plannedMinutes: number;
  blockedApps: string[];
  category?: string;
  reminderId?: string;
}

export interface EndedSession {
  id: string;
  startedAt: number;
  endedAt: number;
  plannedMinutes: number;
  focusedMinutes: number;
  /** Local calendar day the session ended on, as YYYY-MM-DD. */
  sessionDay: string;
  outcome: 'completed' | 'cancelled';
  blockedApps: string[];
  category?: string;
  uploaded: boolean;
}

export interface StartRequest {
  plannedMinutes: number;
  blockedApps: string[];
  category?: string;
}

export interface MissingPermissions {
  overlay: boolean;
  accessibility: boolean;
}

export type StartResult =
  | { ok: true }
  | { ok: false; reason: 'not-ready' | 'already-active' }
  | { ok: false; reason: 'permissions'; missing: MissingPermissions };

export interface FocusSessionSnapshot {
  /** False until the signed-in account's sessions have loaded. */
  ready: boolean;
  active: (ActiveSession & { endsAt: number }) | null;
  /** A Completed Session the person has not been congratulated on yet. */
  toCelebrate: EndedSession | null;
  today: { minutes: number; sessions: EndedSession[] };
  /** Completed Sessions kept on this phone, oldest first. */
  completed: EndedSession[];
}

/** Everything stored for one account, saved as a single document. */
export interface AccountSessions {
  active: ActiveSession | null;
  ended: EndedSession[];
  celebrateId: string | null;
}

// Seams. Each has a phone adapter and an in-memory adapter for tests.

export interface SessionStore {
  load(userId: string): Promise<AccountSessions>;
  save(userId: string, sessions: AccountSessions): Promise<void>;
}

export interface SessionUploads {
  /** Must be safe to repeat for the same session. Resolves false to retry later. */
  send(userId: string, session: EndedSession): Promise<boolean>;
}

export interface SessionBlocking {
  start(
    userId: string,
    sessionId: string,
    apps: string[],
  ): Promise<{ ok: true } | { ok: false; missing: MissingPermissions }>;
  /** Ends any Focus Session's blocking. Leaves a duel's blocking alone. */
  stop(): Promise<void>;
}

export interface SessionReminders {
  scheduleHalfway(plannedMinutes: number): Promise<string | null>;
  cancel(reminderId: string): Promise<void>;
}

export interface Clock {
  now(): number;
  /** Calls back once at or after the given time. Returns a cancel function. */
  wakeAt(time: number, callback: () => void): () => void;
}

export interface FocusSessionDeps {
  store: SessionStore;
  uploads: SessionUploads;
  blocking: SessionBlocking;
  reminders: SessionReminders;
  clock: Clock;
  newId: () => string;
}
