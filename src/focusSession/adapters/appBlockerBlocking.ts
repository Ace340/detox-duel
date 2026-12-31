import { Platform } from 'react-native';
import { AppBlocker } from '../../services/appBlocker';
import type { SessionBlocking } from '../types';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

// The phone holds one blocking slot, shared with duels. The prefix tells them apart.
const OWNER_PREFIX = 'focus-';
const LEGACY_OWNER_PREFIX = 'local-';

export const appBlockerBlocking: SessionBlocking = {
  async start(userId, sessionId, apps) {
    if (Platform.OS !== 'android') return { ok: true };

    const status = await AppBlocker.getPermissionStatus();
    if (!status.allGranted) {
      return {
        ok: false,
        missing: { overlay: !status.overlay, accessibility: !status.accessibility },
      };
    }

    // Android 13+ may kill the blocking service if its notification is not allowed.
    await AppBlocker.requestNotificationsPermission();
    await AppBlocker.startBlocking(apps, OWNER_PREFIX + sessionId, {
      supabaseUrl: SUPABASE_URL,
      supabaseKey: SUPABASE_KEY,
      userId,
      duelType: 'focus_session',
    });
    return { ok: true };
  },

  async stop() {
    if (Platform.OS !== 'android') return;
    const { duelId: owner } = await AppBlocker.getBlockingState();
    if (owner?.startsWith(OWNER_PREFIX) || owner?.startsWith(LEGACY_OWNER_PREFIX)) {
      await AppBlocker.stopBlocking();
    }
  },
};
