// Basic education records (registered from server/academic.js): the laboratory high school's learners
// (Grades 7 to 12), their quarterly grades on the DepEd scale, and the SF10, the Learner's Permanent
// Academic Record (UIS-PL-33, UIS-PL-44). The rules are in shared/basic-ed.js.
//
// A module that is OFF until an administrator switches it on (Admin panel → Modules): whether ATLAS
// keeps these records at all is the school's decision. While it is off, every route here answers 404
// and nothing shows in Academic.
//
// The learners are minors. Only accounts with "Basic education records" (the registrar; an
// administrator gives it to others) reach them; deans, teachers, students and parents do not.
// Learners are records, not sign-in accounts. Every view of an SF10, of a learner's record and of a
// class's grades goes in the audit trail (the sealed one too: server/academic.js audit), and so does
// every change. A school year that is finalized changes only by a correction with a reason that a
// second person with the same permission approves; an administrator's account is never that person.
import { randomUUID } from 'node:crypto';
import { HttpError, text, DATE_RE } from './util.js';
import {
  GRADE_LEVELS, DEFAULT_AREAS, DEFAULT_BASIC_ED_SETTINGS, ELIGIBILITY, SHS_TYPES, LRN_RE,
  isSeniorHigh, quartersOf, checkQuarterGrade, summarize, validSchoolYear, gradeLabel, semesterLabel,
} from '../shared/basic-ed.js';

const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};
const iso = () => new Date().toISOString();
const OFF = 'Basic education records are switched off. An administrator switches them on under Admin panel → Modules.';

export function mergeBasicEdSettings(s = {}) {
  const d = structuredClone(DEFAULT_BASIC_ED_SETTINGS);
  return { enabled: s.enabled === true, areas: Array.isArray(s.areas) && s.areas.length ? s.areas : d.areas, school: { ...d.school, ...(s.school || {}) } };
}

