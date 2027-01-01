// Partner Hours. A partner comes and goes at any time on any day and may punch in and out several
// times a day; every in → out is a session and its hours count.
//   This month        each partner against their target with a health score, the time they were in
//                     together, one day drawn as a timeline, and the meetings
//   Hours & sessions  the hours by day / week / month for any dates, and the sessions themselves
// A missed punch in is never added. The super admin (a separate login, not a partner) sets a
// forgotten punch out, adds meetings and sets the targets; a partner asks for a punch out they
// forgot. Every session set by hand carries the "By hand" mark with who did it.
// Only a record of who was in when — it never reaches payroll.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  RiAddLine, RiCalendarCheckLine, RiDeleteBinLine, RiDownload2Line, RiFileList3Line, RiHistoryLine, RiHourglassLine, RiInformationLine,
  RiLoginBoxLine, RiLoginCircleLine, RiLogoutBoxRLine, RiLogoutCircleRLine, RiPencilLine, RiTargetLine, RiTeamLine, RiTimeLine, RiTrophyLine,
} from '@remixicon/react';
import Header from '../components/layout/Header';
import Badge from '../components/ui/Badge';
import Modal from '../components/ui/Modal';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import Kpis from '../components/crm/Kpis';
import { IbcsCard } from '../components/charts/ibcs';
import StackedHours from '../components/charts/StackedHours';
import { Chips, EmptyPanel, ErrorPanel, Field, SkeletonRows, useToast } from '../components/ui/kit';
import { MonthNav, Notice, TabBar } from '../components/hr/parts';
import { ByHandBadge, ByHandLegend, ByHandMark } from '../components/hr/ByHand';
import { PartnerScoreboard, TogetherHours, DayTimeline } from '../components/hr/PartnerMonth';
import { PunchOutForm, MeetingForm, TargetsForm } from '../components/hr/PartnerForms';
import { useAuth } from '../contexts/AuthContext';
import {
  partnerAttendanceAPI, partnerFixAPI, partnerMyStatus, partnerOtherStatus, partnerSessionMinutes, fmtTime, toHM, todayIST,
  partnerMinusText, partnerOpenSession, sessionByHand, partnerDayByHand, partnerDayHandText,
} from '../lib/hr';
import {
  PRESETS, presetRange, rangeProblem, analyse, hoursTable, tableCsv, fmtHours, fmtTimeOfDay, dayLabel, spanLabel, daysInRange, monthEnd,
} from '../lib/partnerHours';
import { DeviceGate, DeviceLine, usePunchDevice } from '../components/hr/usePunchDevice';
import MinusTimeDialog from '../components/hr/MinusTimeDialog';
import WorkLogDialog from '../components/work/WorkLogDialog';
import WorkAnalytics from '../components/work/WorkAnalytics';
import './HR.css';
import './PartnerHours.css';

// One colour per partner, in name order, so a partner keeps their colour whatever the filter.
const SERIES = ['var(--color-blue-500)', 'var(--color-orange-500)', 'var(--color-teal-500)', 'var(--color-purple-500)',
  'var(--color-pink-500)', 'var(--color-yellow-500)', 'var(--color-sky-500)', 'var(--color-green-500)'];
const GROUPS = [['day', 'Day'], ['week', 'Week'], ['month', 'Month']];
const GROUP_WORD = { day: 'day', week: 'week', month: 'month' };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ── 1. My punch card ──────────────────────────────────────────────
function PunchCard({ data, now, busy, onPunch, dev, onSetUp }) {
  const mine = data.mine;
  const status = partnerMyStatus(mine, now);
  const others = (data.partners || []).filter(p => String(p.userId) !== String(mine?.userId));
  const sessions = mine?.sessions || [];
  return (
    <section className="mac-card ph-punch" aria-label="My punch card">
      <div className="ph-punch-me">
        <span className={`pp-icon ${status.state === 'in' ? 'in' : status.state === 'out' ? 'done' : ''}`}><RiTimeLine size={22} aria-hidden="true" /></span>
        <div className="ph-punch-text">
          <span className="pp-label">My day <ByHandBadge hand={partnerDayByHand(mine)} showBy /></span>
          <strong className="ph-punch-status" aria-live="polite">{status.text}</strong>
          {status.sub && <span className="faint ph-punch-sub">{status.sub}</span>}
        </div>
        <DeviceGate dev={dev} className="ph-punch-btn" onSetUp={onSetUp} />
        {(dev.state === 'ready' || dev.state === 'off' || dev.state === 'loading') && (
          <button type="button" className={`mac-btn ${status.state === 'in' ? 'mac-btn-secondary' : 'mac-btn-primary'} ph-punch-btn`} onClick={onPunch} disabled={busy || dev.state === 'loading'}>
            {status.state === 'in' ? <RiLogoutBoxRLine size={20} aria-hidden="true" /> : <RiLoginBoxLine size={20} aria-hidden="true" />}
            {busy ? 'Saving…' : status.state === 'in' ? 'Punch out' : 'Punch in'}
          </button>
        )}
      </div>
      <DeviceLine dev={dev} />
      {sessions.length > 0 && (
        <ul className="ph-chips" aria-label="My sessions today">
          {sessions.map(s => (
            <li key={s.id} className={`ph-chip ${s.punchOut ? '' : 'is-open'} ${sessionByHand(s) ? 'is-hand' : ''}`}>
              {toHM(s.punchIn)}–{s.punchOut ? toHM(s.punchOut) : 'now'}<b title={partnerMinusText(s) || undefined}>{fmtHours(partnerSessionMinutes(s, now))}</b>
              <ByHandMark hand={sessionByHand(s)} />
            </li>
          ))}
        </ul>
      )}
      <div className="ph-others">
        <span className="pp-label">Other partners now</span>
        {others.length === 0 ? <span className="faint pp-sub">No other partners</span> : <PartnersNow partners={others} now={now} />}
      </div>
    </section>
  );
}

