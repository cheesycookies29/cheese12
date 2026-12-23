// Page caching (0.94). Every page fetched all of CORE's code again on each visit (Cache-Control:
// no-store on every file: about 0.8 MB compressed, 108 files for the CORE home). Now:
//  - the code, styles and fonts are served under an address with the build's id in it
//    (/v/<build>/js/app.js), which a browser keeps for a year: a new build is a new address;
//  - the pages (index.html and the others) are never kept, and name the current build's addresses,
//    with an import map for the modules imported by an absolute path ('/shared/…', '/js/…');
//  - a file asked for by its plain address (an image, a link from an older page) is kept but checked
//    each time: an unchanged file answers 304 Not Modified, without its bytes.
// The build's id is a hash of the files themselves, worked out when CORE starts (a deploy restarts it).
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

// What a page loads by address (scripts, styles, the fonts the styles name): versioned.
export const VERSIONED_DIRS = ['js', 'css', 'shared'];
export const YEAR = 'public, max-age=31536000, immutable';
export const CHECK = 'no-cache';

// The files a build's id covers: public/ (not the unlisted private pages) and shared/.
function filesUnder(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir).sort()) {
    const file = path.join(dir, name);
    const st = fs.statSync(file);
    if (st.isDirectory()) filesUnder(file, out);
    else if (st.isFile()) out.push(file);
  }
  return out;
}
export function buildIdOf(root) {
  const h = createHash('sha256');
  for (const base of [path.join(root, 'public'), path.join(root, 'shared')]) {
    for (const file of filesUnder(base)) {
      const rel = path.relative(root, file).split(path.sep).join('/');
      if (rel.startsWith('public/private/')) continue;
      h.update(rel).update('\0').update(fs.readFileSync(file)).update('\0');
    }
  }
  return h.digest('hex').slice(0, 12);
}

// /v/<build>/js/app.js → { build, pathname: '/js/app.js' }; anything else → null.
export function splitVersioned(pathname) {
  const m = /^\/v\/([0-9a-f]{6,32})(\/.+)$/.exec(pathname);
  return m ? { build: m[1], pathname: m[2] } : null;
}

// The import map a page carries: a module imported by an absolute path gets the build's address too,
// so it is kept, and loaded once (the same address as the relative imports reach).
export const importMapOf = (build) => JSON.stringify({ imports: Object.fromEntries(['js', 'shared'].map((d) => [`/${d}/`, `/v/${build}/${d}/`])) });
// Its hash, for the pages' Content-Security-Policy (an import map is an inline script).
export const importMapHash = (build) => `'sha256-${createHash('sha256').update(importMapOf(build)).digest('base64')}'`;

// A page as served: its scripts and styles at the build's addresses, the import map before its
// first module script.
export function versionPage(html, build) {
  let out = String(html).replace(/(\s(?:src|href)=")\/(js|css|shared)\//g, `$1/v/${build}/$2/`);
  const at = out.search(/<script\b[^>]*\btype="module"/);
  if (at >= 0 && !out.includes('type="importmap"')) out = `${out.slice(0, at)}<script type="importmap">${importMapOf(build)}</script>\n  ${out.slice(at)}`;
  return out;
}

// A file's tag for "has it changed?", and whether the browser's copy is the same. A proxy that
// compresses the answer may make the tag weak (W/"…") or add the encoding ("…-gzip"): still the same.
export const etagOf = (buf) => `"${createHash('sha1').update(buf).digest('base64url').slice(0, 22)}"`;
const bare = (tag) => tag.trim().replace(/^W\//, '').replace(/^"|"$/g, '').replace(/-(gzip|br|zstd|deflate)$/, '');
export function notModified(ifNoneMatch, etag) {
  if (!ifNoneMatch) return false;
  if (ifNoneMatch.trim() === '*') return true;
  return ifNoneMatch.split(',').some((t) => bare(t) === bare(etag));
}
