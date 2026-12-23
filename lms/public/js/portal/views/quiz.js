// Quizzes and exams: the teacher's question builder, the student's timed quiz
// (answers save as they go; it submits itself when time runs out), results with
// per-question analysis, and scoring essays.
import { api } from '../../api.js';
import { html, mount, modal, toast, fmtDateTime, confirmDialog, empty, raw, escape, dueText, downloadFile, toCsv, initials, trackChanges } from '../../ui.js';
import { parseQuestions, formatQuestions, textProblem } from '/shared/quiz-text.js';
import { ctx, pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { classLabel } from '../common.js';
import { richText } from './classes.js';
import { integrityFields, readIntegrity, wireIntegrity, integritySummary, integrityNotice, watchAttempt, fullScreenReminder, startAttempt, leaveLogCard, showOwnLeaveLog } from './quiz-integrity.js';
import { rubricGrid, readMarks, watchMarks, rubricPreview } from './rubrics.js';
import { rubricTotal } from '/shared/rubric.js';
import { createSaver, createClock } from '../quiz-saver.js';

const TYPE_LABELS = { single: 'One answer', multiple: 'Several answers', truefalse: 'True or false', short: 'Short answer', essay: 'Essay (you score it)' };
const SHOW_LABELS = { immediately: 'Right after they submit', after_close: 'After the quiz closes', never: 'Never (score only)' };
const crumbs = (cls, extra = []) => [['/classes', 'My classes'], [`/classes/${cls.id}/activities`, classLabel(cls)], ...extra];

// ----- Builder -----
const blankQuestion = (type) => ({
  type, prompt: '', points: type === 'essay' ? 5 : 1,
  options: type === 'single' || type === 'multiple' ? [{ text: '', correct: true }, { text: '', correct: false }, { text: '', correct: false }, { text: '', correct: false }] : undefined,
  answer: type === 'truefalse' ? true : undefined,
  answers: type === 'short' ? [] : undefined,
});

export async function quizEditView(el, { id, classId }) {
  const [types, school, bank] = await Promise.all([api.get(id ? `/api/activity-types?activity=${id}` : `/api/activity-types?class=${classId}`), api.get('/api/exam-integrity').catch(() => ({ pageLeaveLog: false })), api.get('/api/rubrics').catch(() => [])]); // the class's own types too
  const existing = id ? await api.get(`/api/quizzes/${id}`) : null;
  const cls = existing ? { id: existing.sectionId } : { id: classId };
  const info = await api.get(`/api/classes/${cls.id}`);
  const q = existing || { title: '', instructions: '', typeId: 'short-quiz', opensAt: '', dueAt: '', published: false, quiz: { timeLimit: 30, attempts: 1, shuffle: false, showResults: 'after_close' }, questions: [blankQuestion('single')] };
  const state = structuredClone(q.questions);
  // Question pools (LMS-PL-14): each attempt gets `draw` of a pool's questions.
  const pools = structuredClone(q.quiz.pools || []);
  const poolId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  const inPool = (p) => state.filter((x) => x.pool === p.id);
  const total = () => state.filter((x) => !pools.some((p) => p.id === x.pool)).reduce((s, x) => s + (Number(x.points) || 0), 0)
    + pools.reduce((s, p) => s + (Number(p.draw) || 0) * (Number(inPool(p)[0]?.points) || 0), 0);

  mount(el, html`
    ${pageHead(existing ? `Edit ${existing.title}` : 'New quiz or exam', html`${info.course.title} · answers are graded automatically, essays by you`, '', crumbs(info))}
    <form id="quiz" class="stack">
      <section class="card"><h2>Details</h2><div class="grid">
        <label class="field span-2"><span>Title<em>*</em></span><input name="title" value="${q.title}" placeholder="e.g. Quiz 1: Classes and objects" required /></label>
        <label class="field"><span>Type</span><select name="typeId">${types.filter((t) => t.active !== false).map((t) => html`<option value="${t.id}" ${t.id === q.typeId ? 'selected' : ''}>${t.name}${t.weight ? ` (${t.weight}% of grade)` : ''}</option>`)}</select></label>
        <label class="field span-3"><span>Instructions</span><textarea name="instructions" style="min-height:80px" placeholder="What students should know before they start">${q.instructions}</textarea></label>
        <label class="field"><span>Opens</span><input type="datetime-local" name="opensAt" value="${q.opensAt}" /><span class="hint">Blank: open as soon as it is published.</span></label>
        <label class="field"><span>Closes</span><input type="datetime-local" name="dueAt" value="${q.dueAt}" /><span class="hint">Attempts in progress are submitted at this time.</span></label>
        <label class="field"><span>Time limit (minutes)</span><input type="number" name="timeLimit" min="0" max="600" value="${q.quiz.timeLimit}" /><span class="hint">0 = no limit. The server keeps the time, not the student's computer.</span></label>
        <label class="field"><span>Attempts allowed</span><input type="number" name="attempts" min="0" max="20" value="${q.quiz.attempts}" /><span class="hint">0 = unlimited. The highest score counts.</span></label>
        <label class="field"><span>Students see answers</span><select name="showResults">${Object.entries(SHOW_LABELS).map(([k, l]) => html`<option value="${k}" ${k === q.quiz.showResults ? 'selected' : ''}>${l}</option>`)}</select><span class="hint">While a student still has attempts left, they see their score only; the correct answers show once no attempts are left or the quiz closes.</span></label>
        <div class="field"><span>Options</span>
          <label class="field check"><input type="checkbox" name="shuffle" ${q.quiz.shuffle ? 'checked' : ''} /> <span>Shuffle question order for each student</span></label>
          <label class="field check"><input type="checkbox" name="published" ${q.published ? 'checked' : ''} /> <span>Published (students can see it)</span></label></div>
      </div></section>
      ${integrityFields(q.quiz, { allowed: school.pageLeaveLog, accessCode: existing?.accessCode || '' })}
      <section class="card"><div class="card-head"><h2>${icon('layers')} Question pools</h2><button type="button" class="btn sm" id="add-pool">${icon('plus', 14)} Add a pool</button></div>
        <p class="muted" style="margin-top:-6px">Put several questions on one topic in a pool; each student gets only some of them, so two students rarely get the same quiz. Give every question in a pool the same points.</p>
        <div id="pools"></div></section>
      <div class="card-head"><h2>Questions <span class="badge brand" id="count"></span></h2><span class="muted" id="total"></span></div>
      <div id="questions"></div>
      <section class="card"><div class="actions"><strong>Add a question:</strong>${Object.entries(TYPE_LABELS).map(([t, l]) => html`<button type="button" class="btn sm" data-add="${t}">${icon('plus', 14)} ${l.replace(' (you score it)', '')}</button>`)}</div>
        <div class="actions" style="margin-top:10px"><strong>Many at once:</strong><button type="button" class="btn sm" id="paste-q">${icon('clipboard', 14)} Paste questions</button><button type="button" class="btn sm" id="copy-q">${icon('layers', 14)} Copy from another quiz</button><button type="button" class="btn sm ghost" id="export-q">${icon('download', 14)} Save questions as text</button></div></section>
      <div class="actions end"><a class="btn" href="#/classes/${cls.id}/activities">Cancel</a><button class="btn primary" type="submit">${existing ? 'Save changes' : 'Create quiz'}</button></div>
    </form>`);

  const box = el.querySelector('#questions');
  const poolBox = el.querySelector('#pools');
  const showTotal = () => (el.querySelector('#total').textContent = `${total()} points${pools.length ? ' for each student' : ' in all'}`);
  function renderPools() {
    mount(poolBox, pools.length ? html`${pools.map((p, i) => html`<div class="pool-row" data-p="${i}">
      <input data-pf="name" value="${p.name}" placeholder="Pool name, e.g. Loops" aria-label="Pool ${i + 1} name" maxlength="80" />
      <label class="draw">Each student gets <input type="number" data-pf="draw" min="1" max="${Math.max(1, inPool(p).length)}" value="${p.draw}" aria-label="Questions drawn from pool ${i + 1}" /> of ${inPool(p).length}</label>
      <button type="button" class="icon-btn danger" data-pact="del" aria-label="Remove pool">${icon('trash', 15)}</button></div>`)}
      <p class="hint">Put a question in a pool with the <strong>Pool</strong> list on the question.</p>` : html`<p class="muted small">No pools: every student gets every question.</p>`);
  }
  poolBox.addEventListener('input', (e) => {
    const row = e.target.closest('[data-p]');
    if (!row) return;
    const p = pools[Number(row.dataset.p)];
    if (e.target.dataset.pf === 'name') p.name = e.target.value;
    else p.draw = Number(e.target.value);
    showTotal();
  });
  poolBox.addEventListener('change', (e) => e.target.dataset.pf === 'name' && render());
  poolBox.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pact]');
    if (!b) return;
    const [gone] = pools.splice(Number(b.closest('[data-p]').dataset.p), 1);
    for (const x of state) if (x.pool === gone.id) delete x.pool;
    render();
  });
  el.querySelector('#add-pool').addEventListener('click', () => {
    pools.push({ id: poolId(), name: `Pool ${pools.length + 1}`, draw: 1 });
    render();
    poolBox.querySelector(`[data-p="${pools.length - 1}"] input`)?.focus();
  });
  wireIntegrity(el.querySelector('#quiz'));
  function render() {
    renderPools();
    el.querySelector('#count').textContent = state.length;
    showTotal();
    mount(box, html`${state.map((x, i) => html`<section class="q-card q-edit" data-i="${i}">
      <header><span class="qn">Q${i + 1}</span>
        <select data-f="type" aria-label="Type of question ${i + 1}" style="width:auto">${Object.entries(TYPE_LABELS).map(([t, l]) => html`<option value="${t}" ${t === x.type ? 'selected' : ''}>${l}</option>`)}</select>
        <label class="inline">Points <input type="number" data-f="points" min="0.01" max="100" step="any" value="${x.points}" style="width:80px" /></label>
        ${pools.length ? html`<label class="inline">Pool <select data-f="pool" style="width:auto"><option value="">None (everyone gets it)</option>${pools.map((p) => html`<option value="${p.id}" ${p.id === x.pool ? 'selected' : ''}>${p.name || 'Pool'}</option>`)}</select></label>` : ''}
        <span class="spacer"></span>
        <button type="button" class="icon-btn" data-act="up" ${i === 0 ? 'disabled' : ''} aria-label="Move up">${icon('up', 16)}</button>
        <button type="button" class="icon-btn" data-act="down" ${i === state.length - 1 ? 'disabled' : ''} aria-label="Move down">${icon('down', 16)}</button>
        <button type="button" class="icon-btn" data-act="copy" title="Duplicate" aria-label="Duplicate">${icon('layers', 16)}</button>
        <button type="button" class="icon-btn danger" data-act="del" aria-label="Delete">${icon('trash', 16)}</button>
      </header>
      <textarea data-f="prompt" aria-label="Question ${i + 1}" placeholder="Question" style="min-height:64px">${x.prompt}</textarea>
      <div style="margin-top:10px">${
        x.type === 'single' || x.type === 'multiple'
          ? html`${x.options.map((o, j) => html`<div class="opt-row">
              <input type="${x.type === 'single' ? 'radio' : 'checkbox'}" name="correct-${i}" data-opt="${j}" data-f="correct" ${o.correct ? 'checked' : ''} title="Correct answer" aria-label="Choice ${j + 1} is correct" />
              <input data-opt="${j}" data-f="text" value="${o.text}" aria-label="Choice ${j + 1}" placeholder="Choice ${j + 1}" />
              <button type="button" class="icon-btn danger" data-act="del-opt" data-opt="${j}" ${x.options.length <= 2 ? 'disabled' : ''} aria-label="Remove choice">${icon('x', 15)}</button></div>`)}
            <button type="button" class="link" data-act="add-opt">${icon('plus', 14)} Add a choice</button>
            <p class="hint">Tick the correct ${x.type === 'single' ? 'answer' : 'answers'}.${x.type === 'multiple' ? ' Partial credit: each right pick adds, each wrong pick takes away.' : ''}</p>`
          : x.type === 'truefalse'
            ? html`<div class="days"><label><input type="radio" name="tf-${i}" data-f="answer" value="true" ${x.answer === true ? 'checked' : ''} /> True</label><label><input type="radio" name="tf-${i}" data-f="answer" value="false" ${x.answer === false ? 'checked' : ''} /> False</label></div>`
            : x.type === 'short'
              ? html`<label class="field"><span>Accepted answers, one per line</span><textarea data-f="answers" style="min-height:60px">${(x.answers || []).join('\n')}</textarea><span class="hint">Capital letters and extra spaces are ignored.</span></label>`
              : html`<label class="field"><span>Rubric (optional)</span><select data-f="rubric"><option value="">No rubric: you type the score</option>
                  ${x.rubric && !bank.some((r) => r.id === x.rubric.rubricId) ? html`<option value="keep" selected>${x.rubric.title} (attached)</option>` : ''}
                  ${bank.map((r) => html`<option value="${r.id}" ${x.rubric?.rubricId === r.id ? 'selected' : ''}>${r.title} · ${r.total} points${r.mine ? '' : ` · ${r.ownerName}`}</option>`)}</select>
                  <span class="hint">${x.rubric ? html`Marked with “${x.rubric.title}” (${x.rubric.total ?? rubricTotal(x.rubric)} rubric points, counted out of this question's points). <button type="button" class="link" data-act="see-rubric">View</button>` : bank.length ? 'Students write freely; you score it from the results page. With a rubric, you choose a level for each criterion.' : html`Students write freely; you score it from the results page. Build rubrics under <a href="#/rubrics">Rubrics</a>.`}</span></label>`
      }</div>
    </section>`)}`);
  }
  render();

  box.addEventListener('input', (e) => {
    const card = e.target.closest('[data-i]');
    if (!card) return;
    const x = state[Number(card.dataset.i)];
    const f = e.target.dataset.f;
    const j = e.target.dataset.opt;
    if (f === 'prompt') x.prompt = e.target.value;
    else if (f === 'points') {
      x.points = Number(e.target.value);
      showTotal();
    } else if (f === 'text') x.options[j].text = e.target.value;
    else if (f === 'answers') x.answers = e.target.value.split('\n');
  });
  box.addEventListener('change', (e) => {
    const card = e.target.closest('[data-i]');
    if (!card) return;
    const i = Number(card.dataset.i);
    const x = state[i];
    const f = e.target.dataset.f;
    if (f === 'type') {
      const fresh = blankQuestion(e.target.value);
      state[i] = { ...fresh, id: x.id, prompt: x.prompt, points: x.points, options: fresh.options && x.options ? x.options.map((o, k) => ({ ...o, correct: e.target.value === 'single' ? k === x.options.findIndex((y) => y.correct) : o.correct })) : fresh.options };
      render();
    } else if (f === 'correct') {
      if (x.type === 'single') x.options.forEach((o, k) => (o.correct = String(k) === e.target.dataset.opt));
      else x.options[e.target.dataset.opt].correct = e.target.checked;
    } else if (f === 'answer') x.answer = e.target.value === 'true';
    else if (f === 'pool') {
      if (e.target.value) x.pool = e.target.value;
      else delete x.pool;
      render();
    } else if (f === 'rubric') {
      // The rubric is copied into the question: later changes in the bank do not change this quiz.
      const picked = bank.find((r) => r.id === e.target.value);
      if (picked) x.rubric = { rubricId: picked.id, title: picked.title, description: picked.description, criteria: structuredClone(picked.criteria), total: picked.total };
      else if (e.target.value !== 'keep') delete x.rubric;
      render();
    }
  });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const i = Number(b.closest('[data-i]').dataset.i);
    const x = state[i];
    const act = b.dataset.act;
    if (act === 'see-rubric') return rubricPreview(x.rubric);
    if (act === 'up' || act === 'down') {
      const j = act === 'up' ? i - 1 : i + 1;
      [state[i], state[j]] = [state[j], state[i]];
    } else if (act === 'copy') state.splice(i + 1, 0, { ...structuredClone(x), id: undefined, options: x.options?.map((o) => ({ text: o.text, correct: o.correct })) });
    else if (act === 'del') {
      if (state.length === 1) return toast('A quiz needs at least one question.', 'error');
      state.splice(i, 1);
    } else if (act === 'add-opt') x.options.push({ text: '', correct: false });
    else if (act === 'del-opt') x.options.splice(Number(b.dataset.opt), 1);
    render();
  });
  el.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => {
    state.push(blankQuestion(b.dataset.add));
    render();
    box.lastElementChild?.querySelector('textarea')?.focus();
  }));

  // Many questions at once (LMS-PL-18). A new quiz's untouched first question is replaced.
  const addMany = (list) => {
    if (state.length === 1 && !state[0].prompt.trim()) state.splice(0, 1);
    state.push(...list);
    render();
    toast(`${list.length} question${list.length === 1 ? '' : 's'} added. Check them, then save the quiz.`);
  };
  el.querySelector('#paste-q').addEventListener('click', () => modal({
    title: 'Paste questions',
    subtitle: 'From a document or another system, in this format. Leave a blank line between questions.',
    wide: true,
    body: html`<div class="grid two">
      <label class="field"><span>Questions</span><textarea name="text" style="min-height:320px;font-family:var(--mono, monospace)" placeholder="What does CPU stand for?
A. Central Processing Unit
B. Computer Personal Unit
ANSWER: A"></textarea></label>
      <div class="stack tight"><strong>The format</strong><pre class="pre small" style="white-space:pre-wrap;margin:0">What does CPU stand for?
A. Central Processing Unit
B. Computer Personal Unit
ANSWER: A

Which are prime numbers?
A. 2
B. 4
C. 7
ANSWER: A, C

The sun rises in the east.
ANSWER: TRUE

Capital of the Philippines?
ANSWER: Manila | City of Manila

Explain recursion.
ANSWER: ESSAY
POINTS: 10</pre><p class="hint">One letter: one answer. Several letters: several answers. TRUE or FALSE, accepted answers separated by |, or ESSAY. POINTS is optional (1, essays 5).</p></div></div>`,
    submitLabel: 'Add questions',
    async onSubmit(form) {
      const { questions, errors } = parseQuestions(form.querySelector('[name=text]').value);
      if (errors.length) throw new Error(`${errors.slice(0, 3).join(' ')}${errors.length > 3 ? ` (and ${errors.length - 3} more)` : ''} Nothing was added.`);
      if (!questions.length) throw new Error('Paste at least one question.');
      addMany(questions);
    },
  }));
  el.querySelector('#copy-q').addEventListener('click', async () => {
    const quizzes = (await api.get('/api/teacher/quizzes')).filter((x) => x.id !== existing?.id && x.questionCount);
    if (!quizzes.length) return toast('None of your other quizzes has questions yet.', 'error');
    let picked = null;
    const { form: dlg } = modal({
      title: 'Copy questions from another quiz',
      subtitle: 'Any quiz in a class you teach, this term or before. The copies are new questions: changing them does not change the other quiz.',
      wide: true,
      body: html`<label class="field"><span>Quiz</span><select name="quiz"><option value="">Choose a quiz…</option>${quizzes.map((x) => html`<option value="${x.id}">${x.title} · ${x.class}${x.term ? ` · ${x.term}` : ''} (${x.questionCount})</option>`)}</select></label><div id="pick-list" class="stack tight"></div>`,
      submitLabel: 'Copy selected',
      async onSubmit(form) {
        if (!picked) throw new Error('Choose a quiz.');
        const chosen = [...form.querySelectorAll('[name=q]:checked')].map((b) => picked.questions[Number(b.value)]);
        if (!chosen.length) throw new Error('Tick the questions to copy.');
        addMany(chosen.map(({ id, pool, ...q }) => ({ ...structuredClone(q), options: q.options?.map((o) => ({ text: o.text, correct: o.correct })) })));
      },
    });
    dlg.querySelector('[name=quiz]').addEventListener('change', async (e) => {
      const list = dlg.querySelector('#pick-list');
      try {
        picked = e.target.value ? await api.get(`/api/quizzes/${e.target.value}`) : null;
      } catch (err) {
        picked = null;
        toast(err.message, 'error');
      }
      mount(list, picked ? html`<label class="field check"><input type="checkbox" id="pick-all" checked /> <span><strong>All ${picked.questions.length} questions</strong></span></label>
        ${picked.questions.map((q, i) => html`<label class="field check"><input type="checkbox" name="q" value="${i}" checked /> <span>Q${i + 1}. ${q.prompt.length > 110 ? `${q.prompt.slice(0, 109)}…` : q.prompt} <small class="muted">${TYPE_LABELS[q.type]} · ${q.points} pt${q.points === 1 ? '' : 's'}</small></span></label>`)}` : '');
      list.querySelector('#pick-all')?.addEventListener('change', (ev) => list.querySelectorAll('[name=q]').forEach((b) => (b.checked = ev.target.checked)));
    });
  });
  el.querySelector('#export-q').addEventListener('click', () => {
    const usable = state.filter((x) => x.prompt.trim());
    if (!usable.length) return toast('There are no questions to save yet.', 'error');
    const name = (el.querySelector('[name=title]').value || 'quiz').replace(/[^\w-]+/g, '-').toLowerCase();
    downloadFile(`${name}-questions.txt`, formatQuestions(usable.map((x) => ({ ...x, options: x.options?.filter((o) => o.text.trim()) }))), 'text/plain');
    const odd = usable.map((q, i) => (textProblem(q) ? i + 1 : 0)).filter(Boolean);
    if (odd.length) toast(`Saved. Check question${odd.length === 1 ? '' : 's'} ${odd.join(', ')} before pasting the text back: a line reads like a choice or an ANSWER line, or a short answer contains "|".`, 'error');
  });

  // Unsaved work: a quiz takes a while to write, so leaving the page (the sidebar, Back, closing the tab)
  // asks first. Typing counts, and so do the buttons that add, move or remove questions and pools.
  const changes = trackChanges(el);
  el.addEventListener('click', (e) => e.target.closest('button:not([type=submit]):not(#export-q), [data-act], [data-pact]') && changes.touch());
  el.querySelector('#quiz').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const v = Object.fromEntries(new FormData(f));
    const body = {
      kind: 'quiz', title: v.title, typeId: v.typeId, instructions: v.instructions, opensAt: v.opensAt, dueAt: v.dueAt, published: Boolean(v.published),
      quiz: { timeLimit: v.timeLimit, attempts: v.attempts, shuffle: Boolean(v.shuffle), showResults: v.showResults, ...readIntegrity(v), pools },
      questions: state.map((x) => ({ ...x, options: x.options?.filter((o) => o.text.trim()) })),
    };
    const code = String(v.accessCode || '').trim();
    if (code && !/^[A-Za-z0-9-]{4,32}$/.test(code)) return toast('An access code is 4 to 32 letters, digits or dashes.', 'error');
    try {
      const saved = existing ? await api.put(`/api/assignments/${existing.id}`, body) : await api.post(`/api/classes/${cls.id}/assignments`, body);
      if (code !== (existing?.accessCode || '')) await api.put(`/api/quizzes/${saved.id}/access-code`, { code });
      toast(existing ? 'Quiz saved.' : 'Quiz created.');
      changes.saved();
      location.hash = `#/quizzes/${saved.id}`;
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ----- Quiz page -----
export async function quizView(el, { id }) {
  const q = await api.get(`/api/quizzes/${id}`);
  const clock = createClock(); // the server's time, from this answer on
  clock.set({ serverNow: q.serverNow, deadline: q.current?.deadline });
  const cls = await api.get(`/api/classes/${q.sectionId}`);
  if (q.questions) return teacherQuiz(el, q, cls);
  if (q.current) return takeQuiz(el, q, cls, clock);
  return quizIntro(el, q, cls);
}

const detailsList = (q) => html`<dl class="info-grid">
  <div class="info"><dt>Questions</dt><dd>${q.questionCount}</dd></div>
  <div class="info"><dt>Points</dt><dd>${q.points}</dd></div>
  <div class="info"><dt>Time limit</dt><dd>${q.quiz.timeLimit ? `${q.quiz.timeLimit} minutes` : 'None'}</dd></div>
  <div class="info"><dt>Attempts</dt><dd>${q.quiz.attempts || 'Unlimited'}${q.attemptsLeft != null ? ` (${q.attemptsLeft} left)` : ''}</dd></div>
  <div class="info"><dt>Opens</dt><dd>${q.opensAt ? fmtDateTime(q.opensAt) : 'Now'}</dd></div>
  <div class="info"><dt>Closes</dt><dd>${q.dueAt ? fmtDateTime(q.dueAt) : 'No closing time'}</dd></div>
</dl>`;

function teacherQuiz(el, q, cls) {
  mount(el, html`
    ${pageHead(html`${q.title} ${q.published ? html`<span class="badge green">Published</span>` : html`<span class="badge amber">Draft</span>`}`, `${cls.course.title} · ${dueText(q.dueAt, 'Closes')}`,
      html`<a class="btn primary" href="#/quizzes/${q.id}/results">${icon('chart', 16)} Results</a><a class="btn" href="#/quizzes/${q.id}/edit">${icon('edit', 16)} Edit</a><button class="btn danger ghost" id="delete">${icon('trash', 16)} Delete</button>`, crumbs(cls))}
    <section class="card">${detailsList(q)}${integritySummary(q.quiz, q.accessCode)}${q.instructions ? html`<p class="pre" style="margin-top:14px">${richText(q.instructions)}</p>` : ''}</section>
    <h3>Questions and answers</h3>
    ${q.questions.map((x, i) => questionReview(x, i, null, q.quiz.pools))}`);
  el.querySelector('#delete').addEventListener('click', async () => {
    if (!(await confirmDialog(`Delete “${q.title}” and every attempt at it?`))) return;
    await api.del(`/api/assignments/${q.id}`);
    location.hash = `#/classes/${q.sectionId}/activities`;
  });
}

// A question with the right answer marked; with `answer`, also the student's answer and score.
function questionReview(x, i, attempt, pools = null) {
  const a = attempt?.answers?.[x.id];
  const score = attempt?.itemScores?.[x.id];
  const fb = attempt?.feedback?.[x.id];
  const answered = (o) => (x.type === 'multiple' ? (a || []).includes(o.id) : a === o.id);
  return html`<section class="q-card">
    <header><span class="qn">Q${i + 1}</span><span class="badge gray">${TYPE_LABELS[x.type]}</span>${pools?.some((p) => p.id === x.pool) ? html`<span class="badge blue">Pool: ${pools.find((p) => p.id === x.pool).name}</span>` : ''}<span class="spacer"></span>
      ${attempt ? html`<strong>${score == null ? 'Not scored yet' : `${score}/${x.points}`}</strong>` : html`<span class="muted">${x.points} pt${x.points === 1 ? '' : 's'}</span>`}</header>
    <p class="q-prompt">${x.prompt}</p>
    ${x.options ? x.options.map((o) => html`<div class="opt ${o.correct ? 'right' : attempt && answered(o) ? 'wrong' : ''}">${icon(o.correct ? 'checkCircle' : attempt && answered(o) ? 'x' : 'circle', 16)} ${o.text}${attempt && answered(o) ? html` <span class="badge gray">${attempt.student ? 'their answer' : 'your answer'}</span>` : ''}</div>`) : ''}
    ${x.type === 'truefalse' ? html`<p>Answer: <strong>${x.answer ? 'True' : 'False'}</strong>${attempt ? html` · ${attempt.student ? 'They' : 'You'} said <strong>${a == null ? '—' : a ? 'True' : 'False'}</strong>` : ''}</p>` : ''}
    ${x.type === 'short' ? html`<p>Accepted: <strong>${x.answers.join(' · ')}</strong>${attempt ? html`<br />Answer given: <strong>${a || '—'}</strong>` : ''}</p>` : ''}
    ${x.type === 'essay' && attempt ? html`<div class="card" style="background:var(--surface-2)"><p class="pre">${a || '(no answer)'}</p></div>` : ''}
    ${x.rubric && !attempt?.student ? html`<details class="rubric-fold" ${attempt?.rubricMarks?.[x.id] ? 'open' : ''}><summary>${attempt?.rubricMarks?.[x.id] ? `How it was marked: ${attempt.rubricMarks[x.id].raw} of ${attempt.rubricMarks[x.id].total} rubric points` : `Rubric: ${x.rubric.title}`}</summary>${rubricGrid(x.rubric, { marks: attempt?.rubricMarks?.[x.id] || null })}</details>` : ''}
    ${fb ? html`<div class="notice info" style="margin:10px 0 0">${icon('comment')}<p>${fb}</p></div>` : ''}
    ${x.explanation ? html`<p class="hint pre" style="margin-top:8px"><strong>Explanation:</strong> ${x.explanation}</p>` : ''}
  </section>`;
}

function quizIntro(el, q, cls) {
  const submitted = q.attempts.filter((a) => a.submittedAt);
  const canStart = q.open && (q.attemptsLeft == null || q.attemptsLeft > 0);
  const best = submitted.find((a) => a.id === q.reviewAttemptId) || (submitted.length ? submitted.slice().sort((a, b) => (b.score ?? -1) - (a.score ?? -1))[0] : null);
  mount(el, html`
    ${pageHead(q.title, `${cls.course.title} · ${q.points} points`, '', crumbs(cls))}
    <div class="cols wide-left">
      <div class="stack">
        <section class="card">
          ${q.instructions ? html`<p class="pre" style="margin-bottom:16px">${richText(q.instructions)}</p>` : ''}
          ${detailsList(q)}
          <div class="actions" style="margin-top:18px">
            ${canStart ? html`<button class="btn primary big" id="start">${icon('play', 18)} ${submitted.length ? 'Start another attempt' : 'Start quiz'}</button>` : ''}
            ${!q.open ? html`<span class="badge ${q.opensAt && !submitted.length ? 'gray' : 'red'}">${q.opensAt && new Date(`${q.opensAt}:00`) > new Date(q.serverNow) ? `Opens ${fmtDateTime(q.opensAt)}` : 'Closed'}</span>` : ''}
            ${q.open && q.attemptsLeft === 0 ? html`<span class="badge gray">No attempts left</span>` : ''}
          </div>
          ${canStart && q.quiz.timeLimit ? html`<p class="hint" style="margin-top:10px">The clock starts when you start the quiz and keeps running if you close the page. Answers save as you go, and the quiz submits itself when time is up.</p>` : ''}
          ${canStart ? integrityNotice(q.integrity) : ''}
        </section>
        ${q.review && best ? html`<h3>Your best attempt, with answers</h3>${q.review.map((x, i) => questionReview(x, i, best))}` : ''}
        ${q.reviewLater ? html`<p class="hint" style="margin-top:14px">${icon('lock', 14)} The correct answers show here once you have no attempts left or the quiz closes. Until then you see your score.</p>` : ''}
      </div>
      <section class="card"><h2>Your attempts</h2>
        ${submitted.length ? html`<div class="list">${submitted.map((a, i) => html`<div class="list-item"><span class="item-ic ${a.score != null ? 'ok' : ''}">${icon(a.score != null ? 'checkCircle' : 'clock')}</span>
          <span class="grow"><strong>Attempt ${i + 1}${a.autoSubmitted ? ' (time ran out)' : ''}</strong><small>${fmtDateTime(a.submittedAt)}</small>${a.pageLeaveRecorded ? html`<small><button type="button" class="btn sm ghost" data-own-log="${a.id}">What was recorded</button></small>` : ''}</span>
          <strong>${a.score != null ? `${a.score}/${q.points}` : a.status === 'submitted' ? 'Waiting for teacher' : q.quiz.showResults === 'never' ? 'Hidden' : 'After it closes'}</strong></div>`)}</div>`
          : html`<p class="muted">You haven't taken this quiz yet.</p>`}
        ${q.best != null ? html`<p style="margin-top:12px">Counts toward your grade: <strong>${q.best}/${q.points}</strong></p>` : ''}
      </section>
    </div>`);
  el.querySelectorAll('[data-own-log]').forEach((b) => b.addEventListener('click', () => showOwnLeaveLog(b.dataset.ownLog, { modal }).catch((err) => toast(err.message, 'error'))));
  el.querySelector('#start')?.addEventListener('click', async () => {
    try {
      // Full screen may only be asked for right after the person acts: this click.
      if (q.integrity?.fullScreen && !q.integrity.accessCode) document.documentElement.requestFullscreen?.().catch(() => {});
      if (await startAttempt(q, { modal })) quizView(el, { id: q.id });
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

function takeQuiz(el, q, cls, clock) {
  const at = q.current;
  const answers = { ...at.answers };
  const qs = at.questions;
  const isAnswered = (x) => {
    const v = answers[x.id];
    return Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && v !== '';
  };
  const timed = Boolean(q.quiz.timeLimit || q.dueAt);
  // One question at a time (LMS-PL-14). locked: no going back, so the server sent only the question the
  // student is on (at.position says which of how many); otherwise all are here and one is shown.
  const paged = Boolean(q.quiz.oneAtATime);
  const locked = Boolean(at.position);
  const first = at.position?.index || 0;
  const count = at.position?.total || qs.length;
  let shown = 0;
  mount(el, html`
    ${pageHead(q.title, `${cls.course.title} · ${q.questionCount} questions · ${q.points} points`, '', crumbs(cls))}
    ${fullScreenReminder()}
    <div class="quiz-layout">
      <form id="answers">${qs.map((x, i) => html`<section class="q-card" id="q-${i}" data-q="${x.id}" ${paged && i ? 'hidden' : ''}>
        <header><span class="qn">Question ${first + i + 1}${paged ? ` of ${count}` : ''}</span><span class="badge gray">${x.points} pt${x.points === 1 ? '' : 's'}</span>${x.type === 'multiple' ? html`<span class="hint">Choose all that apply.</span>` : ''}</header>
        <p class="q-prompt">${x.prompt}</p>
        ${x.type === 'single' || x.type === 'multiple' ? x.options.map((o) => html`<label class="opt"><input type="${x.type === 'single' ? 'radio' : 'checkbox'}" name="${x.id}" value="${o.id}" ${x.type === 'single' ? (answers[x.id] === o.id ? 'checked' : '') : (answers[x.id] || []).includes(o.id) ? 'checked' : ''} /> ${o.text}</label>`) : ''}
        ${x.type === 'truefalse' ? html`<label class="opt"><input type="radio" name="${x.id}" value="true" ${answers[x.id] === true ? 'checked' : ''} /> True</label><label class="opt"><input type="radio" name="${x.id}" value="false" ${answers[x.id] === false ? 'checked' : ''} /> False</label>` : ''}
        ${x.type === 'short' ? html`<input name="${x.id}" value="${answers[x.id] || ''}" aria-label="Your answer to question ${first + i + 1}" placeholder="Your answer" autocomplete="off" />` : ''}
        ${x.type === 'essay' ? html`<textarea name="${x.id}" style="min-height:180px" aria-label="Your answer to question ${first + i + 1}" placeholder="Write your answer">${answers[x.id] || ''}</textarea>` : ''}
        ${x.rubric ? html`<details class="rubric-fold" style="margin-top:10px"><summary>How this answer is marked: ${x.rubric.title}</summary>${rubricGrid(x.rubric)}</details>` : ''}
      </section>`)}
        ${paged ? html`<div class="q-step">${locked ? html`<span class="hint">You cannot go back to a question after Next.</span>` : html`<button type="button" class="btn" id="prev">${icon('chevronLeft', 15)} Previous</button>`}<button type="button" class="btn primary" id="next">Next ${icon('chevronRight', 15)}</button></div>` : ''}
      </form>
      <aside class="quiz-side card">
        ${timed ? html`<small class="muted">Time left</small><div class="timer" id="timer">--:--</div>` : html`<small class="muted">No time limit</small>`}
        <p class="save-state" id="save-state">All answers saved.</p>
        <h3 style="margin-top:14px">Questions</h3>
        ${locked ? html`<p id="q-progress">Question <strong>${first + 1}</strong> of ${count}</p><div class="progress"><i style="width:${Math.round(((first + 1) / count) * 100)}%"></i></div>`
          : html`<div class="q-nav" id="qnav">${qs.map((x, i) => html`<a href="#q-${i}" data-jump="${i}" class="${isAnswered(x) ? 'done' : ''}">${i + 1}</a>`)}</div>`}
        <button class="btn primary block" id="submit" style="margin-top:16px">${icon('check', 16)} Submit</button>
        ${q.integrity?.logLeaving ? html`<p class="hint" style="margin-top:10px">${icon('eye', 13)} Leaving this page is recorded and shown to your teacher.</p>` : ''}
      </aside>
    </div>`);

  const form = el.querySelector('#answers');
  const saveState = el.querySelector('#save-state');
  let done = false;
  let moving = false; // Next was pressed and is being saved
  const read = (x) => {
    if (x.type === 'multiple') return [...form.querySelectorAll(`input[name="${x.id}"]:checked`)].map((i) => i.value);
    if (x.type === 'truefalse') {
      const v = form.querySelector(`input[name="${x.id}"]:checked`)?.value;
      return v == null ? null : v === 'true';
    }
    if (x.type === 'single') return form.querySelector(`input[name="${x.id}"]:checked`)?.value ?? null;
    return form.querySelector(`[name="${x.id}"]`).value;
  };
  let timeUp = false; // the clock ran out and the server is being asked
  const saver = createSaver({
    body: () => {
      for (const x of qs) answers[x.id] = read(x);
      return { answers };
    },
    send: (body) => api.put(`/api/attempts/${at.id}`, body, { timeout: 15000 }),
    onState: (state, words) => {
      saveState.textContent = words;
      saveState.classList.toggle('bad', state === 'failed');
    },
    onSaved: (res, how) => {
      clock.set(res); // the teacher may have given more time, or closed the quiz earlier
      if (res.submittedAt) finish(how.timeUp ? 'Time is up. Your answers were submitted.' : 'Submitted. Well done!');
      else if (how.timeUp) timeUp = false;
    },
    onEnded: (message) => finish(message),
  });
  // Stops the clock and the watching; safe to call more than once.
  let stopWatching = () => {};
  const teardown = () => {
    clearInterval(tick);
    saver.stop();
    window.removeEventListener('beforeunload', beforeUnload);
    stopWatching();
    stopWatching = () => {};
  };
  const finish = (message) => {
    if (done) return;
    done = true;
    teardown();
    toast(message || 'Submitted.');
    quizView(el, { id: q.id });
  };
  form.addEventListener('input', () => {
    el.querySelectorAll('#qnav a').forEach((a, i) => a.classList.toggle('done', (() => {
      const v = read(qs[i]);
      return Array.isArray(v) ? v.length > 0 : v !== null && v !== '';
    })()));
    saver.changed();
  });
  // One question at a time: show question i (all of them are on the page, the others hidden).
  const show = (i) => {
    shown = Math.max(0, Math.min(qs.length - 1, i));
    qs.forEach((x, k) => (el.querySelector(`#q-${k}`).hidden = k !== shown));
    el.querySelectorAll('#qnav a').forEach((a, k) => a.classList.toggle('cur', k === shown));
    const prev = el.querySelector('#prev');
    if (prev) prev.disabled = shown === 0;
    const next = el.querySelector('#next');
    if (next) next.hidden = locked ? first + 1 >= count : shown === qs.length - 1;
    el.querySelector(`#q-${shown}`).scrollIntoView({ block: 'nearest' });
  };
  if (paged) show(0);
  el.querySelector('#prev')?.addEventListener('click', () => show(shown - 1));
  el.querySelector('#next')?.addEventListener('click', async () => {
    if (!locked) return show(shown + 1);
    // No going back: the answer is saved, the server moves on, and the next question is fetched.
    const v = read(qs[0]);
    const blank = Array.isArray(v) ? !v.length : v === null || v === '';
    if (moving) return; // a second click while the first is on its way
    if (blank && !(await confirmDialog('You have not answered this question, and you cannot come back to it. Go to the next question?', { confirmLabel: 'Next question', danger: false, title: 'No answer yet' }))) return;
    moving = true;
    try {
      await saver.save({ next: true, at: first });
      if (done) return;
      done = true; // this screen is replaced: nothing more to save from it
      teardown();
      quizView(el, { id: q.id });
    } catch (err) {
      moving = false;
      toast(err.message, 'error');
    }
  });
  el.querySelectorAll('[data-jump]').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    if (paged) return show(Number(a.dataset.jump));
    el.querySelector(`#q-${a.dataset.jump}`).scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  el.querySelector('#submit').addEventListener('click', async () => {
    const left = qs.filter((x) => {
      const v = read(x);
      return Array.isArray(v) ? !v.length : v === null || v === '';
    }).length;
    const ahead = locked ? count - first - 1 : 0;
    const message = ahead ? `You are on question ${first + 1} of ${count}. The ${ahead} question${ahead === 1 ? '' : 's'} you have not reached will be left unanswered. Submit anyway?`
      : left ? `${left} question${left === 1 ? ' is' : 's are'} unanswered. Submit anyway?` : 'Submit your answers? You cannot change them afterwards.';
    if (!(await confirmDialog(message, { confirmLabel: 'Submit', danger: false, title: 'Submit quiz' }))) return;
    await saver.save({ submit: true }).catch((err) => toast(err.message, 'error'));
  });
  const timer = el.querySelector('#timer');
  const tick = setInterval(() => {
    if (!timer || timeUp) return;
    const ms = clock.left();
    if (ms <= 0) {
      // The server decides: it submits, or answers with the time that is really left.
      timeUp = true;
      timer.textContent = '0:00';
      saver.save({ submit: true, timeUp: true }).catch(() => {}); // tried again until it arrives
      return;
    }
    const s = Math.floor(ms / 1000);
    const h = Math.floor(s / 3600);
    timer.textContent = `${h ? `${h}:` : ''}${String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`;
    timer.classList.toggle('low', ms < 60000);
  }, 1000);
  const beforeUnload = (e) => {
    if (saver.unsaved()) e.preventDefault();
  };
  window.addEventListener('beforeunload', beforeUnload);
  // Full screen (asked, never forced) and, where the school and the teacher switched it on, the page-leave log.
  if (q.integrity?.fullScreen || q.integrity?.logLeaving) stopWatching = watchAttempt(at.id, { fullScreen: q.integrity.fullScreen, log: q.integrity.logLeaving, warnEl: el.querySelector('#fs-warn') });
  // Going to another page of Learn ends this screen (the shell calls the function returned below; a
  // screen drawn again from inside, after Next or Submit, is ended by this listener instead).
  const leave = () => {
    // Leaving the page keeps the answers.
    if (!done && saver.unsaved()) saver.save().catch((err) => toast(`Your last answers were not saved: ${err.status ? err.message : 'no connection.'}`, 'error'));
    done = true;
    teardown();
  };
  window.addEventListener('hashchange', leave, { once: true });
  return () => {
    window.removeEventListener('hashchange', leave);
    leave();
  };
}

// ----- Results (teacher) -----
export async function quizResultsView(el, { id }) {
  const r = await api.get(`/api/quizzes/${id}/results`);
  const cls = await api.get(`/api/classes/${r.quiz.sectionId}`);
  const s = r.summary;
  mount(el, html`
    ${pageHead(`Results: ${r.quiz.title}`, `${cls.course.title} · ${r.quiz.points} points`, html`<a class="btn" href="#/quizzes/${id}">${icon('quiz', 16)} Quiz</a><button class="btn" id="csv">${icon('download', 15)} Export CSV</button>`, crumbs(cls, [[`/quizzes/${id}`, r.quiz.title]]))}
    <div class="stats">
      <div class="card"><small>Submitted</small><strong>${s.submitted}/${r.rows.length}</strong></div>
      <div class="card"><small>Average</small><strong>${s.average ?? '—'}</strong></div>
      <div class="card"><small>Highest</small><strong>${s.highest ?? '—'}</strong></div>
      <div class="card"><small>Lowest</small><strong>${s.lowest ?? '—'}</strong></div>
      <div class="card ${s.toGrade ? 'accent' : ''}"><small>Essays to score</small><strong>${s.toGrade}</strong></div>
    </div>
    <div class="cols wide-left">
      <section class="card scroll-x"><h2>Students</h2><table class="table">
        <thead><tr><th>Student</th><th>Attempts</th><th>Best score</th><th></th></tr></thead>
        <tbody>${r.rows.map((x) => html`<tr><td><span class="author"><span class="avatar">${initials(x.student.name)}</span><span><strong>${x.student.name}</strong><small>${x.student.studentNo}</small></span></span></td>
          <td>${x.attempts}${x.inProgress ? html` <span class="badge blue">taking it now</span>` : ''}</td>
          <td>${x.best ? html`<strong>${x.best.score}/${r.quiz.points}</strong>${x.best.needsGrading ? html` <span class="badge amber">${x.best.needsGrading} to score</span>` : ''}${x.best.autoSubmitted ? html`<small>Time ran out</small>` : ''}${x.best.left ? html`<small>Left the page ${x.best.left} time${x.best.left === 1 ? '' : 's'}</small>` : ''}` : html`<span class="muted">Not taken</span>`}</td>
          <td class="row-actions">${x.best ? html`<a class="btn sm ${x.best.needsGrading ? 'primary' : ''}" href="#/attempts/${x.best.id}">${x.best.needsGrading ? 'Score' : 'Review'}</a>` : ''}</td></tr>`)}</tbody>
      </table></section>
      <section class="card"><h2>How each question went</h2>
        ${r.items.map((it, i) => html`<div class="feed-item"><strong>Q${i + 1}.</strong> ${it.prompt.length > 70 ? `${it.prompt.slice(0, 69)}…` : it.prompt}
          <div class="progress" style="margin:6px 0"><i style="width:${it.correctRate ?? 0}%;background:${it.correctRate != null && it.correctRate < 50 ? 'var(--danger)' : 'var(--brand)'}"></i></div>
          <small>${it.correctRate != null ? `${it.correctRate}% full marks · average ${it.average}/${it.points}` : 'No answers yet'}${it.type === 'essay' ? ' · essay' : ''}</small></div>`)}
        <p class="hint" style="margin-top:8px">Questions in red were missed by most of the class: worth going over again.</p>
      </section>
    </div>`);
  el.querySelector('#csv').addEventListener('click', () => downloadFile(`quiz-${r.quiz.title.replace(/\W+/g, '-')}.csv`, toCsv([['Student', 'Student no.', 'Attempts', `Best score (/${r.quiz.points})`], ...r.rows.map((x) => [x.student.name, x.student.studentNo, x.attempts, x.best?.score ?? ''])])));
}

// ----- Scoring one attempt (teacher) -----
export async function attemptGradeView(el, { id }) {
  const { attempt, quiz, student, leaveLog } = await api.get(`/api/attempts/${id}`);
  const cls = await api.get(`/api/classes/${(await api.get(`/api/quizzes/${quiz.id}`)).sectionId}`);
  mount(el, html`
    ${pageHead(`${student.name}: ${quiz.title}`, html`Submitted ${fmtDateTime(attempt.submittedAt)}${attempt.autoSubmitted ? ' (time ran out)' : ''} · <strong>${attempt.score}/${quiz.points}</strong>${attempt.needsGrading ? ` · ${attempt.needsGrading} to score` : ''}`, '',
      crumbs(cls, [[`/quizzes/${quiz.id}/results`, 'Results']]))}
    ${leaveLogCard(leaveLog)}
    ${quiz.pooled ? html`<p class="hint">This quiz draws from question pools: these are the questions this student got, in their order.</p>` : ''}
    <form id="grade">${quiz.questions.map((x, i) => html`${questionReview(x, i, { ...attempt, student, feedback: {} })}
      <div class="card" style="margin:-6px 0 14px;padding:12px 16px">
        ${x.rubric ? html`<div style="margin-bottom:10px"><strong>${x.rubric.title}</strong> <span class="muted small" data-sum="${x.id}"></span></div>${rubricGrid(x.rubric, { name: `rb-${x.id}`, marks: attempt.rubricMarks?.[x.id] || null })}<div style="height:10px"></div>` : ''}
        <div class="grid">
        <label class="field"><span>Score for Q${i + 1} (out of ${x.points})</span><input type="number" name="s-${x.id}" min="0" max="${x.points}" step="any" value="${attempt.manualScores?.[x.id] ?? attempt.itemScores?.[x.id] ?? ''}" placeholder="${x.type === 'essay' ? 'Score this answer' : ''}" /></label>
        <label class="field span-2"><span>Feedback</span><input name="f-${x.id}" value="${attempt.feedback?.[x.id] || ''}" /></label>
      </div></div>`)}
      <div class="actions end"><a class="btn" href="#/quizzes/${quiz.id}/results">Back</a><button class="btn primary" type="submit">Save scores</button></div>
    </form>`);
  // Choosing levels fills in the question's score; the teacher can still type another.
  const fromRubric = {};
  for (const x of quiz.questions.filter((y) => y.rubric)) {
    const input = el.querySelector(`[name="s-${x.id}"]`);
    if (attempt.rubricMarks?.[x.id]) fromRubric[x.id] = attempt.rubricMarks[x.id].score;
    watchMarks(el, x.rubric, `rb-${x.id}`, { points: x.points, scale: true, out: el.querySelector(`[data-sum="${x.id}"]`), onChange: (r, picked) => {
      if (!picked || !r.complete) return;
      fromRubric[x.id] = r.score;
      input.value = r.score;
    } });
  }
  el.querySelector('#grade').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    const scores = {};
    const feedback = {};
    const rubric = {};
    for (const x of quiz.questions) {
      feedback[x.id] = v[`f-${x.id}`];
      // Levels chosen on an essay's rubric give its score (unless the teacher then typed another).
      const marks = x.rubric ? readMarks(e.target, x.rubric, `rb-${x.id}`) : null;
      if (marks && Object.keys(marks.levels).length && v[`s-${x.id}`] !== '' && Number(v[`s-${x.id}`]) === fromRubric[x.id]) {
        rubric[x.id] = marks;
        continue;
      }
      const auto = attempt.itemScores?.[x.id];
      const given = v[`s-${x.id}`];
      // Only send a score when the teacher set or changed it, so automatic scores stay automatic.
      if (given !== '' && Number(given) !== auto) scores[x.id] = given;
      else if (attempt.manualScores?.[x.id] != null && given === '') scores[x.id] = '';
      feedback[x.id] = v[`f-${x.id}`];
    }
    try {
      const res = await api.post(`/api/attempts/${id}/grade`, { scores, feedback, rubric });
      toast(`Saved: ${res.score}/${quiz.points}${res.needsGrading ? `, ${res.needsGrading} still to score` : ''}.`);
      location.hash = `#/quizzes/${quiz.id}/results`;
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

export { raw, escape };
