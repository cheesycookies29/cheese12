// Chat: messages between people, in every ATLAS system (server/chat.js; shared/chat.js).
//  - the chat button in the top bar, beside the bell: a count of unread messages and a panel of the
//    latest conversations (n8n's "windowed" chat);
//  - the Messages page at #/messages in every system (accountRoutes()): the conversations on the left,
//    the open one on the right (one at a time on phones), n8n's "fullscreen" chat;
//  - a new chat: the people this account may write to (the school's links decide), the offices it can
//    write to, and, for employees, a new group.
// New messages arrive without reloading: one request per tab waits on the server until something
// changes (GET /api/me/chat/wait). Every text is escaped (html``); links open in a new tab.
import { api } from '../api.js';
import { html, mount, toast, modal, confirmDialog } from '../ui.js';
import { icon, iconSvg } from '../icons.js';
import { ctx } from '../shell.js';
import { avatar, loadAvatars } from './avatars.js';
import { popover, accountHref } from './topbar.js';
import { badgeText, relTime, dayGroup } from './notify-format.js';
import { CHAT_TEXT_MAX, GROUP_TITLE_MAX, REPORT_REASON_MAX, LINK_RE } from '/shared/chat.js';

const PANEL_SIZE = 8;
const TYPING_EVERY_MS = 3000;
const GROUP_GAP_MS = 5 * 60000;

// ----- The count and the live connection -----
let unread = 0;
let enabled = true;
let btnWrap = null;
let here = null; // this app's address; '/' on the home page
let user = null;
const listeners = new Set();
const fire = () => listeners.forEach((fn) => fn());
export const onChatChange = (fn) => (listeners.add(fn), () => listeners.delete(fn));
// The Messages page: on the home page it is in the account's own system.
const pageHref = (id = '') => (here === '/' ? accountHref(user, id ? `messages/${id}` : 'messages') : `#/messages${id ? `/${id}` : ''}`);

function showCount(n) {
  unread = Math.max(0, n | 0);
  if (!btnWrap) return;
  const count = btnWrap.querySelector('.notif-count');
  const btn = btnWrap.querySelector('#chat-btn');
  count.textContent = unread ? badgeText(unread) : '';
  count.hidden = !unread;
  btn.setAttribute('aria-label', unread ? `Chat, ${unread} unread` : 'Chat');
  btn.title = unread ? `Chat (${badgeText(unread)} unread)` : 'Chat';
  btnWrap.hidden = !enabled;
}
export async function refreshChatCount() {
  try {
    const r = await api.get('/api/me/chat/count');
    enabled = r.enabled !== false;
    showCount(r.unread);
  } catch {}
  return unread;
}

let looping = false;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const whenVisible = () => new Promise((r) => {
  if (document.visibilityState === 'visible') return r();
  const on = () => document.visibilityState === 'visible' && (document.removeEventListener('visibilitychange', on), r());
  document.addEventListener('visibilitychange', on);
});
async function liveLoop() {
  if (looping) return;
  looping = true;
  let since = 0;
  let backoff = 1000;
  for (;;) {
    if (document.visibilityState !== 'visible') {
      await whenVisible();
      await refreshChatCount();
      fire();
    }
    try {
      const res = await fetch(`/api/me/chat/wait?since=${since}`, { headers: { 'Content-Type': 'application/json' } });
      if (res.status === 401 || res.status === 403) break; // signed out, or not for this account
      if (!res.ok) throw new Error(String(res.status));
      const r = await res.json();
      since = r.at;
      backoff = 1000;
      if (r.changed) {
        await refreshChatCount();
        fire();
      }
    } catch {
      await sleep(backoff);
      backoff = Math.min(backoff * 2, 30000);
    }
  }
  looping = false;
}

