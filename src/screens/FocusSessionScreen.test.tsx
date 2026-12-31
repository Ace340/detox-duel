import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { focusSessions } from '../focusSession';
import FocusSessionScreen from './FocusSessionScreen';

jest.mock('../focusSession/appFocusSessions', () => {
  const { inMemoryDeps } = require('../focusSession/adapters/inMemory');
  const { createFocusSessions } = require('../focusSession/focusSessions');
  const { deps, controls } = inMemoryDeps(new Date(2026, 0, 14, 12, 0).getTime());
  return { focusSessions: createFocusSessions(deps), controls };
});
jest.mock('../services/appBlocker', () => ({ AppBlocker: {} }));

const { controls } = jest.requireMock('../focusSession/appFocusSessions');
const navigation = { navigate: jest.fn(), popTo: jest.fn() };

async function show(duration = 30) {
  render(
    <FocusSessionScreen
      navigation={navigation as any}
      route={{ key: 'k', name: 'FocusSession', params: { duration } }}
    />,
  );
  await act(async () => {});
}
const press = (name: string) => act(async () => void fireEvent.press(screen.getByText(name)));

beforeEach(async () => {
  jest.clearAllMocks();
  await focusSessions.cancel();
  await focusSessions.open('ana');
});

it('starts, runs out, and celebrates without asking Home to open it again', async () => {
  await show();
  await press('Start Focusing');
  expect(screen.getByText('Focus Mode Active')).toBeTruthy();

  await act(async () => controls.advanceMinutes(30));
  expect(screen.getByText('30 minutes')).toBeTruthy();
  expect(focusSessions.getSnapshot().toCelebrate).toBeNull();

  await press('Done');
  expect(navigation.popTo).toHaveBeenCalledWith('Tabs');
});

it('shows the running session when returned to', async () => {
  await focusSessions.start({ plannedMinutes: 60, blockedApps: [] });
  await show(60);
  expect(screen.getByText('Session: 60 minutes')).toBeTruthy();
});

it('warns before ending a session too short to count', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await show();
  await press('Start Focusing');
  controls.advanceMinutes(2);
  await press('Complete Early');
  expect(focusSessions.getSnapshot().active).not.toBeNull();

  const end = alert.mock.calls[0][2]!.find((button) => button.text === 'End Session')!;
  await act(async () => end.onPress!());
  expect(focusSessions.getSnapshot().active).toBeNull();
  expect(navigation.popTo).toHaveBeenCalledWith('Tabs');
});

it('credits an early finish and shows the minutes focused', async () => {
  await show();
  await press('Start Focusing');
  controls.advanceMinutes(12);
  await press('Complete Early');
  expect(screen.getByText('12 minutes')).toBeTruthy();
});
