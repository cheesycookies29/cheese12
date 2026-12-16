// The app and its guides never name a real client school: user-visible text (guides, browser code,
// shared labels and hints) says "the school". Code comments may still cite where a rule came from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const files = (dir, ext) => readdirSync(join(ROOT, dir)).flatMap((f) => {
  const p = join(dir, f);
  return statSync(join(ROOT, p)).isDirectory() ? files(p, ext) : ext.some((e) => f.endsWith(e)) ? [p] : [];
});
const NAME = /\bCBSUA\b|Central Bicol State/i;

test('no real client school is named in the guides or in text the app shows', () => {
  const found = [];
  for (const f of [...files('docs/guides', ['.md']), ...files('public', ['.js', '.html']), ...files('shared', ['.js'])]) {
    readFileSync(join(ROOT, f), 'utf8').split('\n').forEach((line, i) => {
      if (NAME.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line)) found.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(found, []);
});