// ----- Small pieces -----
// A message's text: line breaks kept (CSS), web addresses as links, everything else as text.
function richText(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(LINK_RE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(html`<a href="${m[0]}" target="_blank" rel="noopener noreferrer nofollow">${m[0]}</a>`);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
const clock = (iso) => new Date(iso).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' });
const dayLabel = (iso) => {
  const g = dayGroup(iso);
  return g === 'Earlier' ? new Date(iso).toLocaleDateString('en-PH', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' }) : g;
};
function threadIcon(th, size = '') {
  if (th.avatarId) return avatar(th.avatarId, th.title, { size });
  return html`<span class="avatar chat-kind ${size}" aria-hidden="true">${icon(th.icon || 'comment', 18)}</span>`;
}
function preview(th) {
  const m = th.lastMessage;
  if (!m) return th.kind === 'class' ? 'No messages yet. Say hello to the class.' : 'No messages yet';
  const who = m.userId === ctx.user?.id ? 'You' : th.kind === 'direct' ? '' : m.byOffice ? m.name : m.name.split(' ')[0];
  return `${who ? `${who}: ` : ''}${m.removed ? 'Message removed' : m.text}`;
}
function threadRow(th, { active = false, href }) {
  return html`<li class="chat-row${th.unread && !th.muted ? ' unread' : ''}${active ? ' active' : ''}">
    <a href="${href}" data-thread="${th.id}" ${active ? 'aria-current="page"' : ''}>
      ${threadIcon(th)}
      <span class="chat-row-text">
        <span class="chat-row-top"><span class="chat-row-title">${th.title}</span>${th.lastAt ? html`<time datetime="${th.lastAt}">${relTime(th.lastAt)}</time>` : ''}</span>
        <span class="chat-row-sub">${th.muted ? html`<span class="chat-muted" title="Muted">${icon('eyeOff', 13)}</span> ` : ''}${preview(th)}</span>
      </span>
      ${th.unread && !th.muted ? html`<span class="chat-unread" aria-label="${th.unread} unread">${badgeText(th.unread)}</span>` : ''}
    </a>
  </li>`;
}

// ----- The button and its panel -----
// beforeEl: the top-bar control it goes before. opts.user: the signed-in account. opts.here: this
// app's address ('/lms/', '/admin'…, '/' on the home page).
export function mountChat(beforeEl, opts) {
  if (document.getElementById('chat-btn') || opts.user?.role === 'applicant') return;
  user = opts.user;
  here = opts.here;
  const wrap = document.createElement('div');
  wrap.className = 'top-pop-wrap notif-box chat-box';
  wrap.hidden = true;
  wrap.innerHTML = `<button type="button" class="round-btn notif-btn" id="chat-btn" aria-haspopup="dialog" aria-expanded="false" aria-controls="chat-pop" aria-label="Chat" title="Chat">${iconSvg('comment')}<span class="notif-count" hidden></span></button>
    <div class="notif-pop chat-pop" id="chat-pop" role="dialog" aria-labelledby="chat-pop-h" hidden></div>`;
  beforeEl.before(wrap);
  btnWrap = wrap;
  const btn = wrap.querySelector('#chat-btn');
  const pop = wrap.querySelector('#chat-pop');
  let seq = 0;
  async function render() {
    const mine = ++seq;
    if (!pop.querySelector('.notif-list')) {
      mount(pop, html`<div class="notif-head">
          <h2 id="chat-pop-h">Chat</h2>
          <span class="chat-pop-actions"><button type="button" class="btn sm" id="chat-pop-new">${icon('plus', 16)} New</button>
          <button type="button" class="icon-btn notif-close" aria-label="Close chat">${icon('x', 18)}</button></span>
        </div>
        <div class="notif-list" aria-live="polite"><p class="notif-empty">Loading…</p></div>
        <div class="notif-foot"><a href="${pageHref()}" id="chat-pop-all">Open chat</a></div>`);
    }
    let data;
    try {
      [data] = await Promise.all([api.get('/api/me/chat'), loadAvatars()]);
    } catch (err) {
      if (mine === seq) mount(pop.querySelector('.notif-list'), html`<p class="notif-empty">${err.message}</p>`);
      return;
    }
    if (mine !== seq) return;
    showCount(data.unread);
    const list = data.threads.filter((x) => x.lastMessage || x.kind !== 'class').slice(0, PANEL_SIZE);
    mount(pop.querySelector('.notif-list'), list.length
      ? html`<ul class="chat-rows">${list.map((th) => threadRow(th, { href: pageHref(th.id) }))}</ul>`
      : html`<div class="notif-empty">${icon('comment', 32)}<p><strong>No conversations yet</strong></p><p class="small">Write to your teachers, students, colleagues or an office. Choose New.</p></div>`);
  }
  const close = popover(btn, pop, {
    onOpen() {
      render();
      requestAnimationFrame(() => !pop.hidden && (pop.querySelector('.chat-rows a') || pop.querySelector('#chat-pop-new'))?.focus());
    },
  });
  pop.addEventListener('click', (e) => {
    if (e.target.closest('.notif-close')) return close(true);
    if (e.target.closest('#chat-pop-new')) {
      close();
      return newChatDialog((th) => location.assign(pageHref(th.id)));
    }
    if (e.target.closest('a')) close();
  });
  onChatChange(() => !pop.hidden && render());
  refreshChatCount().then(() => liveLoop());
}

// ----- A new chat -----
async function newChatDialog(onOpen) {
  let info;
  try {
    info = await api.get('/api/me/chat');
  } catch (err) {
    return toast(err.message, 'error');
  }
  if (!info.enabled) return toast('Chat is switched off by the school.', 'error');
  const { form, close } = modal({
    title: 'New chat',
    subtitle: 'The people you can write to follow your classes, your children and your work at the school.',
    submitLabel: null,
    className: 'chat-new',
    body: html`
      ${info.canStart ? html`<label class="field"><span>Find a person</span><input type="search" id="cn-q" placeholder="Type a name" autocomplete="off" /></label>
      <ul class="chat-pick" id="cn-people" aria-live="polite"><li class="muted small">Loading…</li></ul>` : ''}
      <div id="cn-office"></div>
      ${info.offices.length ? html`<h3 class="chat-pick-h">Write to an office</h3>
        <ul class="chat-pick">${info.offices.map((o) => html`<li><button type="button" class="chat-pick-btn" data-office="${o.id}"><span class="avatar chat-kind" aria-hidden="true">${icon('building', 18)}</span><span><strong>${o.label}</strong><small>${o.about}</small></span></button></li>`)}</ul>` : ''}
      ${info.canGroup ? html`<p class="chat-pick-foot"><button type="button" class="btn" id="cn-group">${icon('users', 16)} New group of employees</button></p>` : ''}`,
  });
  const peopleEl = form.querySelector('#cn-people');
  const officeEl = form.querySelector('#cn-office');
  let seq = 0;
  async function search() {
    if (!peopleEl) return;
    const q = form.querySelector('#cn-q').value.trim();
    const mine = ++seq;
    let r;
    try {
      [r] = await Promise.all([api.get(`/api/me/chat/people${q ? `?q=${encodeURIComponent(q)}` : ''}`), loadAvatars()]);
    } catch (err) {
      return mount(peopleEl, html`<li class="form-error">${err.message}</li>`);
    }
    if (mine !== seq) return;
    mount(peopleEl, r.people.length
      ? r.people.map((p) => html`<li><button type="button" class="chat-pick-btn" data-to="${p.id}">${avatar(p.id, p.name)}<span><strong>${p.name}</strong><small>${p.why}</small></span></button></li>`)
      : html`<li class="muted small">${q ? 'Nobody you can write to matches that name.' : 'Nobody to show yet. Type a name.'}</li>`);
    mount(officeEl, (r.asOffice || []).length
      ? html`<h3 class="chat-pick-h">Write for your office</h3><ul class="chat-pick">${r.asOffice.map((p) => html`<li><button type="button" class="chat-pick-btn" data-office="${p.officeId}" data-person="${p.id}">${avatar(p.id, p.name)}<span><strong>${p.name}</strong><small>${p.role} · as the ${p.office}</small></span></button></li>`)}</ul>`
      : '');
  }
  let timer = 0;
  form.querySelector('#cn-q')?.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(search, 220);
  });
  form.querySelector('#cn-q')?.addEventListener('keydown', (e) => e.key === 'Enter' && e.preventDefault());
  search();
  form.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-to], [data-office]');
    if (b) {
      try {
        const th = await api.post('/api/me/chat', b.dataset.to ? { to: b.dataset.to } : { office: b.dataset.office, ...(b.dataset.person ? { person: b.dataset.person } : {}) });
        close();
        onOpen(th);
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }
    if (e.target.closest('#cn-group')) {
      close();
      groupDialog(null, onOpen);
    }
  });
}

