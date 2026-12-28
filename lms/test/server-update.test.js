// The server's updater (deploy/aws/update.sh), run in a scratch folder with stand-ins for systemctl, curl,
// rsync and df: a version that does not start, a disk that fills halfway, and too little room to begin.
// Whatever happens, ATLAS ends up running, with every change people saved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tempDir } from './support.js';

const SCRIPT = new URL('../deploy/aws/update.sh', import.meta.url);
const has = (cmd) => spawnSync('sh', ['-c', `command -v ${cmd}`]).status === 0;
const skip = process.platform !== 'linux' || !['bash', 'flock', 'tar', 'df', 'du'].every(has) ? 'needs a Linux shell' : false;

function server() {
  const w = tempDir('atlas-update-');
  const p = (...x) => path.join(w, ...x);
  const write = (f, text, mode) => {
    fs.mkdirSync(path.dirname(p(f)), { recursive: true });
    fs.writeFileSync(p(f), text);
    if (mode) fs.chmodSync(p(f), mode);
  };
  const sh = (name, body) => write(`bin/${name}`, `#!/bin/bash\n${body}\n`, 0o755);
  let script = fs.readFileSync(SCRIPT, 'utf8');
  for (const [from, to] of [['[ "$(id -u)" = 0 ]', 'true'], ['/etc/ltdc-lms/server.env', p('server.env')], ['/run/ltdc-lms-update.lock', p('lock')], [/\/opt\/ltdc-lms/g, p('app')], [/seq 1 \d+/, 'seq 1 2'], ['http://127.0.0.1:3100/healthz', 'HEALTH']]) {
    const next = script.replace(from, to);
    assert.notEqual(next, script, `${from} is in update.sh`);
    script = next;
  }
  write('update.sh', script);
  write('server.env', 'LMS_REPO=o/r; LMS_BRANCH=b\n');
  // ATLAS answers when it is started and its code is not the bad version.
  sh('systemctl', `echo "$1" >> ${p('calls')}
[ "$1" = stop ] && { [ -f ${p('running')} ] && [ -f ${p('on-stop.json')} ] && mv ${p('on-stop.json')} ${p('app/data/db.json')}; rm -f ${p('running')}; }
[ "$1" = start ] && { touch ${p('running')}; grep -q bad ${p('app/server.js')} && echo '{"news":["written by the bad version"]}' > ${p('app/data/db.json')}; }
exit 0`);
  sh('curl', `case "$*" in
*HEALTH*) [ -f ${p('running')} ] && ! grep -q bad ${p('app/server.js')};;
*api.github*) printf '{"sha":"%s"}' "$(cat ${p('latest')})";;
*codeload*) while [ $# -gt 0 ]; do [ "$1" = -o ] && cp ${p('src.tar.gz')} "$2"; shift; done;;
esac`);
  // rsync -a [--delete] [--exclude /data/] FROM/ TO/. "full" makes the copy of the new version stop halfway.
  sh('rsync', `from="\${@: -2:1}"; to="\${@: -1}"; mkdir -p "$to"
if [ -f ${p('full')} ] && [ "$to" = ${p('app')}/ ] && [ "$from" != ${p('app.previous')}/ ]; then cp "$from/a.js" "$to/a.js"; echo "No space left on device" >&2; exit 11; fi
case "$*" in *--delete*) find "$to" -mindepth 1 -maxdepth 1 ! -name data -exec rm -rf {} +;; esac
find "$from" -mindepth 1 -maxdepth 1 ! -name data -exec cp -a {} "$to" \\;`);
  for (const c of ['runuser', 'unshare', 'journalctl', 'chown', 'sleep']) sh(c, '[ -n "$ATLAS_ECHO" ] && echo "# pass 1"; exit 0');
  const version = (commit, code) => {
    fs.rmSync(p('src'), { recursive: true, force: true });
    write('src/x/lms/server.js', code);
    write('src/x/lms/a.js', code);
    assert.equal(spawnSync('tar', ['czf', p('src.tar.gz'), '-C', p('src'), 'x']).status, 0);
    write('latest', commit);
  };
  write('app/server.js', 'old');
  write('app/a.js', 'old');
  write('app/build.json', '{"commit":"old0000"}');
  write('app/data/db.json', '{"news":["before"]}');
  fs.mkdirSync(p('app/data/backups'));
  write('running', '');
  write('calls', '');
  const read = (f) => fs.readFileSync(p(f), 'utf8').trim();
  return {
    p, write, sh, version, read,
    calls: () => read('calls').split('\n').filter(Boolean),
    running: () => fs.existsSync(p('running')),
    copies: () => fs.readdirSync(p('app/data/backups')).sort(),
    run: (...args) => {
      const r = spawnSync('bash', [p('update.sh'), ...args], { encoding: 'utf8', timeout: 30000, env: { PATH: `${p('bin')}:${process.env.PATH}`, HOME: w } });
      return { status: r.status, out: r.stdout + r.stderr };
    },
  };
}