export function registerBasicEdRoutes(route, ctx, { data, save, audit, tell = () => {}, deciders = () => [] }) {
  const settings = () => mergeBasicEdSettings(data().basicEdSettings);
  const byId = (list, id) => list.find((x) => x.id === id);
  const log = (user, action, learnerId = null) => audit(user, action, { basicEd: true, ...(learnerId ? { learnerId } : {}) });
  // A view is logged once per person, record and quarter of an hour: a screen that reloads after each
  // save does not fill the log, and every sitting still leaves its entry.
  const logView = (user, action, learnerId = null) => {
    const since = new Date(Date.now() - 15 * 60000).toISOString();
    const log_ = data().auditLog;
    for (let i = log_.length - 1; i >= 0 && log_[i].at >= since; i--) if (log_[i].action === action && log_[i].byId === user.id && (log_[i].learnerId || null) === learnerId) return;
    log(user, action, learnerId);
    save();
  };
  // Every route of the module: the permission, then the switch.
  const be = (method, path, handler, opts) => route(method, `/api/academic/basic-ed${path}`, 'academic:academic.basiced', (a) => {
    if (!settings().enabled) fail(OFF, 404);
    return handler(a);
  }, opts);

  // ----- The switch (Admin panel → Modules) -----
  route('GET', '/api/admin/basic-ed', 'admin', () => ({ enabled: settings().enabled, learners: data().basicEdLearners.length }));
  route('PUT', '/api/admin/basic-ed', 'admin:modules.config', ({ user, body }) => {
    const enabled = body.enabled === true || body.enabled === 'true';
    data().basicEdSettings = { ...settings(), enabled };
    audit(user, `Switched basic education records ${enabled ? 'on' : 'off'} (Admin panel → Modules)`);
    save();
    return { enabled, learners: data().basicEdLearners.length };
  });

  // ----- Lookups -----
  const nameOf = (l) => `${l.lastName}, ${l.firstName}${l.extension ? ` ${l.extension}` : ''}${l.middleName ? ` ${l.middleName}` : ''}`;
  const reachLearner = (id, campusId) => {
    const l = byId(data().basicEdLearners, id);
    if (!l || l.campusId !== campusId) fail('Learner not found.', 404);
    return l;
  };
  const reachRecord = (id, campusId) => {
    const r = byId(data().basicEdRecords, id);
    if (!r || r.campusId !== campusId) fail('Record not found.', 404);
    return r;
  };
  const recordsOf = (learnerId) => data().basicEdRecords.filter((r) => r.learnerId === learnerId)
    .sort((a, b) => a.gradeLevel - b.gradeLevel || a.schoolYear.localeCompare(b.schoolYear) || (a.semester || 0) - (b.semester || 0));
  const recordView = (r) => ({ ...r, summary: summarize(r), label: `${gradeLabel(r.gradeLevel)}${r.semester ? ` · ${semesterLabel(r.semester)}` : ''} · SY ${r.schoolYear}` });
  const learnerRow = (l) => {
    const recs = recordsOf(l.id);
    const last = recs.at(-1);
    return { id: l.id, lrn: l.lrn, name: nameOf(l), sex: l.sex, birthDate: l.birthDate, records: recs.length, gradeLevel: last?.gradeLevel || null, schoolYear: last?.schoolYear || '', section: last?.section || '' };
  };

  // ----- What a learner and a record may hold -----
  function learnerFields(body, campusId, current = null) {
    const lrn = text(body.lrn ?? current?.lrn, 12);
    if (!LRN_RE.test(lrn)) fail('The LRN (Learner Reference Number) has 12 digits.');
    if (data().basicEdLearners.some((l) => l.lrn === lrn && l.id !== current?.id)) fail(`LRN ${lrn} is already a learner here.`);
    const lastName = text(body.lastName ?? current?.lastName, 80);
    const firstName = text(body.firstName ?? current?.firstName, 80);
    if (!lastName || !firstName) fail('Give the learner\'s last name and first name, as on the PSA birth certificate.');
    const sex = text(body.sex ?? current?.sex, 10);
    if (!['Male', 'Female'].includes(sex)) fail('Sex is Male or Female (as on the PSA birth certificate).');
    const birthDate = String(body.birthDate ?? current?.birthDate ?? '');
    if (!DATE_RE.test(birthDate) || Number.isNaN(Date.parse(birthDate)) || birthDate > (ctx.today?.() || iso().slice(0, 10))) fail('Give the date of birth.');
    const e = body.eligibility ?? current?.eligibility ?? {};
    const kind = ELIGIBILITY.some(([k]) => k === e.kind) ? e.kind : 'elementary';
    const ga = e.generalAverage === '' || e.generalAverage == null ? null : Number(e.generalAverage);
    if (ga != null && !(ga >= 60 && ga <= 100)) fail('The general average of the school completed is from 60 to 100.');
    if (e.date && !DATE_RE.test(e.date)) fail('The date of completion (or of the examination) must be a date.');
    return {
      lrn, lastName, firstName, middleName: text(body.middleName ?? current?.middleName, 80), extension: text(body.extension ?? current?.extension, 10), sex, birthDate,
      eligibility: { kind, generalAverage: ga, school: text(e.school, 160), schoolId: text(e.schoolId, 20), schoolAddress: text(e.schoolAddress, 200), date: e.date || '', other: text(e.other, 160) },
    };
  }
  // Rows of grades as typed → rows kept (whole numbers 60–100, MAPEH from its parts).
  function gradeRows(rows, level) {
    const n = quartersOf(level);
    if (!Array.isArray(rows)) fail('The learning areas are missing.');
    if (rows.length > 30) fail('A record has at most 30 learning areas.');
    const seen = new Set();
    const grades = (q, where) => Array.from({ length: n }, (_, i) => {
      const v = checkQuarterGrade(q?.[i]);
      if (v.error) fail(`${where}, quarter ${i + 1}: ${v.error}`);
      return v.value;
    });
    return rows.filter((r) => text(r?.area, 80)).map((r) => {
      const area = text(r.area, 80);
      if (seen.has(area.toLowerCase())) fail(`${area} is listed twice.`);
      seen.add(area.toLowerCase());
      const components = (Array.isArray(r.components) ? r.components : []).slice(0, 6).filter((c) => text(c?.area, 60)).map((c) => ({ area: text(c.area, 60), q: grades(c.q, `${area} (${text(c.area, 60)})`) }));
      const rem = r.remedial === '' || r.remedial == null ? null : checkQuarterGrade(r.remedial);
      if (rem?.error) fail(`${area}, remedial class mark: ${rem.error}`);
      return {
        area, ...(isSeniorHigh(level) ? { type: SHS_TYPES.includes(r.type) ? r.type : 'Core' } : {}),
        q: components.length ? Array(n).fill(null) : grades(r.q, area), ...(components.length ? { components } : {}), remedial: rem ? rem.value : null,
      };
    });
  }
  const blankRows = (level) => (isSeniorHigh(level) ? [] : settings().areas.map((a) => ({ area: a.area, q: Array(4).fill(null), ...(a.components?.length ? { components: a.components.map((c) => ({ area: c, q: Array(4).fill(null) })) } : {}), remedial: null })));

  // ----- The module's home: counts, classes, settings -----
  be('GET', '', ({ campusId }) => {
    const recs = data().basicEdRecords.filter((r) => r.campusId === campusId);
    const classes = new Map();
    for (const r of recs) {
      const key = [r.schoolYear, r.gradeLevel, r.semester || '', r.section].join('|');
      const c = classes.get(key) || { schoolYear: r.schoolYear, gradeLevel: r.gradeLevel, semester: r.semester || null, section: r.section, learners: 0, final: 0 };
      c.learners++;
      if (r.status === 'final') c.final++;
      classes.set(key, c);
    }
    return {
      settings: settings(), gradeLevels: GRADE_LEVELS, eligibility: ELIGIBILITY,
      learners: data().basicEdLearners.filter((l) => l.campusId === campusId).length,
      classes: [...classes.values()].sort((a, b) => b.schoolYear.localeCompare(a.schoolYear) || a.gradeLevel - b.gradeLevel || a.section.localeCompare(b.section) || (a.semester || 0) - (b.semester || 0)),
    };
  });
  be('PUT', '/settings', ({ user, body }) => {
    const s = settings();
    if (Array.isArray(body.areas)) {
      if (body.areas.length > 20) fail('At most 20 learning areas.');
      const seen = new Set();
      const areas = body.areas.filter((a) => text(a?.area, 80)).map((a) => {
        const area = text(a.area, 80);
        if (seen.has(area.toLowerCase())) fail(`${area} is listed twice.`);
        seen.add(area.toLowerCase());
        const components = [...new Set((Array.isArray(a.components) ? a.components : String(a.components || '').split(',')).map((c) => text(c, 60)).filter(Boolean))].slice(0, 6);
        return { area, ...(components.length ? { components } : {}) };
      });
      if (!areas.length) fail('Keep at least one learning area.');
      s.areas = areas;
    }
    if (body.school && typeof body.school === 'object') for (const k of ['name', 'schoolId', 'district', 'division', 'region']) if (k in body.school) s.school[k] = text(body.school[k], 120);
    data().basicEdSettings = s;
    log(user, 'Changed the basic education settings (learning areas, school details)');
    save();
    return s;
  });

  // ----- Learners -----
  be('GET', '/learners', ({ query, campusId }) => {
    const q = String(query.q || '').toLowerCase();
    return data().basicEdLearners.filter((l) => l.campusId === campusId && (!q || [l.lrn, l.lastName, l.firstName].some((v) => String(v).toLowerCase().includes(q))))
      .map(learnerRow).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 500);
  });
  be('POST', '/learners', ({ user, body, campusId }) => {
    const l = { id: randomUUID(), campusId, ...learnerFields(body, campusId), status: 'active', createdAt: iso(), createdBy: user.name };
    data().basicEdLearners.push(l);
    log(user, `Added learner ${nameOf(l)} (LRN ${l.lrn})`, l.id);
    // With the first school year, when the form gives one (all or nothing: a bad record leaves no learner behind).
    if (body.record && typeof body.record === 'object') {
      try {
        openRecord(user, l, body.record, campusId);
      } catch (err) {
        data().basicEdLearners.pop();
        throw err;
      }
    }
    save();
    return l;
  });
  const learnerView = (l) => ({ ...l, name: nameOf(l), records: recordsOf(l.id).map(recordView), history: data().auditLog.filter((a) => a.learnerId === l.id).slice(-40).reverse() });
  be('GET', '/learners/:id', ({ user, params, campusId }) => {
    const l = reachLearner(params.id, campusId);
    logView(user, `Viewed the record of ${nameOf(l)} (LRN ${l.lrn})`, l.id);
    return learnerView(l);
  });
  be('PUT', '/learners/:id', ({ user, params, body, campusId }) => {
    const l = reachLearner(params.id, campusId);
    const next = learnerFields(body, campusId, l);
    // What it was and what it is now, for every detail that identifies the learner.
    const LABEL = { lrn: 'LRN', lastName: 'last name', firstName: 'first name', middleName: 'middle name', extension: 'name extension', sex: 'sex', birthDate: 'date of birth' };
    const changed = Object.keys(LABEL).filter((k) => next[k] !== l[k]).map((k) => `${LABEL[k]}: ${l[k] || '(empty)'} → ${next[k] || '(empty)'}`);
    const was = nameOf(l);
    Object.assign(l, next, { updatedAt: iso() });
    log(user, `Changed learner ${was}${changed.length ? ` (${changed.join('; ')})` : ' (eligibility)'}`, l.id);
    save();
    return learnerView(l);
  });

  // ----- A school year's record (a semester's, in Grades 11 and 12) -----
  function recordHead(body, current = null) {
    const out = {};
    for (const [k, max] of [['section', 60], ['adviser', 120], ['school', 160], ['schoolId', 20], ['district', 80], ['division', 80], ['region', 80], ['trackStrand', 120]]) out[k] = text(body[k] ?? current?.[k] ?? '', max);
    if (!out.section) fail('Give the section.');
    return out;
  }
  // A school year's record for a learner (also made with a new learner, when the form gives the first one).
  function openRecord(user, l, body, campusId) {
    const gradeLevel = Number(body.gradeLevel);
    if (!GRADE_LEVELS.includes(gradeLevel)) fail('The grade level is 7 to 12.');
    if (!validSchoolYear(body.schoolYear)) fail('Write the school year as 2025-2026.');
    const senior = isSeniorHigh(gradeLevel);
    const semester = senior ? Number(body.semester) : null;
    if (senior && ![1, 2].includes(semester)) fail('Grades 11 and 12 are recorded by semester: first or second.');
    if (data().basicEdRecords.some((r) => r.learnerId === l.id && r.schoolYear === body.schoolYear && r.gradeLevel === gradeLevel && (r.semester || null) === semester)) fail(`${nameOf(l)} already has a record for ${gradeLabel(gradeLevel)}${senior ? `, ${semesterLabel(semester).toLowerCase()}` : ''}, SY ${body.schoolYear}.`);
    const s = settings().school;
    const r = {
      id: randomUUID(), learnerId: l.id, campusId, schoolYear: body.schoolYear, gradeLevel, semester,
      ...recordHead({ school: s.name || data().settings.schoolName, schoolId: s.schoolId, district: s.district, division: s.division, region: s.region, ...body }),
      rows: Array.isArray(body.rows) && body.rows.length ? gradeRows(body.rows, gradeLevel) : blankRows(gradeLevel),
      status: 'open', finalizedAt: null, finalizedBy: '', history: [], createdAt: iso(), createdBy: user.name,
    };
    data().basicEdRecords.push(r);
    log(user, `Opened the record of ${nameOf(l)}: ${gradeLabel(gradeLevel)}${senior ? `, ${semesterLabel(semester).toLowerCase()}` : ''}, SY ${r.schoolYear}, section ${r.section}`, l.id);
    return r;
  }
  be('POST', '/learners/:id/records', ({ user, params, body, campusId }) => {
    const r = openRecord(user, reachLearner(params.id, campusId), body, campusId);
    save();
    return recordView(r);
  });
  be('PUT', '/records/:id', ({ user, params, body, campusId }) => {
    const r = reachRecord(params.id, campusId);
    const l = byId(data().basicEdLearners, r.learnerId);
    const reason = text(body.reason, 300);
    // A finalized record: only by a correction with a reason, which a second person approves.
    if (r.status === 'final' && reason.length < 5) fail('This school year is finalized. Give the reason for the correction (it is kept on the record).');
    if (r.status === 'final' && r.correction) fail('A correction of this record is already waiting for a second person.', 409);
    const before = JSON.stringify(r.rows);
    // Everything is checked before anything changes: a refused correction leaves no trace on the record.
    const head = recordHead(body, r);
    const rows = Array.isArray(body.rows) ? gradeRows(body.rows, r.gradeLevel) : null;
    if (r.status === 'final') {
      // Nothing changes yet: the record keeps printing as finalized until someone else approves.
      if ((!rows || JSON.stringify(rows) === before) && Object.keys(head).every((k) => head[k] === (r[k] ?? ''))) fail('Nothing is changed. Type the corrected values.');
      r.correction = { id: randomUUID(), reason, head, rows, requestedBy: user.name, requestedById: user.id, at: iso() };
      log(user, `Asked to correct the finalized record (${reason}): ${gradeLabel(r.gradeLevel)}, SY ${r.schoolYear}. Waiting for a second person`, l?.id);
      tell(deciders('academic.basiced', campusId, [user.id]).filter((id) => byId(data().users, id)?.role !== 'admin'), user, { kind: 'basiced.correction', title: `${user.name} asked to correct a finalized basic education record`, body: `${gradeLabel(r.gradeLevel)}, SY ${r.schoolYear} · Reason: ${reason} · Waiting for your decision`, link: `/academic/#/basic-ed/learners/${r.learnerId}` });
      save();
      return recordView(r);
    }
    Object.assign(r, head);
    if (rows) r.rows = rows;
    r.updatedAt = iso();
    log(user, `${JSON.stringify(r.rows) === before ? 'Changed the details of the record' : 'Entered grades'}: ${gradeLabel(r.gradeLevel)}, SY ${r.schoolYear}`, l?.id);
    save();
    return recordView(r);
  });
  // The correction of a finalized record is decided by a second person who keeps these records: not the
  // one who asked, and never an administrator's account (it holds every permission). The one who asked
  // may withdraw it.
  be('POST', '/records/:id/correction/:decision', ({ user, params, body, campusId }) => {
    const r = reachRecord(params.id, campusId);
    if (!['approve', 'reject', 'withdraw'].includes(params.decision)) fail('Not found.', 404);
    const c = r.correction || fail('No correction of this record is waiting.');
    const what = `${gradeLabel(r.gradeLevel)}, SY ${r.schoolYear}`;
    if (params.decision === 'withdraw') {
      if (c.requestedById !== user.id) fail('Only the person who asked for the correction withdraws it.', 403);
      r.correction = null;
      log(user, `Withdrew the correction of the finalized record (${c.reason}): ${what}`, r.learnerId);
      save();
      return recordView(r);
    }
    if (user.role === 'admin') fail('An administrator\'s account holds every permission, so it cannot be the second person. Someone else who keeps basic education records decides the correction.', 403);
    if (c.requestedById === user.id) fail('Someone other than the person who asked for the correction decides it.', 403);
    const note = text(body.note, 300);
    if (params.decision === 'reject') {
      if (note.length < 5) fail('Say why the correction is rejected.');
      r.correction = null;
      log(user, `Rejected the correction of the finalized record asked by ${c.requestedBy} (${c.reason}): ${note}. ${what}`, r.learnerId);
    } else {
      r.history.push({ at: iso(), by: c.requestedBy, approvedBy: user.name, reason: c.reason, rows: structuredClone(r.rows), generalAverage: summarize(r).generalAverage });
      Object.assign(r, c.head);
      if (c.rows) r.rows = c.rows;
      r.updatedAt = iso();
      r.correction = null;
      log(user, `Approved the correction of the finalized record asked by ${c.requestedBy} (${c.reason}): ${what}, general average now ${summarize(r).generalAverage ?? 'not complete'}`, r.learnerId);
    }
    tell([c.requestedById], user, { kind: `basiced.correction.${params.decision}`, title: `${user.name} ${params.decision === 'approve' ? 'approved' : 'rejected'} your correction of a finalized basic education record`, body: note || c.reason, link: `/academic/#/basic-ed/learners/${r.learnerId}` });
    save();
    return recordView(r);
  });
  be('POST', '/records/:id/finalize', ({ user, params, campusId }) => {
    const r = reachRecord(params.id, campusId);
    if (r.status === 'final') fail('This record is already finalized.');
    const sum = summarize(r);
    if (sum.generalAverage == null) fail(`Not every quarterly grade is in yet. A ${isSeniorHigh(r.gradeLevel) ? 'semester' : 'school year'} is finalized once every learning area has all its quarters.`);
    Object.assign(r, { status: 'final', finalizedAt: iso(), finalizedBy: user.name });
    log(user, `Finalized ${gradeLabel(r.gradeLevel)}, SY ${r.schoolYear}: general average ${sum.generalAverage} (${sum.statusLabel})`, r.learnerId);
    save();
    return recordView(r);
  });

  // ----- A class: every learner of a section, for typing one quarter's grades -----
  const classOf = (query, campusId) => {
    const gradeLevel = Number(query.gradeLevel);
    const semester = isSeniorHigh(gradeLevel) ? Number(query.semester) || 1 : null;
    return data().basicEdRecords.filter((r) => r.campusId === campusId && r.schoolYear === query.schoolYear && r.gradeLevel === gradeLevel && r.section === query.section && (r.semester || null) === semester);
  };
  be('GET', '/classes', ({ user, query, campusId }) => {
    const recs = classOf(query, campusId);
    if (recs.length) logView(user, `Viewed the grades of ${gradeLabel(recs[0].gradeLevel)} ${recs[0].section}, SY ${recs[0].schoolYear}: ${recs.length} learner${recs.length === 1 ? '' : 's'}`);
    const areas = [];
    for (const r of recs) for (const row of r.rows) if (!areas.some((a) => a.area === row.area)) areas.push({ area: row.area, components: (row.components || []).map((c) => c.area) });
    return {
      schoolYear: query.schoolYear, gradeLevel: Number(query.gradeLevel), section: query.section, semester: recs[0]?.semester || null, quarters: quartersOf(query.gradeLevel), areas,
      rows: recs.map((r) => ({ ...recordView(r), learner: { id: r.learnerId, name: nameOf(byId(data().basicEdLearners, r.learnerId) || { lastName: '?', firstName: '' }), lrn: byId(data().basicEdLearners, r.learnerId)?.lrn || '' } })).sort((a, b) => a.learner.name.localeCompare(b.learner.name)),
    };
  });
  // entries: [{ recordId, grades: { "<area>" or "<area> / <part>": grade } }] for one quarter (1-based).
  be('PUT', '/classes/grades', ({ user, body, campusId }) => {
    const entries = Array.isArray(body.entries) ? body.entries.slice(0, 200) : [];
    if (!entries.length) fail('Nothing to save.');
    let cells = 0;
    const touched = [];
    // Every entry is checked before any grade changes, so a refused batch leaves nothing half-saved.
    const plan = [];
    for (const e of entries) {
      const r = reachRecord(e.recordId, campusId);
      if (r.status === 'final') fail(`${nameOf(byId(data().basicEdLearners, r.learnerId) || { lastName: '?', firstName: '' })}: this school year is finalized. Correct it on the learner's record, with a reason.`);
      const qi = Number(body.quarter) - 1;
      if (!(Number.isInteger(qi) && qi >= 0 && qi < quartersOf(r.gradeLevel))) fail('Choose the quarter.');
      for (const [key, val] of Object.entries(e.grades || {})) {
        const [area, part] = String(key).split(' / ');
        const row = r.rows.find((x) => x.area === area);
        const target = part ? row?.components?.find((c) => c.area === part) : row;
        if (!target || (!part && row.components?.length)) continue;
        const v = checkQuarterGrade(val);
        if (v.error) fail(`${area}${part ? ` (${part})` : ''}: ${v.error}`);
        plan.push([target, qi, v.value]);
      }
      if (!touched.includes(r)) touched.push(r);
    }
    for (const [target, qi, value] of plan) {
      if (target.q[qi] !== value) cells++;
      target.q[qi] = value;
    }
    for (const r of touched) r.updatedAt = iso();
    const first = touched[0];
    log(user, `Entered quarter ${body.quarter} grades for ${gradeLabel(first.gradeLevel)} ${first.section}, SY ${first.schoolYear}: ${cells} grade${cells === 1 ? '' : 's'} of ${touched.length} learner${touched.length === 1 ? '' : 's'}`);
    save();
    return { saved: cells, learners: touched.length };
  });

  // ----- SF10: the Learner's Permanent Academic Record. Every view is audited. -----
  be('GET', '/learners/:id/sf10', ({ user, params, query, campusId }) => {
    const l = reachLearner(params.id, campusId);
    const senior = query.form === 'shs';
    const recs = recordsOf(l.id).filter((r) => isSeniorHigh(r.gradeLevel) === senior);
    log(user, `Viewed the SF10${senior ? '-SHS' : '-JHS'} of ${nameOf(l)} (LRN ${l.lrn})`, l.id);
    save();
    return {
      form: senior ? 'SF10-SHS' : 'SF10-JHS', title: `Learner's Permanent Academic Record for ${senior ? 'Senior' : 'Junior'} High School`,
      school: { ...settings().school, name: settings().school.name || data().settings.schoolName, logo: data().settings.branding?.logo || '' },
      learner: { ...l, name: nameOf(l) }, records: recs.map(recordView), registrar: data().academicSettings.registrar, viewedAt: iso(), viewedBy: user.name,
      other: recordsOf(l.id).some((r) => isSeniorHigh(r.gradeLevel) !== senior),
    };
  });
}
export { DEFAULT_AREAS };
