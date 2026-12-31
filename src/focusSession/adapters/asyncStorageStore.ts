import AsyncStorage from '@react-native-async-storage/async-storage';
import type { FocusSession } from '../../types';
import { endsAt, focusedMinutes, localDay } from '../rules';
import type { AccountSessions, ActiveSession, EndedSession, SessionStore } from '../types';

const accountKey = (userId: string) => `focus_sessions:${userId}`;

// Written by app versions that kept every account's sessions together.
const LEGACY_ACTIVE = 'focus_active_session';
const LEGACY_COMPLETED = 'focus_completed_sessions';
const LEGACY_TODAY_TOTAL = 'focus_today_total';

export function createAsyncStorageStore(newId: () => string, now: () => number): SessionStore {
  const save: SessionStore['save'] = (userId, sessions) =>
    AsyncStorage.setItem(accountKey(userId), JSON.stringify(sessions));

  return {
    save,
    async load(userId) {
      const stored =
        parse<AccountSessions>(await AsyncStorage.getItem(accountKey(userId))) ??
        { active: null, ended: [], celebrateId: null };
      return adoptLegacySessions(userId, stored);
    },
  };

  /** Moves this account's sessions out of the shared keys. Safe to repeat. */
  async function adoptLegacySessions(
    userId: string,
    stored: AccountSessions,
  ): Promise<AccountSessions> {
    const legacyEnded = parse<FocusSession[]>(await AsyncStorage.getItem(LEGACY_COMPLETED));
    const legacyActive = parse<FocusSession>(await AsyncStorage.getItem(LEGACY_ACTIVE));
    const mine = legacyEnded?.filter((s) => s.user_id === userId) ?? [];
    const activeIsMine = legacyActive?.user_id === userId;
    if (mine.length === 0 && !activeIsMine) return stored;

    const known = new Set(stored.ended.map((s) => s.id));
    const adopted: AccountSessions = {
      ...stored,
      active:
        stored.active ?? (activeIsMine ? resumeLegacy(legacyActive, legacyEnded ?? []) : null),
      ended: [...mine.filter((s) => !known.has(s.id)).map(convertLegacy), ...stored.ended],
    };

    await save(userId, adopted);
    const others = legacyEnded?.filter((s) => s.user_id !== userId) ?? [];
    if (others.length > 0) {
      await AsyncStorage.setItem(LEGACY_COMPLETED, JSON.stringify(others));
    } else {
      await AsyncStorage.removeItem(LEGACY_COMPLETED);
    }
    if (activeIsMine) await AsyncStorage.removeItem(LEGACY_ACTIVE);
    await AsyncStorage.removeItem(LEGACY_TODAY_TOTAL);
    return adopted;
  }

  /** Old versions left abandoned sessions active, so only one still in its time resumes. */
  function resumeLegacy(session: FocusSession, ended: FocusSession[]): ActiveSession | null {
    if (session.status !== 'active' || ended.some((s) => s.id === session.id)) return null;
    const active: ActiveSession = {
      id: newId(),
      startedAt: Date.parse(session.start_time),
      plannedMinutes: session.duration_minutes,
      blockedApps: session.blocked_apps ?? [],
      category: session.category,
    };
    return endsAt(active) > now() ? active : null;
  }
}

function convertLegacy(session: FocusSession): EndedSession {
  const startedAt = Date.parse(session.start_time);
  const planned = { startedAt, plannedMinutes: session.duration_minutes };
  const endedAt = session.end_time ? Date.parse(session.end_time) : endsAt(planned);
  return {
    id: session.id,
    startedAt,
    endedAt,
    plannedMinutes: session.duration_minutes,
    focusedMinutes: focusedMinutes(planned, endedAt),
    sessionDay: localDay(endedAt),
    outcome: session.status === 'completed' ? 'completed' : 'cancelled',
    blockedApps: session.blocked_apps ?? [],
    category: session.category,
    // Old versions uploaded as they saved, and did not record failures.
    uploaded: true,
  };
}

function parse<T>(value: string | null): T | null {
  if (value === null) return null;
  try {
    return JSON.parse(value) as T;
  } catch (error) {
    console.error('[focusSession] Ignoring unreadable saved sessions:', error);
    return null;
  }
}
