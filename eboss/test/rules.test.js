import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LGU } from '../shared/lgu.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (['data', 'node_modules', 'vendor', 'fonts'].includes(e.name) ? [] : e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const code = files(ROOT).filter((f) => /\.(js|html|css|svg|sh|yaml|json)$/.test(f) || f.endsWith('Caddyfile'));
test('the municipality is named only in shared/lgu.js', () => {
  const found = code.filter((f) => !f.endsWith('shared/lgu.js') && !f.includes(`${path.sep}test${path.sep}`) && new RegExp(LGU.shortName, 'i').test(fs.readFileSync(f, 'utf8')));
  assert.deepEqual(found.map((f) => path.relative(ROOT, f)), []);
});
test('no page runs an inline script', () => {
  for (const f of code.filter((x) => x.endsWith('.html'))) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /<script(?![^>]*src=)|\son\w+=/, f);
});
test('there is nothing to install', () => assert.equal(JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'))).dependencies, undefined));
