// Performance (IPCR ratings) and rewards in ATLAS People: HRIS requests PL-056 ("Link the IPCR to L&D when the
// required rating is not met") and PL-058 ("Improve rewards and recognition"). The rules are in shared/perf.js; the
// design is docs/council/2026-11-cbsua-requests/analysis/2026-12-02-hris-pl056-pl058-pl060.md.
//
//  - Permission hris.performance (HR managers by default), at the campus HR is looking at: the ratings and
//    awards of the employees there. Anyone elsewhere is "not found". Nobody records on their own record.
//  - A rating: one per employee per rating period; the final numerical rating of CBSUA's IPCR form (1–5, three
//    decimals at most), who rated and when, remarks, and the signed IPCR (PDF or picture, private).
//  - The PL-056 rule: a rating below the required rating (perfSettings.requiredRating) needs a development need
//    (competency, activity), which becomes an item of the employee's IDP (server/hris-ld.js) for the year the next
//    rating period starts, marked fromRating (the employee cannot remove it or change its competency and
//    objective). A draft IDP is started when there is none. A rating corrected to one that meets the required
//    rating, or removed, takes the item off again unless an application cites it or it is Done; then it stays
//    (as an ordinary item) and the IDP's history says why.
//  - Each employee sees their own ratings (with the signed IPCR) and awards; nobody else's.
//  - The bell to the employee, and every change in the audit log (People).
import { randomUUID } from 'node:crypto';
import { HttpError, text } from './util.js';
import { t } from './validate.js';
import { campusName } from './campus.js';
import { accountOfEmployee, fmtDay } from './notifications.js';
import { parseCertificate } from './hris-leave.js';
import { ACTIVE_STATUSES, LD_LIMITS, itemDoneBy } from '../shared/ld.js';
import {
  ADJECTIVAL, RATING_MIN, RATING_MAX, PERF_LIMITS, REQUIRED_CHOICES, PERIOD_KINDS, mergePerfSettings, roundRating, ratingText, adjectivalOf, belowRequired,
  isPeriod, periodLabel, periodRange, recentPeriods, nextPeriod, idpYearFor, needObjective, requiredLabel, toCsv, RATING_COLUMNS, AWARD_COLUMNS,
} from '../shared/perf.js';

const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[A-Za-z0-9-]{1,64}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const okDate = (d) => typeof d === 'string' && DATE_RE.test(d) && !Number.isNaN(Date.parse(d));
const rows = (data, k) => (data[k] ||= []);
const fullName = (e) => (e ? `${e.lastName}, ${e.firstName}` : '(deleted employee)');
const plainName = (e) => (e ? `${e.firstName} ${e.lastName}` : 'An employee');

export const PERF_COLLECTIONS = ['perfRatings', 'rewards'];

// ----- Bodies (server/validate.js) -----
const FILE = t.obj({ name: t.str(300), data: t.str(8 * 1024 * 1024) });
const NEED = t.obj({ competency: t.str(600), activity: t.str(1200), targetDate: t.str(20) });
const RATING_BODY = {
  employeeId: t.str(100), period: t.str(20), rating: t.num(-1e7, 1e7), rater: t.str(400), ratedOn: t.str(20), remarks: t.str(1200),
  need: NEED, form: FILE, removeForm: t.bool(), note: t.str(1000),
};
const AWARD_BODY = {
  employeeId: t.str(100), kind: t.str(200), title: t.str(400), date: t.str(20), conferredBy: t.str(400), basis: t.str(1200),
  amount: t.num(-1e12, 1e12), certificate: FILE, removeCertificate: t.bool(),
};

// ----- Tidying -----
// Employee records being removed (server/hris.js deleteEmployees): their ratings and awards, with the files.
// (Their IDPs go with L&D's rows.)
export function forgetPerfEmployees(data, gone, removeFile = () => {}) {
  for (const r of rows(data, 'perfRatings')) if (gone.has(r.employeeId) && r.form?.id) removeFile(r.form.id);
  for (const r of rows(data, 'rewards')) if (gone.has(r.employeeId) && r.certificate?.id) removeFile(r.certificate.id);
  for (const k of PERF_COLLECTIONS) data[k] = rows(data, k).filter((x) => !gone.has(x.employeeId));
}
export function removePerfDemo(data, files = null) {
  for (const r of rows(data, 'perfRatings')) if (r.demo && r.form?.id) files?.remove(r.form.id);
  for (const r of rows(data, 'rewards')) if (r.demo && r.certificate?.id) files?.remove(r.certificate.id);
  for (const k of PERF_COLLECTIONS) data[k] = rows(data, k).filter((x) => !x.demo);
}

