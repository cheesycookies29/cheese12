// Exam integrity options (LMS-PL-14): the teacher's choices in the quiz builder, what the student is
// told before starting, watching for leaving the page while an attempt is open, and the log the teacher
// sees on an attempt. A web page cannot stop anyone opening other applications: nothing here claims to.
import { api } from '../../api.js';
import { html } from '../../ui.js';
import { icon } from '../../icons.js';

// ----- The builder -----
// q: the quiz's settings (quiz.quiz). allowed: the school has the page-leave log switched on.
export const integrityFields = (q, { allowed, accessCode = '' }) => html`<section class="card" id="integrity"><h2>${icon('shield')} Exam integrity</h2>
  <p class="muted" style="margin-top:-6px">No web page can stop a student from opening another application, a phone or a book. These options make copying harder and give you information; they do not lock a device.</p>
  <div class="grid">
    <label class="field check span-3"><input type="checkbox" name="shuffleChoices" ${q.shuffleChoices ? 'checked' : ''} /> <span><strong>Shuffle the choices.</strong> Each student sees the choices of every question in a different order.</span></label>
    <label class="field check span-3"><input type="checkbox" name="oneAtATime" ${q.oneAtATime ? 'checked' : ''} /> <span><strong>One question at a time.</strong> Only one question is on the screen.</span></label>
    <label class="field check span-3" style="margin-left:26px"><input type="checkbox" name="noBack" ${q.noBack ? 'checked' : ''} ${q.oneAtATime ? '' : 'disabled'} /> <span><strong>No going back.</strong> After <em>Next</em>, the earlier question cannot be seen or changed again.</span></label>
    <label class="field check span-3"><input type="checkbox" name="fullScreen" ${q.fullScreen ? 'checked' : ''} /> <span><strong>Ask for full screen.</strong> The browser is asked to fill the screen when the student starts. A student can leave full screen at any time; they are then reminded to return.</span></label>
    <label class="field check span-3"><input type="checkbox" name="logLeaving" ${q.logLeaving && allowed ? 'checked' : ''} ${allowed ? '' : 'disabled'} /> <span><strong>Record when a student leaves the page.</strong> ${allowed
      ? 'Switching to another tab or window, and leaving full screen, are recorded with the time and shown to you on the attempt. Students are told before they start. A record of leaving is not proof of cheating: ask the student.'
      : 'Not available: this school has not switched on the page-leave log. An administrator switches it on with the Data Protection Officer\'s approval (Admin panel → Settings & branding → Exam integrity).'}</span></label>
    <label class="field"><span>Access code (optional)</span><input name="accessCode" value="${accessCode}" maxlength="32" autocomplete="off" placeholder="e.g. LAB-2045" /><span class="hint">Students type it to start. Give it out in the room when the exam begins. 4 to 32 letters, digits or dashes. Blank: no code.</span></label>
  </div></section>`;

export const readIntegrity = (v) => ({ shuffleChoices: Boolean(v.shuffleChoices), oneAtATime: Boolean(v.oneAtATime), noBack: Boolean(v.oneAtATime && v.noBack), fullScreen: Boolean(v.fullScreen), logLeaving: Boolean(v.logLeaving) });

export function wireIntegrity(form) {
  const one = form.querySelector('[name=oneAtATime]');
  const noBack = form.querySelector('[name=noBack]');
  one?.addEventListener('change', () => {
    noBack.disabled = !one.checked;
    if (!one.checked) noBack.checked = false;
  });
}

// What the teacher chose, as short labels (the quiz page).
export function integritySummary(q, accessCode) {
  const on = [
    q.shuffle && 'Questions shuffled', q.shuffleChoices && 'Choices shuffled', q.pools?.length && `${q.pools.length} question pool${q.pools.length === 1 ? '' : 's'}`,
    q.oneAtATime && (q.noBack ? 'One question at a time, no going back' : 'One question at a time'), q.fullScreen && 'Full screen asked', q.logLeaving && 'Leaving the page recorded', accessCode && `Access code: ${accessCode}`,
  ].filter(Boolean);
  return on.length ? html`<div class="chips" style="margin-top:14px">${on.map((t) => html`<span class="chip static">${t}</span>`)}</div>` : '';
}

