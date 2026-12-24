// The retry helper the Daily screen uses when sending the answer fails.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isRetryableStatus,
  RETRY_DELAYS_MS,
  withRetry,
} from '../../shared/retry.ts';

const noWait = async (): Promise<void> => undefined;

void test('network errors, 409 and 5xx are retried; other 4xx are not', () => {
  assert.equal(isRetryableStatus(undefined), true);
  assert.equal(isRetryableStatus(409), true);
  assert.equal(isRetryableStatus(500), true);
  assert.equal(isRetryableStatus(503), true);
  assert.equal(isRetryableStatus(400), false);
  assert.equal(isRetryableStatus(401), false);
  assert.equal(isRetryableStatus(404), false);
});

void test('a first-try success runs the task once', async () => {
  let calls = 0;
  const value = await withRetry(
    async () => {
      calls++;
      return 'ok';
    },
    () => true,
    RETRY_DELAYS_MS,
    noWait
  );
  assert.equal(value, 'ok');
  assert.equal(calls, 1);
});

void test('retries after each delay, then succeeds', async () => {
  let calls = 0;
  const waits: number[] = [];
  const value = await withRetry(
    async () => {
      calls++;
      if (calls < 3) throw new Error('flaky');
      return calls;
    },
    () => true,
    [10, 20],
    async (ms) => {
      waits.push(ms);
    }
  );
  assert.equal(value, 3);
  assert.deepEqual(waits, [10, 20]);
});

void test('throws the last error once the retries run out', async () => {
  let calls = 0;
  await assert.rejects(
    withRetry(
      async () => {
        calls++;
        throw new Error(`fail ${calls}`);
      },
      () => true,
      [1, 1],
      noWait
    ),
    /fail 3/
  );
  assert.equal(calls, 3);
});

void test('an error that is not worth retrying is thrown straight away', async () => {
  let calls = 0;
  await assert.rejects(
    withRetry(
      async () => {
        calls++;
        throw new Error('bad input');
      },
      () => false,
      [1, 1],
      noWait
    ),
    /bad input/
  );
  assert.equal(calls, 1);
});
