import { renderHook, act, waitFor } from '@testing-library/react-native';
import { useStreaks } from './useStreaks';
import { supabase } from '@/services/supabase';

jest.mock('@/services/supabase', () => ({
  supabase: { from: jest.fn() },
}));

const mockAwardPoints = jest.fn((..._args: unknown[]) => Promise.resolve());
jest.mock('./usePoints', () => ({
  usePoints: () => ({ awardPoints: mockAwardPoints }),
}));

type QueryResult = { data: unknown; error: unknown };

/**
 * Minimal stand-in for a Supabase query: every method chains, and awaiting it
 * gives the result for the operation used (select, insert or update).
 */
function createTable(results: { select?: QueryResult; insert?: QueryResult; update?: QueryResult }) {
  const insert = jest.fn();
  const update = jest.fn();
  const select = jest.fn();
  const gte = jest.fn();

  const createQuery = () => {
    let operation: 'select' | 'insert' | 'update' = 'select';
    const query: any = {
      then: (resolve: any, reject: any) =>
        Promise.resolve(results[operation] ?? { data: null, error: null }).then(resolve, reject),
    };
    for (const method of ['eq', 'lte', 'order', 'single']) {
      query[method] = () => query;
    }
    query.gte = (...args: unknown[]) => { gte(...args); return query; };
    query.select = (...args: unknown[]) => { select(...args); return query; };
    query.insert = (...args: unknown[]) => { insert(...args); operation = 'insert'; return query; };
    query.update = (...args: unknown[]) => { update(...args); operation = 'update'; return query; };
    return query;
  };

  return { createQuery, insert, update, select, gte };
}

type Table = ReturnType<typeof createTable>;

const USER_ID = 'user-123';
const ok = (data: unknown): QueryResult => ({ data, error: null });

const streakRow = (overrides = {}) => ({
  id: 'streak-1',
  user_id: USER_ID,
  current_streak: 0,
  longest_streak: 0,
  last_active_date: null,
  ...overrides,
});

function mockTables(tables: Record<string, Table>) {
  const empty = createTable({ select: ok([]) });
  (supabase.from as jest.Mock).mockImplementation((name: string) =>
    (tables[name] ?? empty).createQuery()
  );
}

async function renderLoaded() {
  const view = renderHook(() => useStreaks(USER_ID));
  await waitFor(() => expect(view.result.current.loading).toBe(false));
  return view.result;
}

