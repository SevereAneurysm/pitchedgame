// The one thing a finished game suggests next.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  nextStep,
  type NextStep,
  type NextStepInput,
} from '../../shared/nextStep.ts';

const TODAY = 40;
/** Logged in, finished today's puzzle, and there's nothing left to do. */
const allDone: NextStepInput = {
  loggedIn: true,
  puzzle: TODAY,
  today: TODAY,
  finished: true,
  otherOpen: false,
  todayPosted: false,
  joined: true,
  canRemind: false,
};
const guest = { ...allDone, loggedIn: false, joined: false };
const old = { ...allDone, puzzle: TODAY - 5, joined: false, canRemind: true };

const check = (input: NextStepInput, expected: NextStep) =>
  assert.equal(nextStep(input), expected, JSON.stringify(input));

void test('next step: the other game, then joining, then a reminder, then nothing', () => {
  const start = { ...allDone, otherOpen: true, joined: false, canRemind: true };
  check(start, 'other-game');
  check({ ...start, otherOpen: false }, 'join');
  check({ ...start, otherOpen: false, joined: true }, 'remind');
  check(allDone, 'none');
});

void test('next step: logged out, keeping the score comes first', () => {
  check(guest, 'log-in');
  check({ ...guest, otherOpen: true }, 'log-in');
  // Finished just after midnight: it can still be kept.
  check({ ...guest, puzzle: TODAY - 1, todayPosted: true }, 'log-in');
  // Nothing to keep, so no nagging.
  check({ ...guest, finished: false }, 'none');
  check(
    { ...guest, puzzle: TODAY - 2, finished: false, todayPosted: true },
    'today'
  );
});

void test('next step: an old post leads to today’s, once it’s up', () => {
  check({ ...old, todayPosted: true }, 'today');
  check({ ...old, finished: false, todayPosted: true }, 'today');
  check(old, 'none');
  // The other game started before midnight can still be finished.
  check(
    { ...old, puzzle: TODAY - 1, otherOpen: true, todayPosted: true },
    'other-game'
  );
});
