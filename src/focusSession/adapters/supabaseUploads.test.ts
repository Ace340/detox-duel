import { supabaseUploads } from './supabaseUploads';
import type { EndedSession } from '../types';

const mockInsert = jest.fn();
jest.mock('../../services/supabase', () => ({
  supabase: { from: () => ({ insert: (rows: unknown) => mockInsert(rows) }) },
}));

const session: EndedSession = {
  id: 'a',
  startedAt: 0,
  endedAt: 12 * 60_000,
  plannedMinutes: 60,
  focusedMinutes: 12,
  sessionDay: '1970-01-01',
  outcome: 'completed',
  blockedApps: [],
  uploaded: false,
};

it('uploads focused, not planned, minutes', async () => {
  mockInsert.mockResolvedValue({ error: null });
  expect(await supabaseUploads.send('ana', session)).toBe(true);
  expect(mockInsert).toHaveBeenCalledWith([
    expect.objectContaining({ id: 'a', user_id: 'ana', duration_minutes: 12, status: 'completed' }),
  ]);
});

it('treats an upload that already arrived as done, and other errors as retryable', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  mockInsert.mockResolvedValueOnce({ error: { code: '23505', message: 'duplicate' } });
  expect(await supabaseUploads.send('ana', session)).toBe(true);
  mockInsert.mockResolvedValueOnce({ error: { code: '', message: 'offline' } });
  expect(await supabaseUploads.send('ana', session)).toBe(false);
  warn.mockRestore();
});