// ----- What the student is told before starting -----
export function integrityNotice(i) {
  if (!i) return '';
  const lines = [
    i.oneAtATime && (i.noBack ? 'You see one question at a time, and you cannot go back to an earlier question. Answer each one before you choose Next.' : 'You see one question at a time. You can go back and forth until you submit.'),
    (i.shuffleChoices || i.pools) && 'Your questions or choices are not in the same order as your classmates\'.',
    i.fullScreen && 'The quiz asks to fill your screen. Please stay in full screen until you submit.',
  ].filter(Boolean);
  return html`${lines.length ? html`<ul class="hint" style="margin:12px 0 0;padding-left:18px">${lines.map((l) => html`<li>${l}</li>`)}</ul>` : ''}
    ${i.logLeaving ? html`<div class="notice info" style="margin-top:12px" id="leave-notice">${icon('eye')}<p><strong>Leaving this page is recorded.</strong> While you take this quiz, ATLAS records the times you switch to another tab or window${i.fullScreen ? ' or leave full screen' : ''}, and shows them to your teacher. It does not record what you open, your screen, your camera or your keys. The school's Data Protection Officer has approved this.${i.retentionDays ? ` The record is kept for ${i.retentionDays} days, then deleted.` : ''} After the quiz you can see what was recorded about you: <strong>What was recorded</strong>, beside your attempt.</p></div>` : ''}`;
}

// ----- During an attempt -----
// Asks for full screen (when the quiz wants it) and, when the log is on, reports leaving and returning.
// Returns a function that stops everything. warnEl: where a reminder shows after full screen ends.
export function watchAttempt(attemptId, { fullScreen, log, warnEl }) {
  const send = (type) => {
    if (!log) return;
    // keepalive: the report still goes out while the page is being hidden.
    fetch(`/api/attempts/${attemptId}/events`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ events: [{ type }] }), keepalive: true }).catch(() => {});
  };
  const onVisible = () => send(document.hidden ? 'hidden' : 'visible');
  const onBlur = () => !document.hidden && send('blur');
  const onFocus = () => !document.hidden && send('focus');
  const remind = (show) => {
    if (!warnEl) return;
    warnEl.hidden = !show;
  };
  let wasFull = Boolean(document.fullscreenElement);
  const onFull = () => {
    const full = Boolean(document.fullscreenElement);
    if (full !== wasFull) send(full ? 'fullscreen-enter' : 'fullscreen-exit');
    wasFull = full;
    if (fullScreen) remind(!full);
  };
  const enter = () => document.documentElement.requestFullscreen?.().catch(() => remind(true));
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('blur', onBlur);
  window.addEventListener('focus', onFocus);
  document.addEventListener('fullscreenchange', onFull);
  warnEl?.querySelector('button')?.addEventListener('click', enter);
  // Browsers allow full screen only right after the person acts (the Start button); when the page was
  // reloaded there was no such action, so the reminder offers a button instead.
  if (fullScreen && !document.fullscreenElement) {
    if (document.documentElement.requestFullscreen) enter();
    else remind(false); // a browser without full screen (some phones): nothing to ask for
  }
  return () => {
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('fullscreenchange', onFull);
    if (fullScreen && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  };
}

export const fullScreenReminder = () => html`<div class="notice exam-warn" id="fs-warn" hidden>${icon('alert')}<p><strong>This quiz asks for full screen.</strong> <button type="button" class="btn sm">Return to full screen</button></p></div>`;

