// Dashboard: a partner's own punch in / out, and when the other partners came and left today.
// Only a record of who came when; it is never used for payroll. Loads on its own and stays
// hidden when the server does not offer it (an employee, or an older server).
import { useCallback, useEffect, useState } from 'react';
import { RiCalendarLine, RiLoginBoxLine, RiLogoutBoxRLine, RiTimeLine } from '@remixicon/react';
import Modal from '../ui/Modal';
import { useToast, SkeletonRows, ErrorPanel } from '../ui/kit';
import { partnerAttendanceAPI, fmtTime, fmtMinutes, todayIST, addDays, fmtDayLong } from '../../lib/hr';
import '../../pages/HR.css';

// Minutes worked: what the server says, else in → out (or in → now while still in).
function worked(day, now) {
  if (!day?.punchIn) return 0;
  if (day.workedMinutes != null) return +day.workedMinutes || 0;
  const end = day.punchOut ? new Date(day.punchOut) : now ? new Date(now) : new Date();
  return Math.max(0, Math.round((end - new Date(day.punchIn)) / 60000));
}
// "Not in yet" / "In since 10:05 am" / "Out at 7:12 pm · 9h 7m"
function dayStatus(day, now) {
  if (!day?.punchIn) return 'Not in yet';
  if (!day.punchOut) return `In since ${fmtTime(day.punchIn)}`;
  return `Out at ${fmtTime(day.punchOut)} · ${fmtMinutes(worked(day, now))}`;
}
const inOut = d => (d?.punchIn ? `In ${fmtTime(d.punchIn)}${d.punchOut ? ` · Out ${fmtTime(d.punchOut)}` : ''}` : 'Not in yet');

function WeekDialog({ isOpen, onClose }) {
  const [days, setDays] = useState(null);
  const [error, setError] = useState(null);
  const fetchWeek = useCallback(() => {
    const to = todayIST();
    return partnerAttendanceAPI.range(addDays(to, -6), to).then(setDays).catch(e => { console.error(e); setError(e); });
  }, []);
  const retry = () => { setError(null); setDays(null); fetchWeek(); };
  // mounted only while open, so every opening reads the week afresh
  useEffect(() => { fetchWeek(); }, [fetchWeek]);
  // newest day first, partners by name within a day
  const byDate = {};
  (days || []).forEach(d => { (byDate[d.date] ||= []).push(d); });
  const dates = Object.keys(byDate).sort().reverse();
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Partners this week" description="The last 7 days. Only a record — not used for payroll." size="md"
      footer={<button type="button" className="mac-btn mac-btn-secondary" onClick={onClose}>Close</button>}>
      {error ? <ErrorPanel title="Could not load the week" error={error} onRetry={retry} />
        : !days ? <SkeletonRows rows={4} />
        : dates.length === 0 ? <p className="hr-note">Nobody has punched in during the last 7 days.</p>
        : (
          <div className="pp-week">
            {dates.map(date => (
              <section key={date}>
                <h3 className="pp-week-date">{date === todayIST() ? 'Today' : fmtDayLong(date)}</h3>
                <ul className="pp-list">
                  {byDate[date].sort((a, b) => String(a.name).localeCompare(String(b.name))).map(d => (
                    <li key={`${date}-${d.userId}`}>
                      <span className="cell-main">{d.name}</span>
                      <span className="pp-times">{inOut(d)}{d.punchIn && d.punchOut ? ` · ${fmtMinutes(worked(d))}` : ''}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
    </Modal>
  );
}

export function PartnerPunchView({ data, busy, onPunch, onWeek }) {
  const mine = data.mine;
  const others = (data.partners || []).filter(p => p.userId !== mine?.userId);
  const state = !mine?.punchIn ? 'out' : !mine.punchOut ? 'in' : 'done';
  return (
    <section className="mac-card pp-card" aria-label="My punch in and out">
      <div className="pp-me">
        <span className={`pp-icon ${state}`}><RiTimeLine size={20} aria-hidden="true" /></span>
        <div className="pp-me-text">
          <span className="pp-label">My day</span>
          <strong className="pp-status" aria-live="polite">{dayStatus(mine, data.now)}</strong>
          {state === 'done' && <span className="faint pp-sub">In at {fmtTime(mine.punchIn)}</span>}
        </div>
        {state === 'done'
          ? <button type="button" className="mac-btn mac-btn-secondary pp-again" onClick={onPunch} disabled={busy}><RiLogoutBoxRLine size={15} aria-hidden="true" />{busy ? 'Saving…' : 'Punch out again'}</button>
          : (
            <button type="button" className="mac-btn mac-btn-primary pp-btn" onClick={onPunch} disabled={busy}>
              {state === 'out' ? <RiLoginBoxLine size={18} aria-hidden="true" /> : <RiLogoutBoxRLine size={18} aria-hidden="true" />}
              {busy ? 'Saving…' : state === 'out' ? 'Punch in' : 'Punch out'}
            </button>
          )}
      </div>
      <div className="pp-others">
        <span className="pp-label">Other partners today</span>
        {others.length === 0
          ? <span className="faint pp-sub">No other partners</span>
          : (
            <ul className="pp-list">
              {others.map(p => <li key={p.userId}><span className="cell-main">{p.name}</span><span className="pp-times">{inOut(p)}</span></li>)}
            </ul>
          )}
      </div>
      <div className="pp-foot">
        <span className="faint">Only to see who came when — not used for payroll.</span>
        <button type="button" className="link pp-week-link" onClick={onWeek}><RiCalendarLine size={14} aria-hidden="true" />This week</button>
      </div>
    </section>
  );
}

export default function PartnerPunch() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [week, setWeek] = useState(false);
  useEffect(() => {
    let live = true;
    partnerAttendanceAPI.today()
      .then(d => { if (live && d) setData(d); })
      .catch(() => { /* not a partner, or not offered — the card stays hidden */ });
    return () => { live = false; };
  }, []);

  async function punch() {
    if (busy) return;
    const wasIn = !!data?.mine?.punchIn;
    setBusy(true);
    try {
      const d = await partnerAttendanceAPI.punch();
      if (d) setData(d);
      toast.success(wasIn ? `Punched out at ${fmtTime(d?.mine?.punchOut || d?.now)}` : `Punched in at ${fmtTime(d?.mine?.punchIn || d?.now)}`);
    } catch (e) { toast.error('Could not punch', e); }
    setBusy(false);
  }

  if (!data) return null;
  return (
    <>
      <PartnerPunchView data={data} busy={busy} onPunch={punch} onWeek={() => setWeek(true)} />
      {week && <WeekDialog isOpen onClose={() => setWeek(false)} />}
    </>
  );
}
