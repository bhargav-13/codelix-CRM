// Dashboard: a partner's own punch in / out, and whether the other partners are in now.
// A partner may come and go several times a day; each in → out is a session (see the Partner
// Hours page for the hours by day, week and month). Only a record; it is never used for payroll.
// Loads on its own and stays hidden when the server does not offer it (an employee, or an older server).
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { RiLoginBoxLine, RiLogoutBoxRLine, RiTimeLine } from '@remixicon/react';
import { useToast } from '../ui/kit';
import { partnerAttendanceAPI, partnerMyStatus, partnerOtherStatus, partnerDayByHand, partnerDayHandText, partnerOpenSession, partnerSessionMinutes, fmtTime, todayIST } from '../../lib/hr';
import MinusTimeDialog from '../hr/MinusTimeDialog';
import WorkLogDialog from '../work/WorkLogDialog';
import { dayLabel } from '../../lib/partnerHours';
import { useAuth } from '../../contexts/AuthContext';
import { DeviceGate, DeviceLine, usePunchDevice } from '../hr/usePunchDevice';
import { ByHandBadge, ByHandMark } from '../hr/ByHand';
import { Notice } from '../hr/parts';
import '../../pages/HR.css';

export function PartnerPunchView({ data, now, busy, onPunch, dev, onSetUp }) {
  const mine = data.mine;
  const others = (data.partners || []).filter(p => String(p.userId) !== String(mine?.userId));
  const status = partnerMyStatus(mine, now);
  return (
    <section className="mac-card pp-card" aria-label="My punch in and out">
      <div className="pp-me">
        <span className={`pp-icon ${status.state === 'in' ? 'in' : status.state === 'out' ? 'done' : ''}`}><RiTimeLine size={20} aria-hidden="true" /></span>
        <div className="pp-me-text">
          <span className="pp-label">My day <ByHandBadge hand={partnerDayByHand(mine)} showBy /></span>
          <strong className="pp-status" aria-live="polite">{status.text}</strong>
          {status.sub && <span className="faint pp-sub">{status.sub}</span>}
        </div>
        {dev && <DeviceGate dev={dev} className="pp-btn" onSetUp={onSetUp} />}
        {(!dev || dev.state === 'ready' || dev.state === 'off' || dev.state === 'loading') && (
          <button type="button" className={`mac-btn ${status.state === 'in' ? 'mac-btn-secondary' : 'mac-btn-primary'} pp-btn`} onClick={onPunch} disabled={busy || dev?.state === 'loading'}>
            {status.state === 'in' ? <RiLogoutBoxRLine size={18} aria-hidden="true" /> : <RiLoginBoxLine size={18} aria-hidden="true" />}
            {busy ? 'Saving…' : status.state === 'in' ? 'Punch out' : 'Punch in'}
          </button>
        )}
      </div>
      {dev && dev.state !== 'ready' && <DeviceLine dev={dev} />}
      <div className="pp-others">
        <span className="pp-label">Other partners now</span>
        {others.length === 0
          ? <span className="faint pp-sub">No other partners</span>
          : (
            <ul className="pp-list">
              {others.map(p => {
                const st = partnerOtherStatus(p, now);
                return <li key={p.userId}><span className="pp-who"><span className={`hr-dot ${st.state === 'in' ? 'good' : 'mute'}`} aria-hidden="true" /><span className="cell-main">{p.name}</span><ByHandMark hand={partnerDayByHand(p)} label={`${p.name}: ${partnerDayHandText(p)}`} /></span><span className="pp-times">{st.text}</span></li>;
              })}
            </ul>
          )}
      </div>
      {data.missingOuts?.length > 0 && (
        <div className="pp-missing"><Notice>You did not punch out on {data.missingOuts.map(s => dayLabel(s.date)).join(', ')}. Those hours do not count yet. <Link className="link" to="/partner-hours">Ask for the punch out</Link></Notice></div>
      )}
      <div className="pp-foot">
        <span className="faint">Punch in and out as often as you come and go. When you punch out you can take off a break, then say what you worked on. Not used for payroll.</span>
        <Link className="link pp-week-link" to="/partner-hours">Partner Hours →</Link>
      </div>
    </section>
  );
}

export default function PartnerPunch() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [clock, setClock] = useState({ offset: 0, now: 0 });   // server time = device time + offset
  const [busy, setBusy] = useState(false);
  const apply = useCallback(d => {
    if (!d) return;
    const server = d.now ? new Date(d.now).getTime() : NaN;
    const offset = Number.isNaN(server) ? 0 : server - Date.now();
    setData(d);
    setClock({ offset, now: Date.now() + offset });
  }, []);
  useEffect(() => {
    let live = true;
    partnerAttendanceAPI.today()
      .then(d => { if (live) apply(d); })
      .catch(() => { /* not a partner, or not offered — the card stays hidden */ });
    return () => { live = false; };
  }, [apply]);
  // "2h 14m this session" ticks from the server's clock, without asking again
  const offset = clock.offset;
  useEffect(() => {
    const id = setInterval(() => setClock(c => ({ ...c, now: Date.now() + offset })), 15000);
    return () => clearInterval(id);
  }, [offset]);

  // Punching works only from the partner's own laptop (a passkey: Windows Hello, Touch ID).
  const { isPartner } = useAuth();
  const dev = usePunchDevice(!!data && isPartner);
  async function setUpLaptop() {
    try { const d = await dev.setUp(); toast.success(`This laptop is set up for punching (${d?.label || 'laptop'})`); }
    catch (e) { toast.error('Could not set up this laptop', e); dev.reload(); }
  }
  // Punching out first asks what to take off (lunch, a break), then what the time went on (required);
  // the punch follows the save.
  const [minusAsk, setMinusAsk] = useState(false);
  const [minus, setMinus] = useState(null);
  const [workAsk, setWorkAsk] = useState(false);
  function startPunch() {
    if (busy) return;
    if (data?.mine?.in) setMinusAsk(true); else punch();
  }
  async function punch(less) {
    if (busy) return;
    const wasIn = !!data?.mine?.in;
    setBusy(true);
    try {
      const d = await dev.punch(less);
      apply(d);
      toast.success(wasIn ? `Punched out at ${fmtTime(d?.mine?.punchOut || d?.now)}` : `Punched in at ${fmtTime(d?.now)}`);
    } catch (e) { toast.error('Could not punch', e); }
    setBusy(false);
  }

  if (!data) return null;
  return (
    <>
      <PartnerPunchView data={data} now={clock.now} busy={busy} onPunch={startPunch} dev={dev} onSetUp={setUpLaptop} />
      {minusAsk && partnerOpenSession(data.mine) && <MinusTimeDialog session={partnerOpenSession(data.mine)} now={clock.now} onClose={() => setMinusAsk(false)}
        onNext={less => { setMinus(less); setMinusAsk(false); setWorkAsk(true); }} />}
      <WorkLogDialog open={workAsk} required date={data.mine?.date || todayIST()} submitLabel="Save and punch out"
        workedMinutes={(data.mine?.sessions || []).reduce((s, x) => s + partnerSessionMinutes(x, clock.now), 0) - (minus?.minusMinutes || 0)}
        onClose={() => setWorkAsk(false)} onSaved={() => { setWorkAsk(false); punch(minus); }} />
    </>
  );
}
