import * as M from './model.js';
import { cloud } from './sync.js';

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const I = {
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/></svg>',
  bad: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg>',
  car: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 17h14M6 17l1.5-6h9L18 17M7 17v2M17 17v2"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/></svg>',
  left: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
  right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>'
};
const STEPS = [
  ['prayer', 'Prayer Requests'], ['open', 'Open Items'], ['week', 'This Week'], ['pickups', 'Pickups'], ['look', 'Look-Ahead'],
  ['school', 'School'], ['house', 'House This Week'], ['money', 'Money Check-In'], ['meals', 'Meals'], ['shopping', 'Shopping'],
  ['assign', 'Assignments'], ['checkins', 'Check-Ins'], ['notes', 'Notes']
];
const BUILT = new Set(['prayer', 'week', 'pickups', 'look', 'notes']);
const SOON = {
  open: 'Unfinished assignments and purchases from last week will carry forward here automatically.',
  school: 'Forms, permission slips, projects due and spirit days, each with a due date and owner.',
  house: 'Trash and recycling, filters, pest control, lawn and car service, pulled from a maintenance schedule.',
  money: 'Bills due this week, upcoming expenses with amounts and who pays, and a grocery budget check.',
  meals: 'Dinner planned by day from your favorites, with busy nights flagged and ingredients sent to Shopping.',
  shopping: 'Usuals plus meal ingredients, grouped by aisle, sent to your Reminders grocery list.',
  assign: 'Tasks with an owner and a due day, sent to each person\'s Reminders.',
  checkins: 'A card for each person: last week\'s goal, a new goal, and a high and low.'
};

let S = M.load();
let week, step = 'week', pickRoutine = null, pickDays = new Set();

/* ---------- Init ---------- */
async function localState() {
  if (S) return;
  let seed = {};
  try { seed = await fetch('data/family-seed.json').then(r => r.ok ? r.json() : {}); } catch { /* no private seed: blank family */ }
  S = M.seedState(seed);
  try {
    const legacy = await fetch('data/legacy.json').then(r => { if (!r.ok) throw 0; return r.json(); });
    const n = M.importLegacy(S, legacy);
    linkRoutines();
    setTimeout(() => toast(`Imported ${n} past meetings from the old site`), 400);
  } catch { /* no legacy file: start fresh */ }
  M.save(S);
}

async function init() {
  if (cloud.enabled) {
    cloud.onStatus(syncChip);
    let signedIn = false;
    try { signedIn = await cloud.init(); } catch { toast('Could not reach the family database. Working on this device only.'); }
    if (!signedIn && navigator.onLine && cloud.status !== 'error') return signInScreen();
    if (signedIn) return boot();
  }
  await localState();
  start();
}

// Signed in: the database copy wins. If the database is empty, this device's data is uploaded.
async function boot() {
  try {
    if (!(await cloud.isMember())) return signInScreen(`${cloud.email()} isn't on the family list yet. Add it to the members table in Supabase, then sign in again.`, true);
    const remote = await cloud.pull();
    if (remote) { S = remote; M.save(S); }
    else { await localState(); await cloud.push(S); toast('Family data uploaded to your private database'); }
    cloud.listen(data => { S = data; M.save(S); render(); toast('Updated from another device'); });
    cloud.onStatus(syncChip); syncChip(cloud.status === 'local' ? 'synced' : cloud.status);
  } catch {
    await localState(); syncChip('offline');
  }
  start();
}

function start() {
  const thisWeek = M.mondayOf(M.today());
  week = S.meetings[thisWeek]?.status === 'done' ? M.addDays(thisWeek, 7) : thisWeek;
  render();
  setInterval(tick, 1000);
}

const persist = () => { M.save(S); if (cloud.enabled && cloud.email()) cloud.queue(S); };

