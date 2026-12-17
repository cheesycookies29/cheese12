// The finance dashboard's pieces, drawn from the day sheet the server describes (server/finance-dashboard.js):
// sheet lines, desk blocks and their parts (figures, sentences, rows, meters, dates, bars, the weight bar and
// folds), and the side sheets with their actions. Every office's dashboard is made of these; the markup is the
// shared day-sheet kit (/js/dash.js, css/dashboard.css).
import { html } from '../../ui.js';
import {
  sheet, group, line, empty, note, block, val, say, rows, row, dates, meter, splitMeter, weight, key, bars, fold, kv, btn, panel,
} from '../../dash.js';

// ----- The sheet -----
const lineOf = (i) => line({ fig: i.fig, title: i.title, where: i.where, detail: i.detail, when: i.when, whenNote: i.whenNote, tone: i.tone, href: i.href, opens: i.panel || '', quiet: i.quiet, one: i.one });

export function daySheet(s) {
  const by = (b) => s.items.filter((i) => i.bucket === b);
  const groups = ['late', 'today', 'waiting', 'plans', 'close'].map((b) => group(s.caps[b] || '', by(b).map(lineOf), { late: b === 'late' }));
  const passedOn = s.passed.map((p, n) => html`
    <hr class="t-sheet-rule" />
    <p class="t-sub">${p.strong ? html`<strong>${p.strong}</strong> ` : ''}${p.intro}</p>
    ${p.lines.map(lineOf)}${n < s.passed.length - 1 ? '' : ''}`);
  const link = (n) => (n.link ? html` <a class="t-link" href="${n.link.href}">${n.link.label}</a>` : '');
  const notes = s.notes.map((n) => (n.late
    ? note(html`<strong>${n.strong}</strong> ${n.text}${link(n)}`)
    : n.rule
      ? html`<hr class="t-sheet-rule" /><p class="t-sub">${n.strong ? html`<strong>${n.strong}</strong> ` : ''}${n.text}${link(n)}</p>`
      : html`<p class="t-clear">${n.strong ? html`<strong>${n.strong}</strong> ` : ''}${n.text}${link(n)}</p>`));
  const nothing = !s.items.length && s.empty
    ? empty(s.empty.title, ` ${s.empty.text}`)
    : !s.items.length
    ? empty(s.passed.length ? 'Nothing waits for you now.' : 'Nothing waits for you.', s.next ? ` ${s.next}` : ' New work shows here as it reaches your office.')
    : '';
  return sheet({ title: s.title, sum: s.sum, amounts: s.amounts, id: 'wait-h', span: '' }, nothing, groups, passedOn, notes);
}

// ----- Desk blocks -----
const soonTail = (detail, soon) => {
  if (!soon || !detail.includes(' · ')) return detail;
  const at = detail.lastIndexOf(' · ');
  return html`${detail.slice(0, at)} · <span class="t-soon">${detail.slice(at + 3)}</span>`;
};
const rowTitle = (r) => (r.key != null ? html`${key(r.key)}${r.title}` : r.title);
const rowDetail = (r) => (r.flag ? html`${r.detail}${r.detail ? ' · ' : ''}<span class="t-flag">${r.flag}</span>` : r.detail || '');
const meterRow = (m) => html`<div class="t-row has-meter"><span><strong>${m.title}</strong>${m.detail ? html`<small>${m.detail}</small>` : ''}</span><span class="t-n">${m.n}</span></div>${meter(m.part, m.whole, m.label)}`;

export function part(p) {
  if (!p) return '';
  if (p.val) return val(p.val.value, p.val.unit || '');
  if (p.say) return say(p.link ? html`${p.say.text} <a href="${p.link.href}">${p.link.label}</a>` : p.say.text, p.say.tone || '');
  if (p.rows) return rows(p.rows.map((r) => ({ title: rowTitle(r), detail: rowDetail(r), n: r.n ?? '', tone: r.tone || '', href: r.href || '', cls: r.strong ? 'next' : '' })));
  if (p.meter) return meterRow(p.meter);
  if (p.dates) return dates(p.dates.map((d) => ({ date: d.date, title: d.title, detail: soonTail(d.detail || '', d.soon) })));
  if (p.bars) return bars(p.bars.map((b) => (b.caption ? b : { ...b, label: html`<strong>${b.label}</strong>` })), p.max != null ? { max: p.max } : {});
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

// ----- Side sheets -----
export function sidePanel(p) {
  const foot = html`${p.actions.map((a, n) => (a.close
    ? html`<button type="button" class="t-btn second" data-close>${a.label}</button>`
    : a.href
      ? btn(a.label, { href: a.href, second: !a.primary })
      : html`<button type="button" class="t-btn ${a.primary ? '' : 'second'}" data-act="${n}">${a.label}</button>`))}`;
  return panel({ id: p.id, fig: p.fig, title: p.title, why: p.why, whyLate: p.whyLate, context: p.context || '', body: html`${p.parts.map(part)}<div class="t-act-ask" hidden></div><p class="t-say late t-act-error" role="alert" hidden></p>`, foot });
}