// A backup's rows: only those of the right shape, for employees in it.
export function restorePerf(data) {
  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  const okId = (x) => typeof x === 'string' && ID_RE.test(x);
  const okIso = (x) => typeof x === 'string' && ISO_RE.test(x);
  const str = (x, max) => (typeof x === 'string' ? x.slice(0, max) : '');
  const by = (x) => (okId(x) ? x : null);
  const file = (c) => (isObj(c) && okId(c.id) ? { id: c.id, name: str(c.name, 200) || 'file', type: str(c.type, 80), size: Number(c.size) || 0, uploadedAt: okIso(c.uploadedAt) ? c.uploadedAt : null } : null);
  const stamp = (s) => (isObj(s) && okIso(s.at) ? { at: s.at, by: by(s.by), byName: str(s.byName, 200) } : null);
  const hist = (h) => (Array.isArray(h) ? h.filter((x) => isObj(x) && typeof x.action === 'string' && okIso(x.at)).slice(-100).map((x) => ({ action: str(x.action, 60), at: x.at, by: by(x.by), byName: str(x.byName, 200), note: str(x.note, 500) })) : []);
  const employees = new Set((data.employees || []).map((e) => e.id));
  const seen = new Set();
  const pairs = new Set();
  const demo = (x) => (x.demo === true ? { demo: true } : {});
  const items = new Map((data.ldIdps || []).flatMap((i) => (i.items || []).map((it) => [it.id, { idp: i, item: it }])));
  const claimed = new Set();
  data.perfRatings = (Array.isArray(data.perfRatings) ? data.perfRatings : []).filter((x) => isObj(x) && okId(x.id) && !seen.has(x.id) && employees.has(x.employeeId) && isPeriod(x.period)
    && Number(x.rating) >= RATING_MIN && Number(x.rating) <= RATING_MAX && !pairs.has(`${x.employeeId}|${x.period}`) && seen.add(x.id) && pairs.add(`${x.employeeId}|${x.period}`))
    .map((x) => {
      const n = isObj(x.need) ? x.need : null;
      // The item must be this employee's and point back at this rating, and no other rating may have it.
      const hit = n && okId(n.itemId) ? items.get(n.itemId) : null;
      const idp = hit && hit.idp.employeeId === x.employeeId && hit.item.fromRating === x.id && !claimed.has(n.itemId) && claimed.add(n.itemId) ? hit.idp : null;
      return {
        id: x.id, employeeId: x.employeeId, period: x.period, rating: roundRating(x.rating), rater: str(x.rater, 200), ratedOn: okDate(x.ratedOn) ? x.ratedOn : '', remarks: str(x.remarks, PERF_LIMITS.text),
        form: file(x.form), need: n && typeof n.competency === 'string' && n.competency.trim()
          ? { competency: str(n.competency, 300), activity: str(n.activity, PERF_LIMITS.text), targetDate: okDate(n.targetDate) ? n.targetDate : '', idpId: idp && idp.employeeId === x.employeeId ? idp.id : null, itemId: idp && idp.employeeId === x.employeeId ? n.itemId : null }
          : null,
        recorded: stamp(x.recorded), updated: stamp(x.updated), history: hist(x.history), ...demo(x),
      };
    });
  // An IDP item marked as coming from a rating that does not point back at it is an ordinary item.
  for (const i of data.ldIdps || []) for (const it of i.items || []) if (it.fromRating && !claimed.has(it.id)) delete it.fromRating;
  const ids = new Set();
  data.rewards = (Array.isArray(data.rewards) ? data.rewards : []).filter((x) => isObj(x) && okId(x.id) && !ids.has(x.id) && employees.has(x.employeeId) && typeof x.title === 'string' && x.title.trim() && okDate(x.date) && ids.add(x.id))
    .map((x) => ({
      id: x.id, employeeId: x.employeeId, kind: str(x.kind, PERF_LIMITS.kind) || 'Other', title: str(x.title, PERF_LIMITS.title), date: x.date, conferredBy: str(x.conferredBy, PERF_LIMITS.title),
      basis: str(x.basis, PERF_LIMITS.text), amount: Number(x.amount) > 0 && Number(x.amount) <= PERF_LIMITS.amount ? Math.round(Number(x.amount) * 100) / 100 : 0,
      certificate: file(x.certificate), recorded: stamp(x.recorded), updated: stamp(x.updated), ...demo(x),
    }));
  data.perfSettings = mergePerfSettings(data.perfSettings);
}

