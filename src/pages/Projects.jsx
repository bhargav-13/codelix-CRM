import { useState, useMemo, useEffect, useCallback } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import Header from '../components/layout/Header';
import Badge, { getStatusColor } from '../components/ui/Badge';
import Modal from '../components/ui/Modal';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import { projectsDB, existingProjectsDB, employeesDB, auditDB } from '../lib/db';
import { useAuth } from '../contexts/AuthContext';
import { useAssociateAccess } from '../lib/associate';
import { NumInput } from '../lib/numInput';
import { PROJECT_TYPES, PROJECT_STATUSES, PAYMENT_METHODS } from '../data/mockData';
import { usePeople } from '../lib/people';
import {
  useToast, Drawer, Field, FormGrid, FormSection, Toolbar, Chips, SkeletonRows, EmptyPanel, ErrorPanel,
  RowMenu, Avatar, fmtMoney, fmtDate, todayLocal,
} from '../components/ui/kit';
import { Plus, Edit2, Trash2, History, IndianRupee, FolderKanban, Briefcase, Wallet, Clock, Archive, X, CalendarDays, User, ListChecks, Receipt, Building2, FileText, CalendarRange, HandHeart, ShieldCheck } from 'lucide-react';
import WorkAnalytics from '../components/work/WorkAnalytics';
import Kpis from '../components/crm/Kpis';
import './Projects.css';

const GST_RATE = 0.18;
// Contract value of a "With GST" project is GST-inclusive; split it back out.
const gstBreakdown = val => {
  const v = +val || 0;
  const taxable = Math.round(v / (1 + GST_RATE));
  return { taxable, gst: v - taxable };
};

const paidOf = p => (p.payments || []).reduce((s, x) => s + (+x.amount || 0), 0);
const moneyOf = p => {
  const value = +p.valuation || 0;
  const paid = paidOf(p);
  return { value, paid, balance: Math.max(0, value - paid), pct: value ? Math.round((paid / value) * 100) : 0, fullyPaid: value > 0 && paid >= value };
};
// Months from the start date to the due date, counted by the calendar: 1 Jan → 1 Mar is 2,
// 1 Jan → 16 Feb is 1.5. Null when either date is missing or the due date is first.
function monthsBetween(from, to) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '') || !/^\d{4}-\d{2}-\d{2}$/.test(to || '') || to < from) return null;
  const [y1, m1, d1] = from.split('-').map(Number), [y2, m2, d2] = to.split('-').map(Number);
  const inMonth = new Date(y2, m2, 0).getDate();
  return Math.max(0, Math.round(((y2 - y1) * 12 + (m2 - m1) + (d2 - d1) / inMonth) * 10) / 10);
}
// Profit margin: the value we keep (before GST) minus monthly cost × months.
// state: 'ok' | 'noCost' (no monthly cost entered) | 'noDates' | 'noValue'
function marginOf(p) {
  const withGst = p.billingType === 'With GST';
  const revenue = withGst ? gstBreakdown(p.valuation).taxable : +p.valuation || 0;
  const monthly = p.monthlyCost === '' || p.monthlyCost == null ? null : +p.monthlyCost;
  const months = monthsBetween(p.startDate, p.dueDate);
  if (!(revenue > 0)) return { state: 'noValue' };
  if (monthly == null || Number.isNaN(monthly)) return { state: 'noCost', revenue };
  if (months == null) return { state: 'noDates', revenue, monthly };
  const cost = Math.round(monthly * months);
  const profit = revenue - cost;
  const pct = Math.round((profit / revenue) * 1000) / 10;
  return { state: 'ok', revenue, monthly, months, cost, profit, pct, tone: pct >= 40 ? 'good' : pct >= 15 ? 'warn' : 'bad', withGst };
}
const monthsText = n => `${n % 1 ? n.toFixed(1) : n} month${n === 1 ? '' : 's'}`;

// The margin line on a card and in the project view.
function MarginLine({ p, compact }) {
  const g = marginOf(p);
  if (g.state === 'noValue') return null;
  if (g.state !== 'ok') {
    return (
      <div className="proj-margin is-empty">
        <span>Margin</span>
        <em>{g.state === 'noCost' ? 'Add the monthly cost to see it' : 'Add start and due dates to see it'}</em>
      </div>
    );
  }
  return (
    <div className={`proj-margin is-${g.tone}`} title={`${fmtMoney(g.revenue)}${g.withGst ? ' before GST' : ''} − ${fmtMoney(g.monthly)} × ${monthsText(g.months)} = ${fmtMoney(g.profit)}`}>
      <span>Margin</span>
      <strong>{g.pct}%</strong>
      <em>{fmtMoney(g.profit)} profit{compact ? '' : ` · cost ${fmtMoney(g.cost)} (${fmtMoney(g.monthly)} × ${monthsText(g.months)})`}</em>
    </div>
  );
}

const isOverdue = p => !!p.dueDate && p.dueDate < todayLocal() && p.status !== 'Completed' && p.status !== 'Cancelled';

// Payments live in a JSON list on the project. New ones get a stable `key`;
// entries saved before that existed are addressed by their position.
// every payment has a server id
const payIdOf = (p, i) => p.id || p.key || `idx:${i}`;

const blankProject = () => ({
  projectName: '', clientName: '', companyName: '', projectType: PROJECT_TYPES[0], handledBy: '', startDate: todayLocal(), dueDate: '',
  status: 'Pending', valuation: '', billingType: 'Without GST', milestones: [], payments: [], nextPaymentDue: '', assignedEmployees: [],
});
const blankPayment = () => ({ id: null, amount: '', date: `${todayLocal()}T10:00`, method: 'Bank Transfer', account: 'Company Bank', remark: '' });

const onKeyActivate = fn => e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); fn(); }
};

