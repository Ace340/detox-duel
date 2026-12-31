import { createFocusSessions } from './focusSessions';
import { inMemoryDeps } from './adapters/inMemory';
import { weeklyMinutes } from './rules';

const NOON = new Date(2026, 0, 14, 12, 0).getTime();
const settle = () => new Promise((resolve) => setImmediate(resolve));

async function setup(startTime = NOON) {
  const { deps, controls } = inMemoryDeps(startTime);
  const sessions = createFocusSessions(deps);
  await sessions.open('ana');
  /** The app was closed and opened again: same phone, fresh memory. */
  const reopen = async (userId = 'ana') => {
    const fresh = createFocusSessions(deps);
    await fresh.open(userId);
    await settle();
    return fresh;
  };
  return { sessions, controls, deps, reopen };
}

const request = (plannedMinutes = 30, blockedApps: string[] = []) => ({
  plannedMinutes,
  blockedApps,
  category: 'study',
});

describe('running a session', () => {
  it('completes when time runs out and credits the planned minutes', async () => {
    const { sessions, controls } = await setup();
    expect(await sessions.start(request(30, ['tiktok']))).toEqual({ ok: true });
    expect(sessions.getSnapshot().active?.endsAt).toBe(NOON + 30 * 60_000);
    expect(controls.blockedApps).toEqual(['tiktok']);

    controls.advanceMinutes(30);
    await settle();

    const snapshot = sessions.getSnapshot();
    expect(snapshot.active).toBeNull();
    expect(snapshot.today.minutes).toBe(30);
    expect(snapshot.toCelebrate).toMatchObject({ outcome: 'completed', focusedMinutes: 30 });
    expect(controls.blockedApps).toEqual([]);
    expect(controls.reminders.size).toBe(0);
    expect(controls.uploaded).toHaveLength(1);
  });

  it('credits only the minutes focused on an early finish', async () => {
    const { sessions, controls } = await setup();
    await sessions.start(request(120));
    controls.advanceMinutes(12.9);
    expect(sessions.previewFinish()).toEqual({ focusedMinutes: 12, earnsCredit: true });
    sessions.finish();
    expect(sessions.getSnapshot().today.minutes).toBe(12);
    expect(sessions.getSnapshot().completed[0]).toMatchObject({
      plannedMinutes: 120,
      focusedMinutes: 12,
    });
  });

  it.each([
    [4.99, 'cancelled', 0],
    [5, 'completed', 5],
  ])('finishing after %s minutes is %s', async (minutes, outcome, credit) => {
    const { sessions, controls } = await setup();
    await sessions.start(request());
    controls.advanceMinutes(minutes);
    expect(sessions.finish()?.outcome).toBe(outcome);
    expect(sessions.getSnapshot().today.minutes).toBe(credit);
  });

  it('gives no credit or celebration for cancelling, however late', async () => {
    const { sessions, controls } = await setup();
    await sessions.start(request(30, ['tiktok']));
    controls.advanceMinutes(20);
    await sessions.cancel();
    expect(sessions.getSnapshot()).toMatchObject({
      active: null,
      toCelebrate: null,
      today: { minutes: 0, sessions: [] },
    });
    expect(controls.blockedApps).toEqual([]);
    expect(controls.reminders.size).toBe(0);
  });

  it('does not start without the permissions blocking needs', async () => {
    const { sessions, controls } = await setup();
    controls.missingPermissions = { overlay: true, accessibility: false };
    expect(await sessions.start(request(30, ['tiktok']))).toEqual({
      ok: false,
      reason: 'permissions',
      missing: { overlay: true, accessibility: false },
    });
    expect(sessions.getSnapshot().active).toBeNull();
  });

  it('starts anyway when blocking fails for another reason', async () => {
    const { sessions, deps } = await setup();
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    deps.blocking.start = async () => {
      throw new Error('native failure');
    };
    expect(await sessions.start(request(30, ['tiktok']))).toEqual({ ok: true });
    expect(sessions.getSnapshot().active).not.toBeNull();
    error.mockRestore();
  });

  it('allows one session at a time, even on a double tap', async () => {
    const { sessions } = await setup();
    const results = await Promise.all([sessions.start(request()), sessions.start(request())]);
    expect(results).toEqual([{ ok: true }, { ok: false, reason: 'already-active' }]);
  });

  it('cancels the reminder when a session ends before scheduling finishes', async () => {
    const { sessions, controls, deps } = await setup();
    let schedule!: (id: string) => void;
    deps.reminders.scheduleHalfway = () =>
      new Promise((resolve) => {
        schedule = (id) => {
          controls.reminders.add(id);
          resolve(id);
        };
      });
    await sessions.start(request());
    await sessions.cancel();
    schedule('late');
    await settle();
    expect(controls.reminders.size).toBe(0);
  });
});

describe('leaving and coming back', () => {
  it('keeps running while the app is closed', async () => {
    const { sessions, controls, reopen } = await setup();
    await sessions.start(request(60, ['tiktok']));
    controls.advanceMinutes(20, { appOpen: false });
    const fresh = await reopen();
    expect(fresh.getSnapshot().active?.endsAt).toBe(NOON + 60 * 60_000);
    controls.advanceMinutes(40);
    expect(fresh.getSnapshot().today.minutes).toBe(60);
  });

  it('completes at the planned end when time ran out while closed', async () => {
    const { sessions, controls, reopen } = await setup();
    await sessions.start(request(60, ['tiktok']));
    controls.advanceMinutes(180, { appOpen: false });
    const fresh = await reopen();
    expect(fresh.getSnapshot().toCelebrate).toMatchObject({
      focusedMinutes: 60,
      endedAt: NOON + 60 * 60_000,
    });
    expect(controls.blockedApps).toEqual([]);
  });

  it('unblocks on launch when the app closed before it could', async () => {
    const { controls, reopen } = await setup();
    controls.blockedApps = ['tiktok'];
    await reopen();
    expect(controls.blockedApps).toEqual([]);
  });

  it('completes on refresh when the phone paused the timer', async () => {
    const { sessions, controls } = await setup();
    await sessions.start(request(30));
    controls.advanceMinutes(45, { appOpen: false });
    sessions.refresh();
    expect(sessions.getSnapshot().today.minutes).toBe(30);
  });

  it('celebrates once', async () => {
    const { sessions, controls, reopen } = await setup();
    await sessions.start(request(30));
    controls.advanceMinutes(30);
    sessions.acknowledge();
    expect(sessions.getSnapshot().toCelebrate).toBeNull();
    await settle();
    expect((await reopen()).getSnapshot().toCelebrate).toBeNull();
  });
});

