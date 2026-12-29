// ================================================================
// Partner Hours — the analytics maths, kept pure (no React, no network) so it
// can be checked on its own. Input is what GET /partner-attendance sends:
// one row per partner per day that has sessions,
//   { userId, name, date, sessions: [{ id, punchIn, punchOut, minutes, missingOut, editedBy, note }], meetings: [{ addedMinutes }] }
// A meeting adds only the time the partner was not punched in for; a forgotten punch out counts 0.
// with office-local date-times ("2026-11-30T10:05:00+05:30"). Dates are YYYY-MM-DD.
// ================================================================
const pad = n => String(n).padStart(2, '0');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const parse = date => { const [y, m, d] = String(date).split('-').map(Number); return new Date(y, m - 1, d); };
const iso = x => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && iso(parse(v)) === v;

export const MAX_RANGE_DAYS = 400;   // the server refuses a longer range
export const validDate = isDate;
export function addDays(date, n) { const x = parse(date); x.setDate(x.getDate() + n); return iso(x); }
export const daysInRange = (from, to) => Math.round((parse(to) - parse(from)) / 86400000) + 1;
// The Monday of the week `date` is in (weeks run Monday–Sunday)
export const weekStart = date => addDays(date, -((parse(date).getDay() + 6) % 7));
export const monthStart = date => `${String(date).slice(0, 7)}-01`;
export function monthEnd(date) { const x = parse(date); return iso(new Date(x.getFullYear(), x.getMonth() + 1, 0)); }
function shiftMonthStart(date, by) { const x = parse(date); return iso(new Date(x.getFullYear(), x.getMonth() + by, 1)); }

// ── Wording ──────────────────────────────────────────────────────
// 455 → "7h 35m", 0 → "0h"
export function fmtHours(mins) {
  const m = Math.max(0, Math.round(+mins || 0));
  if (!m) return '0h';
  const h = Math.floor(m / 60), r = m % 60;
  return h && r ? `${h}h ${r}m` : h ? `${h}h` : `${r}m`;
}
// minutes after midnight → "10:05 am"; null → "—"
export function fmtTimeOfDay(mins) {
  if (mins == null || Number.isNaN(+mins)) return '—';
  const m = Math.round(+mins), h = Math.floor(m / 60) % 24;
  return `${h % 12 || 12}:${pad(m % 60)} ${h < 12 ? 'am' : 'pm'}`;
}
// "24 Nov" · "Mon 24 Nov" · "Nov 2026"
export const dayShort = date => { const x = parse(date); return `${x.getDate()} ${MON[x.getMonth()]}`; };
export const dayLabel = date => `${DOW[parse(date).getDay()]} ${dayShort(date)}`;
export const monthShort = date => { const x = parse(date); return `${MON[x.getMonth()]} ${x.getFullYear()}`; };
// "24–30 Nov" · "28 Nov – 4 Dec" · "29 Dec 2025 – 4 Jan 2026" · "30 Nov" for a single day
export function spanLabel(from, to) {
  if (from === to) return dayShort(from);
  const a = parse(from), b = parse(to);
  if (a.getFullYear() !== b.getFullYear()) return `${dayShort(from)} ${a.getFullYear()} – ${dayShort(to)} ${b.getFullYear()}`;
  if (a.getMonth() !== b.getMonth()) return `${dayShort(from)} – ${dayShort(to)}`;
  return `${a.getDate()}–${b.getDate()} ${MON[a.getMonth()]}`;
}

// ── Ranges ───────────────────────────────────────────────────────
export const PRESETS = [
  ['today', 'Today'], ['thisWeek', 'This week'], ['lastWeek', 'Last week'],
  ['thisMonth', 'This month'], ['lastMonth', 'Last month'], ['last3', 'Last 3 months'],
];
// A preset never runs past `today`: there is nothing to count in the future.
export function presetRange(key, today) {
  const week = weekStart(today);
  switch (key) {
    case 'today': return { from: today, to: today };
    case 'thisWeek': return { from: week, to: today };
    case 'lastWeek': return { from: addDays(week, -7), to: addDays(week, -1) };
    case 'lastMonth': { const from = shiftMonthStart(today, -1); return { from, to: monthEnd(from) }; }
    case 'last3': return { from: shiftMonthStart(today, -2), to: today };   // this month and the two before it
    default: return { from: monthStart(today), to: today };                 // thisMonth
  }
}

// Why a start/end pair cannot be used, or '' when it can.
export function rangeProblem(from, to) {
  if (!isDate(from) || !isDate(to)) return 'Pick a start date and an end date.';
  if (to < from) return 'The end date is before the start date.';
  if (daysInRange(from, to) > MAX_RANGE_DAYS) return `Pick ${MAX_RANGE_DAYS} days or fewer.`;
  return '';
}

