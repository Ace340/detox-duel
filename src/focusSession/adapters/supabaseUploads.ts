import { supabase } from '../../services/supabase';
import type { SessionUploads } from '../types';

const ALREADY_EXISTS = '23505';

export const supabaseUploads: SessionUploads = {
  async send(userId, session) {
    const { error } = await supabase.from('focus_sessions').insert([
      {
        id: session.id,
        user_id: userId,
        start_time: new Date(session.startedAt).toISOString(),
        end_time: new Date(session.endedAt).toISOString(),
        duration_minutes: session.focusedMinutes,
        status: session.outcome,
        blocked_apps: session.blockedApps,
        category: session.category ?? null,
      },
    ]);
    // The id comes from the phone, so a repeat of an upload that arrived is a success.
    if (!error || error.code === ALREADY_EXISTS) return true;
    console.warn('[focusSession] Upload failed, will retry:', error.message);
    return false;
  },
};
