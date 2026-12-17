// The finance dashboard's pieces, drawn from the day sheet the server describes (server/finance-dashboard.js):
// sheet lines, desk blocks and their parts (figures, sentences, rows, meters, dates, bars, the weight bar and
// folds), and the side sheets with their actions. Every office's dashboard is made of these; the markup is the
// shared day-sheet kit (/js/dash.js, css/dashboard.css).
import { html } from '../../ui.js';
import {
  sheet, group, line, empty, note, passedOn, layerHref, block, val, say, rows, row, dates, meter, splitMeter, weight, key, bars, fold, kv, btn, panel, undoLine,
} from '../../dash.js';

// ----- The sheet -----
// said: the word a screen reader says for the colour where it does not mean late or soon ('' when `when` says it).
const lineOf = (i) => line({ fig: i.fig, title: i.title, where: i.where, detail: i.detail, when: i.when, whenNote: i.whenNote, tone: i.tone, said: i.said ?? null, href: i.href, opens: i.panel || '', quiet: i.quiet, one: i.one });
const BUCKETS = ['late', 'today', 'waiting', 'plans', 'close'];
const groupsOf = (s, list, lineFn) => BUCKETS.map((b) => group(s.caps[b] || '', list.filter((i) => i.bucket === b).map(lineFn), { late: b === 'late' }));

// done: the result of an action just made in a side sheet ("Approved DV … · ₱124,300.00."), at the top of the sheet.
export function daySheet(s, done = '') {
  const shown = s.items.filter((i) => !i.folded);
  const groups = groupsOf(s, shown, lineOf);
  // The lines not shown: "All N in <office>", each a side sheet with that office's lines (moreSheet).
  const more = s.more?.length
    ? html`<p class="t-clear t-mores">More: ${s.more.map((m, n) => html`${n ? ' · ' : ''}<a class="t-more" href="${layerHref(m.id)}" data-opens="${m.id}" aria-haspopup="dialog">${m.label}</a>`)}</p>`
    : '';
  const passed = s.passed.map((p) => passedOn(html`${p.strong ? html`<strong>${p.strong}</strong> ` : ''}${p.intro}`, p.lines.map(lineOf)));
  const link = (n) => (n.link ? html` <a class="t-more" href="${n.link.href}">${n.link.label}</a>` : '');
  // A warning (the NCA that lapses) takes the colour of the one rule for due dates: red on the day, amber within
  // 7 days, plain before; its words say when.
  const warnNote = (n) => {
    const text = html`<strong>${n.strong}</strong> ${n.text}${link(n)}`;
    if (n.tone === 'late') return note(text);
    return n.tone === 'soon' ? html`<p class="t-note soon"><span>${text}</span></p>` : note(text, { late: false });
  };
  const notes = s.notes.map((n) => (n.warn
    ? warnNote(n)
    : n.rule
      ? html`<hr class="t-sheet-rule" /><p class="t-sub">${n.strong ? html`<strong>${n.strong}</strong> ` : ''}${n.text}${link(n)}</p>`
      : html`<p class="t-clear">${n.strong ? html`<strong>${n.strong}</strong> ` : ''}${n.text}${link(n)}</p>`));
  const nothing = !s.items.length && s.empty
    ? empty(s.empty.title, ` ${s.empty.text}`)
    : !s.items.length
    ? empty(s.passed.length ? 'Nothing waits for you now.' : 'Nothing waits for you.', s.next ? ` ${s.next}` : ' New work shows here as it reaches your office.')
    : '';
  return sheet({ title: s.title, sum: s.sum, amounts: s.amounts, wide: s.wide, id: 'wait-h', span: '' }, done ? undoLine(done) : '', nothing, groups, more, passed, notes);
}

// "All N in <office>": every line of one office (or of the whole sheet), grouped by time as on the sheet. The lines
// go to their record (a side sheet does not open another).
export function moreSheet(s, m) {
  const list = s.items.filter((i) => !m.office || i.office === m.office);
  const wide = list.some((i) => Math.abs(Number(i.amount) || 0) >= 1e6);
  const lineFn = (i) => line({ fig: i.fig, title: i.title, detail: i.detail, when: i.when, whenNote: i.whenNote, tone: i.tone, said: i.said ?? null, href: i.href, quiet: i.quiet, one: i.one });
  return panel({
    id: m.id, fig: String(m.n), title: m.title,
    why: m.late ? `${m.n} waiting; ${m.late} ${m.late === 1 ? 'is' : 'are'} late.` : `${m.n} waiting; none is late.`, whyLate: m.late > 0,
    body: html`<div class="t-panel-lines ${s.amounts ? 't-amounts' : ''} ${wide ? 't-wide' : ''}">${groupsOf(s, list, lineFn)}</div>`,
    foot: html`<button type="button" class="t-btn second" data-close>Close</button>`,
  });
}