// A group: new (th = null), or its maker renaming it and changing its people.
async function groupDialog(th, onDone, members = []) {
  const picked = new Map(members.filter((m) => m.id !== ctx.user.id).map((m) => [m.id, m.name]));
  const { form, close } = modal({
    title: th ? 'Group settings' : 'New group',
    subtitle: 'Groups are for employees. Everyone in a group sees all of its messages.',
    submitLabel: th ? 'Save' : 'Make the group',
    body: html`
      <label class="field"><span>Name</span><input name="title" maxlength="${GROUP_TITLE_MAX}" required value="${th?.title || ''}" placeholder="e.g. Opening of classes" /></label>
      <div class="field"><span>People</span><div class="chat-chips" id="cg-chips"></div></div>
      <label class="field"><span>Add people</span><input type="search" id="cg-q" placeholder="Type a name" autocomplete="off" /></label>
      <ul class="chat-pick" id="cg-people"></ul>`,
    onSubmit: async (f) => {
      const title = f.title.value.trim();
      if (!title) throw new Error('Give the group a name.');
      if (!th) {
        const made = await api.post('/api/me/chat', { title, members: [...picked.keys()] });
        onDone(made);
        return;
      }
      const before = new Set(members.map((m) => m.id));
      const after = new Set([...picked.keys(), ctx.user.id]);
      await api.put(`/api/me/chat/${th.id}/group`, { title, add: [...after].filter((id) => !before.has(id)), remove: [...before].filter((id) => !after.has(id)) });
      onDone(th);
    },
  });
  const chips = form.querySelector('#cg-chips');
  const drawChips = () => mount(chips, picked.size
    ? [...picked].map(([id, name]) => html`<span class="chat-chip">${name}<button type="button" class="icon-btn" data-drop="${id}" aria-label="Remove ${name}">${icon('x', 14)}</button></span>`)
    : html`<span class="muted small">Add at least two people.</span>`);
  drawChips();
  const peopleEl = form.querySelector('#cg-people');
  let seq = 0;
  async function search() {
    const q = form.querySelector('#cg-q').value.trim();
    const mine = ++seq;
    const r = await api.get(`/api/me/chat/people${q ? `?q=${encodeURIComponent(q)}` : ''}`).catch(() => ({ people: [] }));
    if (mine !== seq) return;
    const staff = r.people.filter((p) => p.staff);
    mount(peopleEl, staff.map((p) => html`<li><button type="button" class="chat-pick-btn" data-add="${p.id}" data-name="${p.name}" ${picked.has(p.id) ? 'disabled' : ''}>${avatar(p.id, p.name)}<span><strong>${p.name}</strong><small>${p.role}</small></span></button></li>`));
  }
  let timer = 0;
  form.querySelector('#cg-q').addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(search, 220);
  });
  form.querySelector('#cg-q').addEventListener('keydown', (e) => e.key === 'Enter' && e.preventDefault());
  search();
  form.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    if (add) {
      picked.set(add.dataset.add, add.dataset.name);
      add.disabled = true;
      drawChips();
    }
    const drop = e.target.closest('[data-drop]');
    if (drop) {
      picked.delete(drop.dataset.drop);
      drawChips();
      peopleEl.querySelector(`[data-add="${CSS.escape(drop.dataset.drop)}"]`)?.removeAttribute('disabled');
    }
  });
  return close;
}

