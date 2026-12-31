import { Platform } from 'react-native';
import { AppBlocker } from '../../services/appBlocker';
import { appBlockerBlocking } from './appBlockerBlocking';

jest.mock('../../services/appBlocker', () => ({
  AppBlocker: {
    getPermissionStatus: jest.fn(),
    requestNotificationsPermission: jest.fn(),
    startBlocking: jest.fn(),
    stopBlocking: jest.fn(),
    getBlockingState: jest.fn(),
  },
}));
const blocker = jest.mocked(AppBlocker);

beforeEach(() => {
  jest.clearAllMocks();
  Platform.OS = 'android';
});

it.each([
  ['focus-1', 1],
  ['local-1', 1],
  ['7b1e2c1c-duel', 0],
  [null, 0],
])('stop with slot owner %s calls the phone %s times', async (duelId, calls) => {
  blocker.getBlockingState.mockResolvedValue({ isActive: true, duelId, blockedApps: [] });
  await appBlockerBlocking.stop();
  expect(blocker.stopBlocking).toHaveBeenCalledTimes(calls);
});

it('reports which permissions are missing and does not block', async () => {
  blocker.getPermissionStatus.mockResolvedValue({
    overlay: true,
    accessibility: false,
    allGranted: false,
  });
  expect(await appBlockerBlocking.start('ana', '1', ['tiktok'])).toEqual({
    ok: false,
    missing: { overlay: false, accessibility: true },
  });
  expect(blocker.startBlocking).not.toHaveBeenCalled();
});

it('does nothing on iPhone', async () => {
  Platform.OS = 'ios';
  expect(await appBlockerBlocking.start('ana', '1', ['tiktok'])).toEqual({ ok: true });
  await appBlockerBlocking.stop();
  expect(blocker.startBlocking).not.toHaveBeenCalled();
  expect(blocker.stopBlocking).not.toHaveBeenCalled();
});
