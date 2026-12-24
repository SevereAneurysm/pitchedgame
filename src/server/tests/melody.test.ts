import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  memoryMelody,
  generateMelody,
  zenLength,
  zenMelody,
} from '../../shared/melody.ts';
import { HIGH_MIDI, LOW_MIDI } from '../../shared/music.ts';

const TONIC_PITCH_CLASS: Record<string, number> = {
  C: 0,
  D: 2,
  Eb: 3,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  Bb: 10,
  B: 11,
};

void test('the same seed always gives the same melody', () => {
  assert.deepEqual(memoryMelody('salt', 5), memoryMelody('salt', 5));
  assert.notDeepEqual(memoryMelody('salt', 5), memoryMelody('salt', 6));
});

void test('daily melodies: 8 notes, on the keyboard, end on the home note, fill whole bars', () => {
  for (let day = 1; day <= 400; day++) {
    const m = memoryMelody('test-salt', day);
    assert.equal(m.notes.length, 8);
    for (const n of m.notes) {
      assert.ok(
        n.midi >= LOW_MIDI && n.midi <= HIGH_MIDI,
        `day ${day}: ${n.midi} off the keyboard`
      );
    }
    const last = m.notes[m.notes.length - 1];
    assert.ok(last);
    assert.equal(
      last.midi % 12,
      TONIC_PITCH_CLASS[m.tonic],
      `day ${day} ends off the home note`
    );
    const beats = m.notes.reduce((sum, n) => sum + n.beats, 0);
    assert.equal(beats % 4, 0, `day ${day} has ${beats} beats`);
    assert.ok(
      new Set(m.notes.map((n) => n.midi)).size >= 4,
      `day ${day} is too repetitive`
    );
  }
});

void test('melodies mostly move by small steps', () => {
  let small = 0;
  let total = 0;
  for (let day = 1; day <= 200; day++) {
    const notes = memoryMelody('steps', day).notes;
    for (let i = 1; i < notes.length; i++) {
      const a = notes[i - 1];
      const b = notes[i];
      if (!a || !b) continue;
      total++;
      if (Math.abs(a.midi - b.midi) <= 4) small++;
    }
  }
  assert.ok(
    small / total > 0.7,
    `only ${Math.round((100 * small) / total)}% small steps`
  );
});

void test('zen phrases are short and grow slowly', () => {
  assert.equal(zenLength(0), 3);
  assert.equal(zenLength(2), 3);
  assert.equal(zenLength(3), 4);
  assert.equal(zenLength(100), 6);
  for (let i = 0; i < 60; i++) {
    const m = zenMelody('run', i);
    assert.equal(m.notes.length, zenLength(i));
    for (let j = 1; j < m.notes.length; j++) {
      const a = m.notes[j - 1];
      const b = m.notes[j];
      if (a && b)
        assert.ok(Math.abs(a.midi - b.midi) <= 7, `zen ${i} has a big leap`);
    }
  }
});

void test('generator handles every supported length', () => {
  for (let length = 3; length <= 9; length++) {
    for (let s = 0; s < 30; s++) {
      assert.equal(
        generateMelody(`len${length}-${s}`, { length, simple: false }).notes
          .length,
        length
      );
    }
  }
});