// Ask for the access code, then start. Resolves to true when the attempt started.
export async function startAttempt(q, { modal }) {
  const start = (code) => api.post(`/api/quizzes/${q.id}/start`, code ? { code } : {});
  if (!q.integrity?.accessCode) {
    await start();
    return true;
  }
  return new Promise((resolve) => {
    let started = false;
    const { form } = modal({
      title: 'Access code',
      subtitle: 'Your teacher gives the code when the quiz starts.',
      body: html`<label class="field"><span>Code</span><input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="40" required /></label>`,
      submitLabel: 'Start quiz',
      async onSubmit(f) {
        await start(f.querySelector('[name=code]').value);
        started = true;
        resolve(true);
      },
    });
    const gone = new MutationObserver(() => {
      if (document.body.contains(form)) return;
      gone.disconnect();
      if (!started) resolve(false);
    });
    gone.observe(document.body, { childList: true });
  });
}

// ----- The teacher's view of one attempt -----
const EVENT_TEXT = { hidden: 'Left the page (another tab, window or application)', visible: 'Came back to the page', blur: 'The quiz window lost focus', focus: 'The quiz window had focus again', 'fullscreen-exit': 'Left full screen', 'fullscreen-enter': 'Full screen on' };
const away = (s) => (s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`);
export function leaveLogCard(log) {
  if (!log || (!log.on && !log.events.length)) return '';
  const told = log.notice?.at ? `The student was told before starting (${new Date(log.notice.at).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}${log.notice.reference ? `, under ${log.notice.reference}` : ''}) that this is recorded.` : 'The student was told before starting that this is recorded.';
  return html`<section class="card" id="leave-log"><div class="card-head"><h2>${icon('eye')} Leaving the page</h2>
    <span class="muted">${log.left ? html`Left <strong>${log.left}</strong> time${log.left === 1 ? '' : 's'} · about <strong>${away(log.awaySeconds)}</strong> away` : 'Stayed on the page'}${log.fullScreenExits ? ` · left full screen ${log.fullScreenExits} time${log.fullScreenExits === 1 ? '' : 's'}` : ''}</span></div>
    ${log.events.length ? html`<ul class="leave-log">${log.events.map((e) => html`<li><time>${new Date(e.at).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' })}</time><span>${EVENT_TEXT[e.type] || e.type}</span></li>`)}</ul>` : html`<p class="muted">Nothing was recorded for this attempt.</p>`}
    <p class="hint" style="margin-top:10px">This shows that the quiz page was not in front, not what the student did: a notification, a dropped connection or a phone call looks the same. Use it to ask, not to decide. ${told} The student can see this record too, and opening it is noted in the school's audit trail.</p></section>`;
}

// ----- The student's own record of one attempt -----
export async function showOwnLeaveLog(attemptId, { modal }) {
  const log = await api.get(`/api/attempts/${attemptId}/page-leaves`);
  const when = (at) => new Date(at).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });
  modal({
    title: 'What was recorded', subtitle: log.quiz.title, submitLabel: null,
    body: html`<p>${log.events.length ? html`ATLAS recorded that the quiz page was not in front <strong>${log.left}</strong> time${log.left === 1 ? '' : 's'}, about <strong>${away(log.awaySeconds)}</strong> in all${log.fullScreenExits ? `, and that full screen was left ${log.fullScreenExits} time${log.fullScreenExits === 1 ? '' : 's'}` : ''}.` : 'Nothing was recorded about leaving the page during this attempt (or it has already been deleted).'}</p>
      ${log.events.length ? html`<ul class="leave-log">${log.events.map((e) => html`<li><time>${when(e.at)}</time><span>${EVENT_TEXT[e.type] || e.type}</span></li>`)}</ul>` : ''}
      <p class="hint" style="margin-top:10px">This is everything kept about leaving the page: times only, never your screen, camera, keys or what you opened. Your teacher sees the same list. ${log.notice?.at ? `You were told on the start page (${when(log.notice.at)}). ` : ''}It is deleted after ${log.retentionDays} days. Questions or a correction: ask the school's Data Protection Officer${log.dpoName ? ` (${log.dpoName})` : ''}.</p>`,
  });
}