test('a good version is installed, with a copy of the data as it was when ATLAS had stopped', { skip }, () => {
  const s = server();
  s.version('good111', 'good');
  s.write('on-stop.json', '{"news":["before","saved as it stopped"]}');
  const r = s.run();
  assert.equal(r.status, 0, r.out);
  assert.equal(s.read('app/server.js'), 'good');
  assert.match(s.read('app/build.json'), /good111/);
  assert.ok(s.running());
  assert.equal(s.copies().length, 1);
  assert.match(s.read(`app/data/backups/${s.copies()[0]}`), /saved as it stopped/);
  assert.equal(s.run().status, 0);
  assert.deepEqual(s.calls(), ['stop', 'start'], 'nothing to do the next time');
});

test('a version that does not start: the one before runs again, no saved change is lost, and it is not tried again', { skip }, () => {
  const s = server();
  s.version('bad2222', 'bad');
  s.write('on-stop.json', '{"news":["before","saved as it stopped"]}');
  const r = s.run();
  assert.equal(r.status, 1);
  assert.equal(s.read('app/server.js'), 'old');
  assert.ok(s.running());
  assert.match(s.read('app/data/db.json'), /saved as it stopped/);
  assert.ok(s.copies().some((f) => /^db-after-failed-update-/.test(f) && /bad version/.test(s.read(`app/data/backups/${f}`))), 'what the failed version wrote is kept aside');
  // Ten minutes later, the timer: the same version is left alone.
  const before = s.calls().length;
  const copies = s.copies().length;
  const again = s.run();
  assert.match(again.out, /did not start/);
  assert.equal(s.calls().length, before, 'ATLAS is not stopped again');
  assert.equal(s.copies().length, copies);
  // Asked for by a person, it is tried; a newer version is installed as usual.
  assert.equal(s.run('--force').status, 1);
  assert.ok(s.calls().length > before);
  s.version('good333', 'good');
  assert.equal(s.run().status, 0);
  assert.equal(s.read('app/server.js'), 'good');
});

test('the disk fills while the new version is copied in: the one before is put back whole and started', { skip }, () => {
  const s = server();
  s.version('good444', 'good');
  s.write('full', '');
  const r = s.run();
  assert.notEqual(r.status, 0);
  assert.deepEqual([s.read('app/server.js'), s.read('app/a.js')], ['old', 'old']);
  assert.match(s.read('app/build.json'), /old0000/);
  assert.match(s.read('app/data/db.json'), /before/);
  assert.ok(s.running(), r.out);
  // Not the version's fault: it is installed once there is room.
  fs.rmSync(s.p('full'));
  assert.equal(s.run().status, 0);
  assert.equal(s.read('app/server.js'), 'good');
});

test('too little room for the update: ATLAS is not stopped, and the answer says how much is needed', { skip }, () => {
  const s = server();
  s.version('good555', 'good');
  s.sh('df', 'printf "Filesystem 1024-blocks Used Available Capacity Mounted\\nx 100 99 1 99%% /\\n"');
  const r = s.run();
  assert.equal(r.status, 1);
  assert.match(r.out, /Not enough free disk space/);
  assert.deepEqual(s.calls(), []);
  assert.equal(s.read('app/server.js'), 'old');
});

test('copies from before earlier updates: the newest ten are kept', { skip }, () => {
  const s = server();
  for (let i = 10; i < 25; i++) s.write(`app/data/backups/db-before-update-2026-11-${i}-0900.json`, '{}');
  s.write('app/data/backups/db-2026-11-01.json', '{}');
  s.version('good666', 'good');
  assert.equal(s.run().status, 0);
  const kept = s.copies().filter((f) => f.startsWith('db-before-update-'));
  assert.equal(kept.length, 10);
  assert.ok(!kept.includes('db-before-update-2026-11-15-0900.json') && kept.includes('db-before-update-2026-11-24-0900.json'));
  assert.ok(s.copies().includes('db-2026-11-01.json'), 'nightly copies are not touched');
});

test('the nightly copies take in chat files and pictures, and the audit log is compressed', () => {
  const cron = fs.readFileSync(new URL('../deploy/aws/ltdc-lms-backup.cron', import.meta.url), 'utf8').split('\n').filter((l) => /^\d/.test(l));
  for (const folder of ['chat-files', 'avatars']) assert.ok(cron.some((l) => l.includes(`data/${folder}/ `)), folder);
  assert.ok(cron.some((l) => /gzip/.test(l) && /audit-log-/.test(l)));
  assert.ok(cron.every((l) => !/[^\\]%/.test(l)), 'a bare % ends a cron command');
});
