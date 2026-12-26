// Streak reminders: who gets one, with which words, and never twice a day.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { puzzleNumber } from '../../shared/daily.ts';
import {
  DEFAULT_REMINDER_HOUR,
  FRESH_BODY,
  readReminderHour,
  saveReminderHour,
  sendReminders,
  STREAK_BODY,
  type Notifier,
  type Recipient,
} from '../core/reminders.ts';
import { keys } from '../core/store.ts';
import { createFakeKv } from './fakeKv.ts';

const TODAY = puzzleNumber();
const LINK = 't3_today';

type Sent = { body: string; recipients: Recipient[] };

const fakeNotifier = (optedIn: string[], pageSize = 2) => {
  const sent: Sent[] = [];
  const notifier: Notifier = {
    listOptedIn: async (after) => {
      const start = after ? Number(after) : 0;
      const userIds = optedIn.slice(start, start + pageSize);
      const next =
        start + pageSize < optedIn.length
          ? String(start + pageSize)
          : undefined;
      return { userIds, next };
    },
    send: async ({ body, recipients }) => {
      sent.push({ body, recipients });
    },
  };
  return { notifier, sent };
};

const player = (lastDay: number, streak: number, hour?: number) => ({
  lastDay: String(lastDay),
  streak: String(streak),
  bestStreak: String(streak),
  ...(hour === undefined ? {} : { remindHour: String(hour) }),
});

void test('reminder hours: whole hours 0 to 23 only', () => {
  assert.equal(readReminderHour(0), 0);
  assert.equal(readReminderHour(23), 23);
  assert.equal(readReminderHour(24), undefined);
  assert.equal(readReminderHour(7.5), undefined);
  assert.equal(readReminderHour('8'), undefined);
});

void test('reminders: only players due this hour who haven’t played today', async () => {
  const kv = createFakeKv();
  await kv.hSet(keys.user('t2_streak'), player(TODAY - 1, 4, 8));
  await kv.hSet(keys.user('t2_lapsed'), player(TODAY - 5, 2, 8));
  await kv.hSet(keys.user('t2_played'), player(TODAY, 5, 8));
  await kv.hSet(keys.user('t2_later'), player(TODAY - 1, 3, 9));
  const { notifier, sent } = fakeNotifier([
    't2_streak',
    't2_lapsed',
    't2_played',
    't2_later',
    't2_elsewhere', // opted in, but never played in this subreddit
  ]);
  const count = await sendReminders(kv, notifier, {
    today: TODAY,
    hourUtc: 8,
    link: LINK,
  });
  assert.equal(count, 2);
  const streak = sent.find((s) => s.body === STREAK_BODY);
  const fresh = sent.find((s) => s.body === FRESH_BODY);
  assert.deepEqual(streak?.recipients, [
    { userId: 't2_streak', link: LINK, data: { streak: '4' } },
  ]);
  assert.deepEqual(fresh?.recipients, [
    { userId: 't2_lapsed', link: LINK, data: {} },
  ]);
});

void test('reminders: never twice in a day, and the default hour applies', async () => {
  const kv = createFakeKv();
  await kv.hSet(keys.user('t2_a'), player(TODAY - 1, 2));
  const { notifier, sent } = fakeNotifier(['t2_a']);
  const opts = { today: TODAY, hourUtc: DEFAULT_REMINDER_HOUR, link: LINK };
  assert.equal(await sendReminders(kv, notifier, opts), 1);
  assert.equal(await sendReminders(kv, notifier, opts), 0);
  assert.equal(sent.length, 1);
  // Tomorrow is another day.
  assert.equal(
    await sendReminders(kv, notifier, { ...opts, today: TODAY + 1 }),
    1
  );
});

void test('reminders: a saved hour replaces the default', async () => {
  const kv = createFakeKv();
  await kv.hSet(keys.user('t2_a'), player(TODAY - 1, 2));
  await saveReminderHour(kv, 't2_a', 7);
  const { notifier } = fakeNotifier(['t2_a']);
  const at = (hourUtc: number) =>
    sendReminders(kv, notifier, { today: TODAY, hourUtc, link: LINK });
  assert.equal(await at(DEFAULT_REMINDER_HOUR), 0);
  assert.equal(await at(7), 1);
});

void test('reminders: a failed send isn’t marked as sent', async () => {
  const kv = createFakeKv();
  await kv.hSet(keys.user('t2_a'), player(TODAY - 1, 2, 8));
  let fail = true;
  const notifier: Notifier = {
    listOptedIn: async () => ({ userIds: ['t2_a'] }),
    send: async () => {
      if (fail) throw new Error('Reddit said no');
    },
  };
  const opts = { today: TODAY, hourUtc: 8, link: LINK };
  assert.equal(await sendReminders(kv, notifier, opts), 0);
  fail = false;
  assert.equal(await sendReminders(kv, notifier, opts), 1);
});
