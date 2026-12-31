import { cancelScheduledNotification, scheduleSessionReminder } from '../services/notifications';
import { appBlockerBlocking } from './adapters/appBlockerBlocking';
import { createAsyncStorageStore } from './adapters/asyncStorageStore';
import { supabaseUploads } from './adapters/supabaseUploads';
import { createFocusSessions } from './focusSessions';
import type { Clock } from './types';

const clock: Clock = {
  now: Date.now,
  wakeAt(time, callback) {
    let timer: ReturnType<typeof setTimeout>;
    const wait = () => {
      timer = setTimeout(
        // Timers can fire slightly early.
        () => (Date.now() >= time ? callback() : wait()),
        Math.max(0, time - Date.now()),
      );
    };
    wait();
    return () => clearTimeout(timer);
  },
};

/** A random version 4 UUID. It only needs to be unique, not secret. */
function newId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (placeholder) => {
    const random = Math.floor(Math.random() * 16);
    return (placeholder === 'x' ? random : (random % 4) + 8).toString(16);
  });
}

/** The app's one set of Focus Sessions, shared by every screen. */
export const focusSessions = createFocusSessions({
  store: createAsyncStorageStore(newId, Date.now),
  uploads: supabaseUploads,
  blocking: appBlockerBlocking,
  reminders: {
    scheduleHalfway: scheduleSessionReminder,
    cancel: cancelScheduledNotification,
  },
  clock,
  newId,
});
