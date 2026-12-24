// Which data a puzzle belongs to: the real game, or the preview before launch.
//
// Before launch day, players and scores go under `preview:`, so test games work in full but never
// count. On launch day everyone starts from zero.

import type { Launch } from '../../shared/daily.ts';
import { withPrefix, type Kv } from './kv.ts';

export type Stores = { live: Kv; preview: Kv };

export const storesFrom = (kv: Kv): Stores => ({
  live: kv,
  preview: withPrefix(kv, 'preview:'),
});

/** Where a puzzle's data lives. Without a launch date, everything is a preview. */
export const storeFor = (stores: Stores, puzzle: number, launch: Launch): Kv =>
  launch !== undefined && puzzle >= launch ? stores.live : stores.preview;
