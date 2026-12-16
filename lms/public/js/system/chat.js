// System → Chat (administrators, in the System group of every app): who may write to whom, which
// offices take chats, how long a sender may change a message, and the messages people reported.
// Administrators cannot open conversations: a report shows the reported message and the five before it.
// The page calls /api/system/chat (server/chat.js); the switches are also in the Settings center.
import { api } from '../api.js';
import { html, mount, toast, modal, badge, fmtDateTime } from '../ui.js';
import { icon } from '../icons.js';
import { pageHead } from '../shell.js';
import { CHAT_SWITCHES, CHAT_OFFICES, CHAT_KINDS, CHAT_FILE_CHOICES, FILE_MB_RANGE, DAY_MB_RANGE, TOTAL_GB_RANGE } from '/shared/chat.js';

const STATUS = { open: ['Open', 'amber'], kept: ['Kept', 'gray'], removed: ['Removed', 'red'] };

export async function chatAdminView(el) {
  let d;
  let filter = 'open';
  const draw = () => {
    const s = d.settings;
    const reports = d.reports.filter((r) => filter === 'all' || r.status === filter);
    const k = d.totals.kinds;
    mount(el, html`
      ${pageHead('Chat', 'Messages between people in every system. Who may write to whom follows the school\'s links: classes, parent links and work. Administrators do not read conversations; they see only messages someone reported.')}
      <div class="stats small chat-stats">
        <div><strong>${d.open}</strong><span>Open report${d.open === 1 ? '' : 's'}</span></div>
        <div><strong>${d.totals.conversations}</strong><span>Conversations</span></div>
        <div><strong>${d.totals.messages}</strong><span>Messages</span></div>
        <div class="chat-kinds-stat"><ul>${Object.entries(CHAT_KINDS).map(([id, label]) => html`<li>${label} <strong>${k[id] || 0}</strong></li>`)}</ul><span>By kind</span></div>
      </div>
      <section class="card">
        <div class="card-head"><h2>Reported messages</h2>
          <div class="seg" role="group" aria-label="Show">
            ${[['open', 'Open'], ['all', 'All']].map(([v, label]) => html`<button type="button" class="${filter === v ? 'on' : ''}" data-filter="${v}" aria-pressed="${filter === v}">${label}</button>`)}
          </div>
        </div>
        ${reports.length ? html`<ul class="chat-reports">${reports.map((r) => html`<li class="chat-report">
            <div class="chat-report-head">
              ${badge(...STATUS[r.status])}
              <strong>${r.reporter}</strong> reported a message by <strong>${r.snapshot.author}</strong>
              <span class="muted small">· ${CHAT_KINDS[r.snapshot.kind] || 'Chat'}: ${r.snapshot.where} · ${fmtDateTime(r.at)}</span>
            </div>
            ${r.reason ? html`<p class="chat-report-reason"><span class="muted">Reason:</span> ${r.reason}</p>` : ''}
            <ol class="chat-report-context" aria-label="The message and the ones before it">
              ${r.snapshot.context.map((c) => html`<li><span class="muted small">${c.author} · ${fmtDateTime(c.at)}</span><p>${c.text}</p></li>`)}
              <li class="reported"><span class="small"><strong>${r.snapshot.author}</strong> · ${fmtDateTime(r.snapshot.at)} · reported</span><p>${r.snapshot.text}</p></li>
            </ol>
            ${r.status === 'open'
              ? html`<div class="chat-report-actions"><button type="button" class="btn" data-decide="keep" data-id="${r.id}">${icon('check', 16)} Keep the message</button>
                  <button type="button" class="btn danger" data-decide="remove" data-id="${r.id}">${icon('trash', 16)} Remove it for everyone</button></div>`
              : html`<p class="muted small">${STATUS[r.status][0]} by ${r.closedByName || 'an administrator'} · ${fmtDateTime(r.closedAt)}${r.note ? html` · ${r.note}` : ''}</p>`}
          </li>`)}</ul>`
          : html`<div class="empty">${icon('flag', 36)}<h2>${filter === 'open' ? 'Nothing to decide' : 'No reports yet'}</h2><p>When someone reports a message as abusive or unsafe, it waits here and you are told on the bell.</p></div>`}
      </section>
      <form class="card chat-settings" id="chat-settings" novalidate>
        <div class="card-head"><h2>Who may chat</h2></div>
        <div class="chat-switches">
          ${CHAT_SWITCHES.map(([key, label, help]) => html`<label class="check-row"><input type="checkbox" name="${key}" ${s[key] ? 'checked' : ''} /><span><strong>${label}</strong><small>${help}</small></span></label>`)}
        </div>
        <h3>Offices people can write to</h3>
        <p class="muted small">An office answers as a help desk: whoever works there at the person's campus sees the chat and answers for the office. It is offered only where someone at the person's campus works in it; administrators do not answer for offices.</p>
        <div class="chat-switches">
          ${CHAT_OFFICES.map((o) => html`<label class="check-row"><input type="checkbox" name="office:${o.id}" ${s.offices[o.id] ? 'checked' : ''} /><span><strong>${o.label}</strong><small>${o.about}</small></span></label>`)}
        </div>
        <h3>Files in chat</h3>
        <p class="muted small">Each file is checked from its contents (a renamed program is refused, as are Office files with macros) and kept encrypted on the server. Removing a message removes its files.</p>
        <label class="field chat-minutes"><span>Largest file (MB)</span><input type="number" name="maxFileMB" min="${FILE_MB_RANGE[0]}" max="${FILE_MB_RANGE[1]}" value="${s.maxFileMB}" /><span class="hint">${FILE_MB_RANGE[0]} to ${FILE_MB_RANGE[1]} MB; up to 4 files on one message.</span></label>
        <div class="chat-quota">
          <label class="field"><span>Files one person may send a day (MB)</span><input type="number" name="filesPerDayMB" min="${DAY_MB_RANGE[0]}" max="${DAY_MB_RANGE[1]}" value="${s.filesPerDayMB}" /></label>
          <label class="field"><span>All chat files together (GB)</span><input type="number" name="filesTotalGB" min="${TOTAL_GB_RANGE[0]}" max="${TOTAL_GB_RANGE[1]}" value="${s.filesTotalGB}" /><span class="hint">When full, new files are refused until messages with files are removed.</span></label>
        </div>
        <fieldset class="chat-kinds"><legend>Kinds of file accepted</legend>
          ${CHAT_FILE_CHOICES.map(([id, label]) => html`<label class="check-inline"><input type="checkbox" name="kind:${id}" ${s.fileFamilies.includes(id) ? 'checked' : ''} /><span>${label}</span></label>`)}
        </fieldset>
        <label class="field chat-minutes"><span>Minutes a sender may change or remove their own message</span><input type="number" name="editMinutes" min="0" max="1440" value="${s.editMinutes}" /><span class="hint">0: messages cannot be changed. A class's teacher can always remove messages in its chat.</span></label>
        <p role="alert" class="form-error" hidden></p>
        <div class="form-actions"><button type="submit" class="btn primary">Save</button></div>
      </form>`);
  };
  const load = async () => {
    d = await api.get('/api/system/chat');
    draw();
  };
  el.addEventListener('click', async (e) => {
    const f = e.target.closest('[data-filter]');
    if (f) {
      filter = f.dataset.filter;
      return draw();
    }
    const b = e.target.closest('[data-decide]');
    if (!b) return;
    const remove = b.dataset.decide === 'remove';
    modal({
      title: remove ? 'Remove the message' : 'Keep the message',
      subtitle: remove ? 'Everyone in the conversation sees "Removed by an administrator" in its place. The report keeps the text.' : 'The message stays. The person who reported it is not told.',
      submitLabel: remove ? 'Remove' : 'Keep',
      body: html`<label class="field"><span>Note (optional, for the record)</span><textarea name="note" rows="3" maxlength="300"></textarea></label>`,
      onSubmit: async (form) => {
        await api.put(`/api/system/chat/reports/${b.dataset.id}`, { decision: b.dataset.decide, note: form.note.value });
        toast(remove ? 'Message removed.' : 'Kept.');
        await load();
      },
    });
  });
  el.addEventListener('submit', async (e) => {
    if (e.target.id !== 'chat-settings') return;
    e.preventDefault();
    const form = e.target;
    const err = form.querySelector('.form-error');
    err.hidden = true;
    const body = Object.fromEntries(CHAT_SWITCHES.map(([key]) => [key, form.elements[key].checked]));
    body.offices = Object.fromEntries(CHAT_OFFICES.map((o) => [o.id, form.elements[`office:${o.id}`].checked]));
    body.editMinutes = Number(form.elements.editMinutes.value);
    body.maxFileMB = Number(form.elements.maxFileMB.value);
    body.filesPerDayMB = Number(form.elements.filesPerDayMB.value);
    body.filesTotalGB = Number(form.elements.filesTotalGB.value);
    body.fileFamilies = CHAT_FILE_CHOICES.map(([id]) => id).filter((id) => form.elements[`kind:${id}`].checked);
    const ranges = [['maxFileMB', 'Largest file (MB)', FILE_MB_RANGE], ['filesPerDayMB', 'Files one person may send a day (MB)', DAY_MB_RANGE], ['filesTotalGB', 'All chat files together (GB)', TOTAL_GB_RANGE], ['editMinutes', 'Minutes a sender may change or remove their own message', [0, 1440]]];
    const off = ranges.find(([k, , [lo, hi]]) => !Number.isInteger(body[k]) || body[k] < lo || body[k] > hi);
    if (off) {
      err.textContent = `${off[1]}: a whole number from ${off[2][0]} to ${off[2][1]}.`;
      err.hidden = false;
      form.elements[off[0]].focus();
      return;
    }
    if (!body.fileFamilies.length) {
      err.textContent = 'Tick at least one kind of file, or switch Files in chat off.';
      err.hidden = false;
      return;
    }
    try {
      d.settings = await api.put('/api/system/chat/settings', body);
      toast('Chat settings saved.');
    } catch (x) {
      err.textContent = x.message;
      err.hidden = false;
    }
  });
  await load();
}
