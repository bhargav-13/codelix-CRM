// Partner Hours. A partner comes and goes at any time on any day and may punch in and out several
// times a day; every in → out is a session and its hours count. This page is the punch card, the
// hours by day / week / month for any start and end date, and the sessions themselves.
// A partner punches for themselves and reads the rest. Only the super admin (a separate login,
// not a partner) can add, change or remove a session by hand, and every such session — and every
// figure that includes one — carries the "By hand" mark with who did it.
// Only a record of who was in when — it never reaches payroll.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  RiAddLine, RiCalendarCheckLine, RiDeleteBinLine, RiDownload2Line, RiFileList3Line, RiHistoryLine, RiHourglassLine, RiInformationLine,
  RiLoginBoxLine, RiLoginCircleLine, RiLogoutBoxRLine, RiLogoutCircleRLine, RiPencilLine, RiTeamLine, RiTimeLine, RiTrophyLine,
} from '@remixicon/react';
import Header from '../components/layout/Header';
import Badge from '../components/ui/Badge';
import Modal from '../components/ui/Modal';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import Kpis from '../components/crm/Kpis';
import { IbcsCard } from '../components/charts/ibcs';
import StackedHours from '../components/charts/StackedHours';
import { Chips, EmptyPanel, ErrorPanel, Field, FormGrid, SkeletonRows, useToast } from '../components/ui/kit';
import { Notice, TabBar } from '../components/hr/parts';
import { ByHandBadge, ByHandLegend, ByHandMark } from '../components/hr/ByHand';
import { useAuth } from '../contexts/AuthContext';
import {
  partnerAttendanceAPI, partnerFixAPI, partnerMyStatus, partnerOtherStatus, partnerSessionMinutes, fmtTime, toHM, todayIST,
  sessionByHand, partnerDayByHand, partnerDayHandText,
} from '../lib/hr';
import {
  PRESETS, presetRange, rangeProblem, analyse, hoursTable, tableCsv, fmtHours, fmtTimeOfDay, dayLabel, spanLabel, daysInRange,
} from '../lib/partnerHours';
import { DeviceGate, DeviceLine, usePunchDevice } from '../components/hr/usePunchDevice';
import PunchLaptops from '../components/hr/PunchLaptops';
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
              {toHM(s.punchIn)}–{s.punchOut ? toHM(s.punchOut) : 'now'}<b>{fmtHours(partnerSessionMinutes(s, now))}</b>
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
          <span className="faint ph-punch-sub">Partners punch for themselves. You add or change a session by hand below.</span>
        </div>
      </div>
      {partners.length > 0 && <div className="ph-others"><PartnersNow partners={partners} now={now} /></div>}
    </section>
  );
}

// ── 6. Add / change a session by hand ─────────────────────────────
function SessionForm({ form, partners, today, onClose, onSaved }) {
  const toast = useToast();
  const editing = !!form.id;
  const [v, setV] = useState(form);
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k, val) => { setV(x => ({ ...x, [k]: val })); setErrors(e => (e[k] ? { ...e, [k]: undefined } : e)); setFailure(''); };

  async function save() {
    if (saving) return;
    const er = {};
    if (!v.userId) er.userId = 'Choose the partner';
    if (!v.date) er.date = 'Pick the day';
    else if (v.date > today) er.date = 'This day has not happened yet';
    if (!v.punchIn) er.punchIn = 'Enter the time they came in';
    if (!v.punchOut && !(editing && form.open)) er.punchOut = 'Enter the time they left';
    else if (v.punchIn && v.punchOut && v.punchOut <= v.punchIn) er.punchOut = 'Must be after the in time';
    setErrors(er);
    if (Object.keys(er).length) return;
    setSaving(true); setFailure('');
    try {
      const body = { date: v.date, punchIn: v.punchIn, punchOut: v.punchOut, note: v.note.trim() };
      if (editing) await partnerAttendanceAPI.updateSession(form.id, body);
      else await partnerAttendanceAPI.addSession({ ...body, userId: v.userId });
      toast.success(editing ? 'Session changed' : 'Session added');
      onSaved();
    } catch (e) { setFailure(e?.message || 'Could not save the session. Please try again.'); }
    setSaving(false);
  }

  return (
    <Modal isOpen onClose={() => !saving && onClose()} title={editing ? 'Change session' : 'Add session'}
      description={editing ? `${form.name} · ${dayLabel(form.date)}` : 'For a visit that was not punched. Times are office time.'}
      footer={<>
        <button type="button" className="mac-btn mac-btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
        <button type="submit" form="ph-session-form" className="mac-btn mac-btn-primary" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Add session'}</button>
      </>}>
      <form id="ph-session-form" onSubmit={e => { e.preventDefault(); save(); }} noValidate>
        {failure && <div style={{ marginBottom: 12 }}><Notice tone="bad">{failure}</Notice></div>}
        <FormGrid>
          <Field label="Partner" required error={errors.userId} hint={editing ? 'To move a session to another partner, delete it and add a new one.' : undefined}>
            {id => (
              <select id={id} className="mac-select" value={v.userId} disabled={editing} onChange={e => set('userId', e.target.value)}>
                {!v.userId && <option value="">Choose…</option>}
                {partners.map(p => <option key={p.userId} value={p.userId}>{p.name}</option>)}
              </select>
            )}
          </Field>
          <Field label="Date" required error={errors.date}>
            {id => <input id={id} className="mac-input" type="date" max={today} value={v.date} onChange={e => set('date', e.target.value)} />}
          </Field>
          <Field label="In" required error={errors.punchIn}>
            {id => <input id={id} className="mac-input" type="time" value={v.punchIn} onChange={e => set('punchIn', e.target.value)} />}
          </Field>
          <Field label="Out" required={!(editing && form.open)} error={errors.punchOut} hint={editing && form.open ? 'Still in. Leave empty to keep the session open.' : undefined}>
            {id => <input id={id} className="mac-input" type="time" value={v.punchOut} onChange={e => set('punchOut', e.target.value)} />}
          </Field>
          <Field label="Note" span={2} hint="Optional. The session is marked “By hand” with your name wherever it is shown.">
            {id => <input id={id} className="mac-input" type="text" maxLength={300} value={v.note} onChange={e => set('note', e.target.value)} placeholder="e.g. Forgot to punch out" />}
          </Field>
        </FormGrid>
      </form>
    </Modal>
  );
}