// ----- Routes -----
export function registerPerfRoutes(route, ctx) {
  const data = () => ctx.db.data;
  const save = () => ctx.db.save();
  const today = () => ctx.today();
  const iso = () => ctx.now().toISOString();
  const settings = () => mergePerfSettings(data().perfSettings);
  const ratings = () => rows(data(), 'perfRatings');
  const awards = () => rows(data(), 'rewards');
  const idps = () => rows(data(), 'ldIdps');
  const apps = () => rows(data(), 'ldApplications');
  const employee = (id) => data().employees.find((e) => e.id === id) || null;
  const employeeAt = (campusId, id) => {
    const e = employee(id);
    if (!e || e.campusId !== campusId) fail('Employee not found at this campus.', 404);
    return e;
  };
  const inScope = (list, campusId, id, what) => {
    const x = list.find((r) => r.id === id);
    if (!x || employee(x.employeeId)?.campusId !== campusId) fail(`${what} not found at this campus.`, 404);
    return x;
  };
  const linkedEmployee = (user) => (user.employeeId && employee(user.employeeId)) || fail('Your account is not linked to an employee record yet. Ask HR to link it.');
  const own = (list, user, id, what) => {
    const emp = linkedEmployee(user);
    return list.find((x) => x.id === id && x.employeeId === emp.id) || fail(`${what} not found.`, 404);
  };
  const notOwn = (user, employeeId, what) => {
    if (user.role !== 'admin' && user.employeeId && user.employeeId === employeeId) fail(`You cannot ${what} on your own record. Another HR officer or an administrator must do it.`, 403);
  };
  const stampOf = (user) => ({ at: iso(), by: user.id, byName: user.name });
  const history = (x, user, action, note = '') => {
    x.history = [...(x.history || []), { action, at: iso(), by: user?.id || null, byName: user?.name || 'ATLAS', note: String(note || '').slice(0, 500) }].slice(-100);
  };
  const log = (user, action, target, { ip = '', agent = '', detail = '' } = {}) => ctx.audit?.({ kind: 'change', system: 'people', action, actor: user, target, ip, agent, detail: String(detail || '').slice(0, 400) });
  const tell = (employeeId, user, kind, title, body, link) => {
    const acct = accountOfEmployee(data(), employeeId);
    if (acct) ctx.notify?.([acct.id], { system: 'hris', kind, title, body, link }, { actorId: user.id });
  };
  const empFields = (e) => ({ employeeName: fullName(e), employeeNo: e?.employeeNo || '', department: e?.department || '', position: e?.position || '', employeeStatus: e?.status || '' });

  // ----- Files (PDF or picture, checked from the content; private) -----
  const files = {
    save(input, user, purpose) {
      const meta = ctx.files.save(parseCertificate(input), { owner: user });
      meta.private = true;
      meta.purpose = purpose;
      return { id: meta.id, name: meta.name, type: meta.mime, size: meta.size, uploadedAt: meta.createdAt };
    },
    read(meta, what) {
      if (!meta?.id) fail(`No ${what} is attached.`, 404);
      const { bytes } = ctx.files.read(meta.id);
      return { name: meta.name, type: meta.type, size: meta.size, data: bytes.toString('base64') };
    },
    remove(meta) {
      if (meta?.id) ctx.files.remove(meta.id);
    },
  };

  // ----- Settings -----
  route('GET', '/api/hris/perf/settings', 'hris', () => ({ ...settings(), choices: { required: REQUIRED_CHOICES, periods: PERIOD_KINDS } }));
  route('PUT', '/api/hris/perf/settings', 'hris:hris.performance', ({ body }) => {
    const next = settings();
    if (body.periods != null) {
      if (!PERIOD_KINDS.some(([k]) => k === body.periods)) fail('Rating periods: twice a year or once a year.');
      next.periods = body.periods;
    }
    if (body.requiredRating != null) {
      if (!REQUIRED_CHOICES.some(([k]) => k === body.requiredRating)) fail('Required rating: Very Satisfactory, Satisfactory, Unsatisfactory or Off.');
      next.requiredRating = body.requiredRating;
    }
    if (body.awardKinds != null) {
      const kinds = [...new Set(body.awardKinds.map((k) => text(k, PERF_LIMITS.kind)).filter(Boolean))];
      if (!kinds.length) fail('Keep at least one kind of award.');
      if (kinds.length > PERF_LIMITS.kinds) fail(`At most ${PERF_LIMITS.kinds} kinds of award.`);
      next.awardKinds = kinds;
    }
    data().perfSettings = next;
    save();
    return { ...next, choices: { required: REQUIRED_CHOICES, periods: PERIOD_KINDS } };
  }, { body: { periods: t.str(20), requiredRating: t.str(40), awardKinds: t.arr(t.str(200), 60) } });

  // ----- Ratings: views -----
  const itemOfNeed = (r) => {
    if (!r.need?.idpId) return null;
    const idp = idps().find((i) => i.id === r.need.idpId);
    const item = idp?.items.find((it) => it.id === r.need.itemId);
    if (!item) return null;
    const done = itemDoneBy(apps(), idp.id, item.id);
    return { idpId: idp.id, year: idp.year, idpStatus: idp.status, itemId: item.id, competency: item.competency, activity: item.activity, targetDate: item.targetDate || '', done: Boolean(done), doneBy: done?.no || '' };
  };
  const ratingView = (r) => {
    const [key, label] = adjectivalOf(r.rating);
    const item = itemOfNeed(r);
    const need = r.need ? { ...r.need, ...(item ? { competency: item.competency, activity: item.activity, targetDate: item.targetDate } : {}) } : null;
    return { ...r, need, ...empFields(employee(r.employeeId)), periodLabel: periodLabel(r.period), ratingText: ratingText(r.rating), adjectival: key, adjectivalLabel: label, below: belowRequired(r.rating, settings().requiredRating), idpItem: item };
  };
  // The periods HR may record: of the kind in the settings, the current one and those before it (four
  // half-years, or two years), so the IDP a development need goes to is one the employee can still change.
  const periodsBack = () => (settings().periods === 'year' ? 2 : 4);
  const allowedPeriods = () => recentPeriods(today(), settings().periods, periodsBack());
  const periodParam = (p) => {
    const s = settings();
    // By default the last period that ended: ratings are recorded after a period ends.
    if (!p) return recentPeriods(today(), s.periods, 1)[1];
    if (!isPeriod(p)) fail('Pick a rating period.');
    return p;
  };
  const list = (campusId, period) => {
    const rated = new Map(ratings().filter((r) => r.period === period).map((r) => [r.employeeId, r]));
    return data().employees.filter((e) => e.campusId === campusId && (e.status === 'Active' || rated.has(e.id)))
      .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName))
      .map((e) => ({ employeeId: e.id, ...empFields(e), rating: rated.has(e.id) ? ratingView(rated.get(e.id)) : null }));
  };
  route('GET', '/api/hris/perf/ratings', 'hris:hris.performance', ({ query, campusId }) => {
    const period = periodParam(query.period);
    const s = settings();
    const out = list(campusId, period);
    const counts = Object.fromEntries(ADJECTIVAL.map(([k]) => [k, 0]));
    for (const r of out) if (r.rating) counts[r.rating.adjectival] += 1;
    return {
      period, periodLabel: periodLabel(period), periods: allowedPeriods().map((p) => ({ id: p, label: periodLabel(p) })), settings: s, requiredLabel: requiredLabel(s.requiredRating),
      rows: out, counts, rated: out.filter((r) => r.rating).length, notRated: out.filter((r) => !r.rating).length, below: out.filter((r) => r.rating?.below).length, withNeed: out.filter((r) => r.rating?.need).length,
      campusName: campusName(data(), campusId), today: today(), scale: ADJECTIVAL,
    };
  });
  route('GET', '/api/hris/perf/ratings/export', 'hris:hris.performance', ({ query, campusId }) => {
    const period = periodParam(query.period);
    const out = list(campusId, period).map((r) => ({
      employeeNo: r.employeeNo, name: r.employeeName, department: r.department, position: r.position, period: periodLabel(period),
      rating: r.rating ? r.rating.ratingText : 'Not rated', adjectival: r.rating?.adjectivalLabel || '', rater: r.rating?.rater || '', ratedOn: r.rating?.ratedOn || '', need: r.rating?.need?.competency || '',
    }));
    const code = (data().campuses.find((c) => c.id === campusId)?.code || 'campus').toLowerCase().replace(/[^a-z0-9-]/g, '');
    return { raw: `﻿${toCsv(RATING_COLUMNS, out)}`, type: 'text/csv', headers: { 'Content-Disposition': `attachment; filename="ipcr-ratings-${code}-${period}.csv"` } };
  });
  route('GET', '/api/hris/perf/ratings/:id/form', 'hris:hris.performance', ({ params, campusId }) => files.read(inScope(ratings(), campusId, params.id, 'Rating').form, 'signed IPCR'));
  route('GET', '/api/hris/employees/:id/performance', 'hris:hris.performance', ({ params, campusId }) => {
    const emp = employeeAt(campusId, params.id);
    return {
      ratings: ratings().filter((r) => r.employeeId === emp.id).sort((a, b) => b.period.localeCompare(a.period)).map(ratingView),
      awards: awards().filter((r) => r.employeeId === emp.id).sort((a, b) => b.date.localeCompare(a.date)).map(awardView),
      settings: settings(), periods: allowedPeriods().map((p) => ({ id: p, label: periodLabel(p) })), requiredLabel: requiredLabel(settings().requiredRating),
    };
  });

  // ----- Ratings: the PL-056 rule -----
  function cleanNeed(raw, rating) {
    if (!belowRequired(rating, settings().requiredRating)) return null;
    const n = raw || {};
    const competency = text(n.competency, 300);
    const activity = text(n.activity, LD_LIMITS.text); // an IDP item holds 500 characters
    const label = requiredLabel(settings().requiredRating);
    if (!competency) fail(`${ratingText(rating)} (${adjectivalOf(rating)[1]}) is below the required rating (${label}): say which competency the employee should develop. It goes to their IDP.`);
    if (!activity) fail('Say the development activity for it (e.g. coaching by the supervisor, a training).');
    const targetDate = text(n.targetDate, 10);
    if (targetDate && !okDate(targetDate)) fail('The target date is not a date.');
    return { competency, activity, targetDate };
  }
  // The IDP item a development need is: added to the IDP for the year the next period starts (a draft is started).
  function addNeed(r, need, user) {
    const emp = employee(r.employeeId);
    const year = idpYearFor(r.period);
    let idp = idps().find((i) => i.employeeId === emp.id && i.year === year);
    const item = { id: randomUUID(), competency: need.competency, objective: needObjective(settings().requiredRating, r.period).slice(0, LD_LIMITS.text), activity: need.activity, targetDate: need.targetDate || '', fromRating: r.id };
    const note = `From the IPCR rating for ${periodLabel(r.period)} (${ratingText(r.rating)}, ${adjectivalOf(r.rating)[1]}): ${need.competency}`;
    if (!idp) {
      const at = iso();
      idp = { id: randomUUID(), employeeId: emp.id, year, status: 'draft', items: [item], submittedAt: null, decided: null, decisionNote: '', history: [], createdAt: at, updatedAt: at, ...(r.demo ? { demo: true } : {}) };
      idps().push(idp);
      history(idp, user, 'drafted', `Started by HR with a development need. ${note}`);
    } else {
      if (idp.items.length >= LD_LIMITS.items) fail(`${plainName(emp)}'s IDP for ${year} already has ${LD_LIMITS.items} items, the most it can hold. An item must come off first: the employee removes one while the IDP is a draft or returned (return it to them if it is submitted or approved); then record the rating.`);
      idp.items.push(item);
      idp.updatedAt = iso();
      history(idp, user, 'development need added', note);
    }
    return { ...need, idpId: idp.id, itemId: item.id };
  }
  // Take a development need off the IDP. An item an application cites, or that is Done, stays as an ordinary item.
  function dropNeed(r, user, why) {
    if (!r.need?.idpId) return '';
    const idp = idps().find((i) => i.id === r.need.idpId);
    const item = idp?.items.find((it) => it.id === r.need.itemId);
    if (!item) return '';
    const cited = apps().some((a) => a.idpItemId === item.id && ACTIVE_STATUSES.includes(a.status));
    if (cited) {
      delete item.fromRating;
      history(idp, user, 'development need kept', `${why}; "${item.competency}" stays because a training application cites it.`);
      return 'kept';
    }
    idp.items = idp.items.filter((it) => it.id !== item.id);
    idp.updatedAt = iso();
    // A draft left empty (HR started it for this need) goes with it.
    if (!idp.items.length && idp.status === 'draft') data().ldIdps = idps().filter((i) => i.id !== idp.id);
    else history(idp, user, 'development need removed', `${why}: "${item.competency}" is taken off.`);
    return 'removed';
  }
  // A development need changed on a rating that stays below: the item follows, unless it is Done.
  function changeNeed(r, need, user) {
    const idp = r.need?.idpId && idps().find((i) => i.id === r.need.idpId);
    const item = idp?.items.find((it) => it.id === r.need.itemId);
    if (!item) return addNeed(r, need, user);
    const done = itemDoneBy(apps(), idp.id, item.id);
    const words = item.competency !== need.competency || item.activity !== need.activity;
    if (done && words) fail(`"${item.competency}" is Done in the IDP (${done.no} was completed for it): its words stay. Only its target date can change.`);
    if (words || (item.targetDate || '') !== (need.targetDate || '')) {
      // The objective follows a new competency only (a Done item keeps it).
      Object.assign(item, { competency: need.competency, activity: need.activity, targetDate: need.targetDate || '', ...(item.competency !== need.competency ? { objective: needObjective(settings().requiredRating, r.period).slice(0, LD_LIMITS.text) } : {}) });
      idp.updatedAt = iso();
      history(idp, user, 'development need changed', `From the IPCR rating for ${periodLabel(r.period)}: ${need.competency}`);
    }
    return { ...need, idpId: idp.id, itemId: item.id };
  }

  function cleanRatingFields(body, existing = null) {
    const v = body.rating;
    const rating = roundRating(v);
    if (v === '' || v == null || !Number.isFinite(Number(v)) || rating < RATING_MIN || rating > RATING_MAX) fail(`The final rating: a number from ${RATING_MIN} to ${RATING_MAX}, as the IPCR form gives it (e.g. 4.25).`);
    if (Math.abs(Number(v) - rating) > 1e-9) fail('The final rating has three decimals at most (e.g. 4.125).');
    const rater = text(body.rater ?? existing?.rater, 200);
    if (!rater) fail('Say who rated (the immediate supervisor, as signed on the form).');
    const ratedOn = text(body.ratedOn ?? existing?.ratedOn, 10);
    if (!okDate(ratedOn)) fail('Pick the date it was rated.');
    if (ratedOn > today()) fail('The date rated cannot be in the future.');
    return { rating, rater, ratedOn, remarks: text(body.remarks ?? existing?.remarks, PERF_LIMITS.text) };
  }
  const ratingTarget = (r) => ({ id: r.id, name: `IPCR ${periodLabel(r.period)} · ${plainName(employee(r.employeeId))}` });
  const ratingBody = (r) => `${periodLabel(r.period)} · ${ratingText(r.rating)}, ${adjectivalOf(r.rating)[1]}`;

  route('POST', '/api/hris/perf/ratings', 'hris:hris.performance', ({ body, user, campusId, ip, agent }) => {
    const emp = employeeAt(campusId, text(body.employeeId, 100));
    notOwn(user, emp.id, 'record an IPCR rating');
    const period = text(body.period, 10);
    if (!isPeriod(period)) fail('Pick the rating period.');
    if (!allowedPeriods().includes(period)) fail(`Ratings are recorded for these rating periods: ${allowedPeriods().map(periodLabel).join('; ')}.`);
    if (periodRange(period).start > today()) fail('That rating period has not started.');
    // One rating for any stretch of time: a yearly rating cannot overlap a semestral one.
    const range = periodRange(period);
    const dup = ratings().find((r) => r.employeeId === emp.id && periodRange(r.period).start <= range.end && periodRange(r.period).end >= range.start);
    if (dup) fail(dup.period === period ? `${plainName(emp)} already has a rating for ${periodLabel(period)} (${ratingText(dup.rating)}): change that one instead.` : `${plainName(emp)} already has a rating for ${periodLabel(dup.period)}, which overlaps ${periodLabel(period)}.`);
    if (ratings().length >= PERF_LIMITS.ratings * 20) fail('Too many ratings are stored.');
    const fields = cleanRatingFields(body);
    const need = cleanNeed(body.need, fields.rating);
    const form = body.form ? files.save(body.form, user, 'ipcr') : null;
    const r = { id: randomUUID(), employeeId: emp.id, period, ...fields, form, need: null, recorded: stampOf(user), updated: null, history: [] };
    try {
      if (need) r.need = addNeed(r, need, user);
    } catch (err) {
      files.remove(form);
      throw err;
    }
    history(r, user, 'recorded', ratingBody(r));
    ratings().push(r);
    log(user, 'Performance: recorded an IPCR rating', ratingTarget(r), { ip, agent, detail: `${ratingBody(r)}${need ? ` · Development need added to the IDP for ${idpYearFor(period)}: ${need.competency}` : ''}${form ? ` · Signed IPCR: ${form.name}` : ''}` });
    tell(emp.id, user, 'perf.rated', `Your IPCR rating for ${periodLabel(period)} is recorded`, `${ratingText(r.rating)}, ${adjectivalOf(r.rating)[1]}${need ? ` · A development need was added to your IDP for ${idpYearFor(period)}: ${need.competency}` : ''}`, '/hris/#/me/development');
    save();
    return ratingView(r);
  }, { audit: false, body: RATING_BODY });

  route('PUT', '/api/hris/perf/ratings/:id', 'hris:hris.performance', ({ params, body, user, campusId, ip, agent }) => {
    const r = inScope(ratings(), campusId, params.id, 'Rating');
    notOwn(user, r.employeeId, 'change an IPCR rating');
    const fields = cleanRatingFields({ ...r, ...body, rating: body.rating ?? r.rating }, r);
    const note = text(body.note, 500);
    const was = ratingBody(r);
    // The need as it stands in the IDP now (the employee may have changed its activity or target date).
    const item = itemOfNeed(r);
    const current = r.need ? { competency: item?.competency ?? r.need.competency, activity: item?.activity ?? r.need.activity, targetDate: item?.targetDate ?? r.need.targetDate ?? '' } : null;
    const ratingChanged = fields.rating !== r.rating;
    const asked = body.need && typeof body.need === 'object' ? { competency: text(body.need.competency, 300), activity: text(body.need.activity, LD_LIMITS.text), targetDate: text(body.need.targetDate, 10) } : null;
    // An empty need box (the rating had none) is no change.
    const askedAny = asked && (asked.competency || asked.activity || asked.targetDate);
    const needChanged = Boolean(askedAny && (!current || asked.competency !== current.competency || asked.activity !== current.activity || asked.targetDate !== (current.targetDate || '')));
    // The rule applies again only when the rating or the need changes: an edit of the remarks or the form keeps
    // the need as it is, whatever the required rating is now.
    const reapply = ratingChanged || needChanged;
    const need = reapply ? cleanNeed(asked || current, fields.rating) : undefined;
    const changes = ['rating', 'rater', 'ratedOn', 'remarks'].filter((k) => String(fields[k]) !== String(r[k] ?? ''));
    const newCompetency = reapply && (need?.competency || null) !== (current?.competency || null);
    if ((ratingChanged || newCompetency) && !note) fail('Say why the rating or the development need changes (e.g. "Corrected from the signed form").');
    // The new file first: a file that is refused changes nothing.
    const newForm = body.form ? files.save(body.form, user, 'ipcr') : null;
    let needNote = '';
    const before = structuredClone({ r, idps: idps() });
    try {
      Object.assign(r, fields);
      if (reapply) {
        if (need) r.need = r.need ? changeNeed(r, need, user) : addNeed(r, need, user);
        else if (r.need) {
          const how = dropNeed(r, user, `The rating for ${periodLabel(r.period)} is now ${ratingText(fields.rating)} (${adjectivalOf(fields.rating)[1]})`);
          needNote = how === 'kept' ? ' · The development need stays in the IDP (an application cites it)' : how === 'removed' ? ' · The development need was taken off the IDP' : '';
          r.need = null;
        }
      }
    } catch (err) {
      files.remove(newForm);
      Object.assign(r, before.r);
      data().ldIdps = before.idps;
      throw err;
    }
    if (newForm) {
      files.remove(r.form);
      r.form = newForm;
      changes.push('signed IPCR');
    } else if (body.removeForm && r.form) {
      files.remove(r.form);
      r.form = null;
      changes.push('signed IPCR removed');
    }
    if (!changes.length && !needNote && !needChanged) return ratingView(r);
    r.updated = stampOf(user);
    history(r, user, 'changed', `${was} → ${ratingBody(r)}${note ? ` · ${note}` : ''}`);
    const needText = needChanged && need ? ` · Development need: ${need.competency}` : '';
    log(user, 'Performance: changed an IPCR rating', ratingTarget(r), { ip, agent, detail: `${was} → ${ratingBody(r)}${changes.length ? ` · Changed: ${changes.join(', ')}` : ''}${needText}${needNote}${note ? ` · Reason: ${note}` : ''}` });
    if (ratingChanged || needNote || needChanged) {
      tell(r.employeeId, user, 'perf.changed', `${user.name} changed your IPCR rating for ${periodLabel(r.period)}`, `${ratingText(r.rating)}, ${adjectivalOf(r.rating)[1]}${needNote}${needChanged && need ? ` · Development need in your IDP: ${need.competency}` : ''}${note ? ` · Reason: ${note}` : ''}`, '/hris/#/me/development');
    }
    save();
    return ratingView(r);
  }, { audit: false, body: RATING_BODY });

  // Removed with a reason (a POST: the reason travels in the body).
  route('POST', '/api/hris/perf/ratings/:id/remove', 'hris:hris.performance', ({ params, body, user, campusId, ip, agent }) => {
    const r = inScope(ratings(), campusId, params.id, 'Rating');
    notOwn(user, r.employeeId, 'remove an IPCR rating');
    const note = text(body?.note, 500);
    if (!note) fail('Say why the rating is removed (e.g. "Recorded for the wrong employee").');
    const how = dropNeed(r, user, `The IPCR rating for ${periodLabel(r.period)} was removed`);
    files.remove(r.form);
    data().perfRatings = ratings().filter((x) => x.id !== r.id);
    log(user, 'Performance: removed an IPCR rating', ratingTarget(r), { ip, agent, detail: `${ratingBody(r)} · Reason: ${note}${how === 'kept' ? ' · The development need stays in the IDP (an application cites it)' : how === 'removed' ? ' · The development need was taken off the IDP' : ''}` });
    tell(r.employeeId, user, 'perf.removed', `${user.name} removed your IPCR rating for ${periodLabel(r.period)}`, `Reason: ${note}${how === 'removed' ? ' · Its development need was taken off your IDP' : how === 'kept' ? ' · Its development need stays in your IDP (a training application cites it)' : ''}`, '/hris/#/me/development');
    save();
    return { ok: true };
  }, { audit: false, body: { note: t.str(1000) } });

  // ----- Rewards -----
  const awardView = (a) => ({ ...a, ...empFields(employee(a.employeeId)), year: Number(a.date.slice(0, 4)) });
  function cleanAward(body, existing = null) {
    const s = settings();
    const kind = text(body.kind ?? existing?.kind, PERF_LIMITS.kind);
    if (!kind || (!s.awardKinds.includes(kind) && kind !== existing?.kind)) fail(`Pick the kind of award: ${s.awardKinds.join(', ')}.`);
    const title = text(body.title ?? existing?.title, PERF_LIMITS.title);
    if (!title) fail('Give the award as written on the certificate (e.g. "Loyalty award, 15 years of service").');
    const date = text(body.date ?? existing?.date, 10);
    if (!okDate(date) || date < '1950-01-01') fail('Pick the date the award was given.');
    if (date > today()) fail('The date given cannot be in the future: record an award once it is given.');
    const v = body.amount ?? existing?.amount;
    const amount = v === '' || v == null ? 0 : Math.round(Number(v) * 100) / 100;
    if (!(amount >= 0) || amount > PERF_LIMITS.amount) fail('Cash amount: an amount in pesos, 0 or more (0 for a non-cash award).');
    return { kind, title, date, conferredBy: text(body.conferredBy ?? existing?.conferredBy, PERF_LIMITS.title), basis: text(body.basis ?? existing?.basis, PERF_LIMITS.text), amount };
  }
  const awardTarget = (a) => ({ id: a.id, name: `${a.title} · ${plainName(employee(a.employeeId))}` });
  const awardList = (campusId, query) => {
    const year = Number(query.year) || null;
    return awards().filter((a) => employee(a.employeeId)?.campusId === campusId && (!year || a.date.startsWith(String(year))) && (!query.kind || a.kind === query.kind) && (!query.employeeId || a.employeeId === query.employeeId))
      .sort((a, b) => b.date.localeCompare(a.date) || fullName(employee(a.employeeId)).localeCompare(fullName(employee(b.employeeId)))).map(awardView);
  };
  route('GET', '/api/hris/rewards', 'hris:hris.performance', ({ query, campusId }) => {
    const all = awards().filter((a) => employee(a.employeeId)?.campusId === campusId);
    const rows2 = awardList(campusId, query);
    return {
      rows: rows2, settings: settings(), years: [...new Set(all.map((a) => Number(a.date.slice(0, 4))))].sort((a, b) => b - a), campusName: campusName(data(), campusId), today: today(),
      totals: { awards: rows2.length, people: new Set(rows2.map((a) => a.employeeId)).size, amount: Math.round(rows2.reduce((n, a) => n + a.amount, 0) * 100) / 100 },
      employees: data().employees.filter((e) => e.campusId === campusId && e.status === 'Active').sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName)).map((e) => ({ id: e.id, name: fullName(e), employeeNo: e.employeeNo || '' })),
    };
  });
  route('GET', '/api/hris/rewards/export', 'hris:hris.performance', ({ query, campusId }) => {
    const out = awardList(campusId, query).map((a) => ({ employeeNo: a.employeeNo, name: a.employeeName, department: a.department, kind: a.kind, title: a.title, date: a.date, conferredBy: a.conferredBy, basis: a.basis, amount: a.amount || '' }));
    const code = (data().campuses.find((c) => c.id === campusId)?.code || 'campus').toLowerCase().replace(/[^a-z0-9-]/g, '');
    return { raw: `﻿${toCsv(AWARD_COLUMNS, out)}`, type: 'text/csv', headers: { 'Content-Disposition': `attachment; filename="rewards-${code}${Number(query.year) ? `-${Number(query.year)}` : ''}.csv"` } };
  });
  route('GET', '/api/hris/rewards/:id/certificate', 'hris:hris.performance', ({ params, campusId }) => files.read(inScope(awards(), campusId, params.id, 'Award').certificate, 'certificate'));
  route('POST', '/api/hris/rewards', 'hris:hris.performance', ({ body, user, campusId, ip, agent }) => {
    const emp = employeeAt(campusId, text(body.employeeId, 100));
    notOwn(user, emp.id, 'record an award');
    if (awards().filter((a) => a.employeeId === emp.id).length >= 500) fail('At most 500 awards per employee.');
    const fields = cleanAward(body);
    const certificate = body.certificate ? files.save(body.certificate, user, 'award') : null;
    const a = { id: randomUUID(), employeeId: emp.id, ...fields, certificate, recorded: stampOf(user), updated: null };
    awards().push(a);
    log(user, 'Rewards: recorded an award', awardTarget(a), { ip, agent, detail: `${a.kind} · ${fmtDay(a.date)}${a.amount ? ` · ₱${a.amount}` : ''}${certificate ? ` · Certificate: ${certificate.name}` : ''}` });
    tell(emp.id, user, 'reward.recorded', `Congratulations: ${a.title}`, `${a.kind} · ${fmtDay(a.date)}${a.conferredBy ? ` · ${a.conferredBy}` : ''} · On your HR record`, '/hris/#/me/profile');
    save();
    return awardView(a);
  }, { audit: false, body: AWARD_BODY });
  route('PUT', '/api/hris/rewards/:id', 'hris:hris.performance', ({ params, body, user, campusId, ip, agent }) => {
    const a = inScope(awards(), campusId, params.id, 'Award');
    notOwn(user, a.employeeId, 'change an award');
    const fields = cleanAward(body, a);
    const changes = Object.keys(fields).filter((k) => String(fields[k]) !== String(a[k] ?? ''));
    Object.assign(a, fields);
    if (body.certificate) {
      const old = a.certificate;
      a.certificate = files.save(body.certificate, user, 'award');
      files.remove(old);
      changes.push('certificate');
    } else if (body.removeCertificate && a.certificate) {
      files.remove(a.certificate);
      a.certificate = null;
      changes.push('certificate removed');
    }
    if (!changes.length) return awardView(a);
    a.updated = stampOf(user);
    log(user, 'Rewards: changed an award', awardTarget(a), { ip, agent, detail: `Changed: ${changes.join(', ')}` });
    save();
    return awardView(a);
  }, { audit: false, body: AWARD_BODY });
  route('DELETE', '/api/hris/rewards/:id', 'hris:hris.performance', ({ params, user, campusId, ip, agent }) => {
    const a = inScope(awards(), campusId, params.id, 'Award');
    notOwn(user, a.employeeId, 'remove an award');
    files.remove(a.certificate);
    data().rewards = awards().filter((x) => x.id !== a.id);
    log(user, 'Rewards: removed an award', awardTarget(a), { ip, agent, detail: `${a.kind} · ${fmtDay(a.date)}` });
    save();
    return { ok: true };
  }, { audit: false });

  // ----- The employee: my ratings (My development) and my awards (My HR record) -----
  const mineRating = (r) => {
    const { history: _h, recorded, updated, ...rest } = ratingView(r);
    return { ...rest, recordedAt: recorded?.at || null };
  };
  route('GET', '/api/hris/me/performance', 'hris', ({ user }) => {
    const emp = linkedEmployee(user);
    return {
      ratings: ratings().filter((r) => r.employeeId === emp.id).sort((a, b) => b.period.localeCompare(a.period)).map(mineRating),
      awards: awards().filter((a) => a.employeeId === emp.id).sort((a, b) => b.date.localeCompare(a.date)).map((a) => {
        const { recorded, updated, ...rest } = awardView(a);
        return rest;
      }),
      requiredLabel: requiredLabel(settings().requiredRating), requiredRating: settings().requiredRating,
    };
  });
  route('GET', '/api/hris/me/performance/ratings/:id/form', 'hris', ({ user, params }) => files.read(own(ratings(), user, params.id, 'Rating').form, 'signed IPCR'));
  route('GET', '/api/hris/me/rewards/:id/certificate', 'hris', ({ user, params }) => files.read(own(awards(), user, params.id, 'Award').certificate, 'certificate'));

  return { files, nextPeriod };
}