function PayProgress({ m }) {
  return (
    <div className="proj-pay">
      <div className={`proj-bar ${m.fullyPaid ? 'full' : ''}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(m.pct, 100)} aria-label="Payment received">
        <span style={{ width: `${Math.min(m.pct, 100)}%` }} />
      </div>
      <div className="proj-pay-text"><strong>{fmtMoney(m.paid)}</strong> of {fmtMoney(m.value)}</div>
    </div>
  );
}

function StatusBadges({ p, m }) {
  return (
    <div className="proj-badges">
      <Badge color={getStatusColor(p.status)}>{p.status}</Badge>
      {m.fullyPaid && <Badge color="green">Fully paid</Badge>}
      {isOverdue(p) && <Badge color="red">Overdue</Badge>}
    </div>
  );
}

function Team({ people = [], max = 3 }) {
  if (!people.length) return <span className="faint">—</span>;
  return (
    <div className="proj-team">
      {people.slice(0, max).map(e => <Avatar key={e.id} name={e.name} size={26} />)}
      {people.length > max && <span className="proj-team-more">+{people.length - max}</span>}
    </div>
  );
}

const dayMs = 86400000;
const daysTo = day => Math.round((new Date(`${day}T00:00:00`) - new Date(`${todayLocal()}T00:00:00`)) / dayMs);
const days = n => `${n} day${n === 1 ? '' : 's'}`;
// "12 days left" / "Due today" / "5 days overdue", only while the work is still open
function dueNote(p) {
  if (!p.dueDate || p.status === 'Completed' || p.status === 'Cancelled') return '';
  const n = daysTo(p.dueDate);
  return n === 0 ? 'Due today' : n > 0 ? `${days(n)} left` : `${days(-n)} overdue`;
}
function lastPayment(p) {
  const list = [...(p.payments || [])].filter(x => x.date).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return list[0] || null;
}

// One project on the list page: everything worth knowing without opening it.
function ProjectCard({ p, menu, onOpen }) {
  const m = moneyOf(p);
  const ms = p.milestones || [];
  const msDone = ms.filter(x => x.done).length;
  const last = lastPayment(p);
  const note = dueNote(p);
  const late = isOverdue(p);
  const nextDue = p.nextPaymentDue && !m.fullyPaid ? p.nextPaymentDue : '';
  const nextLate = nextDue && nextDue < todayLocal();
  const withGst = p.billingType === 'With GST';
  return (
    <article className={`mac-card proj-card ${late ? 'is-late' : ''}`} role="button" tabIndex={0} onClick={onOpen} onKeyDown={onKeyActivate(onOpen)} aria-label={`Open ${p.projectName}`}>
      <header className="proj-card-head">
        <div className="proj-card-title">
          <h3>{p.projectName}</h3>
          <p><Building2 size={13} aria-hidden="true" />{[p.clientName, p.companyName].filter(Boolean).join(' · ') || 'No client set'}</p>
        </div>
        {menu.length > 0 && <div className="proj-row-actions" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}><RowMenu items={menu} label={`Actions for ${p.projectName}`} /></div>}
      </header>

      <div className="proj-badges">
        <Badge color={getStatusColor(p.status)}>{p.status}</Badge>
        {p.projectType && <Badge color="gray">{p.projectType}</Badge>}
        {withGst && <Badge color="purple">With GST</Badge>}
        {m.fullyPaid && <Badge color="green">Fully paid</Badge>}
        {late && <Badge color="red">Overdue</Badge>}
      </div>

      <div className="proj-money">
        <div className="proj-money-top">
          <span><strong>{fmtMoney(m.paid)}</strong> received</span>
          <span className="proj-money-pct">{Math.min(m.pct, 100)}%</span>
        </div>
        <div className={`proj-bar ${m.fullyPaid ? 'full' : ''}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(m.pct, 100)} aria-label="Payment received">
          <span style={{ width: `${Math.min(m.pct, 100)}%` }} />
        </div>
        <dl className="proj-money-grid">
          <div><dt>Contract</dt><dd>{fmtMoney(m.value)}</dd></div>
          <div><dt>Balance</dt><dd className={m.balance > 0 ? 'is-due' : 'is-clear'}>{m.balance > 0 ? fmtMoney(m.balance) : 'Nil'}</dd></div>
          <div><dt>Payments</dt><dd>{(p.payments || []).length}</dd></div>
        </dl>
        <MarginLine p={p} />
      </div>

      <ul className="proj-facts">
        <li>
          <CalendarDays size={14} aria-hidden="true" />
          <span>{p.startDate ? fmtDate(p.startDate) : 'No start date'} → {p.dueDate ? fmtDate(p.dueDate) : 'No due date'}</span>
          {note && <em className={late ? 'proj-overdue' : undefined}>{note}</em>}
        </li>
        <li>
          <ListChecks size={14} aria-hidden="true" />
          {ms.length === 0 ? <span>No milestones</span> : (
            <>
              <span>Milestones {msDone} of {ms.length}</span>
              <span className="proj-dots" aria-hidden="true">{ms.map((x, i) => <i key={i} className={x.done ? 'done' : ''} />)}</span>
            </>
          )}
        </li>
        <li>
          <Receipt size={14} aria-hidden="true" />
          <span>{last ? `Last payment ${fmtMoney(last.amount)} on ${fmtDate(last.date)}` : 'No payment yet'}</span>
        </li>
        {nextDue && (
          <li>
            <Clock size={14} aria-hidden="true" />
            <span>Next payment due {fmtDate(nextDue)}</span>
            {nextLate && <em className="proj-overdue">Late</em>}
          </li>
        )}
      </ul>

      <footer className="proj-card-foot">
        <span className="proj-lead"><User size={14} aria-hidden="true" />{p.handledBy || 'Not assigned'}</span>
        <Team people={p.assignedEmployees} max={4} />
      </footer>
    </article>
  );
}