function signInScreen(msg = '', member = false) {
  let email = '';
  const draw = (stage, note = msg) => {
    $('#app').innerHTML = `<main class="shell" style="grid-template-columns:minmax(0,480px);justify-content:center;padding-top:10vh">
      <form class="card start focal" id="signin">
        <h2 class="t">Sign In</h2>
        <p>${stage === 'email' ? 'Enter your email and we\'ll send you a sign-in code. Only family members on the list can get in.' : `We sent a code to ${esc(email)}. Enter it below.`}</p>
        ${note ? `<p class="att bad" style="border:0;padding:0">${I.bad}<span>${esc(note)}</span></p>` : ''}
        ${stage === 'email' ? `<label class="f" style="width:100%">Email<input class="in" type="email" name="email" required autocomplete="email" value="${esc(email)}"></label>`
          : `<label class="f" style="width:100%">Sign-In Code<input class="in" name="code" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,8}" maxlength="8"></label>`}
        <div class="row"><button class="btn pri">${stage === 'email' ? 'Email Me a Code' : 'Sign In'}</button>${stage === 'code' ? '<button type="button" class="btn ghost" data-back>Use a Different Email</button>' : ''}${member ? '<button type="button" class="btn ghost" data-out>Sign Out</button>' : ''}</div>
      </form></main>`;
    const f = $('#signin');
    f.querySelector('input')?.focus();
    f.querySelector('[data-back]')?.addEventListener('click', () => draw('email', ''));
    f.querySelector('[data-out]')?.addEventListener('click', async () => { await cloud.signOut(); draw('email', ''); });
    f.addEventListener('submit', async ev => {
      ev.preventDefault(); ev.stopPropagation();
      const btn = f.querySelector('.pri'); btn.disabled = true;
      try {
        if (stage === 'email') { email = f.elements.email.value.trim(); await cloud.sendCode(email); draw('code', ''); }
        else { await cloud.verify(email, f.elements.code.value.trim()); boot(); }
      } catch (e) { btn.disabled = false; draw(stage, e?.message || 'Something went wrong. Try again.'); }
    });
  };
  draw('email');
}

const SYNC = { synced: ['Synced', ''], saving: ['Saving', ''], offline: ['Offline, Saved Here', 'over'], error: ['Sync Problem', 'over'] };
function syncChip(s) {
  const el = $('#sync'); if (!el || !SYNC[s]) return;
  el.querySelector('span').textContent = SYNC[s][0]; el.className = 'chip ' + SYNC[s][1];
}
function linkRoutines() {
  for (const m of Object.values(S.meetings)) for (const e of m.events) {
    const r = S.routines.find(r => r.who === e.who && r.title === e.title);
    if (r && !e.routineId) e.routineId = r.id;
  }
}
const meeting = () => S.meetings[week];
const commit = () => { const m = meeting(); if (m) m.updatedAt = new Date().toISOString(); persist(); render(); };

// Tag color by person order (c1..c3), so no names are needed in the stylesheet.
const whoCls = name => { const i = S.people.filter(p => p.role !== 'group' && p.role !== 'helper').findIndex(p => p.name === name); return i < 0 ? '' : 'c' + ((i % 3) + 1); };

/* ---------- Render ---------- */
function render() {
  const m = meeting();
  document.title = S.familyName || 'Family Meeting';
  $('#app').innerHTML = bar(m) + (m ? shell(m) : startCard());
  datalists();
}

function bar(m) {
  return `<header class="bar">
    <div class="brand"><span class="mark">${esc((S.familyName || "F")[0])}</span>${esc(S.familyName)}</div>
    <div class="week" role="group" aria-label="Choose week">
      <button class="icon-btn" data-act="week" data-n="-7" aria-label="Previous week">${I.left}</button>
      <b>Week of ${M.weekLabel(week)}</b>
      <button class="icon-btn" data-act="week" data-n="7" aria-label="Next week">${I.right}</button>
    </div>
    <span class="grow"></span>
    ${cloud.enabled && cloud.email() ? `<button class="chip" id="sync" data-act="account" title="Signed in as ${esc(cloud.email())}">${I.check}<span>${(SYNC[cloud.status] || SYNC.synced)[0]}</span></button>` : ''}
    ${m ? `<button class="chip" id="timer" data-act="timer" title="Start or restart the meeting timer">${I.clock}<span id="tt">${timerText(m)}</span></button>
    <button class="btn pri" data-act="finish">${I.check}${m.status === 'done' ? 'Meeting Finished' : 'Finish Meeting'}</button>` : ''}
  </header>`;
}

function startCard() {
  const prev = M.previousMeeting(S, week);
  const n = M.eventsFromRoutines(S, week).length;
  return `<main class="shell" style="grid-template-columns:minmax(0,720px);justify-content:center">
    <div class="card start focal">
      <h2 class="t">Start the Meeting for ${M.weekLabel(week)}</h2>
      <p>${n} regulars from your routines will be filled in. You only change what's different this week.</p>
      <div class="row">
        <button class="btn pri" data-act="start" data-mode="routines">Start From Routines</button>
        <button class="btn sec" data-act="start" data-mode="copy" ${prev ? '' : 'disabled'}>Copy Last Week${prev ? ` (${M.weekLabel(prev.weekStart)})` : ''}</button>
      </div>
    </div>
  </main>`;
}

function shell(m) {
  const issues = M.findIssues(S, m);
  return `<main class="shell">
    <nav class="rail" aria-label="Agenda"><h3 class="k">Agenda</h3><ol>${STEPS.map(([id, name], i) => {
      const cls = id === step ? 'now' : m.stepsDone.includes(id) ? 'done' : BUILT.has(id) ? '' : 'soon';
      return `<li><button class="${cls}" data-act="step" data-id="${id}" ${id === step ? 'aria-current="step"' : ''}><span class="n">${m.stepsDone.includes(id) && id !== step ? '&#10003;' : i + 1}</span>${name}</button></li>`;
    }).join('')}</ol></nav>
    <section aria-live="polite">${view(m, issues)}</section>
    <aside class="side">${attention(issues)}${lookCard(m)}${summaryCard(m)}</aside>
  </main>`;
}

function view(m, issues) {
  switch (step) {
    case 'week': return weekView(m, issues);
    case 'pickups': return pickupsView(m);
    case 'prayer': return prayerView(m);
    case 'look': return lookView(m);
    case 'notes': return notesView(m);
    default: return soonView(m);
  }
}

const nextBtn = id => { const i = STEPS.findIndex(s => s[0] === id); const nx = STEPS[i + 1]; return nx ? `<button class="btn pri" data-act="done" data-id="${id}">Next: ${nx[1]}</button>` : `<button class="btn pri" data-act="finish">Finish Meeting</button>`; };

/* This Week */
function weekView(m, issues) {
  const pickWarn = new Set(issues.filter(i => i.label === 'Pickup Conflict').flatMap(i => i.keys));
  const prev = M.previousMeeting(S, week);
  const on = m.events.filter(e => e.include).length;
  const days = [1, 2, 3, 4, 5, 6, 7].map(d => {
    const date = M.addDays(week, d - 1);
    const evs = m.events.filter(e => e.date === date);
    const kid = d <= 5 ? m.pickups.kids[d] : '';
    const lon = d <= 5 ? m.pickups.second[d] : '';
    const warn = kid && pickWarn.has(`pick-${kid}-${date}`);
    return `<div class="day">
      <div class="dh"><b>${M.DAY_NAMES[d - 1]} <span>${M.fmtShort(date)}</span></b><button class="add-day" data-act="new-event" data-date="${date}">+ Add</button></div>
      ${evs.length ? evs.map(e => evRow(e, prev)).join('') : `<div class="empty-day">Nothing planned</div>`}
      ${d <= 5 ? `<div class="pk${warn ? ' warn' : ''}">${warn ? I.warn : I.car}Kids pickup: ${esc(kid || 'Not set')}${lon ? ` &middot; ${esc(S.settings.secondPickupLabel || "Second")}: ${esc(lon)}` : ''}</div>` : ''}
    </div>`;
  }).join('');
  return `<h2 class="t">This Week's Regulars</h2>
    <p class="sub">Filled in from your routines. Uncheck anything that isn't happening, or tap the pencil to change a time.</p>
    <div class="card focal">${days}
      <div class="foot"><span>${on} of ${m.events.length} events on this week</span><button class="btn pri" data-act="done" data-id="week">Confirm ${on} Events</button></div>
    </div>
    <div class="section">
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px"><h3 class="k" style="margin:0">Add a Routine to More Days</h3><button class="btn ghost sm" data-act="routines">Manage Routines</button></div>
      <div class="chips">${S.routines.filter(r => r.active).map(r => `<button class="rc" data-act="pick-routine" data-id="${r.id}" aria-pressed="${pickRoutine === r.id}">${esc(r.title)}${r.days.length ? '' : ' (Varies)'}</button>`).join('')}
        <button class="rc new" data-act="new-event">+ New Event</button></div>
      ${pickRoutine ? routinePicker() : ''}
    </div>`;
}

const timeHtml = e => { const [a, b] = M.fmtRange(e.start, e.end).split(' to '); return esc(a) + (b ? ` <span class="to">to ${esc(b)}</span>` : ''); };
function evRow(e, prev) {
  const p = S.people.find(p => p.name === e.who);
  const oneOff = !e.routineId;
  const suggest = oneOff && prev && !S.routines.some(r => r.who === e.who && r.title === e.title) && prev.events.some(x => x.who === e.who && x.title === e.title);
  return `<div class="ev${e.include ? '' : ' off'}">
    <input type="checkbox" data-act="toggle" data-id="${e.id}" ${e.include ? 'checked' : ''} aria-label="${esc(e.title)} is happening">
    <time>${timeHtml(e)}</time>
    <span class="what"><b>${esc(e.title)}${oneOff ? '<span class="tag">One-Off</span>' : ''}</b><small>${esc(e.place)}${p?.needsRide ? ` &middot; <span class="ride">Ride: ${esc(e.ride || 'Not set')}</span>` : ''}</small>
      ${suggest ? `<button class="btn sec sm" style="margin-top:4px" data-act="make-regular" data-id="${e.id}">Make This a Regular?</button>` : ''}</span>
    <span class="who ${whoCls(e.who)}">${esc(e.who)}</span>
    <button class="icon-btn" data-act="edit-event" data-id="${e.id}" aria-label="Edit ${esc(e.title)}">${I.edit}</button>
  </div>`;
}

function routinePicker() {
  const r = S.routines.find(r => r.id === pickRoutine);
  return `<div class="card pad" style="margin-top:12px;display:grid;gap:12px">
    <div><b>${esc(r.title)}</b> <span class="muted">&middot; ${esc(r.who)} &middot; ${esc(M.fmtRange(r.start, r.end))}${r.place ? ' &middot; ' + esc(r.place) : ''}</span></div>
    <div class="days" role="group" aria-label="Days to add">${M.DAY_SHORT.map((d, i) => `<button data-act="pick-day" data-d="${i + 1}" aria-pressed="${pickDays.has(i + 1)}">${d}</button>`).join('')}</div>
    <div class="row"><button class="btn pri" data-act="add-routine-days" ${pickDays.size ? '' : 'disabled'}>Add to ${pickDays.size || ''} ${pickDays.size === 1 ? 'Day' : 'Days'}</button><button class="btn ghost" data-act="pick-routine" data-id="${r.id}">Cancel</button></div>
  </div>`;
}

/* Pickups */
function pickupsView(m) {
  const opts = ['', ...S.people.filter(p => p.role === 'adult' || p.role === 'helper').map(p => p.name)];
  const sel = (g, d, extra = []) => `<select class="in" data-act="pickup" data-g="${g}" data-d="${d}" aria-label="${g} pickup ${M.DAY_NAMES[d - 1]}">${[...opts, ...extra].map(o => `<option value="${esc(o)}" ${m.pickups[g][d] === o ? 'selected' : ''}>${o ? esc(o) : 'Not set'}</option>`).join('')}</select>`;
  return `<h2 class="t">Pickups</h2><p class="sub">Your usual pattern is filled in. Change a day if this week is different.</p>
    <div class="card focal">${[1, 2, 3, 4, 5].map(d => `<div class="day"><div class="dh"><b>${M.DAY_NAMES[d - 1]} <span>${M.fmtShort(M.addDays(week, d - 1))}</span></b></div>
      <div class="grid2"><label class="f">Kids Pickup${sel('kids', d)}</label><label class="f">${esc(S.settings.secondPickupLabel || "Second")} Pickup${sel('second', d, ['Drives Herself'])}</label></div></div>`).join('')}
      <div class="foot"><button class="btn ghost" data-act="save-pickup-default">Save as Usual Pattern</button>${nextBtn('pickups')}</div></div>
    <p class="muted" style="font-size:13px;margin-top:10px">Kids pickup time for conflict checks: ${M.fmtTime(S.settings.kidsPickupTime)}. <button class="add-day" data-act="pickup-time">Change</button></p>`;
}

/* Prayer */
function prayerView(m) {
  return `<h2 class="t">Prayer Requests</h2><p class="sub">Carried over from last week. Remove any that are answered.</p>
    <div class="card pad focal"><ul class="list">${m.prayers.length ? m.prayers.map((p, i) => `<li><span>${esc(p)}</span><button class="icon-btn" data-act="del-prayer" data-i="${i}" aria-label="Remove ${esc(p)}">${I.x}</button></li>`).join('') : '<li class="muted">No prayer requests yet. Add the first one below.</li>'}</ul>
      <form class="row" data-form="prayer" style="margin-top:12px"><label class="f" style="flex:1">New Request<input class="in" name="p" autocomplete="off" placeholder="Name or need"></label><button class="btn sec">Add Request</button></form>
      <div class="foot" style="padding:14px 0 0;border:0;justify-content:flex-end">${nextBtn('prayer')}</div></div>`;
}

/* Look-Ahead */
function lookItems(m, weeks) {
  const from = week, to = M.addDays(week, weeks * 7 - 1 + 7);
  return [...M.holidays(from, to), ...S.lookahead.filter(x => !x.date || (x.date >= from && x.date <= to))].sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
}
function lookView(m) {
  const items = lookItems(m, 4);
  return `<h2 class="t">Look-Ahead</h2><p class="sub">The next four weeks: birthdays, school breaks, holidays, RSVPs and gifts.</p>
    <div class="card pad focal"><ul class="list">${items.length ? items.map(x => `<li><span>${esc(x.title)}</span><span class="row" style="align-items:center"><time>${x.date ? esc(M.DAY_SHORT[M.isoDow(x.date) - 1] + ', ' + M.fmtShort(x.date)) : 'Date Needed'}</time>${x.auto ? '' : `<button class="icon-btn" data-act="del-look" data-id="${x.id}" aria-label="Remove ${esc(x.title)}">${I.x}</button>`}</span></li>`).join('') : '<li class="muted">Nothing coming up. Add birthdays, trips or school breaks below.</li>'}</ul>
      <form class="row" data-form="look" style="margin-top:12px"><label class="f" style="flex:2">What<input class="in" name="t" autocomplete="off" placeholder="Winter break, birthday, RSVP"></label><label class="f" style="flex:1">Date<input class="in" type="date" name="d"></label><button class="btn sec">Add</button></form>
      <div class="foot" style="padding:14px 0 0;border:0;justify-content:flex-end">${nextBtn('look')}</div></div>`;
}

function notesView(m) {
  return `<h2 class="t">Meeting Notes</h2><p class="sub">Anything else worth remembering. The PDF also keeps a lined area for handwriting.</p>
    <div class="card pad focal"><label class="f">Notes<textarea class="in" data-act="notes" rows="8" style="padding:12px 14px;min-height:180px">${esc(m.notes)}</textarea></label>
    <div class="foot" style="padding:14px 0 0;border:0;justify-content:flex-end">${nextBtn('notes')}</div></div>`;
}

function soonView(m) {
  const name = STEPS.find(s => s[0] === step)[1];
  const legacy = step === 'meals' ? m.meals.map(x => `${x.name}${x.cook ? ' (' + x.cook + ')' : ''}`) : step === 'shopping' ? m.shopping.map(x => `${x.name}${x.qty ? ' x' + x.qty : ''}`) : step === 'money' && m.moneyNotes ? [m.moneyNotes] : [];
  return `<h2 class="t">${esc(name)}</h2><p class="sub">${esc(SOON[step])}</p>
    <div class="card focal"><div class="empty"><b>Coming in the Next Build</b>This section is planned and designed. It isn't wired up yet.</div>
    ${legacy.length ? `<div class="pad" style="border-top:1px solid var(--border)"><h3 class="k">Saved for This Week</h3><ul class="list">${legacy.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    <div class="foot" style="justify-content:flex-end">${nextBtn(step)}</div></div>`;
}

/* Side cards */
function attention(issues) {
  return `<div class="card pad"><h3 class="k">Needs Attention</h3>${issues.length ? issues.map((x, n) => `<div class="att${x.kind === 'bad' ? ' bad' : ''}">${x.kind === 'bad' ? I.bad : I.warn}
    <div><span class="lbl">${esc(x.label)}</span><p>${esc(x.text)}</p></div>
    <div class="acts">${x.move ? `<button class="btn sec sm" data-act="fix-move" data-n="${n}">Move to ${esc(x.move.to)}</button>` : ''}${x.ride ? `<button class="btn sec sm" data-act="fix-ride" data-n="${n}">Assign Driver</button>` : ''}<button class="btn ghost sm" data-act="dismiss" data-n="${n}">It's Covered</button></div></div>`).join('')
    : `<p class="ok">${I.check}Everyone is covered this week.</p>`}</div>`;
}
function lookCard(m) {
  const items = lookItems(m, 4).slice(0, 4);
  return `<div class="card pad"><div class="row" style="justify-content:space-between;align-items:center"><h3 class="k" style="margin:0">Look-Ahead</h3><button class="add-day" data-act="step" data-id="look">Open</button></div>
    <ul class="list" style="margin-top:6px">${items.length ? items.map(x => `<li><span>${esc(x.title)}</span><time>${x.date ? esc(M.fmtShort(x.date)) : 'Date Needed'}</time></li>`).join('') : '<li class="muted">Nothing in the next four weeks.</li>'}</ul></div>`;
}
function summaryCard(m) {
  const on = m.events.filter(e => e.include);
  const skip = new Set(S.routines.filter(r => r.onFamilyWall).map(r => r.id));
  const fw = on.filter(e => !skip.has(e.routineId)).length;
  return `<div class="card pad"><h3 class="k">When You Finish</h3><ul class="list">
    <li><span>Events for FamilyWall</span><b>${fw}</b></li>
    <li><span>Prayer requests</span><b>${m.prayers.length}</b></li>
    <li><span>Steps done</span><b>${m.stepsDone.length} of ${STEPS.length}</b></li></ul></div>`;
}

/* ---------- Timer ---------- */
function timerText(m) {
  if (!m.startedAt) return `Start Timer (${S.settings.targetMinutes} min)`;
  const s = Math.max(0, Math.floor((Date.now() - new Date(m.startedAt)) / 1000));
  return `${Math.floor(s / 60)}:${M.pad(s % 60)} of ${S.settings.targetMinutes}:00`;
}
function tick() {
  const m = meeting(), el = $('#tt'), chip = $('#timer');
  if (!m || !el || !m.startedAt || m.status === 'done') return;
  el.textContent = timerText(m);
  chip.classList.toggle('over', (Date.now() - new Date(m.startedAt)) / 60000 > S.settings.targetMinutes);
}

/* ---------- Dialogs ---------- */
const dlg = $('#dlg');
function openDialog(html, onSubmit, after) {
  dlg.innerHTML = `<form class="dlg" method="dialog">${html}</form>`;
  const f = dlg.querySelector('form');
  f.addEventListener('submit', e => { e.preventDefault(); if (onSubmit(new FormData(f), e.submitter?.value, f) !== false) dlg.close(); });
  after?.(f);
  if (!dlg.open) dlg.showModal();
  f.querySelector('input:not([type=hidden]),select')?.focus();
}
const peopleOpts = (sel, roles = ['adult', 'teen', 'group']) => S.people.filter(p => roles.includes(p.role)).map(p => `<option ${p.name === sel ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
const rideOpts = sel => ['', ...S.people.filter(p => p.role === 'adult' || p.role === 'helper').map(p => p.name), 'Drives Herself'].map(o => `<option value="${esc(o)}" ${o === sel ? 'selected' : ''}>${o ? esc(o) : 'Not set'}</option>`).join('');
const dayToggles = days => `<div class="days" role="group" aria-label="Usual days">${M.DAY_SHORT.map((d, i) => `<button type="button" data-d="${i + 1}" aria-pressed="${days.includes(i + 1)}">${d}</button>`).join('')}</div>`;
const wireDays = f => f.querySelectorAll('.days button').forEach(b => b.addEventListener('click', () => b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true')));
const readDays = f => [...f.querySelectorAll('.days button[aria-pressed=true]')].map(b => Number(b.dataset.d));

function eventDialog(e, date) {
  const m = meeting(), isNew = !e;
  e = e || { who: S.settings.adults[0], title: '', place: '', date: date || week, start: '', end: '', ride: '' };
  const dayOpts = [1, 2, 3, 4, 5, 6, 7].map(d => { const v = M.addDays(week, d - 1); return `<option value="${v}" ${v === e.date ? 'selected' : ''}>${M.DAY_NAMES[d - 1]}, ${M.fmtShort(v)}</option>`; }).join('');
  openDialog(`<h3>${isNew ? 'New Event' : 'Edit Event'}</h3>
    <div class="grid2"><label class="f">Who<select class="in" name="who">${peopleOpts(e.who)}</select></label>
      <label class="f">Day<select class="in" name="date">${dayOpts}</select></label></div>
    <label class="f">What<input class="in" name="title" list="dl-titles" required value="${esc(e.title)}" autocomplete="off"></label>
    <label class="f">Where<input class="in" name="place" list="dl-places" value="${esc(e.place)}" autocomplete="off"></label>
    <div class="grid2"><label class="f">Start<input class="in" type="time" name="start" value="${esc(e.start)}"></label><label class="f">End<input class="in" type="time" name="end" value="${esc(e.end)}"></label></div>
    <label class="f" data-ride>Ride<select class="in" name="ride">${rideOpts(e.ride)}</select></label>
    ${!e.routineId ? `<label class="check"><input type="checkbox" name="mk"> Make this a routine (repeats every week)</label><div data-mkdays hidden>${dayToggles([M.isoDow(e.date)])}</div>` : `<p class="muted" style="margin:0;font-size:13px">From a routine. Changes here only affect this week.</p>`}
    <div class="acts2">${isNew ? '' : `<button class="btn ghost danger" value="delete" formnovalidate>Delete</button>`}<button class="btn ghost" value="cancel" formnovalidate>Cancel</button><button class="btn pri" value="save">Save Event</button></div>`,
    (fd, v, f) => {
      if (v === 'cancel') return;
      if (v === 'delete') { m.events = m.events.filter(x => x.id !== e.id); commit(); return; }
      const data = Object.fromEntries(['who', 'title', 'place', 'date', 'start', 'end', 'ride'].map(k => [k, (fd.get(k) || '').toString().trim()]));
      if (fd.get('mk')) {
        const r = { id: 'r-' + M.uid(), who: data.who, title: data.title, place: data.place, start: data.start, end: data.end, ride: data.ride, days: readDays(f), active: true };
        S.routines.push(r);
        data.routineId = r.id;
        for (const d of r.days) { const dt = M.addDays(week, d - 1); if (dt !== data.date) m.events.push(M.eventFromRoutine(r, dt)); }
        toast(`${r.title} saved as a routine`);
      }
      addPlace(data.place);
      if (isNew) m.events.push({ id: M.uid(), routineId: data.routineId || null, include: true, ...data });
      else Object.assign(m.events.find(x => x.id === e.id), data);
      M.sortEvents(m.events); commit();
    },
    f => {
      wireDays(f);
      const who = f.elements.who, ride = f.querySelector('[data-ride]');
      const sync = () => { ride.hidden = !S.people.find(p => p.name === who.value)?.needsRide; };
      who.addEventListener('change', sync); sync();
      f.elements.mk?.addEventListener('change', ev => { f.querySelector('[data-mkdays]').hidden = !ev.target.checked; });
      f.elements.title.addEventListener('change', () => {
        const r = S.routines.find(r => r.title.toLowerCase() === f.elements.title.value.trim().toLowerCase());
        if (r && isNew) { f.elements.who.value = r.who; f.elements.place.value = r.place; f.elements.start.value = r.start; f.elements.end.value = r.end; sync(); }
      });
    });
}

function routineForm(r) {
  const isNew = !r;
  r = r || { who: S.settings.adults[0], title: '', place: '', start: '', end: '', days: [], ride: '', from: '', to: '', onFamilyWall: false };
  openDialog(`<h3>${isNew ? 'New Routine' : 'Edit Routine'}</h3>
    <div class="grid2"><label class="f">Who<select class="in" name="who">${peopleOpts(r.who)}</select></label><label class="f">What<input class="in" name="title" required value="${esc(r.title)}"></label></div>
    <label class="f">Where<input class="in" name="place" list="dl-places" value="${esc(r.place)}"></label>
    <div class="grid2"><label class="f">Start<input class="in" type="time" name="start" value="${esc(r.start)}"></label><label class="f">End<input class="in" type="time" name="end" value="${esc(r.end)}"></label></div>
    <div><span class="k" style="display:block;margin-bottom:6px">Usual Days (leave empty if it varies)</span>${dayToggles(r.days)}</div>
    <div class="grid2"><label class="f">Season Starts<input class="in" type="date" name="from" value="${esc(r.from || '')}"></label><label class="f">Season Ends<input class="in" type="date" name="to" value="${esc(r.to || '')}"></label></div>
    <label class="f" data-ride>Usual Ride<select class="in" name="ride">${rideOpts(r.ride || '')}</select></label>
    <label class="check"><input type="checkbox" name="fw" ${r.onFamilyWall ? 'checked' : ''}> Already set up as a repeating event in FamilyWall</label>
    <div class="acts2">${isNew ? '' : `<button class="btn ghost danger" value="delete" formnovalidate>Delete Routine</button>`}<button class="btn ghost" value="cancel" formnovalidate>Cancel</button><button class="btn pri" value="save">Save Routine</button></div>`,
    (fd, v, f) => {
      if (v === 'cancel') return routinesDialog() && false;
      if (v === 'delete') { S.routines = S.routines.filter(x => x.id !== r.id); commit(); routinesDialog(); return false; }
      const data = { who: fd.get('who'), title: fd.get('title').trim(), place: fd.get('place').trim(), start: fd.get('start'), end: fd.get('end'), days: readDays(f), from: fd.get('from'), to: fd.get('to'), ride: fd.get('ride'), onFamilyWall: !!fd.get('fw'), active: true };
      addPlace(data.place);
      if (isNew) S.routines.push({ id: 'r-' + M.uid(), ...data }); else Object.assign(S.routines.find(x => x.id === r.id), data);
      commit(); routinesDialog(); return false;
    },
    f => { wireDays(f); const who = f.elements.who, ride = f.querySelector('[data-ride]'); const sync = () => { ride.hidden = !S.people.find(p => p.name === who.value)?.needsRide; }; who.addEventListener('change', sync); sync(); });
}

function routinesDialog() {
  openDialog(`<h3>Routines</h3><p class="muted" style="margin:0">Routines fill in each new week automatically. Seasons stop them on their own.</p>
    <div class="rlist">${S.routines.map(r => `<div class="rline"><div><b>${esc(r.title)}</b> <span class="who ${whoCls(r.who)}">${esc(r.who)}</span><small>${esc(M.fmtRange(r.start, r.end))} &middot; ${r.days.length ? r.days.map(d => M.DAY_SHORT[d - 1]).join(', ') : 'Varies'}${r.place ? ' &middot; ' + esc(r.place) : ''}${r.onFamilyWall ? ' &middot; In FamilyWall' : ''}</small></div><button type="button" class="btn sec sm" data-r="${r.id}">Edit</button></div>`).join('')}</div>
    <div class="acts2"><button type="button" class="btn sec" data-r="new">+ New Routine</button><button class="btn pri" value="close">Done</button></div>`,
    () => {},
    f => f.querySelectorAll('[data-r]').forEach(b => b.addEventListener('click', () => routineForm(b.dataset.r === 'new' ? null : S.routines.find(r => r.id === b.dataset.r)))));
  return true;
}

function rideDialog(ids) {
  openDialog(`<h3>Assign Driver</h3><label class="f">Driver<select class="in" name="ride">${rideOpts('')}</select></label>
    <div class="acts2"><button class="btn ghost" value="cancel" formnovalidate>Cancel</button><button class="btn pri" value="save">Assign Driver</button></div>`,
    (fd, v) => { if (v !== 'save') return; for (const e of meeting().events) if (ids.includes(e.id)) e.ride = fd.get('ride'); commit(); });
}

function finishDialog() {
  const m = meeting();
  openDialog(`<h3>Finish Meeting</h3><p style="margin:0">This saves the week of ${M.weekLabel(week)} as finished.</p>
    <p class="muted" style="margin:0">The PDF for the family text, the Reminders grocery list and the FamilyWall hand-off are the next build. For now the meeting is saved here.</p>
    <div class="acts2"><button class="btn ghost" value="cancel" formnovalidate>Keep Going</button><button class="btn pri" value="ok">Finish Meeting</button></div>`,
    (fd, v) => { if (v !== 'ok') return; m.status = 'done'; commit(); toast('Meeting saved'); });
}

function addPlace(p) { if (p && !S.places.includes(p)) S.places.push(p); }
function datalists() {
  $('#dl').innerHTML = `<datalist id="dl-places">${S.places.map(p => `<option value="${esc(p)}">`).join('')}</datalist><datalist id="dl-titles">${S.routines.map(r => `<option value="${esc(r.title)}">`).join('')}</datalist>`;
}

let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600); }

/* ---------- Events ---------- */
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-act]'); if (!b || b.closest('dialog')) return;
  const act = b.dataset.act, m = meeting();
  const issues = m ? M.findIssues(S, m) : [];
  switch (act) {
    case 'week': week = M.addDays(week, Number(b.dataset.n)); pickRoutine = null; render(); break;
    case 'start': S.meetings[week] = M.newMeeting(S, week, b.dataset.mode); S.meetings[week].startedAt = new Date().toISOString(); step = 'prayer'; commit(); break;
    case 'step': step = b.dataset.id; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); break;
    case 'done': { if (!m.stepsDone.includes(b.dataset.id)) m.stepsDone.push(b.dataset.id); const i = STEPS.findIndex(s => s[0] === b.dataset.id); step = STEPS[i + 1]?.[0] || step; commit(); window.scrollTo({ top: 0, behavior: 'smooth' }); break; }
    case 'timer': m.startedAt = new Date().toISOString(); commit(); break;
    case 'finish': finishDialog(); break;
    case 'account': openDialog(`<h3>Family Sync</h3><p style="margin:0">Signed in as <b>${esc(cloud.email())}</b>. Changes save to your private family database and show up on your other devices.</p><div class="acts2"><button class="btn ghost" value="out" formnovalidate>Sign Out</button><button class="btn pri" value="ok">Done</button></div>`, async (fd, v) => { if (v === 'out') { await cloud.signOut(); location.reload(); } }); break;
    case 'new-event': eventDialog(null, b.dataset.date); break;
    case 'edit-event': eventDialog(m.events.find(e => e.id === b.dataset.id)); break;
    case 'make-regular': { const e = m.events.find(x => x.id === b.dataset.id); const days = [...new Set(m.events.filter(x => x.who === e.who && x.title === e.title).map(x => M.isoDow(x.date)))]; routineForm({ who: e.who, title: e.title, place: e.place, start: e.start, end: e.end, days, ride: e.ride }); break; }
    case 'routines': routinesDialog(); break;
    case 'pick-routine': pickRoutine = pickRoutine === b.dataset.id ? null : b.dataset.id; pickDays = new Set(); render(); break;
    case 'pick-day': { const d = Number(b.dataset.d); pickDays.has(d) ? pickDays.delete(d) : pickDays.add(d); render(); break; }
    case 'add-routine-days': { const r = S.routines.find(r => r.id === pickRoutine); for (const d of pickDays) m.events.push(M.eventFromRoutine(r, M.addDays(week, d - 1))); M.sortEvents(m.events); toast(`Added ${r.title} to ${pickDays.size} ${pickDays.size === 1 ? 'day' : 'days'}`); pickRoutine = null; commit(); break; }
    case 'fix-move': { const x = issues[Number(b.dataset.n)]; for (const d of x.move.days) m.pickups.kids[d] = x.move.to; commit(); break; }
    case 'fix-ride': rideDialog(issues[Number(b.dataset.n)].ride); break;
    case 'dismiss': m.dismissed.push(...issues[Number(b.dataset.n)].keys); commit(); break;
    case 'del-prayer': m.prayers.splice(Number(b.dataset.i), 1); commit(); break;
    case 'del-look': S.lookahead = S.lookahead.filter(x => x.id !== b.dataset.id); commit(); break;
    case 'save-pickup-default': S.pickupDefaults = JSON.parse(JSON.stringify(m.pickups)); persist(); toast('Saved as your usual pickup pattern'); break;
    case 'pickup-time': openDialog(`<h3>Kids Pickup Time</h3><label class="f">Time<input class="in" type="time" name="t" value="${S.settings.kidsPickupTime}"></label><div class="acts2"><button class="btn ghost" value="cancel" formnovalidate>Cancel</button><button class="btn pri" value="save">Save Time</button></div>`, (fd, v) => { if (v === 'save' && fd.get('t')) { S.settings.kidsPickupTime = fd.get('t'); commit(); } }); break;
  }
});
document.addEventListener('change', ev => {
  const t = ev.target, m = meeting(); if (!m || t.closest('dialog')) return;
  if (t.dataset.act === 'toggle') { m.events.find(e => e.id === t.dataset.id).include = t.checked; commit(); }
  if (t.dataset.act === 'pickup') { m.pickups[t.dataset.g][t.dataset.d] = t.value; commit(); }
});
document.addEventListener('input', ev => { const t = ev.target; if (t.dataset.act === 'notes') { meeting().notes = t.value; persist(); } });
document.addEventListener('submit', ev => {
  const f = ev.target; if (f.closest('dialog')) return; ev.preventDefault();
  const m = meeting(), fd = new FormData(f);
  if (f.dataset.form === 'prayer' && fd.get('p').trim()) { m.prayers.push(fd.get('p').trim()); commit(); $('[data-form=prayer] input')?.focus(); }
  if (f.dataset.form === 'look' && fd.get('t').trim()) { S.lookahead.push({ id: M.uid(), title: fd.get('t').trim(), date: fd.get('d') || '' }); commit(); }
});
init();
