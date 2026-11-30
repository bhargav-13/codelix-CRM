// Dashboard: who is in today, at a glance. Loads on its own and shows nothing
// when attendance cannot be read, so it can never break the dashboard.
// Only a partner in charge of attendance may read the team's attendance; for the
// others the card is left out and nothing is asked of the server.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RiArrowRightSLine, RiCalendarCheckLine } from '@remixicon/react';
import { attendanceAPI, daySummary, todayIST, dayByHand, byHandText } from '../../lib/hr';
import { ByHandMark } from '../hr/ByHand';
import { useAuth } from '../../contexts/AuthContext';
import '../../pages/HR.css';

// `byHand`: [{ name, hand }] — the people whose day today was entered or changed by hand.
export function TodayAttendanceView({ summary, byHand = [], onOpen }) {
  const s = summary;
  const handText = byHand.map(p => `${p.name}: ${byHandText(p.hand)}`).join('\n');
  const stats = [['good', s.in.length, 'in'], ['warn', s.late.length, 'late'], ['mute', s.notMarked.length, 'not marked'], ['brand', s.onLeave.length, 'on leave']];
  return (
    <button type="button" className="mac-card card-link hr-dash" onClick={onOpen}
      aria-label={`Today’s attendance: ${stats.map(([, n, l]) => `${n} ${l}`).join(', ')}${byHand.length ? `, ${byHand.length} entered by hand` : ''}. Open Attendance`}>
      <span className="hr-dash-title"><RiCalendarCheckLine size={18} aria-hidden="true" style={{ color: 'var(--brand)' }} />Today’s attendance{s.off && <span className="faint" style={{ fontSize: 12, fontWeight: 400 }}>Office closed</span>}</span>
      <span className="hr-dash-stats">
        {stats.map(([tone, n, l]) => <span key={l} className="hr-dash-stat"><span className={`hr-dot ${tone}`} aria-hidden="true" /><b>{n}</b>{l}</span>)}
        {byHand.length > 0 && <span className="hr-dash-stat" title={handText}><ByHandMark plain hand={byHand[0].hand} label={handText} /><b>{byHand.length}</b>by hand</span>}
      </span>
      <RiArrowRightSLine size={18} aria-hidden="true" style={{ color: 'var(--ink-3)', flexShrink: 0 }} />
    </button>
  );
}

export default function TodayAttendance() {
  const navigate = useNavigate();
  const { isAttendanceManager } = useAuth();
  const [summary, setSummary] = useState(null);
  const [byHand, setByHand] = useState([]);
  useEffect(() => {
    if (!isAttendanceManager) return undefined;
    let live = true;
    const today = todayIST();
    attendanceAPI.team(today.slice(0, 7))
      .then(rows => {
        if (!live || !rows.length) return;
        setSummary(daySummary(rows, today));
        setByHand(rows.map(r => ({ name: r.employeeName, hand: dayByHand((r.days || []).find(d => d.date === today)) })).filter(p => p.hand));
      })
      .catch(() => { /* not available — the card stays hidden */ });
    return () => { live = false; };
  }, [isAttendanceManager]);
  if (!isAttendanceManager || !summary || !summary.total) return null;
  return <TodayAttendanceView summary={summary} byHand={byHand} onOpen={() => navigate('/attendance')} />;
}