// The periods a range breaks into, oldest first. A week or month that straddles the range is cut
// to it, and `cut` says so.  group: 'day' | 'week' | 'month'
export function periodsOf(from, to, group) {
  const out = [];
  if (!isDate(from) || !isDate(to) || to < from) return out;
  if (group === 'day') {
    for (let d = from; d <= to; d = addDays(d, 1)) out.push({ key: d, from: d, to: d, label: dayLabel(d), short: dayShort(d), cut: false });
    return out;
  }
  let start = group === 'week' ? weekStart(from) : monthStart(from);
  while (start <= to) {
    const end = group === 'week' ? addDays(start, 6) : monthEnd(start);
    const a = start < from ? from : start, b = end > to ? to : end;
    const cut = a !== start || b !== end;
    const label = group === 'week' ? spanLabel(a, b) : monthShort(start);
    out.push({ key: start, from: a, to: b, label, short: group === 'week' ? label : monthShort(start).replace(/ \d{2}(\d{2})$/, ' ’$1'), cut });
    start = addDays(end, 1);
  }
  return out;
}

// "19:00", "01:00" → 360: a time at or before the first is on the next day
export function minutesBetween(from, to) {
  const m = v => +v.slice(0, 2) * 60 + +v.slice(3, 5);
  return (m(to) - m(from) + 1440) % 1440 || 1440;
}

// ── Sessions ─────────────────────────────────────────────────────
// Minutes after midnight of an office-local date-time ("…T10:05:00+05:30" → 605)
export function minuteOfDay(v) {
  const m = /T(\d{2}):(\d{2})/.exec(String(v || ''));
  return m ? +m[1] * 60 + +m[2] : null;
}
// A closed session is what the server counted; an open one runs up to `now` (ms).
export function sessionMinutes(s, now) {
  if (s?.missingOut) return 0;
  if (s?.punchOut && s.minutes != null) return Math.max(0, +s.minutes || 0);
  const start = new Date(s?.punchIn).getTime();
  const end = s?.punchOut ? new Date(s.punchOut).getTime() : now ?? Date.now();
  return Number.isNaN(start) || Number.isNaN(end) ? 0 : Math.max(0, Math.floor((end - start) / 60000));
}

const emptyStats = () => ({ minutes: 0, daysPresent: 0, sessions: 0, inSum: 0, inN: 0, outSum: 0, outN: 0, longest: null });
function addDay(st, d) {
  st.minutes += d.minutes; st.daysPresent += 1; st.sessions += d.sessions;
  if (d.firstIn != null) { st.inSum += d.firstIn; st.inN += 1; }
  if (d.lastOut != null) { st.outSum += d.lastOut; st.outN += 1; }
  if (!st.longest || d.minutes > st.longest.minutes) st.longest = { date: d.date, minutes: d.minutes, userId: d.userId, name: d.name };
}
const finish = st => ({
  minutes: st.minutes, daysPresent: st.daysPresent, sessions: st.sessions, longest: st.longest,
  avgPerDay: st.daysPresent ? st.minutes / st.daysPresent : 0,       // minutes per day present
  avgIn: st.inN ? st.inSum / st.inN : null,                          // minutes after midnight
  avgOut: st.outN ? st.outSum / st.outN : null,
});