// ----- Desk blocks -----
const soonTail = (detail, soon) => {
  if (!soon || !detail.includes(' · ')) return detail;
  const at = detail.lastIndexOf(' · ');
  return html`${detail.slice(0, at)} · <span class="t-soon">${detail.slice(at + 3)}</span>`;
};
const rowTitle = (r) => (r.key != null ? html`${key(r.key)}${r.title}` : r.title);
const rowDetail = (r) => (r.flag ? html`${r.detail}${r.detail ? ' · ' : ''}<span class="t-flag ${r.flagTone === 'soon' ? 'soon' : ''}">${r.flag}</span>` : r.detail || '');
const meterRow = (m) => html`<div class="t-row has-meter"><span><strong>${m.title}</strong>${m.detail ? html`<small>${m.detail}</small>` : ''}</span><span class="t-n">${m.n}</span></div>${meter(m.part, m.whole, m.label)}`;

export function part(p) {
  if (!p) return '';
  if (p.val) return val(p.val.value, p.val.unit || '');
  if (p.say) return say(p.link ? html`${p.say.text} <a href="${p.link.href}">${p.link.label}</a>` : p.say.text, p.say.tone || '');
  if (p.rows) return rows(p.rows.map((r) => ({ title: rowTitle(r), detail: rowDetail(r), n: r.n ?? '', tone: r.tone || '', href: r.href || '', cls: r.strong ? 'next' : '' })));
  if (p.meter) return meterRow(p.meter);
  if (p.dates) return dates(p.dates.map((d) => ({ date: d.date, title: d.title, detail: soonTail(d.detail || '', d.soon) })));
  if (p.bars) return bars(p.bars, p.max != null ? { max: p.max } : {}); // the kit sets the labels' weight
  if (p.weight) return weight(p.weight.parts, p.weight.label);
  if (p.folds) return html`${p.folds.map(foldOf)}`;
  if (p.kv) return kv(p.kv);
  if (p.h) return html`<h3>${p.h}</h3>`;
  if (p.split) return splitMeter(p.split.used, p.split.adds, p.split.whole, p.split.label);
  return '';
}

// A fold: the row opens in place (a fund's accounts, a month's closing steps, the items above their reorder point).
function foldOf(f) {
  const body = f.rows.length
    ? html`<ul class="t-rows">${f.rows.map((r) => html`${row({ title: r.title, detail: rowDetail(r), n: r.n ?? '', tone: r.tone || '', href: r.href || '' })}${r.meter ? html`<li class="t-fold-meter">${meter(r.meter.part, r.meter.whole, r.meter.label)}</li>` : ''}`)}</ul>`
    : say(f.empty || 'Nothing here yet.');
  return fold({ label: f.key != null ? html`${key(f.key)}${f.label}` : f.label, detail: f.detail || '', n: f.n, id: f.id }, body);
}

export const deskBlock = (b, span = '') => block({ title: b.title, total: b.total || '', link: b.link || null, span, id: `blk-${b.id}-h` }, b.parts.map(part));
// Someone with several offices gets the first office's block under the sheet, and the others' folded into one block:
// a row each, which opens in place (the page stays short on a phone).
export function deskBelow(blocks, several) {
  if (!several || blocks.length < 3) return blocks.map((b) => deskBlock(b));
  const [first, ...rest] = blocks;
  return [deskBlock(first), block({ title: 'More from your offices', id: 'blk-more-h' }, rest.map((b) => fold(
    { label: b.title, detail: b.total || '', id: `blk-${b.id}` },
    html`${b.parts.map(part)}${b.link ? html`<p class="t-say"><a class="t-more" href="${b.link.href}">${b.link.label}</a></p>` : ''}`,
  )))];
}

// ----- Side sheets -----
export function sidePanel(p) {
  const foot = html`${p.actions.map((a, n) => (a.close
    ? html`<button type="button" class="t-btn second" data-close>${a.label}</button>`
    : a.href
      ? btn(a.label, { href: a.href, second: !a.primary })
      : html`<button type="button" class="t-btn ${a.primary ? '' : 'second'}" data-act="${n}">${a.label}</button>`))}`;
  return panel({ id: p.id, fig: p.fig, title: p.title, why: p.why, whyLate: p.whyLate, context: p.context || '', body: html`${p.parts.map(part)}<p class="t-say late t-act-error" role="alert" hidden></p>`, foot });
}
