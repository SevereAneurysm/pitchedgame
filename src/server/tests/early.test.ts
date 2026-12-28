// The page asks the server before it's ready to show the answer (see client/lib/init.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { InitResponse, TuningState } from '../../shared/api.ts';
import { afterWaiting } from '../../shared/early.ts';
import { DEFAULT_SETTINGS } from '../../shared/game.ts';
import { DEFAULT_TUNING_SETTINGS, tuningPuzzle } from '../../shared/tuning.ts';

const answer = (tuning: TuningState): InitResponse => ({
  type: 'init',
  puzzle: 40,
  number: 1,
  today: 40,
  todayUrl: null,
  nextInMs: 5000,
  loggedIn: true,
  needsGuestId: false,
  kept: 0,
  subreddit: 'pitchedgame_dev',
  joined: false,
  reminders: { available: false, on: false },
  settings: DEFAULT_SETTINGS,
  tuningSettings: DEFAULT_TUNING_SETTINGS,
  stats: { points: 0, played: 0, streak: 0, bestStreak: 0, zenBest: 0 },
  memory: { status: 'new' },
  tuning,
});

void test('early answer: only the time to the next puzzle moves on', () => {
  const before = answer({ status: 'new' });
  assert.deepEqual(afterWaiting(before, 1200), { ...before, nextInMs: 3800 });
  // Midnight passed while it waited: the next puzzle is already here.
  assert.equal(afterWaiting(before, 6000).nextInMs, -1000);
});

void test('early answer: the clock of a Tuning game under way kept going', () => {
  const playing: TuningState = {
    status: 'playing',
    puzzle: tuningPuzzle('salt', 40),
    settings: DEFAULT_TUNING_SETTINGS,
    elapsedMs: 30_000,
  };
  const after = afterWaiting(answer(playing), 1200);
  assert.deepEqual(after.tuning, { ...playing, elapsedMs: 31_200 });
});