// ── 7. A partner asks to add a session they forgot, or fix one of theirs ──
// Goes to the partner in charge of attendance (never the one asking) or the super admin.
function FixRequestForm({ form, today, onClose, onSent }) {
  const toast = useToast();
  const [v, setV] = useState(form);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (k, val) => { setV(x => ({ ...x, [k]: val })); setErrors(e => (e[k] ? { ...e, [k]: undefined } : e)); };
  async function send() {
    if (saving) return;
    const er = {};
    if (!v.date) er.date = 'Pick the day';
    else if (v.date > today) er.date = 'This day has not happened yet';
    if (!v.punchIn) er.punchIn = 'Enter the time you came in';
    if (!v.punchOut && v.date !== today) er.punchOut = 'Enter the time you left';
    else if (v.punchIn && v.punchOut && v.punchOut <= v.punchIn) er.punchOut = 'Must be after the in time';
    if (!v.reason.trim()) er.reason = 'Say what happened';
    setErrors(er);
    if (Object.keys(er).length) return;
    setSaving(true);
    try {
      await partnerFixAPI.create({ date: v.date, sessionId: form.sessionId, punchIn: v.punchIn, punchOut: v.punchOut, reason: v.reason.trim() });
      toast.success('Request sent to the partner in charge of attendance');
      onSent();
    } catch (e) { toast.error('Could not send the request', e); }
    setSaving(false);
  }
  return (
    <Modal isOpen onClose={() => !saving && onClose()} title={form.sessionId ? 'Ask to fix this session' : 'I forgot to punch'}
      description={form.sessionId ? `${dayLabel(form.date)} · now ${form.was}` : 'Add a visit you did not punch. Times are office time.'}
      footer={<>
        <button type="button" className="mac-btn mac-btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
        <button type="submit" form="ph-fix-form" className="mac-btn mac-btn-primary" disabled={saving}>{saving ? 'Sending…' : 'Send request'}</button>
      </>}>
      <form id="ph-fix-form" onSubmit={e => { e.preventDefault(); send(); }} noValidate>
        <p className="hr-note" style={{ marginTop: 0 }}>The partner in charge of attendance (or the super admin) checks it. Once approved, the session shows “By hand” with your reason.</p>
        <FormGrid>
          <Field label="Date" required error={errors.date}>
            {id => <input id={id} className="mac-input" type="date" max={today} value={v.date} disabled={!!form.sessionId} onChange={e => set('date', e.target.value)} />}
          </Field>
          <span />
          <Field label="Came in" required error={errors.punchIn}>
            {id => <input id={id} className="mac-input" type="time" value={v.punchIn} onChange={e => set('punchIn', e.target.value)} />}
          </Field>
          <Field label="Left" required={v.date !== today} error={errors.punchOut} hint={v.date === today ? 'Leave empty if you are still in.' : undefined}>
            {id => <input id={id} className="mac-input" type="time" value={v.punchOut} onChange={e => set('punchOut', e.target.value)} />}
          </Field>
          <Field label="What happened" required span={2} error={errors.reason}>
            {id => <textarea id={id} className="mac-input" rows={3} maxLength={500} value={v.reason} onChange={e => set('reason', e.target.value)} placeholder="e.g. Forgot to punch out when I left at 7 pm" />}
          </Field>
        </FormGrid>
      </form>
    </Modal>
  );
}

