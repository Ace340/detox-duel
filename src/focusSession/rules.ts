import type { ActiveSession, EndedSession } from './types';

export const MINIMUM_FOCUSED_MINUTES = 5;
const MINUTE = 60_000;

export function endsAt(session: Pick<ActiveSession, 'startedAt' | 'plannedMinutes'>): number {
  return session.startedAt + session.plannedMinutes * MINUTE;
}

export function focusedMinutes(
  session: Pick<ActiveSession, 'startedAt' | 'plannedMinutes'>,
  endedAt: number,
): number {
  const elapsed = Math.floor((endedAt - session.startedAt) / MINUTE);
  return Math.min(session.plannedMinutes, Math.max(0, elapsed));
}

/** Local calendar day as YYYY-MM-DD. */
export function localDay(time: number): string {
  const date = new Date(time);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function endSession(
  session: ActiveSession,
  time: number,
  intent: 'finish' | 'cancel',
): EndedSession {
  // Time that passes after the timer runs out is not part of the session.
  const endedAt = Math.min(time, endsAt(session));
  const minutes = focusedMinutes(session, endedAt);
  return {
    id: session.id,
    startedAt: session.startedAt,
    endedAt,
    plannedMinutes: session.plannedMinutes,
    focusedMinutes: minutes,
    sessionDay: localDay(endedAt),
    outcome:
      intent === 'finish' && minutes >= MINIMUM_FOCUSED_MINUTES ? 'completed' : 'cancelled',
    blockedApps: session.blockedApps,
    category: session.category,
    uploaded: false,
  };
}

/** Focused Minutes over the 7 days ending today, and the 7 days before that. */
export function weeklyMinutes(
  completed: EndedSession[],
  now: number,
): { thisWeek: number; lastWeek: number } {
  const dayBefore = (days: number) => {
    const date = new Date(now);
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() - days);
    return localDay(date.getTime());
  };
  const today = localDay(now);
  const thisWeekStart = dayBefore(6);
  const lastWeekStart = dayBefore(13);
  const sum = (from: string, before: (day: string) => boolean) =>
    totalMinutes(completed.filter((s) => s.sessionDay >= from && before(s.sessionDay)));
  return {
    thisWeek: sum(thisWeekStart, (day) => day <= today),
    lastWeek: sum(lastWeekStart, (day) => day < thisWeekStart),
  };
}

export function totalMinutes(sessions: EndedSession[]): number {
  return sessions.reduce((sum, session) => sum + session.focusedMinutes, 0);
}
