import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { boldParts, parseMarkdown } from '../../shared/markdown.ts';
import { REPORT_URL, SUPPORT_SUBREDDIT } from '../../shared/support.ts';
import { ATTEMPT_TTL } from '../core/play.ts';
import { PUZZLE_DATA_TTL } from '../core/store.ts';

const read = (name: string) =>
  readFileSync(new URL(`../../../${name}`, import.meta.url), 'utf8');

const DAY = 24 * 60 * 60;

void test('markdown: titles, headings, lists and text, with either kind of line ending', () => {
  const expected = [
    { kind: 'title', text: 'Name' },
    { kind: 'heading', text: 'Part' },
    { kind: 'text', text: 'Some text.' },
    { kind: 'item', text: 'One' },
  ];
  const lines = ['# Name', '', '## Part', '', 'Some text.', '- One', ''];
  assert.deepEqual(parseMarkdown(lines.join('\n')), expected);
  assert.deepEqual(parseMarkdown(lines.join('\r\n')), expected);
});

void test('markdown: every second part is bold', () => {
  assert.deepEqual(boldParts('a **b** c'), ['a ', 'b', ' c']);
  assert.deepEqual(boldParts('**b** c'), ['', 'b', ' c']);
  assert.deepEqual(boldParts('plain'), ['plain']);
});

for (const name of ['PRIVACY.md', 'TERMS.md']) {
  void test(`${name} only uses Markdown the game can show`, () => {
    const blocks = parseMarkdown(read(name));
    assert.equal(blocks[0]?.kind, 'title');
    assert.equal(blocks.filter((b) => b.kind === 'title').length, 1);
    for (const { text } of blocks) {
      assert.doesNotMatch(text, /^(#|\* |>|\||\d+\.)|\]\(|`|__/, text);
      assert.equal(boldParts(text).length % 2, 1, `unclosed bold: ${text}`);
    }
  });

  void test(`${name} says when it was updated and how to get in touch`, () => {
    assert.match(read(name), /Last updated: \d{1,2} [A-Z][a-z]+ \d{4}/);
    assert.ok(read(name).includes(`r/${SUPPORT_SUBREDDIT}`));
  });
}

void test('the privacy policy gives the real storage times', () => {
  const policy = read('PRIVACY.md');
  assert.ok(
    policy.includes(`daily leaderboards: ${PUZZLE_DATA_TTL / DAY} days`)
  );
  assert.ok(policy.includes(`Unfinished puzzles: ${ATTEMPT_TTL / DAY} days`));
  assert.ok(
    policy.includes(
      `Puzzles played without logging in: ${ATTEMPT_TTL / DAY} days`
    )
  );
});

void test('reports go to the moderators of the support subreddit, on Reddit', () => {
  const url = new URL(REPORT_URL);
  assert.equal(url.origin, 'https://www.reddit.com');
  assert.equal(url.searchParams.get('to'), `/r/${SUPPORT_SUBREDDIT}`);
  assert.equal(url.searchParams.get('subject'), 'Pitched: problem report');
});
