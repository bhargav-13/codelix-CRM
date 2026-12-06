// Where the time went: the punch-out work lines (and task time logs), by project / kind of work,
// by person and over time. Partners see everyone's; an employee only their own (the server decides).
//   own        — only the signed-in person's lines, even for a partner
//   projectId  — only one project (the project panel): by person and over time
//   compact    — the dashboard card: fewer parts
//   action     — something for the header (e.g. "Fill in today's work")
import { useCallback, useEffect, useMemo, useState } from 'react';
import { IbcsBars, IbcsColumns, IbcsTitle } from '../charts/ibcs';
import { ErrorPanel, SkeletonRows, EmptyPanel } from '../ui/kit';
import { workTime } from '../../lib/work';
import { fmtMinutes, todayIST, addDays } from '../../lib/hr';
import { Clock3 } from 'lucide-react';
import '../charts/ibcs.css';
import './WorkLog.css';

const PERIODS = [['this_month', 'This month'], ['last_month', 'Last month'], ['30', 'Last 30 days'], ['90', 'Last 90 days']];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function range(period, today) {
  const [y, m] = today.split('-').map(Number);
  if (period === 'this_month') return { from: `${today.slice(0, 7)}-01`, to: today };
  if (period === 'last_month') {
    const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
    const last = new Date(Date.UTC(py, pm, 0)).getUTCDate();
    return { from: `${py}-${String(pm).padStart(2, '0')}-01`, to: `${py}-${String(pm).padStart(2, '0')}-${last}` };
  }
  return { from: addDays(today, -(+period - 1)), to: today };
}
const short = d => `${+d.slice(8)} ${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
const hours = mins => (mins ? fmtMinutes(mins) : '0h');
// one column per day for a month or less, per week beyond that
function buckets(from, to) {
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  if (days.length <= 31) return days.map(d => ({ start: d, end: d, label: `${+d.slice(8)} ${MONTHS[+d.slice(5, 7) - 1]}` }));
  const out = [];
  for (let i = 0; i < days.length; i += 7) {
    const start = days[i], end = days[Math.min(i + 6, days.length - 1)];
    out.push({ start, end, label: `${+start.slice(8)} ${MONTHS[+start.slice(5, 7) - 1]}` });
  }
  return out;
}
export const workLabel = l => l.projectName || l.activityName || (l.projectId ? 'Project (removed)' : l.taskId ? 'Task time' : 'Other work');

export default function WorkAnalytics({ own = false, projectId = null, compact = false, title, action, refreshKey }) {
  const [period, setPeriod] = useState('this_month');
  const [today] = useState(todayIST);
  const { from, to } = useMemo(() => range(period, today), [period, today]);
  const [logs, setLogs] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setError(null);
    try { setLogs(await workTime.list({ from, to, mine: own })); }
    catch (e) { console.error(e); setError(e); }
  }, [from, to, own]);
  useEffect(() => { setLogs(null); load(); }, [load, refreshKey]);

  const view = useMemo(() => {
    const rows = (logs || []).filter(l => !projectId || String(l.projectId) === String(projectId));
    const sum = (key, label) => {
      const m = new Map();
      rows.forEach(l => { const k = key(l); const cur = m.get(k) || { name: label(l), value: 0 }; cur.value += +l.minutes || 0; m.set(k, cur); });
      return [...m.values()].sort((a, b) => b.value - a.value);
    };
    const byWork = sum(l => l.projectId ? `p${l.projectId}` : l.activityId ? `a${l.activityId}` : `o${l.taskId ? 't' : ''}`, workLabel);
    const byPerson = sum(l => `${l.personKind}:${l.personId}`, l => l.personName || 'Someone');
    const cols = buckets(from, to).map(b => ({ label: b.label, value: rows.filter(l => l.logDate >= b.start && l.logDate <= b.end).reduce((s, l) => s + (+l.minutes || 0), 0) }));
    // person × work: the people and their top lines
    const people = new Map();
    rows.forEach(l => {
      const who = `${l.personKind}:${l.personId}`;
      const p = people.get(who) || { name: l.personName || 'Someone', total: 0, work: new Map() };
      p.total += +l.minutes || 0;
      const w = workLabel(l);
      p.work.set(w, (p.work.get(w) || 0) + (+l.minutes || 0));
      people.set(who, p);
    });
    const table = [...people.values()].sort((a, b) => b.total - a.total)
      .map(p => ({ ...p, top: [...p.work.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3) }));
    const total = rows.reduce((s, l) => s + (+l.minutes || 0), 0);
    const days = new Set(rows.map(l => l.logDate)).size;
    return { rows, byWork, byPerson, cols, table, total, days };
  }, [logs, projectId, from, to]);

  const periodLabel = PERIODS.find(p => p[0] === period)?.[1];
  const who = own ? 'Me' : 'Codelix';
  return (
    <section className="mac-card ib-card wa" aria-label={title || 'Work time'}>
      <header className="wa-head">
        <IbcsTitle who={who} what={title || (projectId ? 'Time spent on this project' : 'Time by project and kind of work')} unit="hours" when={`${periodLabel}, ${short(from)} – ${short(to)}`} />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <div className="tab-bar" role="tablist" aria-label="Period">
            {PERIODS.map(([id, l]) => <button key={id} type="button" role="tab" aria-selected={period === id} className={`tab-item ${period === id ? 'active' : ''}`} style={{ fontSize: 12, padding: '5px 10px' }} onClick={() => setPeriod(id)}>{l}</button>)}
          </div>
          {action}
        </div>
      </header>

      {error && !logs ? <ErrorPanel title="Could not load the work time" error={error} onRetry={load} />
        : !logs ? <SkeletonRows rows={4} />
        : view.rows.length === 0 ? (
          <EmptyPanel icon={Clock3} title="No work logged yet"
            text={own ? 'When you punch out you are asked what you worked on; it shows up here.' : 'What people fill in when they punch out shows up here, by project.'} />
        ) : (
          <>
            <div className="wl-sum">
              <span><small>Logged</small><b>{hours(view.total)}</b></span>
              {!own && <span><small>People</small><b>{view.byPerson.length}</b></span>}
              {!projectId && <span><small>Projects and kinds of work</small><b>{view.byWork.length}</b></span>}
              <span><small>Days with work logged</small><b>{view.days}</b></span>
            </div>
            <div className="wa-grid">
              {!projectId && (
                <div>
                  <h3 className="wa-sub">By project and kind of work</h3>
                  <IbcsBars rows={view.byWork.slice(0, compact ? 6 : 12)} format={hours} share />
                </div>
              )}
              {(!own || projectId) && (
                <div>
                  <h3 className="wa-sub">By person</h3>
                  <IbcsBars rows={view.byPerson.slice(0, compact ? 6 : 15)} format={hours} share tone="good" />
                </div>
              )}
              {(own && !projectId) && (
                <div>
                  <h3 className="wa-sub">Over time</h3>
                  <IbcsColumns points={view.cols} format={m => (m ? `${Math.round(m / 6) / 10}h` : '')} height={130} />
                </div>
              )}
            </div>
            {!(own && !projectId) && !compact && (
              <div>
                <h3 className="wa-sub">Over time</h3>
                <IbcsColumns points={view.cols} format={m => (m ? `${Math.round(m / 6) / 10}h` : '')} height={130} />
              </div>
            )}
            {!own && !compact && !projectId && view.table.length > 0 && (
              <div className="wa-table-wrap">
                <h3 className="wa-sub">Who worked on what</h3>
                <table className="ib-table wa-table">
                  <thead><tr><th>Person</th><th className="num" style={{ width: 90 }}>Logged</th><th>Most time on</th></tr></thead>
                  <tbody>
                    {view.table.map(p => (
                      <tr key={p.name}>
                        <td>{p.name}</td>
                        <td className="num">{hours(p.total)}</td>
                        <td title={p.top.map(([w, m]) => `${w} ${hours(m)}`).join(' · ')}>{p.top.map(([w, m]) => `${w} ${hours(m)}`).join(' · ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
    </section>
  );
}