// ----- The Messages page: #/messages and #/messages/:id -----
export async function chatView(el, params = {}) {
  const openId = params.id || null;
  const state = { list: null, filter: '', thread: null, messages: [], members: null, more: false, typing: [], firstUnread: null };
  mount(el, html`<div class="chat-page${openId ? ' has-open' : ''}">
    <aside class="chat-side" aria-label="Conversations">
      <div class="chat-side-head"><h1>Chat</h1><button type="button" class="btn primary sm" id="ch-new">${icon('plus', 16)} New chat</button></div>
      <div class="chat-side-search"><input type="search" id="ch-filter" placeholder="Find a conversation" aria-label="Find a conversation" /></div>
      <ul class="chat-rows" id="ch-list"><li class="notif-empty">Loading…</li></ul>
    </aside>
    <section class="chat-main" id="ch-main" aria-live="off"></section>
  </div>`);
  const listEl = el.querySelector('#ch-list');
  const main = el.querySelector('#ch-main');

  function drawList() {
    const q = state.filter.toLowerCase();
    const rows = (state.list?.threads || []).filter((th) => !q || th.title.toLowerCase().includes(q));
    mount(listEl, rows.length
      ? rows.map((th) => threadRow(th, { active: th.id === openId, href: `#/messages/${th.id}` }))
      : html`<li class="notif-empty">${q ? 'No conversation matches.' : 'No conversations yet.'}</li>`);
  }
  async function loadList() {
    const [r] = await Promise.all([api.get('/api/me/chat'), loadAvatars()]);
    state.list = r;
    showCount(r.unread);
    drawList();
  }

  // Nothing open: a welcome, as n8n's Get started screen.
  function drawWelcome() {
    const info = state.list || { offices: [] };
    mount(main, html`<div class="chat-welcome">
      <span class="chat-welcome-ic" aria-hidden="true">${icon('comment', 34)}</span>
      <h2>${info.enabled === false ? 'Chat is switched off' : 'Your conversations'}</h2>
      <p>${info.enabled === false
        ? 'Your school has switched chat off. Your conversations are kept.'
        : 'Write to the people you work or study with: your teachers and students, parents, colleagues, and the school\'s offices. Messages stay in ATLAS, on the school\'s own server.'}</p>
      ${info.enabled === false ? '' : html`<button type="button" class="btn primary" id="ch-new2">${icon('plus', 16)} New chat</button>
      ${info.offices.length ? html`<p class="chat-welcome-offices">${info.offices.map((o) => html`<button type="button" class="chat-office-chip" data-office="${o.id}">${icon('building', 14)} ${o.label}</button>`)}</p>` : ''}`}
    </div>`);
  }

  // ----- One conversation -----
  const isAtBottom = (box) => box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  function bubbles() {
    const th = state.thread;
    const out = [];
    let lastDay = '';
    let prev = null;
    const showNames = th.kind !== 'direct';
    const lastMine = [...state.messages].reverse().find((m) => m.mine && !m.removed);
    state.messages.forEach((m) => {
      const day = new Date(m.at).toDateString();
      if (day !== lastDay) {
        out.push(html`<li class="chat-day" role="separator"><span>${dayLabel(m.at)}</span></li>`);
        lastDay = day;
        prev = null;
      }
      if (state.firstUnread === m.id) out.push(html`<li class="chat-new-line" role="separator"><span>New</span></li>`);
      const joined = prev && prev.userId === m.userId && Date.parse(m.at) - Date.parse(prev.at) < GROUP_GAP_MS && prev.office === m.office;
      const who = m.office ? `${m.name} · ${m.office}` : m.name;
      const removedText = m.removedBy === 'admin' ? 'Removed by an administrator' : m.removedBy === 'teacher' ? 'Removed by the teacher' : 'Message removed';
      const seen = th.kind === 'direct' && lastMine?.id === m.id && th.otherReadAt && th.otherReadAt >= m.at;
      out.push(html`<li class="chat-msg${m.mine ? ' mine' : ''}${joined ? ' joined' : ''}${m.removed ? ' removed' : ''}" data-id="${m.id}">
        ${!m.mine && showNames ? (joined ? html`<span class="chat-msg-pad"></span>` : avatar(m.userId, m.name, { size: 'sm' })) : ''}
        <div class="chat-msg-body">
          ${!m.mine && showNames && !joined ? html`<span class="chat-msg-who">${who}</span>` : ''}
          ${m.mine && m.office && !joined ? html`<span class="chat-msg-who">You · ${m.office}</span>` : ''}
          <div class="chat-bubble">${m.removed ? html`<em>${removedText}</em>` : richText(m.text)}</div>
          <span class="chat-msg-meta"><time datetime="${m.at}" title="${new Date(m.at).toLocaleString('en-PH')}">${clock(m.at)}</time>${m.editedAt ? ' · edited' : ''}${seen ? ' · Seen' : ''}</span>
        </div>
        ${m.canEdit || m.canRemove || m.canReport || !m.removed ? html`<button type="button" class="icon-btn chat-msg-more" data-more="${m.id}" aria-label="More for this message" title="More">${icon('more', 16)}</button>` : ''}
      </li>`);
      prev = m;
    });
    return out;
  }
  function drawMessages({ keepPlace = false } = {}) {
    const box = main.querySelector('#ch-msgs');
    if (!box) return;
    const bottom = isAtBottom(box);
    const fromBottom = box.scrollHeight - box.scrollTop;
    mount(box, html`${state.more ? html`<li class="chat-earlier"><button type="button" class="btn sm" id="ch-earlier">Show earlier messages</button></li>` : ''}
      ${state.messages.length ? bubbles() : html`<li class="chat-first">${state.thread.kind === 'office' ? 'Ask your question here. Whoever works in the office answers.' : 'No messages yet. Write the first one.'}</li>`}`);
    if (keepPlace) box.scrollTop = box.scrollHeight - fromBottom;
    else if (bottom || !box.dataset.ready) box.scrollTop = box.scrollHeight;
    box.dataset.ready = '1';
    const t = main.querySelector('#ch-typing');
    t.textContent = state.typing.length ? `${state.typing.join(', ')} ${state.typing.length === 1 ? 'is' : 'are'} typing…` : '';
  }
  function headActions(th) {
    const items = [];
    items.push(html`<button type="button" role="menuitem" data-act="mute">${icon(th.muted ? 'eye' : 'eyeOff')} ${th.muted ? 'Unmute' : 'Mute'}</button>`);
    if (state.members) items.push(html`<button type="button" role="menuitem" data-act="people">${icon('users')} People (${state.members.length})</button>`);
    if (th.kind === 'class' && th.teacher) items.push(html`<button type="button" role="menuitem" data-act="students">${icon(th.studentsCanPost ? 'lock' : 'comment')} ${th.studentsCanPost ? 'Only I can post' : 'Let students post'}</button>`);
    if (th.kind === 'group' && th.mine) items.push(html`<button type="button" role="menuitem" data-act="group">${icon('settings')} Group settings</button>`);
    if (th.kind === 'group') items.push(html`<button type="button" role="menuitem" data-act="leave">${icon('logout')} Leave the group</button>`);
    return items;
  }
  function drawThread() {
    const th = state.thread;
    mount(main, html`
      <header class="chat-head">
        <a class="icon-btn chat-back" href="#/messages" aria-label="All conversations">${icon('chevronLeft', 20)}</a>
        ${threadIcon(th)}
        <div class="chat-head-text"><h2>${th.title}</h2><p>${th.subtitle}${th.muted ? ' · Muted' : ''}${th.kind === 'class' && !th.studentsCanPost ? ' · Only the teacher posts' : ''}</p></div>
        <div class="top-pop-wrap chat-head-menu">
          <button type="button" class="icon-btn" id="ch-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Conversation options" title="Options">${icon('settings', 18)}</button>
          <div class="menu-pop" id="ch-menu-pop" role="menu" hidden>${headActions(th)}</div>
        </div>
      </header>
      ${th.answering ? html`<p class="chat-answering">${icon('building', 14)} You answer for the ${th.answering}. The person sees your name and the office.</p>` : ''}
      <ol class="chat-msgs" id="ch-msgs" aria-label="Messages"></ol>
      <p class="chat-typing" id="ch-typing" aria-live="polite"></p>
      ${th.canPost
        ? html`<form class="chat-compose" id="ch-form" novalidate>
            <label class="sr-only" for="ch-text">Message</label>
            <textarea id="ch-text" rows="1" maxlength="${CHAT_TEXT_MAX}" placeholder="Write a message" autocomplete="off"></textarea>
            <button type="submit" class="btn primary chat-send" aria-label="Send" title="Send (Enter)" disabled>${icon('up', 18)}</button>
          </form>
          <p class="chat-hint">Enter sends · Shift+Enter starts a new line</p>`
        : html`<p class="chat-closed">${icon('lock', 15)} ${th.why}</p>`}`);
    popover(main.querySelector('#ch-menu'), main.querySelector('#ch-menu-pop'));
    drawMessages();
    wireComposer();
  }

  async function loadThread({ quiet = false } = {}) {
    const n = Math.min(100, Math.max(40, state.messages.length));
    const r = await api.get(`/api/me/chat/${encodeURIComponent(openId)}?limit=${n}`);
    const first = !state.thread;
    if (first && r.thread.unread) {
      // The first of the unread ones: counting back over others' messages (not removed), as the server counts.
      let left = r.thread.unread;
      for (let i = r.messages.length - 1; i >= 0 && left > 0; i--) {
        const m = r.messages[i];
        if (m.mine || m.removed) continue;
        state.firstUnread = m.id;
        left--;
      }
    }
    const headChanged = !state.thread || ['title', 'subtitle', 'canPost', 'muted', 'studentsCanPost', 'why'].some((k) => state.thread[k] !== r.thread[k]);
    state.thread = r.thread;
    state.messages = r.messages;
    state.more = r.more;
    state.members = r.members || null;
    state.typing = r.typing || [];
    if (headChanged && !(quiet && main.querySelector('#ch-text')?.value)) drawThread();
    else drawMessages();
    markRead();
  }
  async function markRead() {
    if (document.visibilityState !== 'visible' || !state.thread) return;
    const last = state.messages.at(-1);
    if (!last || last.mine || !state.thread.unread) return;
    state.thread.unread = 0;
    try {
      const r = await api.put(`/api/me/chat/${encodeURIComponent(openId)}/read`, { upTo: last.id }); // only what this screen showed
      showCount(r.unread);
      const row = state.list?.threads.find((x) => x.id === openId);
      if (row) row.unread = 0;
      drawList();
    } catch {}
  }

  function wireComposer() {
    const form = main.querySelector('#ch-form');
    if (!form) return;
    const box = form.querySelector('#ch-text');
    const send = form.querySelector('.chat-send');
    let lastTyping = 0;
    const grow = () => {
      box.style.height = 'auto';
      box.style.height = `${Math.min(box.scrollHeight, 160)}px`;
      send.disabled = !box.value.trim();
    };
    box.addEventListener('input', () => {
      grow();
      if (box.value.trim() && Date.now() - lastTyping > TYPING_EVERY_MS) {
        lastTyping = Date.now();
        api.post(`/api/me/chat/${encodeURIComponent(openId)}/typing`, {}).catch(() => {});
      }
    });
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        form.requestSubmit();
      }
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = box.value.trim();
      if (!text || send.disabled) return;
      send.disabled = true;
      try {
        const m = await api.post(`/api/me/chat/${encodeURIComponent(openId)}/messages`, { text });
        box.value = '';
        grow();
        state.firstUnread = null;
        if (!state.messages.some((x) => x.id === m.id)) state.messages.push(m);
        const msgs = main.querySelector('#ch-msgs');
        drawMessages();
        msgs.scrollTop = msgs.scrollHeight;
        loadList().catch(() => {});
      } catch (err) {
        toast(err.message, 'error');
        send.disabled = false;
      }
      box.focus();
    });
    if (!matchMedia('(pointer: coarse)').matches) box.focus();
  }

  // Message actions: a small menu of what this person may do with it.
  function messageMenu(btn) {
    const m = state.messages.find((x) => x.id === btn.dataset.more);
    if (!m) return;
    document.querySelector('.chat-msg-menu')?.remove();
    const menu = document.createElement('div');
    menu.className = 'menu-pop chat-msg-menu';
    menu.setAttribute('role', 'menu');
    mount(menu, html`
      ${!m.removed ? html`<button type="button" role="menuitem" data-mact="copy">${icon('clipboard')} Copy text</button>` : ''}
      ${m.canEdit ? html`<button type="button" role="menuitem" data-mact="edit">${icon('edit')} Edit</button>` : ''}
      ${m.canRemove ? html`<button type="button" role="menuitem" data-mact="remove">${icon('trash')} Remove</button>` : ''}
      ${m.canReport ? html`<button type="button" role="menuitem" data-mact="report">${icon('flag')} Report to the administrators</button>` : ''}`);
    btn.closest('.chat-msg').append(menu);
    const closeMenu = (e) => {
      if (e && menu.contains(e.target)) return;
      menu.remove();
      document.removeEventListener('click', closeMenu, true);
    };
    setTimeout(() => document.addEventListener('click', closeMenu, true));
    menu.querySelector('button')?.focus();
    menu.addEventListener('keydown', (e) => e.key === 'Escape' && (closeMenu(), btn.focus()));
    menu.addEventListener('click', async (e) => {
      const act = e.target.closest('[data-mact]')?.dataset.mact;
      if (!act) return;
      closeMenu();
      try {
        if (act === 'copy') {
          await navigator.clipboard.writeText(m.text);
          toast('Copied.');
        } else if (act === 'edit') {
          modal({
            title: 'Edit your message',
            body: html`<label class="field"><span>Message</span><textarea name="text" rows="4" maxlength="${CHAT_TEXT_MAX}" required>${m.text}</textarea></label>`,
            onSubmit: async (f) => {
              await api.put(`/api/me/chat/messages/${m.id}`, { text: f.text.value });
              await loadThread();
            },
          });
        } else if (act === 'remove') {
          if (!(await confirmDialog(m.mine ? 'Remove your message for everyone in this conversation?' : 'Remove this message for everyone in the class chat?', { confirmLabel: 'Remove', title: 'Remove message' }))) return;
          await api.del(`/api/me/chat/messages/${m.id}`);
          await loadThread();
        } else if (act === 'report') {
          modal({
            title: 'Report this message',
            subtitle: 'The school\'s administrators see this message and the five before it, and decide whether it stays. They do not see the rest of the conversation.',
            submitLabel: 'Report',
            body: html`<blockquote class="chat-quote">${m.text}</blockquote>
              <label class="field"><span>Why? (optional)</span><textarea name="reason" rows="3" maxlength="${REPORT_REASON_MAX}" placeholder="e.g. Bullying, harassment, a threat"></textarea></label>`,
            onSubmit: async (f) => {
              await api.post(`/api/me/chat/messages/${m.id}/report`, { reason: f.reason.value });
              toast('Reported. An administrator will look at it.');
            },
          });
        }
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  async function headAction(act) {
    const th = state.thread;
    try {
      if (act === 'mute') {
        state.thread = { ...th, ...(await api.put(`/api/me/chat/${encodeURIComponent(openId)}/mute`, { muted: !th.muted })) };
        toast(state.thread.muted ? 'Muted: its messages no longer count on the chat button.' : 'Unmuted.');
        drawThread();
        loadList().catch(() => {});
      } else if (act === 'students') {
        state.thread = { ...th, ...(await api.put(`/api/me/chat/${encodeURIComponent(openId)}/class`, { studentsCanPost: !th.studentsCanPost })) };
        toast(state.thread.studentsCanPost ? 'Students can post again.' : 'Only you can post now. Students still read the chat.');
        drawThread();
      } else if (act === 'people') {
        modal({
          title: 'People in this conversation',
          submitLabel: null,
          body: html`<ul class="chat-pick">${state.members.map((p) => html`<li class="chat-person">${avatar(p.id, p.name)}<span><strong>${p.name}${p.id === ctx.user.id ? ' (you)' : ''}</strong><small>${p.role}</small></span></li>`)}</ul>`,
        });
      } else if (act === 'group') {
        groupDialog(th, () => loadThread(), state.members);
      } else if (act === 'leave') {
        if (!(await confirmDialog(`Leave "${th.title}"? You will no longer see its messages.`, { confirmLabel: 'Leave', title: 'Leave the group' }))) return;
        await api.put(`/api/me/chat/${encodeURIComponent(openId)}/group`, { leave: true });
        toast('You left the group.');
        location.hash = '#/messages';
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  main.addEventListener('click', async (e) => {
    const more = e.target.closest('[data-more]');
    if (more) return messageMenu(more);
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act) return headAction(act);
    if (e.target.closest('#ch-new2')) return newChatDialog((th) => (location.hash = `#/messages/${th.id}`));
    const office = e.target.closest('[data-office]');
    if (office) {
      try {
        const th = await api.post('/api/me/chat', { office: office.dataset.office });
        location.hash = `#/messages/${th.id}`;
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }
    if (e.target.closest('#ch-earlier')) {
      const first = state.messages[0];
      try {
        const r = await api.get(`/api/me/chat/${encodeURIComponent(openId)}?before=${first.id}`);
        state.messages = [...r.messages, ...state.messages];
        state.more = r.more;
        drawMessages({ keepPlace: true });
      } catch (err) {
        toast(err.message, 'error');
      }
    }
  });
  el.querySelector('#ch-new').addEventListener('click', () => newChatDialog((th) => (location.hash = `#/messages/${th.id}`)));
  el.querySelector('#ch-filter').addEventListener('input', (e) => {
    state.filter = e.target.value.trim();
    drawList();
  });

  // Live: the list and the open conversation follow every change.
  let busy = false;
  let again = false;
  const onChange = async () => {
    if (busy) return void (again = true);
    busy = true;
    try {
      await Promise.all([loadList(), openId ? loadThread({ quiet: true }) : null]);
    } catch {}
    busy = false;
    if (again) (again = false), onChange();
  };
  const off = onChatChange(onChange);
  const onVisible = () => document.visibilityState === 'visible' && markRead();
  document.addEventListener('visibilitychange', onVisible);

  try {
    await loadList();
  } catch (err) {
    mount(listEl, html`<li class="notif-empty">${err.message}</li>`);
  }
  if (openId) {
    try {
      await loadThread();
    } catch (err) {
      mount(main, html`<div class="chat-welcome"><h2>Conversation not found</h2><p>${err.message}</p><a class="btn" href="#/messages">All conversations</a></div>`);
    }
  } else drawWelcome();
  liveLoop();
  return () => {
    off();
    document.removeEventListener('visibilitychange', onVisible);
    document.querySelector('.chat-msg-menu')?.remove();
  };
}