describe('useStreaks', () => {
  let consoleError: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
    // Only the clock is faked, so waitFor keeps working. Local noon, 12 May 2026.
    jest.useFakeTimers({
      now: new Date(2026, 4, 12, 12),
      doNotFake: [
        'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
        'setImmediate', 'clearImmediate', 'nextTick', 'queueMicrotask',
        'requestAnimationFrame', 'cancelAnimationFrame', 'performance',
      ],
    });
  });

  afterEach(() => {
    jest.useRealTimers();
    consoleError.mockRestore();
  });

  test('creates a zero streak when the user has no record', async () => {
    const table = createTable({
      select: { data: null, error: { code: 'PGRST116', message: 'No rows' } },
      insert: ok(streakRow()),
    });
    mockTables({ user_streaks: table });

    const result = await renderLoaded();

    expect(table.insert).toHaveBeenCalledWith([
      { user_id: USER_ID, current_streak: 0, longest_streak: 0, last_active_date: null },
    ]);
    expect(result.current.streaks?.current_streak).toBe(0);
    expect(result.current.streaks?.longest_streak).toBe(0);
  });

  test('fetches the existing streak on mount', async () => {
    mockTables({
      user_streaks: createTable({ select: ok(streakRow({ current_streak: 5, longest_streak: 7 })) }),
    });

    const result = await renderLoaded();

    expect(supabase.from).toHaveBeenCalledWith('user_streaks');
    expect(result.current.streaks?.current_streak).toBe(5);
    expect(result.current.streaks?.longest_streak).toBe(7);
  });

  test('requires a user ID', async () => {
    mockTables({});
    const { result } = renderHook(() => useStreaks(''));

    await waitFor(() => expect(result.current.error).toBe('User ID is required'));
    expect(supabase.from).not.toHaveBeenCalled();
  });

  test('reports a fetch error', async () => {
    mockTables({
      user_streaks: createTable({ select: { data: null, error: { message: 'Database error' } } }),
    });

    const result = await renderLoaded();

    expect(result.current.streaks).toBeNull();
    expect(result.current.error).toBe('Database error');
  });

  test('updates the streak from focus sessions and duel wins', async () => {
    const saved = streakRow({ current_streak: 2, longest_streak: 2, last_active_date: '2026-05-12' });
    const table = createTable({ select: ok(streakRow()), update: ok(saved) });
    const duels = createTable({ select: ok([{ joined_at: new Date(2026, 4, 11, 9).toISOString() }]) });
    mockTables({
      user_streaks: table,
      focus_sessions: createTable({ select: ok([{ end_time: new Date(2026, 4, 12, 9).toISOString() }]) }),
      duel_participants: duels,
    });
    const result = await renderLoaded();

    await act(() => result.current.updateStreaks(new Date()));

    expect(table.update).toHaveBeenCalledWith({
      current_streak: 2,
      longest_streak: 2,
      last_active_date: '2026-05-12',
    });
    expect(result.current.streaks).toEqual(saved);
    // duel_participants has joined_at, not created_at
    expect(duels.select).toHaveBeenCalledWith('joined_at');
    expect(duels.gte).toHaveBeenCalledWith('joined_at', expect.any(String));
  });

  test('keeps the longest streak when the current one is shorter', async () => {
    const table = createTable({
      select: ok(streakRow({ current_streak: 0, longest_streak: 5 })),
      update: ok(streakRow({ current_streak: 1, longest_streak: 5 })),
    });
    mockTables({
      user_streaks: table,
      focus_sessions: createTable({ select: ok([{ end_time: new Date().toISOString() }]) }),
    });
    const result = await renderLoaded();

    await act(() => result.current.updateStreaks(new Date()));

    expect(table.update).toHaveBeenCalledWith(
      expect.objectContaining({ current_streak: 1, longest_streak: 5 })
    );
  });

  test('raises the longest streak, celebrates and awards points at a milestone', async () => {
    const table = createTable({
      select: ok(streakRow({ current_streak: 2, longest_streak: 2 })),
      update: ok(streakRow({ current_streak: 3, longest_streak: 3 })),
    });
    mockTables({
      user_streaks: table,
      focus_sessions: createTable({
        select: ok([12, 11, 10].map((day) => ({ end_time: new Date(2026, 4, day, 9).toISOString() }))),
      }),
    });
    const result = await renderLoaded();

    await act(() => result.current.updateStreaks(new Date()));

    expect(table.update).toHaveBeenCalledWith(
      expect.objectContaining({ current_streak: 3, longest_streak: 3 })
    );
    expect(result.current.milestone?.days).toBe(3);
    expect(mockAwardPoints).toHaveBeenCalledWith(50, 'streak_milestone');
  });

  test('reports an update error and keeps the previous streak', async () => {
    mockTables({
      user_streaks: createTable({
        select: ok(streakRow({ current_streak: 4, longest_streak: 4 })),
        update: { data: null, error: { message: 'Update failed' } },
      }),
    });
    const result = await renderLoaded();

    await act(() => result.current.updateStreaks(new Date()));

    expect(result.current.error).toBe('Update failed');
    expect(result.current.streaks?.current_streak).toBe(4);
  });

  test('detects a broken streak and resets it', async () => {
    const table = createTable({
      select: ok(streakRow({ current_streak: 5, longest_streak: 7, last_active_date: '2026-05-10' })),
    });
    mockTables({ user_streaks: table });
    const result = await renderLoaded();

    let broken: boolean | undefined;
    await act(async () => { broken = await result.current.checkStreakBroken(); });

    expect(broken).toBe(true);
    expect(table.update).toHaveBeenCalledWith({ current_streak: 0 });
    expect(result.current.streaks?.current_streak).toBe(0);
    expect(result.current.streaks?.longest_streak).toBe(7);
  });

  test.each(['2026-05-12', '2026-05-11'])(
    'keeps the streak when last active on %s',
    async (lastActiveDate) => {
      const table = createTable({
        select: ok(streakRow({ current_streak: 5, longest_streak: 7, last_active_date: lastActiveDate })),
      });
      mockTables({ user_streaks: table });
      const result = await renderLoaded();

      let broken: boolean | undefined;
      await act(async () => { broken = await result.current.checkStreakBroken(); });

      expect(broken).toBe(false);
      expect(table.update).not.toHaveBeenCalled();
      expect(result.current.streaks?.current_streak).toBe(5);
    }
  );

  test('fetchStreaks refreshes the state', async () => {
    mockTables({ user_streaks: createTable({ select: ok(streakRow({ current_streak: 1 })) }) });
    const result = await renderLoaded();
    expect(result.current.streaks?.current_streak).toBe(1);

    mockTables({
      user_streaks: createTable({ select: ok(streakRow({ current_streak: 10, longest_streak: 15 })) }),
    });
    await act(() => result.current.fetchStreaks());

    expect(result.current.streaks?.current_streak).toBe(10);
    expect(result.current.streaks?.longest_streak).toBe(15);
  });
});
