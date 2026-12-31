import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAsyncStorageStore } from './asyncStorageStore';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const START = Date.parse('2026-01-14T12:00:00.000Z');
const at = (minutes: number) => new Date(START + minutes * 60_000).toISOString();
const store = (now = START) => createAsyncStorageStore(() => 'new-id', () => now);
const put = (key: string, value: unknown) => AsyncStorage.setItem(key, JSON.stringify(value));

const legacy = (id: string, user_id: string, endedAfter: number) => ({
  id,
  user_id,
  start_time: at(0),
  end_time: at(endedAfter),
  duration_minutes: 60,
  blocked_apps: [],
  status: 'completed',
});
const legacyActive = {
  ...legacy('local-9', 'ana', 0),
  end_time: '',
  status: 'active',
  blocked_apps: ['tiktok'],
};

beforeEach(() => AsyncStorage.clear());

it('gives back what was saved, per account', async () => {
  const sessions = { active: null, ended: [], celebrateId: 'x' };
  await store().save('ana', sessions);
  expect(await store().load('ana')).toEqual(sessions);
  expect((await store().load('ben')).celebrateId).toBeNull();
});

it('moves old sessions to their own account, corrected and never re-uploaded', async () => {
  await put('focus_completed_sessions', [
    legacy('local-1', 'ana', 10),
    legacy('local-2', 'ben', 60),
    legacy('local-3', 'ana', 61),
  ]);
  await put('focus_today_total', 999);

  const ana = await store().load('ana');
  expect(ana.ended.map((s) => [s.id, s.focusedMinutes, s.uploaded])).toEqual([
    ['local-1', 10, true],
    ['local-3', 60, true],
  ]);
  expect(await store().load('ana')).toEqual(ana);
  expect(await AsyncStorage.getItem('focus_today_total')).toBeNull();

  expect((await store().load('ben')).ended.map((s) => s.id)).toEqual(['local-2']);
  expect(await AsyncStorage.getItem('focus_completed_sessions')).toBeNull();
});

it('resumes an old active session only while its time is running', async () => {
  await put('focus_active_session', legacyActive);
  expect((await store(START + 30 * 60_000).load('ana')).active).toMatchObject({
    id: 'new-id',
    startedAt: START,
    plannedMinutes: 60,
  });

  await AsyncStorage.clear();
  await put('focus_active_session', legacyActive);
  expect(await store(START + 90 * 60_000).load('ana')).toMatchObject({ active: null, ended: [] });
  expect(await AsyncStorage.getItem('focus_active_session')).toBeNull();
});

it('treats unreadable data as empty', async () => {
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  await AsyncStorage.setItem('focus_sessions:ana', '{oops');
  expect((await store().load('ana')).ended).toEqual([]);
  error.mockRestore();
});
