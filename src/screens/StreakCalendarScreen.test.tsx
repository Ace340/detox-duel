import React from 'react';
import { act, render, fireEvent, waitFor } from '@testing-library/react-native';
import StreakCalendarScreen from './StreakCalendarScreen';
import { useAuth } from '@/hooks/useAuth';
import { useStreaks } from '@/hooks/useStreaks';
import { getActiveDatesForMonth } from '@/utils/streakCalculator';

jest.mock('@/hooks/useAuth', () => ({ useAuth: jest.fn() }));
jest.mock('@/hooks/useStreaks', () => ({ useStreaks: jest.fn() }));
jest.mock('@/utils/streakCalculator', () => ({ getActiveDatesForMonth: jest.fn() }));

const USER_ID = 'user-123';
const navigation = { goBack: jest.fn() };
const fetchStreaks = jest.fn(() => Promise.resolve());

const daysAgo = (days: number) => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - days);
  return date;
};

const mockStreaks = (current: number, longest: number) =>
  (useStreaks as jest.Mock).mockReturnValue({
    streaks: { current_streak: current, longest_streak: longest },
    fetchStreaks,
  });

async function renderScreen() {
  const view = render(<StreakCalendarScreen navigation={navigation} />);
  await act(async () => {}); // let the initial load settle
  return view;
}

describe('StreakCalendarScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useAuth as jest.Mock).mockReturnValue({ user: { id: USER_ID } });
    (getActiveDatesForMonth as jest.Mock).mockResolvedValue([daysAgo(0), daysAgo(1), daysAgo(2)]);
    mockStreaks(5, 7);
  });

  test('shows the title, current streak and longest streak', async () => {
    const { getByText } = await renderScreen();

    expect(getByText('Streak Calendar')).toBeTruthy();
    expect(getByText('Current Streak')).toBeTruthy();
    expect(getByText(/🔥 5 days/)).toBeTruthy();
    expect(getByText('Longest Streak')).toBeTruthy();
    expect(getByText(/👑 7 days/)).toBeTruthy();
  });

  test("loads the signed-in user's data on mount", async () => {
    await renderScreen();

    expect(useStreaks).toHaveBeenCalledWith(USER_ID);
    expect(getActiveDatesForMonth).toHaveBeenCalledWith(USER_ID, 30);
  });

  test('does not load activity while signed out', async () => {
    (useAuth as jest.Mock).mockReturnValue({ user: null });
    await renderScreen();

    expect(getActiveDatesForMonth).not.toHaveBeenCalled();
  });

  test('shows a grid of 30 days', async () => {
    const { getByTestId, getAllByTestId } = await renderScreen();

    expect(getByTestId('calendar-grid')).toBeTruthy();
    expect(getAllByTestId('day-cell')).toHaveLength(30);
  });

  test('marks each active day with a fire emoji', async () => {
    const { getAllByText } = await renderScreen();
    expect(getAllByText('🔥')).toHaveLength(3);
  });

  test('marks no days when there is no activity', async () => {
    (getActiveDatesForMonth as jest.Mock).mockResolvedValue([]);
    const { queryAllByText } = await renderScreen();
    expect(queryAllByText('🔥')).toHaveLength(0);
  });

  test('shows the legend', async () => {
    const { getByText } = await renderScreen();

    expect(getByText('Active Day')).toBeTruthy();
    expect(getByText('Today')).toBeTruthy();
    expect(getByText('Inactive')).toBeTruthy();
  });

  test('shows tips', async () => {
    const { getByText } = await renderScreen();

    expect(getByText(/Tips to maintain your streak/)).toBeTruthy();
    expect(getByText(/at least one focus session each day/)).toBeTruthy();
  });

  test('shows zero when there is no streak record', async () => {
    (useStreaks as jest.Mock).mockReturnValue({ streaks: null, fetchStreaks });
    const { getAllByText } = await renderScreen();
    expect(getAllByText(/ 0 days/)).toHaveLength(2);
  });

  test('goes back when the back button is pressed', async () => {
    const { getByTestId } = await renderScreen();
    fireEvent.press(getByTestId('back-button'));
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
  });

  test('refreshes the streak and calendar on pull-to-refresh', async () => {
    const { getByTestId } = await renderScreen();

    await act(async () => {
      await getByTestId('streak-scroll').props.refreshControl.props.onRefresh();
    });

    expect(fetchStreaks).toHaveBeenCalledTimes(1);
    expect(getActiveDatesForMonth).toHaveBeenCalledTimes(2);
  });

  test('updates when the streak changes', async () => {
    const { getByText, rerender } = await renderScreen();
    expect(getByText(/🔥 5 days/)).toBeTruthy();

    mockStreaks(10, 12);
    rerender(<StreakCalendarScreen navigation={navigation} />);

    await waitFor(() => expect(getByText(/🔥 10 days/)).toBeTruthy());
  });
});