function ProjectForm({ v, set, errors, employees, partners, onSubmit }) {
  const [ms, setMs] = useState({ label: '', percent: '' });
  const team = v.assignedEmployees || [];
  const milestones = v.milestones || [];
  const withGst = v.billingType === 'With GST';
  const gst = gstBreakdown(v.valuation);

  function addMilestone() {
    if (!ms.label.trim() || !(+ms.percent > 0)) return;
    set('milestones', [...milestones, { label: ms.label.trim(), percent: +ms.percent }]);
    setMs({ label: '', percent: '' });
  }
  function toggleEmployee(emp) {
    set('assignedEmployees', team.some(e => e.id === emp.id) ? team.filter(e => e.id !== emp.id) : [...team, { id: emp.id, name: emp.name }]);
  }

  return (
    <form id="proj-form" onSubmit={e => { e.preventDefault(); onSubmit(); }} noValidate>
      <FormSection title="Project">
        <FormGrid>
          <Field label="Project name" required error={errors.projectName}>
            <input className="mac-input" value={v.projectName} onChange={e => set('projectName', e.target.value)} placeholder="Project title" autoFocus />
          </Field>
          <Field label="Client name">
            <input className="mac-input" value={v.clientName || ''} onChange={e => set('clientName', e.target.value)} placeholder="Client name" />
          </Field>
          <Field label="Company">
            <input className="mac-input" value={v.companyName || ''} onChange={e => set('companyName', e.target.value)} placeholder="Company" />
          </Field>
          <Field label="Project type">
            <select className="mac-select" value={v.projectType} onChange={e => set('projectType', e.target.value)}>{(v.projectType && !PROJECT_TYPES.includes(v.projectType) ? [v.projectType, ...PROJECT_TYPES] : PROJECT_TYPES).map(t => <option key={t}>{t}</option>)}</select>
          </Field>
          <Field label="Status">
            <select className="mac-select" value={v.status} onChange={e => set('status', e.target.value)}>{PROJECT_STATUSES.map(x => <option key={x}>{x}</option>)}</select>
          </Field>
          <Field label="Handled by">
            <select className="mac-select" value={v.handledBy || ''} onChange={e => set('handledBy', e.target.value)}>
              <option value="">Select partner</option>{(v.handledBy && !partners.includes(v.handledBy) ? [v.handledBy, ...partners] : partners).map(p => <option key={p}>{p}</option>)}
            </select>
          </Field>
        </FormGrid>
      </FormSection>

      <FormSection title="Money and dates">
        <FormGrid>
          <Field label="Billing type">
            <select className="mac-select" value={v.billingType} onChange={e => set('billingType', e.target.value)}>
              <option value="Without GST">Without GST</option>
              <option value="With GST">With GST (18%)</option>
            </select>
          </Field>
          <Field label={withGst ? 'Contract value (₹, including GST)' : 'Contract value (₹)'} error={errors.valuation}
            hint={withGst && +v.valuation > 0 ? `${fmtMoney(gst.taxable)} before GST + ${fmtMoney(gst.gst)} GST` : undefined}>
            <NumInput className="mac-input" value={v.valuation ?? ''} onChange={val => set('valuation', val)} placeholder="0" />
          </Field>
          <Field label="Start date">
            <input className="mac-input" type="date" value={v.startDate || ''} onChange={e => set('startDate', e.target.value)} />
          </Field>
          <Field label="Due date" error={errors.dueDate}>
            <input className="mac-input" type="date" value={v.dueDate || ''} onChange={e => set('dueDate', e.target.value)} />
          </Field>
          <Field label="Next payment due">
            <input className="mac-input" type="date" value={v.nextPaymentDue || ''} onChange={e => set('nextPaymentDue', e.target.value)} />
          </Field>
          <Field label="Our cost per month (₹)" error={errors.monthlyCost}
            hint={(() => {
              const g = marginOf(v);
              if (g.state === 'ok') return `${fmtMoney(g.monthly)} × ${monthsText(g.months)} = ${fmtMoney(g.cost)} cost · ${fmtMoney(g.profit)} profit · ${g.pct}% margin`;
              if (g.state === 'noDates') return 'Add the start and due dates to work out the margin.';
              return 'Team, tools and hosting for this project each month. Used for the profit margin.';
            })()}>
            <NumInput className="mac-input" value={v.monthlyCost ?? ''} onChange={val => set('monthlyCost', val)} placeholder="e.g. 10000" />
          </Field>
        </FormGrid>
      </FormSection>

      {employees.length > 0 && (
        <FormSection title={`Team${team.length ? ` (${team.length} selected)` : ' (optional)'}`}>
          <div className="proj-team-pick">
            {employees.map(emp => {
              const on = team.some(e => e.id === emp.id);
              return (
                <button key={emp.id} type="button" className={`chip ${on ? 'active' : ''}`} aria-pressed={on} onClick={() => toggleEmployee(emp)}>
                  {emp.name}{emp.role ? ` · ${emp.role}` : ''}
                </button>
              );
            })}
          </div>
        </FormSection>
      )}

      <FormSection title="Payment milestones (optional)">
        {/* Enter here adds the milestone instead of submitting the whole form */}
        <div className="proj-ms-add" onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addMilestone(); } }}>
          <input className="mac-input" aria-label="Milestone name" value={ms.label} onChange={e => setMs(m => ({ ...m, label: e.target.value }))} placeholder="e.g. 30% advance" />
          <NumInput className="mac-input" value={ms.percent} onChange={val => setMs(m => ({ ...m, percent: val }))} placeholder="%" />
          <button type="button" className="mac-btn mac-btn-secondary" onClick={addMilestone}>Add</button>
        </div>
        {milestones.length > 0 && (
          <div className="proj-list">
            {milestones.map((m, i) => (
              <div key={`${m.label}-${i}`} className="proj-ms-row">
                <span>{m.label} <span className="muted">· {m.percent}%{+v.valuation > 0 ? ` · ${fmtMoney(Math.round((m.percent / 100) * +v.valuation))}` : ''}</span></span>
                <button type="button" className="icon-btn plain" aria-label={`Remove milestone ${m.label}`} onClick={() => set('milestones', milestones.filter((_, idx) => idx !== i))}><X size={15} /></button>
              </div>
            ))}
          </div>
        )}
      </FormSection>
    </form>
  );
}

function PaymentInlineForm({ v, set, error, saving, onSubmit, onCancel }) {
  return (
    <form className="proj-inline-form" onSubmit={e => { e.preventDefault(); onSubmit(); }} noValidate>
      <FormGrid>
        <Field label="Amount (₹)" required error={error}>
          <NumInput className="mac-input" value={v.amount} onChange={val => set('amount', val)} placeholder="0" />
        </Field>
        <Field label="Date and time">
          <input className="mac-input" type="datetime-local" value={v.date || ''} onChange={e => set('date', e.target.value)} />
        </Field>
        <Field label="Method">
          <select className="mac-select" value={v.method} onChange={e => set('method', e.target.value)}>{PAYMENT_METHODS.map(m => <option key={m}>{m}</option>)}</select>
        </Field>
        <Field label="Money arrived in" hint="Also records this as client income in Transactions">
          <select className="mac-select" value={v.account || 'Company Bank'} onChange={e => set('account', e.target.value)}>
            <option value="Company Bank">Company Bank</option>
            <option value="Cash + Savings Account">Cash + Savings</option>
          </select>
        </Field>
        <Field label="Remark">
          <input className="mac-input" value={v.remark} onChange={e => set('remark', e.target.value)} placeholder="Optional" />
        </Field>
      </FormGrid>
      <div className="proj-inline-actions">
        <button type="button" className="mac-btn mac-btn-secondary" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" className="mac-btn mac-btn-primary" disabled={saving}>{saving ? 'Saving…' : v.id == null ? 'Add payment' : 'Save payment'}</button>
      </div>
    </form>
  );
}

