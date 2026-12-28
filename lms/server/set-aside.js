// Files a restore leaves without a record (chat files, profile pictures): kept beside their folder for 30
// days, as long as the copy of the data the restore replaced, so putting that copy back brings them back.
// Counted from the day they were set aside (the file's modified time is set to it).
import fs from 'node:fs';
import path from 'node:path';

export const ASIDE_DAYS = 30;
export const asideOf = (folder) => `${folder}-set-aside`;

export function setAside(aside, name, from) {
  fs.mkdirSync(aside, { recursive: true, mode: 0o700 });
  const to = path.join(aside, name);
  fs.renameSync(from, to);
  const now = new Date();
  fs.utimesSync(to, now, now);
}

export function takeBack(aside, name, to) {
  const from = path.join(aside, name);
  if (!fs.existsSync(from) || fs.existsSync(to)) return false;
  fs.mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 });
  fs.renameSync(from, to);
  return true;
}

export function sweepAside(aside, now = Date.now()) {
  if (!fs.existsSync(aside)) return 0;
  let n = 0;
  for (const f of fs.readdirSync(aside)) {
    const file = path.join(aside, f);
    if (now - fs.statSync(file).mtimeMs <= ASIDE_DAYS * 86400000) continue;
    fs.rmSync(file, { force: true });
    n++;
  }
  return n;
}
