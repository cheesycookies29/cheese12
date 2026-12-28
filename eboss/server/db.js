// All records in one JSON file, data/db.json, as CORE and ATLAS keep theirs. For the prototype only:
// production moves to PostgreSQL, one table per collection (README, "Before production").
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_FEES } from '../shared/fees.js';
import { DEFAULT_REQUIREMENTS, DEFAULT_HOLIDAYS } from '../shared/catalog.js';
import { DEFAULT_ROUTING } from '../shared/workflow.js';

export const emptyData = () => ({
  version: 1,
  settings: structuredClone({ fees: DEFAULT_FEES, nextFees: null, requirements: DEFAULT_REQUIREMENTS, routing: DEFAULT_ROUTING, holidays: DEFAULT_HOLIDAYS }),
  users: [], businesses: [], applications: [], inspections: [], permits: [], files: [], notices: [], outbox: [], audit: [],
  counters: {},
});

export function memoryDb() {
  const files = new Map();
  return { data: emptyData(), dir: null, save() {}, flush() {}, putFile: (id, b) => files.set(id, b), getFile: (id) => files.get(id), dropFile: (id) => files.delete(id), clearFiles: () => files.clear() };
}

export function openDb(file) {
  const dir = path.dirname(file);
  const store = path.join(dir, 'files');
  fs.mkdirSync(store, { recursive: true, mode: 0o750 });
  const data = emptyData();
  if (fs.existsSync(file)) {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    Object.assign(data, saved, { settings: { ...data.settings, ...saved.settings } }); // a setting added by an update gets its default
  }
  let timer = null;
  const db = {
    data, dir,
    // Written beside the file and then renamed, so a power cut never leaves half a file.
    flush() {
      clearTimeout(timer);
      timer = null;
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(db.data), { mode: 0o640 });
      fs.renameSync(`${file}.tmp`, file);
    },
    save() { timer ||= setTimeout(() => { try { db.flush(); } catch (err) { console.error('Could not save:', err.message); } }, 150); },
    putFile: (id, bytes) => fs.writeFileSync(path.join(store, id), bytes, { mode: 0o640 }),
    getFile: (id) => (/^[\w-]+$/.test(id) && fs.existsSync(path.join(store, id)) ? fs.readFileSync(path.join(store, id)) : null),
    dropFile: (id) => fs.rmSync(path.join(store, id), { force: true }),
    clearFiles: () => { for (const f of fs.readdirSync(store)) fs.rmSync(path.join(store, f)); },
  };
  return db;
}
