import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { focusSessions } from './appFocusSessions';

/** Current Focus Session state. Actions are on `focusSessions`. */
export function useFocusSessions() {
  return useSyncExternalStore(focusSessions.subscribe, focusSessions.getSnapshot);
}

/** Mount once at the app root: follows the signed-in account and the app's foreground state. */
export function useFocusSessionAccount(userId: string | null, authLoading: boolean) {
  useEffect(() => {
    if (!authLoading) void focusSessions.open(userId);
  }, [userId, authLoading]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') focusSessions.refresh();
    });
    return () => subscription.remove();
  }, []);
}

/** Whole seconds until a time, updated every second. */
export function useSecondsUntil(time: number | undefined): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (time === undefined) return;
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [time]);
  return time === undefined ? 0 : Math.max(0, Math.ceil((time - now) / 1000));
}
