// Daily reminders: who gets one, when, and never twice.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LAST_UTC_HOUR,
  readReminderHour,
  reminderHour,
} from '../../shared/reminders.ts';
import {
  hasReminder,
  REMINDER_BODY,
  REMINDER_TITLE,
  removeReminder,
  saveReminder,
  sendReminders,
  type Recipient,
} from '../core/reminders.ts';
import { forgetUser, keys } from '../core/store.ts';
import { createFakeKv, type FakeKv } from './fakeKv.ts';

const TODAY = 40;
const LINK = 't3_today';

const player = async (
  kv: FakeKv,
  userId: string,
  lastDay: number,
  streak: number,
  hour = 20
) => {
  await kv.hSet(keys.user(userId), {
    lastDay: String(lastDay),
    streak: String(streak),
    bestStreak: String(streak),
  });
  await saveReminder(kv, userId, hour);
};

const outbox = () => {
  const sent: Recipient[] = [];
  return {
    sent,
    send: async ({ recipients }: { recipients: Recipient[] }) => {
      sent.push(...recipients);
      return [];
    },
  };
};

const at = (hourUtc: number, today = TODAY) => ({
  today,
  hourUtc,
  link: LINK,
});

void test('reminders: only to players with a streak to lose who haven’t played today', async () => {
  const kv = createFakeKv();
  await player(kv, 't2_due', TODAY - 1, 5);
  await player(kv, 't2_played', TODAY, 6);
  await player(kv, 't2_lapsed', TODAY - 2, 9);
  await player(kv, 't2_later', TODAY - 1, 3, 21);
  await saveReminder(kv, 't2_never_played', 20);
  // Has a streak, but never asked for a reminder here.
  await kv.hSet(keys.user('t2_quiet'), {
    lastDay: String(TODAY - 1),
    streak: '4',
  });
  const { sent, send } = outbox();
  assert.equal(await sendReminders(kv, send, at(20)), 1);
  assert.deepEqual(sent, [
    { userId: 't2_due', link: LINK, data: { streak: '5' } },
  ]);
});

void test('reminders: one a day at most, even with two runs at once', async () => {
  const kv = createFakeKv();
  await player(kv, 't2_a', TODAY - 1, 1);
  const { sent, send } = outbox();
  await Promise.all([1, 2, 3].map(() => sendReminders(kv, send, at(20))));
  await sendReminders(kv, send, at(20));
  await sendReminders(kv, send, at(21));
  assert.equal(sent.length, 1);
  // They played after all, so tomorrow there's a longer streak to keep.
  await player(kv, 't2_a', TODAY, 2);
  assert.equal(await sendReminders(kv, send, at(20, TODAY + 1)), 1);
  assert.deepEqual(sent[1]?.data, { streak: '2' });
});

void test('reminders: a missed run is made up for, but not in the middle of the night', async () => {
  for (const [hour, expected] of [
    [19, 0],
    [20, 1],
    [22, 1],
    [23, 0],
    [0, 0],
  ] as const) {
    const kv = createFakeKv();
    await player(kv, 't2_a', TODAY - 1, 3);
    const { send } = outbox();
    assert.equal(await sendReminders(kv, send, at(hour)), expected, `${hour}`);
  }
});

void test('reminders: if Reddit refuses one it’s tried again; if the call breaks it isn’t', async () => {
  const kv = createFakeKv();
  await player(kv, 't2_ok', TODAY - 1, 3);
  await player(kv, 't2_refused', TODAY - 1, 3);
  const { sent, send } = outbox();
  assert.equal(await sendReminders(kv, async () => ['t2_refused'], at(20)), 1);
  assert.equal(await sendReminders(kv, send, at(21)), 1);
  assert.equal(sent[0]?.userId, 't2_refused');

  const kv2 = createFakeKv();
  await player(kv2, 't2_a', TODAY - 1, 3);
  const broken = async () => {
    throw new Error('timed out, and maybe sent');
  };
  assert.equal(await sendReminders(kv2, broken, at(20)), 0);
  assert.equal(await sendReminders(kv2, send, at(21)), 0);
});

void test('reminders: more players than Reddit takes at once', async () => {
  const kv = createFakeKv();
  for (let i = 0; i < 1203; i++) await player(kv, `t2_${i}`, TODAY - 1, 2);
  const sizes: number[] = [];
  const send = async ({ recipients }: { recipients: Recipient[] }) => {
    sizes.push(recipients.length);
    return [];
  };
  assert.equal(await sendReminders(kv, send, at(20)), 1203);
  assert.deepEqual(sizes, [1000, 203]);
});

void test('reminders: on, off, and gone with the account', async () => {
  const kv = createFakeKv();
  await saveReminder(kv, 't2_a', 12);
  assert.ok(await hasReminder(kv, 't2_a'));
  await removeReminder(kv, 't2_a');
  assert.ok(!(await hasReminder(kv, 't2_a')));
  await saveReminder(kv, 't2_a', 0);
  assert.ok(await hasReminder(kv, 't2_a'), 'hour 0 still counts as on');
  await forgetUser(kv, 't2_a', TODAY);
  assert.ok(!(await hasReminder(kv, 't2_a')));
});

void test('reminders: the wording has the streak in it and fits Reddit’s limits', () => {
  assert.ok(REMINDER_TITLE.includes('{{streak}}'));
  assert.ok(REMINDER_TITLE.replace('{{streak}}', '10000').length <= 60);
  assert.ok(REMINDER_BODY.length <= 100);
});

void test('reminder hour: before the day ends, and never at night, everywhere', () => {
  const zone = (offset: number) => (utc: number) =>
    Math.floor((((utc + offset) % 24) + 24) % 24);
  // [hours from UTC, hour it's sent there]
  for (const [offset, expected] of [
    [-10, 11], // Honolulu
    [-8, 13], // Los Angeles
    [-5, 16], // New York
    [0, 20], // London (21:00 is too late)
    [1, 20], // Berlin
    [5.5, 20], // Delhi
    [9, 20], // Tokyo
    [10.5, 20], // Adelaide in summer
    [13, 10], // Auckland in summer
  ] as const)
    assert.equal(
      zone(offset)(reminderHour(zone(offset))),
      expected,
      `${offset}`
    );
  for (let offset = -12; offset <= 14; offset += 0.25) {
    const utc = reminderHour(zone(offset));
    const local = zone(offset)(utc);
    assert.ok(utc >= 0 && utc <= LAST_UTC_HOUR, `${offset}: ${utc} UTC`);
    assert.ok(local >= 9 && local <= 20, `${offset}: ${local} local`);
  }
});

void test('reminder hour: only whole hours the job can still send at', () => {
  assert.equal(readReminderHour(0), 0);
  assert.equal(readReminderHour(LAST_UTC_HOUR), LAST_UTC_HOUR);
  for (const bad of [-1, 22, 24, 7.5, '7', null, undefined, Number.NaN])
    assert.equal(readReminderHour(bad), undefined);
});