// ----- The demo school: ratings for the last ended period at Main Campus (one below Satisfactory, with its
// development need in the IDP), and a few awards. Every row is demo: true.
export function addPerfDemo(data, today) {
  removePerfDemo(data);
  const emp = (first, last) => data.employees.find((e) => e.demo && e.firstName === first && e.lastName === last);
  const main = emp('Maria', 'Santos')?.campusId;
  if (!main) return;
  const hrUser = data.users.find((u) => u.demo && u.username === 'hr.demo');
  const hrName = hrUser?.name || 'HR';
  const s = mergePerfSettings(data.perfSettings);
  const period = recentPeriods(today, s.periods, 1)[1]; // the last period that ended
  const end = periodRange(period).end;
  const ratedOn = new Date(Date.parse(`${end}T00:00:00Z`) + 20 * 86400000).toISOString().slice(0, 10);
  const on = ratedOn <= today ? ratedOn : today;
  const at = new Date(`${on}T10:00:00`).toISOString();
  const stamp = { at, by: hrUser?.id || null, byName: hrName };
  const RATINGS = [
    ['Maria', 'Santos', 4.62, 'Dean, College of Computing'],
    ['Nestor', 'Abello', 3.85, 'Vice President for Academic Affairs'],
    ['Grace', 'Aquino', 4.1, 'Chair, General Education'],
    ['Leo', 'Mercado', 3.2, 'Department Chair, Computer Science'],
    ['Ana', 'Ramos', 4.25, 'Chair, General Education'],
    ['Juan', 'Dela Cruz', 2.35, 'Department Chair, Information Technology'],
    ['Liza', 'Gonzales', 3.95, 'Dean, College of Business'],
  ];
  const list = rows(data, 'perfRatings');
  const idps = rows(data, 'ldIdps');
  for (const [first, last, rating, rater] of RATINGS) {
    const e = emp(first, last);
    if (!e || e.campusId !== main) continue;
    const r = { id: randomUUID(), demo: true, employeeId: e.id, period, rating, rater, ratedOn: on, remarks: '', form: null, need: null, recorded: stamp, updated: null, history: [{ action: 'recorded', at, by: stamp.by, byName: hrName, note: `${periodLabel(period)} · ${ratingText(rating)}, ${adjectivalOf(rating)[1]}` }] };
    if (belowRequired(rating, s.requiredRating)) {
      const need = { competency: 'Records management', activity: 'Coaching by the department chair, then the training on records management and data privacy', targetDate: periodRange(nextPeriod(period)).end };
      const year = idpYearFor(period);
      let idp = idps.find((i) => i.employeeId === e.id && i.year === year);
      const item = { id: randomUUID(), competency: need.competency, objective: needObjective(s.requiredRating, period), activity: need.activity, targetDate: need.targetDate, fromRating: r.id };
      if (idp) idp.items.push(item);
      else {
        idp = { id: randomUUID(), demo: true, employeeId: e.id, year, status: 'draft', items: [item], submittedAt: null, decided: null, decisionNote: '', history: [{ action: 'drafted', at, by: stamp.by, byName: hrName, note: 'Started by HR with a development need from the IPCR rating.' }], createdAt: at, updatedAt: at };
        idps.push(idp);
      }
      r.need = { ...need, idpId: idp.id, itemId: item.id };
    }
    list.push(r);
  }
  // Everyone else on a plantilla appointment at Main Campus was rated too, by their supervisor, except two whose
  // IPCR has not reached HR yet (they show Not rated); job orders and contracts of service have no IPCR. And
  // the period before, for everyone rated: HR records the final rating each period.
  const admin = data.users.find((u) => u.role === 'admin' && u.status === 'active');
  const notByHr = { at, by: admin?.id || null, byName: admin?.name || 'Administrator' }; // HR does not record their own
  const RATER = {
    'College of Computing': 'Dean, College of Computing', 'General Education': 'Chair, General Education', 'College of Agriculture': 'Dean, College of Agriculture',
    'College of Business': 'Dean, College of Business', 'College of Education': 'Dean, College of Education', "Registrar's Office": 'University Registrar',
    'Human Resources': 'Vice President for Administration', 'Accounting Office': 'Chief Accountant', Library: 'Vice President for Academic Affairs',
    'Guidance Office': 'Director, Student Affairs', 'Health Services': 'Director, Student Affairs', 'Office of Student Affairs': 'Director, Student Affairs',
    'ICT Office': 'Vice President for Administration', 'General Services': 'Chief, General Services', 'Budget Office': 'Vice President for Administration',
    'Supply and Property Office': 'Vice President for Administration', 'Office of the President': 'Chairperson, Board of Regents',
  };
  // Heads are rated by the one above them.
  const HEAD = { 'Rosa Villanueva': 'Vice President for Academic Affairs', 'Ramon Villareal': 'Vice President for Academic Affairs', 'Elena Cruz': 'Vice President for Academic Affairs', 'Teresita Lopez': 'Vice President for Administration' };
  const raterOf = (e) => HEAD[`${e.firstName} ${e.lastName}`] || RATER[e.department] || 'Head of office';
  const VALUES = [4.12, 3.88, 4.35, 3.67, 4.05, 3.94, 4.52, 3.76, 4.21, 3.59, 4.02, 3.81, 4.27, 3.72];
  const NOT_YET = new Set(['Melchor Dela Paz', 'Clarissa Mendiola']);
  const record = (e, p, rating, rater, ratedDay) => {
    const when = new Date(`${ratedDay}T10:00:00`).toISOString();
    const own = e.id === hrUser?.employeeId;
    const st = own ? { ...notByHr, at: when } : { at: when, by: hrUser?.id || null, byName: hrName };
    list.push({ id: randomUUID(), demo: true, employeeId: e.id, period: p, rating, rater, ratedOn: ratedDay, remarks: '', form: null, need: null, recorded: st, updated: null, history: [{ action: 'recorded', at: when, by: st.by, byName: st.byName, note: `${periodLabel(p)} · ${ratingText(rating)}, ${adjectivalOf(rating)[1]}` }] });
  };
  const offPlantillaAppt = (e) => ['Job order', 'Contract of service'].includes(e.appointment);
  let k = 0;
  for (const e of data.employees.filter((x) => x.demo && x.campusId === main && x.status === 'Active' && !offPlantillaAppt(x) && x.hireDate <= end).sort((a, b) => a.lastName.localeCompare(b.lastName))) {
    if (list.some((r) => r.employeeId === e.id && r.period === period) || NOT_YET.has(`${e.firstName} ${e.lastName}`)) continue;
    record(e, period, VALUES[k++ % VALUES.length], raterOf(e), on);
  }
  const before = recentPeriods(today, s.periods, 2)[2];
  const beforeEnd = periodRange(before).end;
  const beforeOn = new Date(Date.parse(`${beforeEnd}T00:00:00Z`) + 20 * 86400000).toISOString().slice(0, 10);
  k = 3;
  for (const r of list.filter((x) => x.demo && x.period === period)) {
    const e = data.employees.find((x) => x.id === r.employeeId);
    if (!e || e.hireDate > beforeEnd) continue;
    // Juan was Satisfactory before his rating fell; the others near their latest.
    const rating = e.firstName === 'Juan' ? 3.15 : Math.min(4.9, Math.max(3.05, Math.round((r.rating + [-0.18, 0.11, -0.07, 0.2, -0.12][k++ % 5]) * 100) / 100));
    record(e, before, rating, r.rater, beforeOn);
  }
  const awards = rows(data, 'rewards');
  const award = (first, last, f) => {
    const e = emp(first, last);
    // A loyalty award: on the anniversary of the date hired.
    const years = f.years;
    delete f.years;
    if (years) f.date = `${Number(e?.hireDate.slice(0, 4)) + years}${e?.hireDate.slice(4)}`;
    if (e) awards.push({ id: randomUUID(), demo: true, employeeId: e.id, certificate: null, recorded: e.id === hrUser?.employeeId ? notByHr : stamp, updated: null, conferredBy: '', basis: '', amount: 0, ...f });
  };
  const y = Number(today.slice(0, 4));
  award('Nestor', 'Abello', { kind: 'Superior accomplishment', title: 'Superior accomplishment: the library\'s barcode check-out', date: `${y}-09-15`, conferredBy: 'PRAISE Committee', basis: 'Set up the barcode check-out of the reserve section, which cut the queue at the counter by half', amount: 3000 });
  award('Rosa', 'Villanueva', { kind: 'Loyalty award', title: 'Loyalty award, 10 years of service', years: 10, conferredBy: 'Office of the President', basis: '10 years of continuous service in the university', amount: 1000 });
  award('Josefina', 'Dimaculangan', { kind: 'Loyalty award', title: 'Loyalty award, 10 years of service', years: 10, conferredBy: 'Office of the President', basis: '10 years of continuous service in the university', amount: 1000 });
  award('Benjamin', 'Soriano', { kind: 'Gantimpala Agad (on the spot)', title: 'Gantimpala Agad: payroll in ATLAS', date: `${y}-06-30`, conferredBy: 'PRAISE Committee', basis: 'Moved the payroll to ATLAS People without a missed pay day' });
  award('Teresita', 'Lopez', { kind: 'Loyalty award', title: 'Loyalty award, 15 years of service', years: 15, conferredBy: 'Office of the President', basis: '15 years of continuous service in the university', amount: 1500 });
  award('Lorna', 'Esguerra', { kind: 'Best employee', title: 'Best Non-teaching Employee of the Year', date: `${y - 1}-12-15`, conferredBy: 'PRAISE Committee', basis: 'Collections deposited the same day all year, with no shortage at the COA cash count' });
  award('Maria', 'Santos', { kind: 'Best employee', title: 'Best Faculty Member of the Year', date: `${y - 1}-12-15`, conferredBy: 'PRAISE Committee', basis: 'Outstanding IPCR ratings for both semesters and published research' });
  award('Ana', 'Ramos', { kind: 'Gantimpala Agad (on the spot)', title: 'Gantimpala Agad: enrollment week', date: `${y}-08-20`, conferredBy: 'PRAISE Committee', basis: 'Cleared the backlog of transcript requests during enrollment week' });
  award('Grace', 'Aquino', { kind: 'Suggestion or innovation', title: 'Suggestion award: online class-record template', date: `${y}-03-10`, conferredBy: 'PRAISE Committee', basis: 'A class-record template now used by every department', amount: 2000 });
  for (const a of awards) if (a.demo && a.date > today) a.date = today;
}