// `canEdit`: the super admin. Partners read the list and ask to fix their own sessions (`onAsk`).
function SessionsList({ sessions, now, canEdit, onEdit, onDelete, myId, onAsk }) {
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
                  <span className="ph-session-times">{fmtTime(s.punchIn)} – {s.open ? <Badge color="green" dot>still in</Badge> : fmtTime(s.punchOut)}</span>
                  <span className="ph-session-dur">{fmtHours(s.open ? partnerSessionMinutes(s, now) : s.minutes)}{s.open ? ' so far' : ''}</span>
                  <span className="ph-session-tags">
                    <ByHandBadge hand={sessionByHand(s)} showBy />
                    {s.note && <span className="ph-session-note" title={s.note}>“{s.note}”</span>}
                  </span>
                  {!canEdit && onAsk && String(s.userId) === String(myId) && <span className="ph-session-actions">
                    <button type="button" className="mac-btn mac-btn-ghost ph-mini" onClick={() => onAsk(s)} aria-label={`Ask to fix your session at ${fmtTime(s.punchIn)} on ${dayLabel(s.date)}`}><RiPencilLine size={14} aria-hidden="true" />Ask to fix</button>
                  </span>}
                  {canEdit && <span className="ph-session-actions">
                    <button type="button" className="mac-btn mac-btn-ghost ph-mini" onClick={() => onEdit(s)} aria-label={`Edit ${s.name}’s session at ${fmtTime(s.punchIn)} on ${dayLabel(s.date)}`}><RiPencilLine size={14} aria-hidden="true" />Edit</button>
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
  // Only the super admin adds, changes or removes a session by hand. It is not a partner: no punch card.
  const { isSuperAdmin, isPartner, user } = useAuth();
  const canEdit = isSuperAdmin;
  // A partner asks the partner in charge of attendance to add or fix one of their own sessions.
  const [fixForm, setFixForm] = useState(null);
  const [myFixes, setMyFixes] = useState([]);
  const [withdrawing, setWithdrawing] = useState(null);
  const loadFixes = useCallback(() => { if (isPartner) partnerFixAPI.mine().then(setMyFixes).catch(e => console.error(e)); }, [isPartner]);
  useEffect(() => { loadFixes(); }, [loadFixes]);
  // Punching out first asks what the time went on (required).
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
  const [form, setForm] = useState(null);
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

  useEffect(() => { loadToday(); }, [loadToday]);
  useEffect(() => { rangeRef.current = `${range.from}|${range.to}`; loadRange(range.from, range.to); }, [range, loadRange]);
  // The "so far" figures tick from the server's clock, without asking again.
  const offset = clock.offset;
  useEffect(() => {
    const id = setInterval(() => setClock(c => ({ ...c, now: Date.now() + offset })), 15000);
    return () => clearInterval(id);
  }, [offset]);
  // The other partners punch on their own screens: look again every minute and on coming back to the tab.
  useEffect(() => {
    const again = () => { if (document.visibilityState === 'visible') loadToday(); };
    const id = setInterval(again, 60000);
    document.addEventListener('visibilitychange', again);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', again); };
  }, [loadToday]);

  const refresh = useCallback(() => { loadToday(); loadRange(range.from, range.to, { quiet: true }); }, [loadToday, loadRange, range]);

  // Punching works only from the partner's own laptop (a passkey: Windows Hello, Touch ID).
  const dev = usePunchDevice(isPartner);
  async function setUpLaptop() {
    try { const d = await dev.setUp(); toast.success(`This laptop is set up for punching (${d?.label || 'laptop'})`); }
    catch (e) { toast.error('Could not set up this laptop', e); dev.reload(); }
  }
  function startPunch() {
    if (punching) return;
    if (data?.mine?.in) setWorkAsk(true); else punch();
  }
  async function punch() {
    if (punching) return;
    const wasIn = !!data?.mine?.in;
    setPunching(true);
    try {
      const d = await dev.punch();
      applyToday(d);
      toast.success(wasIn ? `Punched out at ${fmtTime(d?.mine?.punchOut || d?.now)}` : `Punched in at ${fmtTime(d?.now)}`);
      loadRange(range.from, range.to, { quiet: true });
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
  const startAdd = () => setForm({ userId: whoId || '', date: today, punchIn: '', punchOut: '', note: '' });
  const startEdit = s => setForm({ id: s.id, userId: s.userId, name: s.name, date: s.date, open: s.open, punchIn: toHM(s.punchIn), punchOut: toHM(s.punchOut), note: s.note || '' });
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

        {isSuperAdmin && <PunchLaptops />}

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
                  {canEdit && <button type="button" className="mac-btn mac-btn-primary" onClick={startAdd}><RiAddLine size={16} aria-hidden="true" />Add session</button>}
                  {!canEdit && isPartner && <button type="button" className="mac-btn mac-btn-secondary" onClick={() => setFixForm({ date: today, punchIn: '', punchOut: '', reason: '' })}><RiAddLine size={16} aria-hidden="true" />I forgot to punch</button>}
                </div>
                {result.sessions.length === 0
                  ? <EmptyPanel icon={RiHistoryLine} title="No sessions in this range" text={canEdit ? 'Add a session by hand for a visit that was not punched.' : 'Punch in above. A visit that was not punched can be added by the super admin.'} />
                  : <SessionsList key={`${rangeKey}|${whoId}`} sessions={result.sessions} now={clock.now} canEdit={canEdit} onEdit={startEdit} onDelete={setRemoving}
                    myId={user?.id} onAsk={isPartner ? s => setFixForm({ sessionId: s.id, date: s.date, punchIn: toHM(s.punchIn), punchOut: toHM(s.punchOut) || '', reason: '', was: `${fmtTime(s.punchIn)} – ${s.open ? 'still in' : fmtTime(s.punchOut)}` }) : null} />}
              </section>

              {isPartner && myFixes.length > 0 && (
                <section className="mac-card hr-card" aria-label="My requests">
                  <h2 className="section-title">My requests to add or fix a session</h2>
                  <ul className="home-list">
                    {myFixes.slice(0, 20).map(r => (
                      <li key={r.id} className="att-req">
                        <div className="att-req-main">
                          <strong>{dayLabel(r.date)} · {r.sessionId ? 'Fix a session' : 'Forgot to punch'}</strong>
                          <span className="faint">In {r.punchIn} · Out {r.punchOut || 'still in'} — {r.reason}</span>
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
        <p className="hr-note ph-foot"><RiInformationLine size={14} aria-hidden="true" />Partner hours are only a record of who was in when. They are never used for payroll. A partner asks to add or fix a session; the partner in charge of attendance or the super admin approves it.</p>
      </div>

      {fixForm && <FixRequestForm form={fixForm} today={today} onClose={() => setFixForm(null)} onSent={() => { setFixForm(null); loadFixes(); }} />}
      <ConfirmDialog isOpen={!!withdrawing} onClose={() => setWithdrawing(null)} danger={false} confirmLabel="Withdraw"
        title="Withdraw this request?" message="It is taken off the list of the partner in charge of attendance. You can send a new one."
        onConfirm={async () => { await partnerFixAPI.cancel(withdrawing.id); toast.success('Request withdrawn'); loadFixes(); }} />
      {isPartner && (
        <WorkLogDialog open={!!workAsk} date={today} required={workAsk === true}
          workedMinutes={data?.mine ? (data.mine.sessions || []).reduce((s, x) => s + partnerSessionMinutes(x, clock.now), 0) : null}
          submitLabel={workAsk === true ? 'Save and punch out' : 'Save'}
          onClose={() => setWorkAsk(false)}
          onSaved={() => { const out = workAsk === true; setWorkAsk(false); setWorkKey(k => k + 1); if (out) punch(); else toast.success('Saved what you worked on'); }} />
      )}

      {canEdit && form && <SessionForm form={form} partners={partners} today={today} onClose={() => setForm(null)} onSaved={() => { setForm(null); refresh(); }} />}
      <ConfirmDialog isOpen={canEdit && !!removing} onClose={() => setRemoving(null)} onConfirm={remove}
        title="Delete this session?" confirmLabel="Delete session"
        message={removing ? `${removing.name}, ${dayLabel(removing.date)}, ${fmtTime(removing.punchIn)} – ${removing.open ? 'still in' : fmtTime(removing.punchOut)} (${fmtHours(removing.minutes)}). Its hours are taken off the totals. This cannot be undone.` : ''} />
    </div>
  );
}
