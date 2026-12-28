// Where a restore's file comes from (Admin panel → Demo data & backup). A real school's backup is far larger
// than one request may be, so the browser sends it in pieces to a file beside the data; or an administrator
// picks one of the copies already on the server (nightly, before an update, before an earlier restore).
// Either way the restore then reads the file from the disk (server/db.js readJsonFile), whatever its size.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { HttpError } from './util.js';
import { readJsonFile } from './db.js';
import { cleanLoaded, t } from './validate.js';

export const RESTORE_PIECE_BYTES = 4 * 1024 * 1024;
const RESTORE_MAX_BYTES = 4 * 1024 * 1024 * 1024;
const IDLE_MS = 60 * 60 * 1000; // an upload nobody goes on with
const COPY_NAME = /^db-[0-9A-Za-z][0-9A-Za-z.-]*\.json$/;
const kindOf = (name) => (/^db-\d{4}-\d{2}-\d{2}\.json$/.test(name) ? 'nightly' : name.startsWith('db-before-restore-') ? 'restore' : name.startsWith('db-before-update-') ? 'update' : name.startsWith('db-after-failed-update-') ? 'failed' : 'other');
const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};

export function registerRestoreFiles(route, db) {
  const folder = db.dir || os.tmpdir();
  const backups = db.dir && path.join(db.dir, 'backups');
  const uploads = new Map(); // id → { userId, file, size, got, at }
  const drop = (id) => {
    const u = uploads.get(id);
    if (!u) return;
    uploads.delete(id);
    fs.rmSync(u.file, { force: true });
  };
  if (db.dir && fs.existsSync(db.dir)) for (const f of fs.readdirSync(db.dir)) if (/^restore-[0-9a-f-]{36}\.json\.tmp$/.test(f)) fs.rmSync(path.join(db.dir, f), { force: true }); // left by a restart
  const tidy = (userId = null) => {
    for (const [id, u] of uploads) if (u.userId === userId || Date.now() - u.at > IDLE_MS) drop(id);
  };
  setInterval(() => tidy(), IDLE_MS).unref?.();

  // Room for the file, for the copy of the data it replaces and for the data file written from it.
  const room = (size) => {
    try {
      const st = fs.statfsSync(folder);
      return Number(st.bavail) * Number(st.bsize) > size * 2 + (db.file ? fs.statSync(db.file).size : 0) + 200 * 1024 * 1024;
    } catch {
      return true; // not known on this system
    }
  };

  route('POST', '/api/admin/restore/uploads', 'admin:data.manage', ({ body, user }) => {
    if (!(body.size > 0)) fail('That file is empty.');
    if (body.size > RESTORE_MAX_BYTES) fail('That file is larger than any ATLAS backup.');
    tidy(user.id); // one at a time for each person
    if (!room(body.size)) fail('The server does not have enough free disk space for this restore. Free some space, then try again.', 507);
    const id = randomUUID();
    const file = path.join(folder, `restore-${id}.json.tmp`);
    fs.writeFileSync(file, '', { mode: 0o600 });
    uploads.set(id, { userId: user.id, file, size: body.size, got: 0, at: Date.now() });
    return { id, pieceBytes: RESTORE_PIECE_BYTES };
  }, { audit: false, body: { name: t.str(300), size: t.int(0) } });

  route('PUT', '/api/admin/restore/uploads/:id', 'admin:data.manage', ({ params, body, user }) => {
    const u = uploads.get(params.id);
    if (!u || u.userId !== user.id) fail('This upload is no longer on the server. Choose the file again.', 404);
    const piece = Buffer.from(String(body.data || ''), 'base64');
    if (piece.length && body.at + piece.length === u.got) return { got: u.got, size: u.size }; // sent again: its answer was lost on the way
    if (body.at !== u.got) fail(`The next piece starts at ${u.got}.`, 409);
    if (!piece.length || piece.length > RESTORE_PIECE_BYTES) fail('That piece is empty or too large.');
    if (u.got + piece.length > u.size) fail('The file is larger than it said it was.');
    try {
      fs.appendFileSync(u.file, piece);
    } catch (err) {
      drop(params.id);
      fail(`The file could not be saved on the server (${err.code || err.message}). Nothing was restored.`, 507);
    }
    u.got += piece.length;
    u.at = Date.now();
    return { got: u.got, size: u.size };
  }, { audit: false, body: { at: t.int(0), data: t.str(Math.ceil(RESTORE_PIECE_BYTES / 3) * 4 + 8) } });

  route('GET', '/api/admin/restore/copies', 'admin:data.manage', () => {
    let names = [];
    try {
      names = backups ? fs.readdirSync(backups).filter((f) => COPY_NAME.test(f)) : [];
    } catch {} // no folder yet
    const copies = names.flatMap((name) => {
      try {
        const st = fs.statSync(path.join(backups, name));
        return st.isFile() ? [{ name, kind: kindOf(name), size: st.size, at: st.mtime.toISOString() }] : [];
      } catch {
        return []; // deleted meanwhile
      }
    });
    return { copies: copies.sort((a, b) => b.at.localeCompare(a.at)) };
  });

  // The file a restore asks for: { data, file, done() }. An uploaded file goes when the restore is over, done
  // or refused; a copy on the server stays.
  function open({ upload, copy }, user) {
    let file;
    let done = () => {};
    if (upload) {
      const u = uploads.get(String(upload));
      if (!u || u.userId !== user.id) fail('This upload is no longer on the server. Choose the file again.', 404);
      if (u.got !== u.size) fail('The upload is not finished.', 409);
      file = u.file;
      done = () => drop(String(upload));
    } else {
      const name = String(copy);
      if (!backups || !COPY_NAME.test(name) || !fs.existsSync(path.join(backups, name))) fail('That copy is no longer on the server.', 404);
      file = path.join(backups, name);
    }
    try {
      return { data: cleanLoaded(readJsonFile(file)), file, done };
    } catch {
      done();
      return fail('That file is not an ATLAS backup, or it is damaged.');
    }
  }
  return { open };
}
