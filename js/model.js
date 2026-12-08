// Data model, dates, routines, import and conflict rules. No DOM here.

export const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* ---------- Dates (all local, "YYYY-MM-DD") ---------- */
export const pad = n => String(n).padStart(2, '0');
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
export const isoDow = s => ((parse(s).getDay() + 6) % 7) + 1; // Mon=1..Sun=7
export const mondayOf = s => addDays(s, 1 - isoDow(s));
export const today = () => ymd(new Date());
export const fmtShort = s => { const d = parse(s); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; };
export const weekLabel = ws => {
  const a = parse(ws), b = parse(addDays(ws, 6));
  return a.getMonth() === b.getMonth()
    ? `${MONTHS[a.getMonth()]} ${a.getDate()} to ${b.getDate()}`
    : `${MONTHS[a.getMonth()]} ${a.getDate()} to ${MONTHS[b.getMonth()]} ${b.getDate()}`;
};
export const fmtTime = t => {
  if (!t) return '';
  let [h, m] = t.split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
  return `${h}:${pad(m)} ${ap}`;
};
export const fmtRange = (a, b) => {
  if (!a) return 'All Day';
  if (!b) return fmtTime(a);
  const A = fmtTime(a), B = fmtTime(b);
  return A.slice(-2) === B.slice(-2) ? `${A.slice(0, -3)} to ${B}` : `${A} to ${B}`;
};
const mins = t => { if (!t) return null; const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const uid = () => Math.random().toString(36).slice(2, 10);
export const joinDays = arr => arr.length < 2 ? arr.join('') : arr.slice(0, -1).join(', ') + ' and ' + arr[arr.length - 1];

/* ---------- Seed ----------
   Family details live in data/family-seed.json, which is never committed (see .gitignore).
   Without it the app starts as a blank family that can be set up in the app. */
export function seedState(seed = {}) {
  return {
    version: 1,
    familyName: seed.familyName || 'Family Meeting',
    settings: { kidsPickupTime: '15:00', targetMinutes: 30, adults: ['Parent 1', 'Parent 2'], ...(seed.settings || {}) },
    people: seed.people || [{ name: 'Parent 1', role: 'adult' }, { name: 'Parent 2', role: 'adult' }, { name: 'Family', role: 'group' }],
    places: seed.places || [],
    routines: seed.routines || [],
    favorites: seed.favorites || { meals: [], staples: [] },
    pickupDefaults: seed.pickupDefaults || { kids: {}, second: {} },
    lookahead: [],
    meetings: {}
  };
}

/* ---------- Meetings ---------- */
const blankPickups = () => ({ kids: { 1: '', 2: '', 3: '', 4: '', 5: '' }, second: { 1: '', 2: '', 3: '', 4: '', 5: '' } });

export function newMeeting(state, weekStart, mode) {
  const m = {
    weekStart, status: 'draft', source: mode, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    startedAt: null, stepsDone: [], events: [], pickups: blankPickups(), prayers: [], meals: [], shopping: [],
    moneyNotes: '', notes: '', dismissed: []
  };
  if (mode === 'copy') {
    const prev = previousMeeting(state, weekStart);
    if (prev) {
      const shift = Math.round((parse(weekStart) - parse(prev.weekStart)) / 864e5);
      m.events = prev.events.filter(e => e.include).map(e => ({ ...e, id: uid(), date: addDays(e.date, shift) }));
      m.pickups = JSON.parse(JSON.stringify(prev.pickups));
      m.prayers = [...prev.prayers];
      return m;
    }
  }
  m.events = eventsFromRoutines(state, weekStart);
  for (const g of ['kids', 'second']) for (let d = 1; d <= 5; d++) m.pickups[g][d] = state.pickupDefaults[g]?.[d] || '';
  const prev = previousMeeting(state, weekStart);
  if (prev) m.prayers = [...prev.prayers];
  return m;
}

export function previousMeeting(state, weekStart) {
  const keys = Object.keys(state.meetings).filter(k => k < weekStart).sort();
  return keys.length ? state.meetings[keys[keys.length - 1]] : null;
}

export function inSeason(r, date) {
  return (!r.from || date >= r.from) && (!r.to || date <= r.to);
}

export function eventsFromRoutines(state, weekStart) {
  const out = [];
  for (const r of state.routines) {
    if (!r.active) continue;
    for (const d of r.days) {
      const date = addDays(weekStart, d - 1);
      if (!inSeason(r, date)) continue;
      out.push(eventFromRoutine(r, date));
    }
  }
  return sortEvents(out);
}

export const eventFromRoutine = (r, date) => ({
  id: uid(), routineId: r.id, who: r.who, title: r.title, place: r.place || '', date,
  start: r.start || '', end: r.end || '', include: true, ride: r.ride || ''
});

export const sortEvents = evs => evs.sort((a, b) => (a.date + (a.start || '00:00')).localeCompare(b.date + (b.start || '00:00')));

/* ---------- Import from the old ChatGPT site ---------- */
export function importLegacy(state, legacy) {
  const byWeek = {};
  for (const lm of legacy.meetings || []) {
    const d = lm.data || {};
    const score = (d.activities || []).filter(a => a.activity).length + (d.meals || []).length + (d.shopping || []).length;
    const prev = byWeek[lm.weekStart];
    if (!prev || score > prev.score) byWeek[lm.weekStart] = { lm, score }; // drops the empty Aug 31 duplicate
  }
  let count = 0;
  for (const { lm } of Object.values(byWeek)) {
    const d = lm.data || {};
    const ws = mondayOf(lm.weekStart);
    if (state.meetings[ws]) continue;
    const m = {
      weekStart: ws, status: 'done', source: 'imported', createdAt: lm.createdAt, updatedAt: lm.createdAt, startedAt: null,
      stepsDone: [], dismissed: [], pickups: blankPickups(),
      events: sortEvents((d.activities || []).filter(a => a.activity && a.day).map(a => ({
        id: a.id || uid(), routineId: null, who: a.person || 'Family', title: a.activity, place: a.location || '',
        date: addDays(ws, DAY_NAMES.indexOf(a.day)), start: a.allDay ? '' : (a.time || ''), end: a.allDay ? '' : (a.endTime || ''),
        include: true, ride: ''
      }))),
      prayers: (d.prayers || []).filter(Boolean),
      meals: (d.meals || []).filter(x => x.name).map(x => ({ id: x.id || uid(), name: x.name, cook: x.cook || '', day: null })),
      shopping: (d.shopping || []).filter(x => x.name).map(x => ({ id: x.id || uid(), name: x.name, qty: x.quantity || '' })),
      moneyNotes: (d.financial || '').trim(), notes: (d.notes || '').trim()
    };
    { const src = { kids: 'kids', second: Object.keys(d.pickups || {}).find(k => k !== 'kids') }; for (const g of ['kids', 'second']) DAY_NAMES.slice(0, 5).forEach((n, i) => { m.pickups[g][i + 1] = d.pickups?.[src[g]]?.[n]?.person || ''; }); }
    state.meetings[ws] = m; count++;
  }
  state.importedLegacy = true;
  return count;
}

/* ---------- Needs Attention (conflict and coverage rules) ---------- */
const overlaps = (a, b) => a.start && b.start && mins(a.start) < mins(b.end || b.start) && mins(b.start) < mins(a.end || a.start);
const covers = (e, t) => e.start && e.end && mins(e.start) <= mins(t) && mins(t) < mins(e.end);

export function findIssues(state, m) {
  const issues = [];
  const evs = m.events.filter(e => e.include);
  const dismissed = new Set(m.dismissed);
  const adults = state.settings.adults;

  // 1. Same person double-booked
  for (let i = 0; i < evs.length; i++) for (let j = i + 1; j < evs.length; j++) {
    const a = evs[i], b = evs[j];
    if (a.who === b.who && a.date === b.date && overlaps(a, b)) {
      const key = `dbl-${a.id}-${b.id}`;
      if (!dismissed.has(key)) issues.push({ kind: 'bad', label: 'Double-Booked', keys: [key],
        text: `${a.who} has ${a.title} and ${b.title} at the same time on ${DAY_SHORT[isoDow(a.date) - 1]}.` });
    }
  }

  // 2. Kids pickup vs that person's own events
  const t = state.settings.kidsPickupTime;
  const groups = {};
  for (let d = 1; d <= 5; d++) {
    const who = m.pickups.kids[d]; if (!who) continue;
    const date = addDays(m.weekStart, d - 1);
    const clash = evs.find(e => e.who === who && e.date === date && covers(e, t));
    const key = `pick-${who}-${date}`;
    if (clash && !dismissed.has(key)) {
      const g = `${who}|${clash.title}`;
      (groups[g] ||= { who, ev: clash, days: [], keys: [] });
      groups[g].days.push(d); groups[g].keys.push(key);
    }
  }
  for (const g of Object.values(groups)) {
    const other = adults.find(a => a !== g.who && !g.days.some(d => evs.find(e => e.who === a && e.date === addDays(m.weekStart, d - 1) && covers(e, t))));
    issues.push({ kind: 'warn', label: 'Pickup Conflict', keys: g.keys, move: other ? { to: other, days: g.days } : null,
      text: `${g.who} has kids pickup ${joinDays(g.days.map(d => DAY_SHORT[d - 1]))} at ${fmtTime(t)} but is at ${g.ev.title}${g.ev.place ? ' (' + g.ev.place + ')' : ''} until ${fmtTime(g.ev.end)}.` });
  }

  // 3. Events for someone who needs a ride, with no driver
  const needsRide = new Set(state.people.filter(p => p.needsRide).map(p => p.name));
  const rideGroups = {};
  for (const e of evs) {
    if (!needsRide.has(e.who) || e.ride) continue;
    const key = `ride-${e.id}`; if (dismissed.has(key)) continue;
    const g = `${e.who}|${e.title}`;
    (rideGroups[g] ||= { e, days: [], keys: [], ids: [] });
    rideGroups[g].days.push(DAY_SHORT[isoDow(e.date) - 1]); rideGroups[g].keys.push(key); rideGroups[g].ids.push(e.id);
  }
  for (const g of Object.values(rideGroups)) issues.push({ kind: 'bad', label: 'No Driver', keys: g.keys, ride: g.ids,
    text: `${g.e.who}'s ${g.e.title} (${joinDays(g.days)}, ${fmtRange(g.e.start, g.e.end)}) has no ride assigned.` });

  // 4. Both adults out in the evening at the same time
  for (let d = 1; d <= 7; d++) {
    const date = addDays(m.weekStart, d - 1);
    const a = evs.filter(e => e.who === adults[0] && e.date === date && e.end && mins(e.end) > 17 * 60);
    const b = evs.filter(e => e.who === adults[1] && e.date === date && e.end && mins(e.end) > 17 * 60);
    const hit = a.find(x => b.some(y => overlaps(x, y)));
    const key = `home-${date}`;
    if (hit && !dismissed.has(key)) issues.push({ kind: 'warn', label: 'No Adult Home', keys: [key],
      text: `${adults[0]} and ${adults[1]} are both out ${DAY_SHORT[d - 1]} evening. Who is with the kids?` });
  }
  return issues;
}

/* ---------- Look-Ahead ---------- */
function thanksgiving(y) { const d = new Date(y, 10, 1); const off = (4 - d.getDay() + 7) % 7; return ymd(new Date(y, 10, 1 + off + 21)); }
export function holidays(fromYmd, toYmd) {
  const out = [];
  const y0 = parse(fromYmd).getFullYear();
  for (const y of [y0, y0 + 1]) {
    out.push(['New Year\'s Day', `${y}-01-01`], ['Valentine\'s Day', `${y}-02-14`], ['Independence Day', `${y}-07-04`],
      ['Halloween', `${y}-10-31`], ['Thanksgiving', thanksgiving(y)], ['Christmas Eve', `${y}-12-24`], ['Christmas Day', `${y}-12-25`], ['New Year\'s Eve', `${y}-12-31`]);
  }
  return out.filter(([, d]) => d >= fromYmd && d <= toYmd).map(([title, date]) => ({ id: 'h-' + date, title, date, auto: true }));
}

/* ---------- Storage (local now; Supabase sync comes with hosting) ---------- */
const KEY = 'family-meeting.v1';
export function load() {
  try { const s = localStorage.getItem(KEY); return s ? JSON.parse(s) : null; } catch { return null; }
}
let timer;
export function save(state) {
  clearTimeout(timer);
  timer = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full or blocked */ } }, 250);
}