function ProjectDetail({ proj, viewOnly, startAddPayment, moving, onSavePayment, onAskDeletePayment, onToggleMilestone, onAskMove, onPaymentLetter }) {
  const [pf, setPf] = useState(startAddPayment && !viewOnly ? blankPayment() : null); // payment form (new or edit)
  const [pfError, setPfError] = useState('');
  const [pfSaving, setPfSaving] = useState(false);
  const [pfOver, setPfOver] = useState(false);          // the over-the-project-value warning was shown
  const m = moneyOf(proj);
  const withGst = proj.billingType === 'With GST';
  const gst = gstBreakdown(proj.valuation);
  const team = proj.assignedEmployees || [];
  const milestones = proj.milestones || [];
  // Newest first for reading; each row keeps the id of its stored position
  const payments = useMemo(
    () => (proj.payments || []).map((p, i) => ({ p, id: payIdOf(p, i) }))
      .sort((a, b) => String(b.p.date || '').localeCompare(String(a.p.date || ''))),
    [proj.payments],
  );

  const setPfField = (k, val) => { setPf(f => ({ ...f, [k]: val })); if (k === 'amount') { setPfError(''); setPfOver(false); } };
  const closePf = () => { setPf(null); setPfError(''); setPfOver(false); };
  async function submitPayment() {
    if (pfSaving) return;
    if (!(+pf.amount > 0)) { setPfError('Enter an amount greater than 0'); return; }
    // More than the project is worth is allowed (extra work, a rounded-up payment), but asked about once.
    const value = +proj.valuation || 0;
    const total = (proj.payments || []).reduce((s, x, i) => s + (payIdOf(x, i) === pf.id ? 0 : +x.amount || 0), 0) + +pf.amount;
    if (value > 0 && total > value + 0.005 && !pfOver) {
      setPfOver(true);
      setPfError(`This takes the total received to ${fmtMoney(total)}, which is ${fmtMoney(total - value)} more than the project value (${fmtMoney(value)}). Press save again to record it anyway.`);
      return;
    }
    setPfSaving(true);
    const ok = await onSavePayment(proj.id, pf.id, { amount: +pf.amount, date: pf.date, method: pf.method, account: pf.account || 'Company Bank', remark: pf.remark });
    setPfSaving(false);
    if (ok) closePf();
  }

  return (
    <>
      <StatusBadges p={proj} m={m} />

      <Kpis cols={4} items={[
        { label: `Contract value${withGst ? ' (incl. GST)' : ''}`, value: fmtMoney(m.value), icon: Wallet, sub: withGst && m.value > 0 ? `${fmtMoney(gst.taxable)} + ${fmtMoney(gst.gst)} GST` : proj.billingType },
        { label: 'Received', value: fmtMoney(m.paid), icon: IndianRupee, tone: 'good', sub: m.value > 0 ? `${m.pct}% of contract value` : `${payments.length} payment${payments.length === 1 ? '' : 's'}` },
        { label: 'Balance to collect', value: m.balance > 0 ? fmtMoney(m.balance) : 'Nil', icon: Clock, tone: m.balance > 0 ? 'warn' : 'good', sub: proj.nextPaymentDue && m.balance > 0 ? `Next due ${fmtDate(proj.nextPaymentDue)}` : m.balance > 0 ? 'No next date set' : 'Fully paid' },
        { label: 'Due date', value: proj.dueDate ? fmtDate(proj.dueDate) : 'Not set', icon: CalendarDays, tone: isOverdue(proj) ? 'bad' : 'brand', sub: dueNote(proj) || (proj.startDate ? `Started ${fmtDate(proj.startDate)}` : 'No start date') },
      ]} />

      {m.fullyPaid && !viewOnly && (
        <div className="proj-notice">
          <span>This project is fully paid. When the work is done you can move it to Past Projects.</span>
          <button className="mac-btn mac-btn-secondary" onClick={() => onAskMove(proj.id)} disabled={moving}><Archive size={14} /> {moving ? 'Moving…' : 'Move to Past Projects'}</button>
        </div>
      )}

      <div className="pv-cols">
      <aside className="pv-col pv-side">
      <section className="pv-card">
        <h3 className="section-title">Money</h3>
        <PayProgress m={m} />
        <dl className="kv">
          <dt>Contract value{withGst ? ' (incl. GST)' : ''}</dt><dd>{fmtMoney(m.value)}</dd>
          {withGst && m.value > 0 && <><dt>Value before GST</dt><dd>{fmtMoney(gst.taxable)}</dd><dt>GST amount (18%)</dt><dd>{fmtMoney(gst.gst)}</dd></>}
          <dt>Received</dt><dd className="amount-in">{fmtMoney(m.paid)}{m.value > 0 ? ` (${m.pct}%)` : ''}</dd>
          <dt>Balance to collect</dt><dd>{fmtMoney(m.balance)}</dd>
          {(() => {
            const g = marginOf(proj);
            if (g.state !== 'ok') return null;
            return <>
              <dt>Our cost</dt><dd>{fmtMoney(g.cost)} <span className="muted">({fmtMoney(g.monthly)} × {monthsText(g.months)})</span></dd>
              <dt>Profit</dt><dd className={g.profit >= 0 ? 'amount-in' : 'amount-out'}>{fmtMoney(g.profit)}</dd>
            </>;
          })()}
        </dl>
        <MarginLine p={proj} compact />
      </section>

      <section className="pv-card">
        <h3 className="section-title">Overview</h3>
        <dl className="kv">
          <dt>Client</dt><dd>{proj.clientName || '—'}</dd>
          <dt>Company</dt><dd>{proj.companyName || '—'}</dd>
          <dt>Project type</dt><dd>{proj.projectType || '—'}</dd>
          <dt>Handled by</dt><dd>{proj.handledBy || '—'}</dd>
          <dt>Billing type</dt><dd>{proj.billingType}</dd>
          <dt>Start date</dt><dd>{fmtDate(proj.startDate)}</dd>
          <dt>Due date</dt><dd className={isOverdue(proj) ? 'proj-overdue' : undefined}>{fmtDate(proj.dueDate)}{isOverdue(proj) ? ' · overdue' : ''}</dd>
          <dt>Next payment due</dt><dd>{fmtDate(proj.nextPaymentDue)}</dd>
          <dt>Team</dt>
          <dd>
            {team.length === 0 ? '—' : (
              <span className="proj-team-list">{team.map(e => <span key={e.id}><Avatar name={e.name} size={22} />{e.name}</span>)}</span>
            )}
          </dd>
        </dl>
      </section>
      </aside>

      <div className="pv-col">
      <section className="pv-card">
        <div className="proj-section-head">
          <h3 className="section-title">Payments ({payments.length})</h3>
          {!pf && !viewOnly && <button className="mac-btn mac-btn-secondary" onClick={() => setPf(blankPayment())}><Plus size={14} /> Add payment</button>}
        </div>
        {pf && pf.id == null && <PaymentInlineForm v={pf} set={setPfField} error={pfError} saving={pfSaving} onSubmit={submitPayment} onCancel={closePf} />}
        {payments.length === 0 && !pf && <p className="proj-note">No payments recorded yet.</p>}
        {payments.length > 0 && (
          <div className="proj-list">
            {payments.map(({ p, id }) => (pf && pf.id === id
              ? <PaymentInlineForm key={id} v={pf} set={setPfField} error={pfError} saving={pfSaving} onSubmit={submitPayment} onCancel={closePf} />
              : (
                <div key={id} className="proj-pay-row">
                  <div>
                    <div className="cell-main">{p.remark || p.note || 'Payment'}</div>
                    <div className="cell-sub">{fmtDate(p.date)}{p.method ? ` · ${p.method}` : ''}</div>
                  </div>
                  <span className="amount-in">+{fmtMoney(p.amount)}</span>
                  {!viewOnly && <RowMenu label="Payment actions" items={[
                    { label: 'Edit', icon: Edit2, onClick: () => { setPf({ id, amount: String(p.amount ?? ''), date: p.date || '', method: p.method || 'Bank Transfer', account: p.account || 'Company Bank', remark: p.remark ?? p.note ?? '' }); setPfError(''); } },
                    p.id && onPaymentLetter && { label: 'Thank-you letter', icon: FileText, onClick: () => onPaymentLetter(proj, p.id) },
                    { label: 'Delete', icon: Trash2, danger: true, onClick: () => onAskDeletePayment(proj.id, id, p) },
                  ]} />}
                </div>
              )))}
          </div>
        )}
      </section>

      {milestones.length > 0 && (
        <section className="pv-card">
          <h3 className="section-title">Milestones ({milestones.filter(x => x.done).length} of {milestones.length} done)</h3>
          <div className="proj-list">
            {milestones.map((ms, i) => (
              <label key={`${ms.label}-${i}`} className={`proj-ms ${ms.done ? 'done' : ''}`}>
                <input type="checkbox" checked={!!ms.done} disabled={viewOnly} onChange={() => onToggleMilestone(proj.id, i)} />
                <span>{ms.label}</span>
                <span className="muted">{ms.percent}% · {fmtMoney(Math.round((ms.percent / 100) * m.value))}</span>
              </label>
            ))}
          </div>
        </section>
      )}
      </div>
      </div>
      <WorkAnalytics projectId={proj.id} title="Time spent on this project" />
    </>
  );
}