// Each partner's status now. A partner whose hours today include a by-hand session carries the pencil.
function PartnersNow({ partners, now }) {
  return (
    <ul className="ph-others-list">
      {partners.map(p => {
        const st = partnerOtherStatus(p, now);
        return (
          <li key={p.userId}>
            <span className={`hr-dot ${st.state === 'in' ? 'good' : 'mute'}`} aria-hidden="true" />
            <span className="cell-main">{p.name}</span>
            <ByHandMark hand={partnerDayByHand(p)} label={`${p.name}: ${partnerDayHandText(p)}`} />
            <span className="pp-times">{st.text}</span>
          </li>
        );
      })}
    </ul>
  );
}

// The super admin is not a partner: no day of its own and nothing to punch. It sees who is in now.
function PartnersNowCard({ data, now }) {
  const partners = data.partners || [];
  const inNow = partners.filter(p => partnerOtherStatus(p, now).state === 'in').length;
  return (
    <section className="mac-card ph-punch" aria-label="Partners now">
      <div className="ph-punch-me">
        <span className={`pp-icon ${inNow ? 'in' : ''}`}><RiTeamLine size={22} aria-hidden="true" /></span>
        <div className="ph-punch-text">
          <span className="pp-label">Partners now</span>
          <strong className="ph-punch-status" aria-live="polite">{partners.length === 0 ? 'No partners yet' : `${inNow} of ${partners.length} in`}</strong>
          <span className="faint ph-punch-sub">Partners punch for themselves. You set forgotten punch outs, meetings and targets below.</span>
        </div>
      </div>
      {partners.length > 0 && <div className="ph-others"><PartnersNow partners={partners} now={now} /></div>}
    </section>
  );
}