// Everything the page shows for a range.
//   days     the rows from the server (any range; rows outside from–to are ignored)
//   partners [{ userId, name }] — everyone who should get a column, even with no hours
//   userId   one partner only, or '' / null for everyone
//   now      the server clock in ms, for sessions that are still open
// → { people, periods: [{ …period, byPartner: { id: minutes }, handBy: { id: [who entered by hand] }, total, daysPresent, sessions }],
//     byPartner: { id: stats }, all: stats + { distinctDays }, sessions: [flat, newest first] }
// stats = { minutes, daysPresent, sessions, avgPerDay, avgIn, avgOut, longest: { date, minutes, userId, name } }
export function analyse(days, { from, to, group = 'day', partners = [], userId = '', now } = {}) {
  const one = userId ? String(userId) : '';
  const names = new Map(partners.map(p => [String(p.userId), p.name]));
  const rows = [];
  for (const d of days || []) {
    const id = String(d.userId);
    if (!d?.date || d.date < from || d.date > to || (one && id !== one)) continue;
    const list = (d.sessions || []).filter(s => s?.punchIn);
    const meetings = d.meetings || [];
    if (!list.length && !meetings.length) continue;
    if (!names.has(id)) names.set(id, d.name || 'Partner');
    const open = list.some(s => !s.punchOut && !s.missingOut);
    const ins = list.map(s => minuteOfDay(s.punchIn)).filter(v => v != null);
    const outs = list.map(s => minuteOfDay(s.punchOut)).filter(v => v != null);
    rows.push({
      userId: id, name: names.get(id), date: d.date, sessions: list.length, open, list,
      hand: [...new Set(list.map(s => s.editedBy).filter(Boolean))],   // who entered or changed a session by hand
      minutes: list.reduce((sum, s) => sum + sessionMinutes(s, now), 0) + meetings.reduce((sum, m) => sum + (m.addedMinutes || 0), 0),
      firstIn: ins.length ? Math.min(...ins) : null,
      lastOut: !open && outs.length ? Math.max(...outs) : null,     // still in: the day has no out time yet
    });
  }
  const people = [...names].filter(([id]) => !one || id === one).map(([id, name]) => ({ userId: id, name }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));

  const periods = periodsOf(from, to, group).map(p => ({ ...p, byPartner: {}, handBy: {}, total: 0, daysPresent: 0, sessions: 0 }));
  const keyOf = date => (group === 'day' ? date : group === 'week' ? weekStart(date) : monthStart(date));
  const byKey = new Map(periods.map(p => [p.key, p]));
  const stats = new Map(people.map(p => [p.userId, emptyStats()]));
  const all = emptyStats();
  const dates = new Set();
  for (const r of rows) {
    const p = byKey.get(keyOf(r.date));
    if (p) {
      p.byPartner[r.userId] = (p.byPartner[r.userId] || 0) + r.minutes; p.total += r.minutes; p.daysPresent += 1; p.sessions += r.sessions;
      if (r.hand.length) p.handBy[r.userId] = [...new Set([...(p.handBy[r.userId] || []), ...r.hand])];
    }
    addDay(stats.get(r.userId), r); addDay(all, r); dates.add(r.date);
  }
  const sessions = rows.flatMap(r => r.list.map(s => ({ ...s, userId: r.userId, name: r.name, date: r.date, open: !s.punchOut && !s.missingOut, minutes: sessionMinutes(s, now) })))
    .sort((a, b) => (a.date === b.date ? String(b.punchIn).localeCompare(String(a.punchIn)) : b.date.localeCompare(a.date)));
  return {
    people, periods, sessions,
    byPartner: Object.fromEntries([...stats].map(([id, st]) => [id, finish(st)])),
    all: { ...finish(all), distinctDays: dates.size },
  };
}

// ── The table (also what "Download CSV" saves) ───────────────────
// Everyone: one column per partner plus a total. One partner: their hours, days present and sessions.
// → { head: [..], rows: [[..]], foot: [..] } of ready-to-show text; `skipEmpty` leaves out periods with no hours.
// Hours that include a session entered by hand are marked: `hand` runs parallel to `rows` (per cell, who
// entered it by hand, or ''), and `handCol` is the same per row in words — the CSV's last column.
export function hoursTable(result, { group = 'day', skipEmpty = false, newestFirst = true } = {}) {
  const { people, periods, byPartner, all } = result;
  const single = people.length === 1;
  const first = group === 'day' ? 'Day' : group === 'week' ? 'Week' : 'Month';
  const kept = periods.filter(p => !skipEmpty || p.total > 0 || p.sessions > 0);
  const ordered = newestFirst ? [...kept].reverse() : kept;
  const cell = (m, was) => (m || was ? fmtHours(m) : '—');
  const who = list => (list || []).join(', ');
  const allWho = p => who([...new Set(Object.values(p.handBy || {}).flat())]);
  if (single) {
    const id = people[0].userId, st = byPartner[id];
    // by day, "days present" would be 1 on every row, so that column is left out
    const cols = group === 'day' ? [] : [['Days present', p => p.daysPresent, st?.daysPresent]];
    cols.push(['Sessions', p => p.sessions, st?.sessions]);
    return {
      head: [first, 'Hours', ...cols.map(c => c[0])],
      rows: ordered.map(p => [p.label, cell(p.byPartner[id], p.sessions), ...cols.map(c => String(c[1](p)))]),
      foot: ['Total', fmtHours(st?.minutes), ...cols.map(c => String(c[2] || 0))],
      hand: ordered.map(p => ['', who(p.handBy?.[id]), ...cols.map(() => '')]),
      handCol: ordered.map(p => who(p.handBy?.[id])),
    };
  }
  return {
    head: [first, ...people.map(p => p.name), 'Total'],
    rows: ordered.map(p => [p.label, ...people.map(x => cell(p.byPartner[x.userId], x.userId in p.byPartner)), cell(p.total, p.sessions)]),
    foot: ['Total', ...people.map(x => fmtHours(byPartner[x.userId]?.minutes)), fmtHours(all.minutes)],
    hand: ordered.map(p => ['', ...people.map(x => who(p.handBy?.[x.userId])), allWho(p)]),
    handCol: ordered.map(p => people.filter(x => p.handBy?.[x.userId]?.length).map(x => `${x.name} (by ${who(p.handBy[x.userId])})`).join('; ')),
  };
}
const csvCell = v => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const HAND_COLUMN = 'Entered by hand (by whom)';
export const tableCsv = table => [
  [...table.head, HAND_COLUMN],
  ...table.rows.map((r, i) => [...r, table.handCol?.[i] || '']),
  [...table.foot, ''],
].map(r => r.map(csvCell).join(',')).join('\r\n');
