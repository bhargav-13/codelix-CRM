// "Company numbers": what the app already knows, shown beside the step it helps decide.
// step: 'swot' | 'manpower' | 'targets'; nums: computeNumbers() result (null while loading)
import { RiBarChartBoxLine } from '@remixicon/react';
import { fmtCompact, fmtPct } from '../lib/finance';

const pct = r => (r == null ? '—' : `${Math.round(r * 100)}%`);
const hrs = h => `${Math.round(h)} h`;

function Stat({ label, value, note, tone }) {
  return <div className={`st-stat${tone ? ` ${tone}` : ''}`}><span>{label}</span><strong>{value}</strong>{note && <small>{note}</small>}</div>;
}
function List({ title, rows, fmt = v => v, empty = 'Nothing recorded yet' }) {
  return (
    <div className="st-numlist">
      <h4>{title}</h4>
      {rows?.length ? <ul>{rows.map(r => <li key={r.name}><span>{r.name}</span><b>{fmt(r.value)}</b></li>)}</ul> : <p className="st-hint">{empty}</p>}
    </div>
  );
}

export default function StrategyNumbers({ step, nums, onFillExisting }) {
  if (!nums) return <section className="mac-card st-nums"><h3 className="st-numhead"><RiBarChartBoxLine size={16} /> Company numbers</h3><p className="st-hint">Loading the numbers from the app…</p></section>;
  const { money, crm, people, projects, tasks, hours, topClients } = nums;
  return (
    <section className="mac-card st-nums" aria-label="Company numbers from the app">
      <h3 className="st-numhead"><RiBarChartBoxLine size={16} /> Company numbers <small>from the app, as of today — for reference, not saved on the plan</small></h3>

      {step === 'swot' && (
        <>
          <div className="st-stats">
            {crm && <Stat label="Win rate" value={pct(crm.winRate)} note={crm.avgDaysToWin != null ? `${Math.round(crm.avgDaysToWin)} days to win on average` : 'of leads closed'} />}
            {crm && <Stat label="Open pipeline" value={fmtCompact(crm.openValue)} note={`${crm.open} open leads, ${crm.hot} hot`} />}
            {projects && <Stat label="Projects running late" value={projects.late.length} note={`of ${projects.live} live`} tone={projects.late.length ? 'bad' : 'good'} />}
            {tasks && <Stat label="Overdue tasks" value={tasks.late} note={`of ${tasks.open} open`} tone={tasks.late ? 'bad' : 'good'} />}
            {projects && <Stat label="Still to collect" value={fmtCompact(projects.toCollect)} note="on live projects" />}
          </div>
          <div className="st-numcols">
            {crm && <List title="Why we win" rows={crm.wonReasons} />}
            {crm && <List title="Why we lose" rows={crm.lostReasons} />}
            {crm && <List title="Win rate by industry" rows={crm.rateByIndustry.map(g => ({ name: g.name ?? g.key ?? 'Not set', value: g.winRate }))} fmt={pct} />}
            {tasks && <List title="Overdue tasks by person" rows={tasks.lateBy} empty="Nobody has an overdue task" />}
          </div>
        </>
      )}

      {step === 'manpower' && (
        <>
          <div className="st-stats">
            {people && <Stat label="Employees now" value={people.total} note="active, partners not counted" />}
            {people && <Stat label="Monthly salary" value={fmtCompact(people.salary)} note="employees on monthly pay" />}
            {hours && <Stat label="Hours logged" value={hrs(hours.total)} note="last 90 days" />}
            {projects && <Stat label="Live projects" value={projects.live} note={`${projects.late.length} running late`} />}
          </div>
          <div className="st-numcols">
            {people && (
              <div className="st-numlist wide">
                <h4>People by department and job title</h4>
                {people.rows.length ? <ul>{people.rows.map(r => <li key={`${r.dept}|${r.role}`}><span><em>{r.dept}</em> · {r.role}</span><b>{r.count}</b></li>)}</ul> : <p className="st-hint">No active employees</p>}
                {people.rows.length > 0 && <button type="button" className="mac-btn mac-btn-secondary st-fill" onClick={() => onFillExisting(people.rows)}>Fill the “Existing” column from this</button>}
              </div>
            )}
            {hours && <List title="Hours by person, last 90 days" rows={hours.byPerson} fmt={hrs} empty="No time logged" />}
            {hours && <List title="Hours by project, last 90 days" rows={hours.byProject} fmt={hrs} empty="No time logged" />}
          </div>
        </>
      )}

      {step === 'targets' && (
        <>
          {money && (
            <div className="st-tablewrap">
              <table className="st-table st-money">
                <thead><tr><th>Actual so far</th><th>Period</th><th>Revenue</th><th>Expenses</th><th>Profit</th><th>Margin</th></tr></thead>
                <tbody>{money.map(r => (
                  <tr key={r.label}><th>{r.label}</th><td>{r.range}</td><td>{fmtCompact(r.revenue)}</td><td>{fmtCompact(r.expense)}</td><td className={r.profit < 0 ? 'neg' : ''}>{fmtCompact(r.profit)}</td><td>{fmtPct(r.margin, 0)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
          <div className="st-stats">
            {crm && <Stat label="Open pipeline" value={fmtCompact(crm.openValue)} note={`${crm.open} open leads`} />}
            {crm && <Stat label="New leads, quarter before" value={crm.newLastQ} note={`${crm.wonLastQ} won · ${fmtCompact(crm.wonValueLastQ)}`} />}
            {crm && <Stat label="Win rate" value={pct(crm.winRate)} note="of leads closed, all time" />}
            {projects && <Stat label="Still to collect" value={fmtCompact(projects.toCollect)} note="on live projects" />}
          </div>
          <div className="st-numcols">
            <List title="Top clients by money received, last 12 months" rows={topClients} fmt={fmtCompact} />
            {crm && <List title="Won value by industry" rows={crm.byIndustry} fmt={fmtCompact} />}
            {crm && <List title="Won value by source" rows={crm.bySource} fmt={fmtCompact} />}
          </div>
        </>
      )}
    </section>
  );
}