// ── This month ───────────────────────────────────────────────────
function MonthView({ month, thisMonth, today, onMonth, data, days, error, onRetry, colors, now, canEdit, onTargets, onMeeting, onRemoveMeeting }) {
  const last = month === thisMonth ? today : monthEnd(`${month}-01`);
  const [picked, setPicked] = useState('');
  const date = picked.slice(0, 7) === month && picked <= last ? picked : last;
  return (
    <>
      <div className="hr-head-row">
        <MonthNav month={month} max={thisMonth} onChange={onMonth} />
        {canEdit && <div className="hr-actions">
          {month === thisMonth && <button type="button" className="mac-btn mac-btn-secondary" onClick={onTargets} disabled={!data}><RiTargetLine size={16} aria-hidden="true" />Set targets</button>}
          <button type="button" className="mac-btn mac-btn-primary" onClick={onMeeting} disabled={!data}><RiAddLine size={16} aria-hidden="true" />Add meeting</button>
        </div>}
      </div>
      {error ? <ErrorPanel title="Could not load the month" error={error} onRetry={onRetry} /> : !data || !days ? <SkeletonRows rows={6} /> : (
        <>
          <section className="mac-card hr-card" aria-label="Hours and health">
            <div className="hr-head-row">
              <h2 className="section-title">Hours and health</h2>
              {data.daysLeft > 0 && <span className="hr-note pm-legend">Even pace by now</span>}
            </div>
            <PartnerScoreboard data={data} />
          </section>
          <section className="mac-card hr-card" aria-label="Together">
            <div>
              <h2 className="section-title">Together</h2>
              <p className="hr-note">Time when everyone in the group was punched in from the office Wi-Fi, or in a meeting, at the same moment.</p>
            </div>
            <TogetherHours data={data} />
          </section>
          <section className="mac-card hr-card" aria-label="Day by day">
            <h2 className="section-title">Day by day</h2>
            <DayTimeline data={data} days={days} date={date} min={`${month}-01`} max={last} onDate={setPicked} colors={colors} now={now} />
          </section>
          <section className="mac-card hr-card" aria-label="Meetings">
            <h2 className="section-title">Meetings</h2>
            {data.meetings.length === 0 ? <p className="hr-note">{canEdit ? 'No meetings this month. Add one for time spent away from the punch.' : 'No meetings this month. The super admin adds them.'}</p> : (
              <ul className="home-list">
                {[...data.meetings].reverse().map(m => (
                  <li key={m.id} className="att-req">
                    <div className="att-req-main">
                      <strong>{m.title}</strong>
                      <span className="faint">{dayLabel(m.date)}, {fmtTime(m.startsAt)} – {fmtTime(m.endsAt)} ({fmtHours(m.minutes)}) · {m.names.join(', ')}</span>
                    </div>
                    {canEdit && <button type="button" className="mac-btn mac-btn-ghost ph-mini is-danger" onClick={() => onRemoveMeeting(m)} aria-label={`Delete ${m.title}, ${dayLabel(m.date)}`}><RiDeleteBinLine size={14} aria-hidden="true" />Delete</button>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </>
  );
}

// `canEdit`: the super admin. Partners read the list and ask for a punch out of their own (`onAsk`).
function SessionsList({ sessions, now, canEdit, onEdit, onDelete, myId, onAsk, waiting }) {
  const [limit, setLimit] = useState(40);
  // whole days only: a day is never cut in half by the "show more" limit
  const all = [];
  for (const s of sessions) {
    const last = all[all.length - 1];
    if (last && last.date === s.date) last.items.push(s); else all.push({ date: s.date, items: [s] });
  }
  const groups = [];
  let count = 0;
  for (const g of all) {
    if (count >= limit) break;
    groups.push(g); count += g.items.length;
  }
  return (
    <>
      <div className="ph-days">
        {groups.map(g => (
          <section key={g.date} className="ph-day" aria-label={dayLabel(g.date)}>
            <h3 className="ph-day-head"><span>{dayLabel(g.date)}</span><span className="faint">{fmtHours(g.items.reduce((sum, s) => sum + s.minutes, 0))}</span></h3>
            <ul className="ph-sessions">
              {g.items.map(s => (
                <li key={s.id} className={`ph-session ${canEdit ? '' : 'is-readonly'}`}>
                  <span className="cell-main ph-session-name">{s.name}</span>
                  <span className="ph-session-times">{fmtTime(s.punchIn)} – {s.missingOut ? <Badge color="red">no punch out</Badge> : s.open ? <Badge color="green" dot>still in</Badge> : fmtTime(s.punchOut)}</span>
                  <span className="ph-session-dur">{fmtHours(s.open ? partnerSessionMinutes(s, now) : s.minutes)}{s.open ? ' so far' : ''}</span>
                  <span className="ph-session-tags">
                    <ByHandBadge hand={sessionByHand(s)} showBy />
                    {s.officeWifi === false && <Badge color="gray">Not on office Wi-Fi</Badge>}
                    {partnerMinusText(s) && <span className="ph-session-note" title={partnerMinusText(s)}>{partnerMinusText(s)}</span>}
                    {s.note && <span className="ph-session-note" title={s.note}>“{s.note}”</span>}
                  </span>
                  {!canEdit && onAsk && String(s.userId) === String(myId) && !s.open && <span className="ph-session-actions">
                    {waiting.has(s.id) ? <Badge color="orange">Request sent</Badge> : <button type="button" className="mac-btn mac-btn-ghost ph-mini" onClick={() => onAsk(s)} aria-label={`Ask for the punch out of your session at ${fmtTime(s.punchIn)} on ${dayLabel(s.date)}`}><RiPencilLine size={14} aria-hidden="true" />{s.missingOut ? 'Ask for punch out' : 'Punch out wrong?'}</button>}
                  </span>}
                  {canEdit && <span className="ph-session-actions">
                    <button type="button" className="mac-btn mac-btn-ghost ph-mini" onClick={() => onEdit(s)} aria-label={`${s.punchOut ? 'Change' : 'Set'} the punch out of ${s.name}’s session at ${fmtTime(s.punchIn)} on ${dayLabel(s.date)}`}><RiPencilLine size={14} aria-hidden="true" />{s.punchOut ? 'Punch out' : 'Set punch out'}</button>
                    <button type="button" className="mac-btn mac-btn-ghost ph-mini is-danger" onClick={() => onDelete(s)} aria-label={`Delete ${s.name}’s session at ${fmtTime(s.punchIn)} on ${dayLabel(s.date)}`}><RiDeleteBinLine size={14} aria-hidden="true" />Delete</button>
                  </span>}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {sessions.length > count && (
        <button type="button" className="mac-btn mac-btn-secondary" style={{ alignSelf: 'center' }} onClick={() => setLimit(count + 100)}>
          Show more ({sessions.length - count} older)
        </button>
      )}
    </>
  );
}

function downloadCsv(name, text) {
  const url = URL.createObjectURL(new Blob(['﻿', text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export default function PartnerHours() {
  const toast = useToast();
  // Only the super admin sets a punch out, removes a session, adds a meeting or sets a target. It is not a partner: no punch card.
  const { isSuperAdmin, isPartner, user } = useAuth();
  const canEdit = isSuperAdmin;
  // A partner asks the partner in charge of attendance for a punch out they forgot.
  const [myFixes, setMyFixes] = useState([]);
  const [withdrawing, setWithdrawing] = useState(null);
  const loadFixes = useCallback(() => { if (isPartner) partnerFixAPI.mine().then(setMyFixes).catch(e => console.error(e)); }, [isPartner]);
  useEffect(() => { loadFixes(); }, [loadFixes]);
  // Punching out first asks what to take off (lunch, a break), then what the time went on (required);
  // the punch follows the save.
  const [minusAsk, setMinusAsk] = useState(false);
  const [minus, setMinus] = useState(null);
  const [workAsk, setWorkAsk] = useState(false);
  const [workKey, setWorkKey] = useState(0);
  // today, my day and every partner's status now — plus the server's clock
  const [data, setData] = useState(null);
  const [dataError, setDataError] = useState(null);
  const [clock, setClock] = useState({ offset: 0, now: 0 });
  const [punching, setPunching] = useState(false);
  const today = data?.mine?.date || data?.partners?.[0]?.date || todayIST();

  const [range, setRange] = useState(() => presetRange('thisMonth', todayIST()));
  const [preset, setPreset] = useState('thisMonth');          // 'custom' once the dates are typed by hand
  const [dates, setDates] = useState(range);                 // what the two date boxes hold (may be half-typed)
  const [group, setGroup] = useState('day');
  const [who, setWho] = useState('');                        // '' = everyone
  const [days, setDays] = useState(null);
  const [daysError, setDaysError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [outOf, setOutOf] = useState(null);                  // the session whose punch out is being set or asked for
  // ── the month tab ──
  const [tab, setTab] = useState('month');
  const thisMonth = today.slice(0, 7);
  const [month, setMonth] = useState(() => todayIST().slice(0, 7));
  const [monthData, setMonthData] = useState(null);          // { month, data, days }
  const [monthError, setMonthError] = useState(null);
  const [adding, setAdding] = useState('');                  // 'meeting' | 'targets'
  const [removingMeeting, setRemovingMeeting] = useState(null);
  const monthRef = useRef(month);
  const [removing, setRemoving] = useState(null);
  const rangeRef = useRef('');
  const rangeKey = `${range.from}|${range.to}`;
  useEffect(() => { rangeRef.current = rangeKey; });

  const applyToday = useCallback(d => {
    if (!d) return;
    const server = d.now ? new Date(d.now).getTime() : NaN;
    const offset = Number.isNaN(server) ? 0 : server - Date.now();
    setData(d); setDataError(null);
    setClock({ offset, now: Date.now() + offset });
  }, []);
  const loadToday = useCallback(() => partnerAttendanceAPI.today().then(applyToday).catch(e => { console.error(e); setDataError(e); }), [applyToday]);
  const loadRange = useCallback(async (from, to, { quiet = false } = {}) => {
    const key = `${from}|${to}`;
    if (!quiet) { setLoading(true); setDaysError(null); }
    try {
      const rows = await partnerAttendanceAPI.range(from, to);
      if (rangeRef.current !== key) return;
      setDays(rows); setDaysError(null);
    } catch (e) { console.error(e); if (rangeRef.current === key && !quiet) setDaysError(e); }
    if (rangeRef.current === key) setLoading(false);
  }, []);

  const loadMonth = useCallback(async m => {
    monthRef.current = m;
    try {
      const [d, rows] = await Promise.all([partnerAttendanceAPI.month(m), partnerAttendanceAPI.range(`${m}-01`, monthEnd(`${m}-01`))]);
      if (monthRef.current === m) { setMonthData({ month: m, data: d, days: rows }); setMonthError(null); }
    } catch (e) { console.error(e); if (monthRef.current === m) setMonthError(e); }
  }, []);

  useEffect(() => { loadToday(); }, [loadToday]);
  useEffect(() => { loadMonth(month); }, [month, loadMonth]);
  useEffect(() => { rangeRef.current = `${range.from}|${range.to}`; loadRange(range.from, range.to); }, [range, loadRange]);
  // The "so far" figures tick from the server's clock, without asking again.
  const offset = clock.offset;
  useEffect(() => {
    const id = setInterval(() => setClock(c => ({ ...c, now: Date.now() + offset })), 15000);
    return () => clearInterval(id);
  }, [offset]);
  // The other partners punch on their own screens: look again every minute and on coming back to the tab.
  useEffect(() => {
    const again = () => { if (document.visibilityState === 'visible') { loadToday(); loadMonth(monthRef.current); } };
    const id = setInterval(again, 60000);
    document.addEventListener('visibilitychange', again);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', again); };
  }, [loadToday, loadMonth]);

  const refresh = useCallback(() => { loadToday(); loadRange(range.from, range.to, { quiet: true }); loadMonth(monthRef.current); }, [loadToday, loadRange, loadMonth, range]);

  // Punching works only from the partner's own laptop (a passkey: Windows Hello, Touch ID).
  const dev = usePunchDevice(isPartner);
  async function setUpLaptop() {
    try { const d = await dev.setUp(); toast.success(`This laptop is set up for punching (${d?.label || 'laptop'})`); }
    catch (e) { toast.error('Could not set up this laptop', e); dev.reload(); }
  }
  function startPunch() {
    if (punching) return;
    if (data?.mine?.in) setMinusAsk(true); else punch();
  }
  async function punch(less) {
    if (punching) return;
    const wasIn = !!data?.mine?.in;
    setPunching(true);
    try {
      const d = await dev.punch(less);
      applyToday(d);
      toast.success(wasIn ? `Punched out at ${fmtTime(d?.mine?.punchOut || d?.now)}` : `Punched in at ${fmtTime(d?.now)}`);
      loadRange(range.from, range.to, { quiet: true }); loadMonth(monthRef.current);
    } catch (e) { toast.error('Could not punch', e); loadToday(); }
    setPunching(false);
  }

  // ── range controls ──
  const pickPreset = key => { const r = presetRange(key, today); setPreset(key); setRange(r); setDates(r); };
  const dateProblem = rangeProblem(dates.from, dates.to) || (dates.from > today ? 'The start date has not happened yet.' : '');
  function setDate(k, value) {
    const next = { ...dates, [k]: value };
    setDates(next); setPreset('custom');
    if (!rangeProblem(next.from, next.to) && next.from <= today && (next.from !== range.from || next.to !== range.to)) setRange(next);
  }

  // ── everything shown, worked out from the rows ──
  const partners = useMemo(() => {
    const seen = new Map();
    for (const p of data?.partners || []) seen.set(String(p.userId), p.name);
    for (const d of days || []) if (!seen.has(String(d.userId))) seen.set(String(d.userId), d.name);
    return [...seen].map(([userId, name]) => ({ userId, name })).sort((a, b) => String(a.name).localeCompare(String(b.name)))
      .map((p, i) => ({ ...p, color: SERIES[i % SERIES.length] }));
  }, [data, days]);
  const whoId = partners.some(p => p.userId === who) ? who : '';
  const result = useMemo(() => analyse(days || [], { from: range.from, to: range.to, group, partners, userId: whoId, now: clock.now || undefined }),
    [days, range, group, partners, whoId, clock.now]);
  const people = useMemo(() => result.people.map(p => ({ ...p, color: partners.find(x => x.userId === p.userId)?.color || SERIES[0] })), [result, partners]);
  const table = useMemo(() => hoursTable(result, { group, skipEmpty: group === 'day' }), [result, group]);
  const stats = whoId ? result.byPartner[whoId] : result.all;
  const whoName = whoId ? partners.find(p => p.userId === whoId)?.name || 'Partner' : 'Everyone';
  const rangeText = spanLabel(range.from, range.to);
  const anyHours = !!stats && stats.sessions > 0;

  const kpis = !stats ? [] : [
    { label: 'Total hours', value: fmtHours(stats.minutes), sub: plural(stats.sessions, 'session'), icon: RiTimeLine, tone: 'brand' },
    { label: 'Days present', value: String(whoId ? stats.daysPresent : stats.distinctDays),
      sub: whoId ? `of ${plural(daysInRange(range.from, range.to), 'day')} in the range` : `Someone was in · ${stats.daysPresent} partner-days`, icon: RiCalendarCheckLine },
    { label: 'Avg hours a day', value: stats.daysPresent ? fmtHours(stats.avgPerDay) : '—', sub: whoId ? 'On the days present' : 'Per partner, on days present', icon: RiHourglassLine },
    { label: 'Avg in time', value: fmtTimeOfDay(stats.avgIn), sub: whoId ? 'First in of the day' : 'First in, across partners', icon: RiLoginCircleLine, tone: 'good' },
    { label: 'Avg out time', value: fmtTimeOfDay(stats.avgOut), sub: whoId ? 'Last out of the day' : 'Last out, across partners', icon: RiLogoutCircleRLine, tone: 'warn' },
    { label: 'Longest day', value: stats.longest ? fmtHours(stats.longest.minutes) : '—',
      sub: stats.longest ? `${dayLabel(stats.longest.date)}${whoId ? '' : ` · ${stats.longest.name}`}` : 'No hours yet', icon: RiTrophyLine },
  ];

  function exportCsv() {
    downloadCsv(`partner-hours_${whoId ? whoName.replace(/\s+/g, '-').toLowerCase() : 'everyone'}_${range.from}_to_${range.to}_by-${group}.csv`, tableCsv(table));
    toast.success('CSV downloaded');
  }
  const colors = Object.fromEntries(partners.map(p => [p.userId, p.color]));
  const nameOf = id => partners.find(p => p.userId === String(id))?.name || 'Partner';
  const missing = data?.missingOuts || [];
  const waiting = new Set(myFixes.filter(r => r.status === 'PENDING').map(r => r.sessionId));
  async function remove() {
    await partnerAttendanceAPI.removeSession(removing.id);
    toast.success('Session deleted');
    refresh();
  }

  return (
    <div>
      <Header title="Partner Hours" subtitle="When each partner was in: by day, by week and by month" />
      <div className="page-body ph">
        {dataError && !data ? <ErrorPanel title="Could not load today" error={dataError} onRetry={loadToday} />
          : !data ? <SkeletonRows rows={2} />
          : isSuperAdmin ? <PartnersNowCard data={data} now={clock.now} />
          : <PunchCard data={data} now={clock.now} busy={punching} onPunch={startPunch} dev={dev} onSetUp={setUpLaptop} />}

        {missing.length > 0 && (
          <ul className="ph-missing" aria-label="Forgotten punch outs">
            {missing.map(s => (
              <li key={s.id}>
                <span><strong>{canEdit ? nameOf(s.userId) : 'You'} did not punch out on {dayLabel(s.date)}.</strong> In at {fmtTime(s.punchIn)}. It counts 0 hours until the punch out is set.</span>
                {waiting.has(s.id) ? <Badge color="orange">Request sent</Badge>
                  : <button type="button" className="mac-btn mac-btn-secondary" onClick={() => setOutOf({ ...s, name: nameOf(s.userId) })}>{canEdit ? 'Set punch out' : 'Ask for punch out'}</button>}
              </li>
            ))}
          </ul>
        )}

        <TabBar label="View" value={tab} onChange={setTab} tabs={[['month', 'Month'], ['hours', 'Hours and sessions']]} />

        {tab === 'month' && (
          <MonthView month={month} thisMonth={thisMonth} today={today} onMonth={m => { setMonth(m); setMonthError(null); }}
            data={monthData?.month === month ? monthData.data : null} days={monthData?.month === month ? monthData.days : null}
            error={monthData?.month === month ? null : monthError} onRetry={() => { setMonthError(null); loadMonth(month); }}
            colors={colors} now={clock.now} canEdit={canEdit} onTargets={() => setAdding('targets')} onMeeting={() => setAdding('meeting')} onRemoveMeeting={setRemovingMeeting} />
        )}

        {tab === 'hours' && <>
        <section className="mac-card ph-controls" aria-label="Range">
          <Chips label="Range" value={preset} onChange={pickPreset} options={PRESETS.map(([value, label]) => ({ value, label }))} />
          <div className="ph-controls-row">
            <Field label="Start date">
              {id => <input id={id} className="mac-input" type="date" max={today} value={dates.from} onChange={e => setDate('from', e.target.value)} />}
            </Field>
            <Field label="End date">
              {id => <input id={id} className="mac-input" type="date" min={dates.from || undefined} value={dates.to} onChange={e => setDate('to', e.target.value)} />}
            </Field>
            <Field label="Partner">
              {id => (
                <select id={id} className="mac-select" value={whoId} onChange={e => setWho(e.target.value)}>
                  <option value="">Everyone</option>
                  {partners.map(p => <option key={p.userId} value={p.userId}>{p.name}</option>)}
                </select>
              )}
            </Field>
            <div className="field">
              <span className="field-label" id="ph-group-label">Group by</span>
              <TabBar label="Group by" value={group} onChange={setGroup} tabs={GROUPS} />
            </div>
          </div>
          {dateProblem && <span className="field-error" role="alert">{dateProblem}</span>}
        </section>

        {daysError ? <ErrorPanel title="Could not load the hours" error={daysError} onRetry={() => loadRange(range.from, range.to)} />
          : loading || !days ? <SkeletonRows rows={6} />
          : (
            <>
              <Kpis cols={6} items={kpis} />

              <IbcsCard who={whoName} what={`Hours per ${GROUP_WORD[group]}`} when={rangeText}>
                <StackedHours periods={result.periods} people={people} format={fmtHours} />
              </IbcsCard>

              <section className="mac-card hr-card" aria-label={`Hours by ${GROUP_WORD[group]}`}>
                <div className="hr-head-row">
                  <div>
                    <h2 className="section-title">Hours by {GROUP_WORD[group]}</h2>
                    <p className="hr-note">{whoName} · {rangeText}{group === 'day' ? ' · days with no hours are left out' : ''}{result.periods.some(p => p.cut) ? ` · a ${GROUP_WORD[group]} that runs past the range is cut to it` : ''}</p>
                  </div>
                  <button type="button" className="mac-btn mac-btn-secondary" onClick={exportCsv} disabled={!anyHours}><RiDownload2Line size={16} aria-hidden="true" />Download CSV</button>
                </div>
                {!anyHours ? <p className="hr-note">No hours in this range.</p> : (
                  <div className="ph-table-box" tabIndex={0} role="region" aria-label={`Hours by ${GROUP_WORD[group]} — scrolls inside this box`}>
                    <table className="data-table ph-table">
                      <thead><tr>{table.head.map((h, i) => <th key={h} scope="col" className={i ? 'num' : ''}>{h}</th>)}</tr></thead>
                      <tbody>
                        {table.rows.map((r, ri) => (
                          <tr key={r[0]}>{r.map((c, i) => (i === 0 ? <th key={i} scope="row">{c}</th> : (
                            <td key={i} className={`num ${c === '—' ? 'is-none' : ''} ${i === r.length - 1 && people.length > 1 ? 'is-total' : ''} ${table.hand[ri][i] ? 'is-hand' : ''}`}>
                              {table.hand[ri][i] && <ByHandMark hand={{ by: table.hand[ri][i] }} label={`Includes time entered by hand by ${table.hand[ri][i]}`} />}{c}
                            </td>
                          )))}</tr>
                        ))}
                      </tbody>
                      <tfoot><tr>{table.foot.map((c, i) => (i === 0 ? <th key={i} scope="row">{c}</th> : <td key={i} className="num">{c}</td>))}</tr></tfoot>
                    </table>
                  </div>
                )}
                {anyHours && <ByHandLegend what="Includes time entered or changed by hand. The CSV names who, in its last column." />}
              </section>

              <section className="mac-card hr-card" aria-label="Sessions">
                <div className="hr-head-row">
                  <div>
                    <h2 className="section-title">Sessions</h2>
                    <p className="hr-note">{whoName} · {rangeText} · {plural(result.sessions.length, 'session')}, newest first</p>
                  </div>
                </div>
                {result.sessions.length === 0
                  ? <EmptyPanel icon={RiHistoryLine} title="No sessions in this range" text="Sessions appear here when partners punch in." />
                  : <SessionsList key={`${rangeKey}|${whoId}`} sessions={result.sessions} now={clock.now} canEdit={canEdit} onEdit={setOutOf} onDelete={setRemoving}
                    myId={user?.id} onAsk={isPartner ? setOutOf : null} waiting={waiting} />}
              </section>

              {isPartner && myFixes.length > 0 && (
                <section className="mac-card hr-card" aria-label="My requests">
                  <h2 className="section-title">My punch out requests</h2>
                  <ul className="home-list">
                    {myFixes.slice(0, 20).map(r => (
                      <li key={r.id} className="att-req">
                        <div className="att-req-main">
                          <strong>{dayLabel(r.date)}</strong>
                          <span className="faint">In {fmtTime(r.punchIn)} · Out {r.punchOut ? fmtTime(r.punchOut) : 'still in'} — {r.reason}</span>
                          {r.decisionNote && <span className="faint">{r.status === 'REJECTED' ? 'Reason: ' : 'Note: '}{r.decisionNote}{r.decidedBy ? ` (${r.decidedBy})` : ''}</span>}
                        </div>
                        <div className="home-row-side">
                          <Badge color={r.status === 'APPROVED' ? 'green' : r.status === 'REJECTED' ? 'red' : r.status === 'PENDING' ? 'orange' : 'gray'}>{r.status === 'PENDING' ? 'Waiting' : r.status === 'APPROVED' ? 'Approved' : r.status === 'REJECTED' ? 'Rejected' : 'Withdrawn'}</Badge>
                          {r.status === 'PENDING' && <button type="button" className="mac-btn mac-btn-secondary" onClick={() => setWithdrawing(r)}>Withdraw</button>}
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {isPartner && (
                <WorkAnalytics own refreshKey={workKey} title="What my time went on"
                  action={<button type="button" className="mac-btn mac-btn-secondary" onClick={() => setWorkAsk('edit')}><RiFileList3Line size={15} aria-hidden="true" />Fill in today’s work</button>} />
              )}
            </>
          )}
        </>}
        <p className="hr-note ph-foot"><RiInformationLine size={14} aria-hidden="true" />Partner hours are only a record of who was in when. They are never used for payroll. A missed punch in is not added later. A forgotten punch out can be asked for, and the partner in charge of attendance or the super admin approves it.</p>
      </div>

      {outOf && <PunchOutForm session={outOf} ask={!canEdit} onClose={() => setOutOf(null)} onSaved={() => { setOutOf(null); loadFixes(); refresh(); }} />}
      {canEdit && adding === 'meeting' && monthData && <MeetingForm partners={monthData.data.partners} today={today} onClose={() => setAdding('')} onSaved={() => { setAdding(''); refresh(); }} />}
      {canEdit && adding === 'targets' && monthData && <TargetsForm partners={monthData.data.partners} month={thisMonth} onClose={() => setAdding('')} onSaved={() => { setAdding(''); refresh(); }} />}
      <ConfirmDialog isOpen={canEdit && !!removingMeeting} onClose={() => setRemovingMeeting(null)} title="Delete this meeting?" confirmLabel="Delete meeting"
        message={removingMeeting ? `${removingMeeting.title}, ${dayLabel(removingMeeting.date)}. Its hours are taken off everyone who was there.` : ''}
        onConfirm={async () => { await partnerAttendanceAPI.removeMeeting(removingMeeting.id); toast.success('Meeting deleted'); refresh(); }} />
      <ConfirmDialog isOpen={!!withdrawing} onClose={() => setWithdrawing(null)} danger={false} confirmLabel="Withdraw"
        title="Withdraw this request?" message="It is taken off the list of the partner in charge of attendance. You can send a new one."
        onConfirm={async () => { await partnerFixAPI.cancel(withdrawing.id); toast.success('Request withdrawn'); loadFixes(); }} />
      {minusAsk && partnerOpenSession(data?.mine) && <MinusTimeDialog session={partnerOpenSession(data.mine)} now={clock.now} onClose={() => setMinusAsk(false)}
        onNext={less => { setMinus(less); setMinusAsk(false); setWorkAsk(true); }} />}
      {isPartner && (
        <WorkLogDialog open={!!workAsk} date={today} required={workAsk === true}
          workedMinutes={data?.mine ? (data.mine.sessions || []).reduce((s, x) => s + partnerSessionMinutes(x, clock.now), 0) - (workAsk === true ? minus?.minusMinutes || 0 : 0) : null}
          submitLabel={workAsk === true ? 'Save and punch out' : 'Save'}
          onClose={() => setWorkAsk(false)}
          onSaved={() => { const out = workAsk === true; setWorkAsk(false); setWorkKey(k => k + 1); if (out) punch(minus); else toast.success('Saved what you worked on'); }} />
      )}

      <ConfirmDialog isOpen={canEdit && !!removing} onClose={() => setRemoving(null)} onConfirm={remove}
        title="Delete this session?" confirmLabel="Delete session"
        message={removing ? `${removing.name}, ${dayLabel(removing.date)}, ${fmtTime(removing.punchIn)} – ${removing.missingOut ? 'no punch out' : removing.open ? 'still in' : fmtTime(removing.punchOut)} (${fmtHours(removing.minutes)}). Its hours are taken off the totals. This cannot be undone.` : ''} />
    </div>
  );
}