describe('days', () => {
  it('counts a session on the day it ended', async () => {
    const { sessions, controls } = await setup(new Date(2026, 0, 14, 23, 40).getTime());
    await sessions.start(request(30));
    controls.advanceMinutes(30);
    expect(sessions.getSnapshot().today.minutes).toBe(30);
    expect(sessions.getSnapshot().completed[0].sessionDay).toBe('2026-01-15');
  });

  it("starts today's total again the next day", async () => {
    const { sessions, controls } = await setup();
    await sessions.start(request(30));
    controls.advanceMinutes(30);
    controls.advanceMinutes(24 * 60);
    sessions.refresh();
    expect(sessions.getSnapshot().today.minutes).toBe(0);
    expect(sessions.getSnapshot().completed).toHaveLength(1);
  });

  it('splits minutes into this week and last week', async () => {
    const { sessions, controls } = await setup();
    for (const wait of [0, 7 * 24 * 60]) {
      controls.advanceMinutes(wait);
      await sessions.start(request(30));
      controls.advanceMinutes(30);
    }
    const now = NOON + (7 * 24 * 60 + 60) * 60_000;
    expect(weeklyMinutes(sessions.getSnapshot().completed, now)).toEqual({
      thisWeek: 30,
      lastWeek: 30,
    });
  });
});

describe('uploading', () => {
  it('finishes offline and uploads later, once', async () => {
    const { sessions, controls, reopen } = await setup();
    controls.online = false;
    await sessions.start(request(30));
    controls.advanceMinutes(30);
    await settle();
    expect(sessions.getSnapshot().today.minutes).toBe(30);
    expect(controls.uploaded).toHaveLength(0);

    controls.online = true;
    const fresh = await reopen();
    fresh.refresh();
    await settle();
    expect(controls.uploaded).toHaveLength(1);
  });

  it('uploads a session that ends while another upload is running', async () => {
    const { sessions, controls, deps } = await setup();
    const send = deps.uploads.send;
    let release!: () => void;
    deps.uploads.send = async (userId, session) => {
      if (controls.uploaded.length === 0) {
        await new Promise<void>((resolve) => (release = resolve));
      }
      return send(userId, session);
    };
    await sessions.start(request(30));
    controls.advanceMinutes(30);
    await sessions.start(request(30));
    controls.advanceMinutes(30);
    release();
    await settle();
    expect(controls.uploaded.map((u) => u.session.id)).toHaveLength(2);
  });

  it('never drops sessions that are waiting to upload', async () => {
    const { sessions, controls } = await setup();
    controls.online = false;
    for (let i = 0; i < 105; i++) {
      await sessions.start(request(5));
      controls.advanceMinutes(5);
    }
    await settle();
    expect(controls.saved.get('ana')!.ended).toHaveLength(105);
    controls.online = true;
    sessions.refresh();
    await settle();
    expect(controls.uploaded).toHaveLength(105);
    expect(controls.saved.get('ana')!.ended).toHaveLength(100);
  });
});

describe('accounts', () => {
  it('keeps each account separate and stops blocking for the next person', async () => {
    const { sessions, controls } = await setup();
    controls.online = false;
    await sessions.start(request(30));
    controls.advanceMinutes(30);
    await sessions.start(request(60, ['tiktok']));

    await sessions.open('ben');
    expect(sessions.getSnapshot()).toMatchObject({ active: null, today: { minutes: 0 } });
    expect(controls.blockedApps).toEqual([]);

    controls.online = true;
    await sessions.open('ana');
    await settle();
    expect(sessions.getSnapshot().active).not.toBeNull();
    expect(controls.blockedApps).toEqual(['tiktok']);
    expect(controls.uploaded.map((u) => u.userId)).toEqual(['ana']);
  });

  it('cannot start while signed out', async () => {
    const { sessions } = await setup();
    await sessions.open(null);
    expect(sessions.getSnapshot().ready).toBe(false);
    expect(await sessions.start(request())).toEqual({ ok: false, reason: 'not-ready' });
  });

  it('ignores a slow load for an account that was switched away from', async () => {
    const { deps } = inMemoryDeps(NOON);
    const load = deps.store.load;
    let release!: () => void;
    deps.store.load = async (userId) => {
      if (userId === 'ana') await new Promise<void>((resolve) => (release = resolve));
      return load(userId);
    };
    const sessions = createFocusSessions(deps);
    const slow = sessions.open('ana');
    await settle();
    await sessions.open(null);
    release();
    await slow;
    expect(sessions.getSnapshot().ready).toBe(false);
  });
});

it('keeps the snapshot stable until something changes', async () => {
  const { sessions } = await setup();
  const listener = jest.fn();
  sessions.subscribe(listener);
  expect(sessions.getSnapshot()).toBe(sessions.getSnapshot());
  await sessions.start(request());
  expect(listener).toHaveBeenCalled();
});