export default function Projects() {
  const { user, displayName } = useAuth();
  // ABbytes (the associate) sees every project with its money but changes nothing: its share is worked out from these payments.
  const viewOnly = useAssociateAccess().role === 'associate';
  const toast = useToast();
  const currentUser = displayName || user?.email || 'Unknown';
  // "Handled by" is a display name; the choices are the partners in the people directory
  const { people: directory } = usePeople();
  const partners = useMemo(() => directory.filter(p => p.kind === 'partner' && p.active !== false).map(p => p.name), [directory]);

  const [projs, setProjs] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [auditLog, setAuditLog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [dueOnly, setDueOnly] = useState(false);

  // The open project lives in the address (?project=…), so the browser's back button closes it.
  const [params, setParams] = useSearchParams();
  const [startPay, setStartPay] = useState(false);
  const openId = params.get('project');
  const detail = openId ? { id: openId, addPayment: startPay } : null;     // { id, addPayment }
  const setDetail = v => {
    const next = typeof v === 'function' ? v(detail) : v;
    if (next === detail) return;
    setStartPay(!!next?.addPayment);
    setParams(next ? { project: String(next.id) } : {});
  };
  const [form, setForm] = useState(null);         // { id: null | project id, values }
  const [formErrors, setFormErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(null);   // { title, message, confirmLabel, danger, run }
  const [movingId, setMovingId] = useState(null);
  const [showAudit, setShowAudit] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setLoadError(null);
    try {
      // Team list and history are secondary: the page still works without them.
      const [ps, emps, auditData] = await Promise.all([
        projectsDB.getAll(),
        employeesDB.getAll().catch(e => { console.error(e); return []; }),
        auditDB.getAll('project').catch(e => { console.error(e); return []; }),
      ]);
      setProjs(ps);
      setEmployees(emps.filter(e => e.status === 'Active'));
      setAuditLog(auditData);
    } catch (e) { console.error(e); setLoadError(e); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function logAudit(entityId, action, description) {
    try {
      await auditDB.log({ entity: 'project', entityId, action, description });   // the server stamps who did it
      setAuditLog(l => [{ id: Date.now(), entity: 'project', entityId, action, description, by: currentUser, createdAt: new Date().toISOString() }, ...l]);
    } catch (e) { console.error(e); }
  }

  // ── Derived numbers (same fields and formulas as before) ────────
  const stats = useMemo(() => {
    const totalVal = projs.reduce((s, p) => s + (+p.valuation || 0), 0);
    const totalRec = projs.reduce((s, p) => s + paidOf(p), 0);
    const gstOnPending = projs.filter(p => p.billingType === 'With GST')
      .reduce((s, p) => s + Math.round(Math.max(0, +p.valuation - paidOf(p)) * 18 / 118), 0);
    const toCollect = totalVal - totalRec;
    return {
      active: projs.filter(p => p.status === 'In Progress').length,
      totalVal, totalRec, toCollect, gstOnPending,
      netOfGst: Math.max(0, toCollect - gstOnPending),
      owing: projs.filter(p => moneyOf(p).balance > 0).length,
    };
  }, [projs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = projs.filter(p =>
      (!q || p.projectName?.toLowerCase().includes(q) || p.clientName?.toLowerCase().includes(q) || p.companyName?.toLowerCase().includes(q))
      && (!status || p.status === status)
      && (!type || p.projectType === type)
      && (!dueOnly || moneyOf(p).balance > 0));
    return dueOnly ? [...list].sort((a, b) => moneyOf(b).balance - moneyOf(a).balance) : list;
  }, [projs, search, status, type, dueOnly]);

  const statusChips = useMemo(() => [
    { value: '', label: 'All', count: projs.length },
    ...PROJECT_STATUSES.map(s => ({ value: s, label: s, count: projs.filter(p => p.status === s).length })),
  ], [projs]);

  const isFiltered = !!(search || status || type || dueOnly);
  const clearFilters = () => { setSearch(''); setStatus(''); setType(''); setDueOnly(false); };
  const detailProj = detail ? projs.find(p => String(p.id) === detail.id) || null : null;
  const overlayOnTop = !!confirm;

  // ── Create / edit ───────────────────────────────────────────────
  const openAdd = () => { setForm({ id: null, values: blankProject() }); setFormErrors({}); };
  const openEdit = p => { setForm({ id: p.id, values: { ...p } }); setFormErrors({}); };
  const setField = (k, v) => {
    setForm(f => ({ ...f, values: { ...f.values, [k]: v } }));
    setFormErrors(er => (er[k] ? { ...er, [k]: undefined } : er));
  };

  // A project marked Completed goes to Past Projects by itself once nothing is left to collect.
  // With a balance pending it stays here, so the money is still tracked, and moves on the last payment.
  function completed(p) {
    if (p.status !== 'Completed') return;
    const m = moneyOf(p);
    if (m.fullyPaid || m.value === 0) { moveToPast(p.id, p); return; }
    toast.success(`“${p.projectName}” is completed. It stays here until ${fmtMoney(m.balance)} is collected, then moves to Past Projects.`);
  }

  // ── Letters: the moment something happens, offer the matching letter, already filled ──
  const navigate = useNavigate();
  const LETTER_ROUTES = { milestones: '/templates/milestones', payment: '/templates/payment-thanks', delivery: '/templates/delivery-thanks', nda: '/templates/nda', welcome: '/templates/welcome', sow: '/templates/sow' };
  const openLetter = (kind, project, paymentId) => navigate(LETTER_ROUTES[kind], { state: { project, paymentId } });
  const OFFERS = {
    milestones: p => ({ title: 'Make the milestone & payment schedule?', message: `“${p.projectName}” now has ${(p.milestones || []).length} payment milestone${(p.milestones || []).length === 1 ? '' : 's'}. Open the Project milestones & payment schedule letter, filled in with them?`, confirmLabel: 'Open the letter' }),
    payment: p => ({ title: 'Send a thank-you for this payment?', message: `Open the “Thank you for your payment” letter for “${p.projectName}”, filled in with this payment, the milestone it covers and the balance?`, confirmLabel: 'Open the letter' }),
    delivery: p => ({ title: 'Thank the client for the project?', message: `“${p.projectName}” is completed. Open the “Thank you — project delivered” letter, filled in for ${p.companyName || p.clientName || 'the client'}?`, confirmLabel: 'Open the letter' }),
  };
  const offerLetter = (kind, project, paymentId) => setConfirm({ ...OFFERS[kind](project), danger: false, run: () => openLetter(kind, project, paymentId) });
  const msKey = p => JSON.stringify((p?.milestones || []).map(m => [m.label, +m.percent]));

  async function saveProject() {
    if (saving || !form) return;
    const v = form.values;
    const errors = {};
    if (!v.projectName?.trim()) errors.projectName = 'Enter a project name';
    if (v.valuation !== '' && v.valuation != null && !(+v.valuation >= 0)) errors.valuation = 'Enter a number';
    if (v.startDate && v.dueDate && v.dueDate < v.startDate) errors.dueDate = 'Due date is before the start date';
    if (v.monthlyCost !== '' && v.monthlyCost != null && !(+v.monthlyCost >= 0)) errors.monthlyCost = 'Enter a number';
    setFormErrors(errors);
    if (Object.keys(errors).length) return;

    setSaving(true);
    try {
      const base = { ...v, projectName: v.projectName.trim(), valuation: +v.valuation };
      if (form.id) {
        // Payments are not part of a project save (they have their own endpoints).
        // The version is the one the page holds now, so a payment recorded while
        // the form was open does not make this save look out of date.
        const current = projs.find(p => p.id === form.id);
        const updated = await projectsDB.update(form.id, { ...base, version: current?.version ?? base.version });
        setProjs(ps => ps.map(p => (p.id === form.id ? updated : p)));
        await logAudit(form.id, 'Edited', updated.projectName);
        toast.success('Project updated');
        if (current?.status !== 'Completed') completed(updated);
        if (updated.status === 'Completed' && current?.status !== 'Completed') offerLetter('delivery', updated);
        else if ((updated.milestones || []).length && msKey(updated) !== msKey(current)) offerLetter('milestones', updated);
      } else {
        const created = await projectsDB.create({ ...base, milestones: v.milestones || [] });
        setProjs(ps => [created, ...ps]);
        await logAudit(created.id, 'Created', created.projectName);
        toast.success('Project created');
        completed(created);
        if (created.status === 'Completed') offerLetter('delivery', created);
        else if ((created.milestones || []).length) offerLetter('milestones', created);
      }
      setForm(null);
    } catch (e) {
      toast.error(form.id ? 'Could not save changes' : 'Could not create project', e);
    }
    setSaving(false);
  }

  async function deleteProject(id) {
    const p = projs.find(x => x.id === id);
    if (!p) return;
    try {
      await projectsDB.delete(id);
      setProjs(ps => ps.filter(x => x.id !== id));
      setDetail(d => (d?.id === String(id) ? null : d));
      await logAudit(id, 'Deleted', p.projectName);
      toast.success(`“${p.projectName}” deleted`);
    } catch (e) { toast.error('Could not delete project', e); }
  }

  // ── Payments ────────────────────────────────────────────────────
  // id === null adds a payment; otherwise it is the payment's key (or "idx:N"
  // for entries saved before keys existed). Returns true when saved.
  async function savePayment(projId, id, data) {
    const proj = projs.find(p => p.id === projId);
    if (!proj) { toast.error('This project is no longer in the list'); return false; }
    try {
      const updated = id == null ? await projectsDB.addPayment(projId, data) : await projectsDB.updatePayment(projId, id, data);
      setProjs(ps => ps.map(p => (p.id === projId ? updated : p)));
      const nowFull = moneyOf(updated).fullyPaid && !moneyOf(proj).fullyPaid;
      toast.success(nowFull ? 'Payment saved — this project is now fully paid' : id == null ? 'Payment added' : 'Payment updated');
      if (nowFull) completed(updated);
      if (id == null) {
        const before = new Set((proj.payments || []).map(x => String(x.id)));
        const added = (updated.payments || []).find(x => !before.has(String(x.id)));
        if (added) offerLetter('payment', updated, added.id);
      }
      return true;
    } catch (e) { toast.error('Could not save the payment', e); return false; }
  }

  async function deletePayment(projId, id) {
    const proj = projs.find(p => p.id === projId);
    if (!proj) return;
    try {
      const updated = await projectsDB.deletePayment(projId, id);
      setProjs(ps => ps.map(p => (p.id === projId ? updated : p)));
      toast.success('Payment deleted');
    } catch (e) { toast.error('Could not delete the payment', e); }
  }

  async function toggleMilestone(projId, idx) {
    const proj = projs.find(p => p.id === projId);
    if (!proj) return;
    const milestones = (proj.milestones || []).map((m, i) => (i === idx ? { ...m, done: !m.done } : m));
    setProjs(ps => ps.map(p => (p.id === projId ? { ...p, milestones } : p)));
    try {
      const updated = await projectsDB.update(projId, { ...proj, milestones });
      setProjs(ps => ps.map(p => (p.id === projId ? updated : p)));
    } catch (e) {
      setProjs(ps => ps.map(p => (p.id === projId ? { ...p, milestones: proj.milestones } : p)));
      toast.error('Could not update the milestone', e);
    }
  }

  // ── Move a fully-paid project to Past Projects (only when asked) ─
  // `given`: the project as just saved, when the list on screen has not caught up yet.
  async function moveToPast(id, given) {
    const proj = given || projs.find(p => p.id === id);
    if (!proj || movingId) return;
    const m = moneyOf(proj);
    if (!m.fullyPaid && m.value > 0) { toast.error('Only a fully paid project can be moved to Past Projects'); return; }
    const count = (proj.payments || []).length;
    setMovingId(id);
    try {
      await existingProjectsDB.create({
        projectName: proj.projectName,
        clientName: proj.clientName,
        companyName: proj.companyName,
        projectType: proj.projectType,
        finalValue: proj.valuation,
        billingType: proj.billingType,
        status: 'Delivered',
        notes: `Moved from Projects on ${fmtDate(todayLocal())} after full payment (${fmtMoney(m.paid)} of ${fmtMoney(m.value)} received across ${count} payment${count === 1 ? '' : 's'}). Handled by: ${proj.handledBy || '—'}.`,
      });
    } catch (e) {
      toast.error('Could not move to Past Projects. Nothing was changed', e);
      setMovingId(null);
      return;
    }
    try {
      await projectsDB.delete(id);
    } catch (e) {
      toast.error(`“${proj.projectName}” was copied to Past Projects, but could not be removed from Projects. It now exists in both — delete it here, and do not move it again`, e);
      setMovingId(null);
      return;
    }
    setProjs(ps => ps.filter(p => p.id !== id));
    setDetail(d => (d?.id === String(id) ? null : d));
    await logAudit(id, 'Completed', `${proj.projectName} — fully paid, moved to Past Projects`);
    toast.success(`“${proj.projectName}” moved to Past Projects`);
    setMovingId(null);
  }

  // ── Confirmations ───────────────────────────────────────────────
  const askDelete = p => setConfirm({
    title: 'Delete project', confirmLabel: 'Delete', danger: true,
    message: `This permanently deletes “${p.projectName}” with its payments and milestones.`,
    run: () => deleteProject(p.id),
  });
  const askDeletePayment = (projId, id, pay) => setConfirm({
    title: 'Delete payment', confirmLabel: 'Delete', danger: true,
    message: `Delete the ${fmtMoney(pay.amount)} payment dated ${fmtDate(pay.date)}? This cannot be undone.`,
    run: () => deletePayment(projId, id),
  });
  const askMove = id => {
    const p = projs.find(x => x.id === id);
    if (!p) return;
    setConfirm({
      title: 'Move to Past Projects', confirmLabel: 'Move project', danger: false,
      message: `“${p.projectName}” will be added to Past Projects and removed from this list. Only the project details and final value are copied — its individual payments and milestones are NOT carried over and will be deleted. A one-line summary of the payments is saved in the notes.`,
      run: () => moveToPast(id),
    });
  };

  // ── Render ──────────────────────────────────────────────────────
  const rowMenu = p => viewOnly ? [] : [
    { label: 'Add payment', icon: IndianRupee, onClick: () => setDetail({ id: p.id, addPayment: true }) },
    { label: 'Edit', icon: Edit2, onClick: () => openEdit(p) },
    { label: 'Milestone & payment schedule', icon: CalendarRange, onClick: () => openLetter('milestones', p) },
    (p.payments || []).length > 0 && { label: 'Thank-you for the last payment', icon: FileText, onClick: () => openLetter('payment', p, [...p.payments].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0]?.id) },
    { label: 'Thank-you for delivery', icon: HandHeart, onClick: () => openLetter('delivery', p) },
    { label: 'NDA with this client', icon: ShieldCheck, onClick: () => openLetter('nda', p) },
    { label: 'Scope of work', icon: FileText, onClick: () => openLetter('sow', p) },
    { label: 'Welcome letter', icon: HandHeart, onClick: () => openLetter('welcome', p) },
    moneyOf(p).fullyPaid && { label: 'Move to Past Projects', icon: Archive, onClick: () => askMove(p.id) },
    { label: 'Delete', icon: Trash2, danger: true, onClick: () => askDelete(p) },
  ];
  const open = p => setDetail({ id: p.id, addPayment: false });
  const subtitle = loading ? 'Loading…' : loadError ? 'Could not load'
    : `${projs.length} project${projs.length === 1 ? '' : 's'} · ${stats.active} in progress · ${fmtMoney(stats.toCollect)} to collect`;

  return (
    <div>
      <Header title="Projects" subtitle={subtitle}
        actions={!viewOnly && <div style={{ display: 'flex', gap: 8 }}>
          <button className="icon-btn" onClick={() => setShowAudit(true)} aria-label="History" title="History"><History size={16} /></button>
          <button className="mac-btn mac-btn-primary" onClick={openAdd}><Plus size={15} /> New project</button>
        </div>}
      />

      <div className="page-body">
        {loading ? <SkeletonRows rows={6} />
          : loadError ? <ErrorPanel title="Could not load projects" error={loadError} onRetry={load} />
          : projs.length === 0 ? (
            <EmptyPanel icon={FolderKanban} title="No projects yet" text="Create a project to track its team, due date and payments."
              action={!viewOnly && <button className="mac-btn mac-btn-primary" onClick={openAdd}><Plus size={15} /> New project</button>} />
          ) : (
            <>
              <Kpis cols={4} items={[
                { label: 'Active projects', value: stats.active, sub: `${projs.length} in total`, icon: Briefcase, tone: 'brand' },
                { label: 'Total contract value', value: fmtMoney(stats.totalVal), sub: 'All projects in this list', icon: Wallet },
                { label: 'Received', value: fmtMoney(stats.totalRec), icon: IndianRupee, tone: 'good',
                  sub: stats.totalVal > 0 ? `${Math.round((stats.totalRec / stats.totalVal) * 100)}% of contract value` : 'Nothing billed yet' },
                { label: 'To collect', value: fmtMoney(stats.toCollect), icon: Clock, tone: 'warn', active: dueOnly,
                  sub: dueOnly ? 'Showing these. Tap to show all'
                    : stats.gstOnPending > 0 ? `Includes ${fmtMoney(stats.gstOnPending)} GST`
                    : `${stats.owing} project${stats.owing === 1 ? '' : 's'}. Tap to see`,
                  onClick: () => setDueOnly(d => !d) },
              ]} />

              <Toolbar search={search} onSearch={setSearch} placeholder="Search project or client…"
                right={isFiltered && <><span>{filtered.length} of {projs.length}</span><button className="mac-btn mac-btn-ghost" onClick={clearFilters}>Clear</button></>}>
                <select className="mac-select" aria-label="Project type" value={type} onChange={e => setType(e.target.value)}>
                  <option value="">All types</option>{PROJECT_TYPES.map(o => <option key={o}>{o}</option>)}
                </select>
                {dueOnly && <button className="chip active" onClick={() => setDueOnly(false)} aria-label="Remove outstanding filter">Outstanding, highest first ×</button>}
              </Toolbar>
              <Chips label="Status" options={statusChips} value={status} onChange={setStatus} />

              {filtered.length === 0 ? (
                <EmptyPanel icon={FolderKanban} title="No projects match these filters" text="Try a different search or clear the filters."
                  action={<button className="mac-btn mac-btn-secondary" onClick={clearFilters}>Clear filters</button>} />
              ) : (
                <div className="proj-grid">
                  {filtered.map(p => <ProjectCard key={p.id} p={p} menu={rowMenu(p)} onOpen={() => open(p)} />)}
                </div>
              )}
            </>
          )}
      </div>

      <Drawer isOpen={!!detailProj && !form} onClose={() => { if (!overlayOnTop) setDetail(null); }}
        title={detailProj?.projectName} subtitle={detailProj && ([detailProj.clientName, detailProj.companyName].filter(Boolean).join(' · ') || 'No client set')}
        actions={detailProj && !viewOnly && <RowMenu items={rowMenu(detailProj).slice(1)} label="Project actions" />}>
        {detailProj && (
          <ProjectDetail key={detailProj.id} proj={detailProj} viewOnly={viewOnly} startAddPayment={detail.addPayment} moving={movingId === detailProj.id}
            onSavePayment={savePayment} onAskDeletePayment={askDeletePayment} onToggleMilestone={toggleMilestone} onAskMove={askMove}
            onPaymentLetter={(p, payId) => openLetter('payment', p, payId)} />
        )}
      </Drawer>

      <Modal page back="Projects" isOpen={!!form} onClose={() => { if (!saving) setForm(null); }} title={form?.id ? 'Edit project' : 'New project'} size="lg"
        footer={<>
          <button type="button" className="mac-btn mac-btn-secondary" onClick={() => setForm(null)} disabled={saving}>Cancel</button>
          <button type="submit" form="proj-form" className="mac-btn mac-btn-primary" disabled={saving}>{saving ? 'Saving…' : form?.id ? 'Save changes' : 'Create project'}</button>
        </>}>
        {form && <ProjectForm v={form.values} set={setField} errors={formErrors} employees={employees} partners={partners} onSubmit={saveProject} />}
      </Modal>

      <Modal page back="Projects" isOpen={showAudit} onClose={() => setShowAudit(false)} title="Project history" size="md">
        {auditLog.length === 0
          ? <p className="proj-note" style={{ textAlign: 'center', padding: '24px 0' }}>No changes recorded yet.</p>
          : auditLog.map(a => (
            <div key={a.id} className="proj-audit">
              <div className="proj-audit-top">
                <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <Badge color={a.action === 'Deleted' ? 'red' : a.action === 'Created' ? 'green' : 'blue'}>{a.action}</Badge>
                  <span className="cell-main">{a.description || a.name}</span>
                </span>
                <span className="faint" style={{ fontSize: 'var(--fs-xs)' }}>
                  {a.createdAt ? new Date(a.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}
                </span>
              </div>
              <span className="cell-sub">By {a.by || '—'}</span>
            </div>
          ))}
      </Modal>

      <ConfirmDialog isOpen={!!confirm} onClose={() => setConfirm(null)} onConfirm={() => confirm?.run()}
        title={confirm?.title} message={confirm?.message} confirmLabel={confirm?.confirmLabel} danger={confirm?.danger} />
    </div>
  );
}
