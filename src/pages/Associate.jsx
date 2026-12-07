// The associate's profit share (ABbytes). One page for both sides:
//   the associate → its share, every project, the pipeline, and asking to withdraw
//   a partner switched on for it → the same figures, plus tagging projects, costs and paying a request
// Every figure comes worked out from the server (see lib/associate.js for the rules).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { RiAddLine, RiCheckLine, RiCloseLine, RiDeleteBinLine, RiHandCoinLine, RiPrinterLine } from '@remixicon/react';
import Header from '../components/layout/Header';
import Modal from '../components/ui/Modal';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import Badge, { getStatusColor } from '../components/ui/Badge';
import { Chips, EmptyPanel, ErrorPanel, Field, SkeletonRows, StatTiles, fmtDate, fmtMoney, todayLocal, useToast } from '../components/ui/kit';
import { TabBar } from '../components/hr/parts';
import { SHARES, associateAPI, shareOf, useAssociateAccess } from '../lib/associate';
import './Associate.css';

const num = v => Number(v || 0);
const LIVE = ['Pending', 'In Progress', 'On Hold'];
const W_STATUS = { REQUESTED: ['Waiting', 'orange'], PAID: ['Paid', 'green'], REJECTED: ['Not paid', 'red'] };

function ShareChip({ share }) {
  const s = shareOf(share);
  return s ? <Badge color={share === 'REFERRED' ? 'purple' : 'blue'}>{s.label} · {s.short}</Badge> : <span className="faint">—</span>;
}

// ── one project: its money, its costs, its place in the agreement ──
function ProjectDialog({ project, isViewer, name, onClose, onChanged }) {
  const toast = useToast();
  const [costs, setCosts] = useState(null);
  const [draft, setDraft] = useState({ date: todayLocal(), description: '', amount: '', paidBy: 'CODELIX' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const tagged = !!project.share;
  useEffect(() => { let on = true; associateAPI.costs(project.id).then(c => { if (on) setCosts(c); }).catch(() => { if (on) setCosts([]); }); return () => { on = false; }; }, [project.id]);

  const run = async (fn, done) => {
    setBusy(true); setError('');
    try { await fn(); if (done) toast.success(done); await onChanged(); }
    catch (e) { setError(e?.message || 'Could not save. Please try again.'); }
    setBusy(false);
  };
  const addCost = e => {
    e.preventDefault();
    if (!draft.description.trim() || !(num(draft.amount) > 0)) { setError('Enter what the cost was for and its amount.'); return; }
    run(async () => { setCosts(await associateAPI.addCost(project.id, { ...draft, amount: num(draft.amount) })); setDraft(d => ({ ...d, description: '', amount: '' })); }, 'Cost added');
  };
  const removeCost = c => run(async () => { await associateAPI.removeCost(c.id); setCosts(cs => cs.filter(x => x.id !== c.id)); }, 'Cost removed');

  const pct = project.share === 'REFERRED' ? 75 : 15;
  return (
    <Modal isOpen onClose={onClose} title={project.projectName} description={[project.clientName, project.projectType, project.status].filter(Boolean).join(' · ')} size="lg"
      footer={<button type="button" className="mac-btn mac-btn-secondary" onClick={onClose}>Close</button>}>
      <div className="as-dialog">
        {error && <p className="as-error" role="alert">{error}</p>}

        <section>
          <h3 className="as-sub">Under the agreement</h3>
          {isViewer ? (
            <div className="as-tagrow">
              {[{ key: null, label: 'Not part of it', hint: `${name} earns nothing on this project` }, ...SHARES].map(s => (
                <button key={s.key || 'none'} type="button" disabled={busy} className={`as-tag${(project.share || null) === s.key ? ' active' : ''}`}
                  onClick={() => (project.share || null) !== s.key && run(() => associateAPI.setShare(project.id, s.key), 'Saved')}>
                  <strong>{s.label}{s.short ? ` · ${s.short}` : ''}</strong><small>{s.hint}</small>
                </button>
              ))}
            </div>
          ) : <p className="as-line"><ShareChip share={project.share} /> {!tagged && <span className="faint">This project is not under the agreement, so it earns you no share.</span>}</p>}
          {tagged && (
            <p className="as-line">
              {project.confirmedAt ? <Badge color="green" icon={RiCheckLine}>Confirmed by {name}</Badge> : <Badge color="orange">Waiting for {name} to confirm</Badge>}
              {project.shareBy && <span className="faint">Set by {project.shareBy}</span>}
              {!isViewer && !project.confirmedAt && <button type="button" className="mac-btn mac-btn-primary" disabled={busy} onClick={() => run(() => associateAPI.confirm(project.id), 'Confirmed')}><RiCheckLine size={15} /> Confirm</button>}
            </p>
          )}
        </section>

        <section>
          <h3 className="as-sub">Money</h3>
          <dl className="as-facts">
            <div><dt>Project value</dt><dd>{fmtMoney(project.valuation)}</dd></div>
            <div><dt>Received{project.billingType === 'With GST' ? ', GST taken out' : ''}</dt><dd>{fmtMoney(project.received)}</dd></div>
            <div><dt>Costs entered</dt><dd>{fmtMoney(project.costs)}</dd></div>
            <div><dt>Team time</dt><dd>{fmtMoney(project.teamCost)}</dd></div>
            <div><dt>Net profit so far</dt><dd className={num(project.net) < 0 ? 'neg' : ''}>{fmtMoney(project.net)}</dd></div>
            {project.share === 'REFERRED' && <div><dt>{name}’s {pct}%</dt><dd>{fmtMoney(project.shareAmount)}</dd></div>}
          </dl>
          {project.share === 'SELECTED' && <p className="faint as-note">A selected project has no share of its own: 15% is taken on the combined profit of all selected projects for the year.</p>}
        </section>

        {tagged && (
          <section>
            <h3 className="as-sub">Direct costs of this project</h3>
            {costs == null ? <SkeletonRows rows={2} /> : costs.length === 0 ? <p className="faint">No cost entered yet.</p> : (
              <div className="as-tablewrap"><table className="data-table as-table">
                <thead><tr><th>Date</th><th>For</th><th>Paid by</th><th className="r">Amount</th><th /></tr></thead>
                <tbody>{costs.map(c => (
                  <tr key={c.id}><td>{fmtDate(c.date)}</td><td>{c.description}<small className="faint"> · {c.createdByName}</small></td><td>{c.paidBy === 'ASSOCIATE' ? name : 'Codelix'}</td><td className="r">{fmtMoney(c.amount)}</td>
                    <td className="r">{(isViewer || c.paidBy === 'ASSOCIATE') && <button type="button" className="icon-btn" aria-label={`Remove ${c.description}`} disabled={busy} onClick={() => removeCost(c)}><RiDeleteBinLine size={15} /></button>}</td></tr>
                ))}</tbody>
              </table></div>
            )}
            <form className="as-costform" onSubmit={addCost} noValidate>
              <input className="mac-input" type="date" aria-label="Date of the cost" value={draft.date} max={todayLocal()} onChange={e => setDraft({ ...draft, date: e.target.value })} />
              <input className="mac-input" aria-label="What the cost was for" placeholder="What it was for, e.g. hosting" maxLength={300} value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} />
              <input className="mac-input" type="number" min="0" step="0.01" inputMode="decimal" aria-label="Amount" placeholder="Amount" value={draft.amount} onChange={e => setDraft({ ...draft, amount: e.target.value })} />
              {isViewer && (
                <select className="mac-select" aria-label="Who paid" value={draft.paidBy} onChange={e => setDraft({ ...draft, paidBy: e.target.value })}>
                  <option value="CODELIX">Codelix paid</option><option value="ASSOCIATE">{name} paid</option>
                </select>
              )}
              <button type="submit" className="mac-btn mac-btn-secondary" disabled={busy}><RiAddLine size={15} /> Add cost</button>
            </form>
            {!isViewer && <p className="faint as-note">A cost you add is recorded as paid by you. It is deducted before the split and paid back to you in full.</p>}
          </section>
        )}
      </div>
    </Modal>
  );
}

// ── asking for money, and paying it ───────────────────────────────
function RequestDialog({ available, onClose, onDone }) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async e => {
    e.preventDefault();
    const a = num(amount);
    if (!(a > 0)) { setError('Enter the amount to withdraw.'); return; }
    if (a > num(available)) { setError(`Only ${fmtMoney(available)} is available right now.`); return; }
    setBusy(true);
    try { await onDone(a, note); } catch (er) { setError(er?.message || 'Could not send the request.'); setBusy(false); }
  };
  return (
    <Modal isOpen onClose={() => !busy && onClose()} title="Ask to withdraw" description={`Available now: ${fmtMoney(available)}. Codelix pays within 7 working days, less TDS.`} size="sm"
      footer={<><button type="button" className="mac-btn mac-btn-secondary" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" form="as-request" className="mac-btn mac-btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send request'}</button></>}>
      <form id="as-request" onSubmit={submit} noValidate className="as-form">
        <Field label="Amount" required error={error}>{id => <input id={id} className="mac-input" type="number" min="0" step="0.01" inputMode="decimal" value={amount} onChange={e => { setAmount(e.target.value); setError(''); }} />}</Field>
        <Field label="Note (optional)">{id => <input id={id} className="mac-input" maxLength={500} value={note} onChange={e => setNote(e.target.value)} />}</Field>
      </form>
    </Modal>
  );
}

function PayDialog({ request, name, onClose, onDone }) {
  const [pct, setPct] = useState('10');
  const [paidOn, setPaidOn] = useState(todayLocal());
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const tds = Math.round(num(request.amount) * num(pct)) / 100;
  const submit = async e => {
    e.preventDefault();
    if (num(pct) < 0 || num(pct) > 100) { setError('TDS is a percentage between 0 and 100.'); return; }
    setBusy(true);
    try { await onDone({ tdsAmount: tds, paidOn, note }); } catch (er) { setError(er?.message || 'Could not save.'); setBusy(false); }
  };
  return (
    <Modal isOpen onClose={() => !busy && onClose()} title={`Pay ${name}`} description="Record this after the money has been sent." size="sm"
      footer={<><button type="button" className="mac-btn mac-btn-secondary" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" form="as-pay" className="mac-btn mac-btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Mark as paid'}</button></>}>
      <form id="as-pay" onSubmit={submit} noValidate className="as-form">
        <dl className="as-facts">
          <div><dt>Requested</dt><dd>{fmtMoney(request.amount)}</dd></div>
          <div><dt>TDS</dt><dd>− {fmtMoney(tds)}</dd></div>
          <div><dt>Send to {name}</dt><dd>{fmtMoney(num(request.amount) - tds)}</dd></div>
        </dl>
        <Field label="TDS %" error={error} hint="Use the rate your accountant gives for this payment.">{id => <input id={id} className="mac-input" type="number" min="0" max="100" step="0.01" inputMode="decimal" value={pct} onChange={e => { setPct(e.target.value); setError(''); }} />}</Field>
        <Field label="Paid on">{id => <input id={id} className="mac-input" type="date" max={todayLocal()} value={paidOn} onChange={e => setPaidOn(e.target.value)} />}</Field>
        <Field label="Note (optional)" hint="For example the bank reference.">{id => <input id={id} className="mac-input" maxLength={500} value={note} onChange={e => setNote(e.target.value)} />}</Field>
      </form>
    </Modal>
  );
}

// ── the tabs ──────────────────────────────────────────────────────
function ProjectTable({ rows, cols, onOpen, foot }) {
  return (
    <div className="as-tablewrap"><table className="data-table as-table">
      <thead><tr>{cols.map(c => <th key={c.label} className={c.r ? 'r' : ''}>{c.label}</th>)}</tr></thead>
      <tbody>{rows.map(p => (
        <tr key={p.id} className="table-row as-click" tabIndex={0} role="button" onClick={() => onOpen(p)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(p); } }}>
          {cols.map(c => <td key={c.label} className={`${c.r ? 'r' : ''}${c.neg && num(c.neg(p)) < 0 ? ' neg' : ''}`}>{c.cell(p)}</td>)}
        </tr>
      ))}</tbody>
      {foot && <tfoot>{foot}</tfoot>}
    </table></div>
  );
}
const nameCell = p => <><strong>{p.projectName}</strong><small className="faint as-under">{[p.key, p.clientName].filter(Boolean).join(' · ')}</small></>;
const MONEY_COLS = [
  { label: 'Project', cell: nameCell },
  { label: 'Received', r: true, cell: p => fmtMoney(p.received) },
  { label: 'Costs', r: true, cell: p => fmtMoney(p.costs) },
  { label: 'Team time', r: true, cell: p => fmtMoney(p.teamCost) },
  { label: 'Net profit', r: true, neg: p => p.net, cell: p => fmtMoney(p.net) },
];

function ShareTab({ data, name, onOpen }) {
  const selected = data.projects.filter(p => p.share === 'SELECTED'), referred = data.projects.filter(p => p.share === 'REFERRED');
  const t = data.totals;
  if (!selected.length && !referred.length) {
    return <EmptyPanel icon={RiHandCoinLine} title="No project is under the agreement yet" text={`Open a project in the Projects tab and mark it Selected (15%) or Referred (75%). ${name}’s share is then worked out here from the money received and the costs.`} />;
  }
  return (
    <>
      {selected.length > 0 && (
        <section className="mac-card as-card">
          <h2 className="section-title">Selected projects <Badge color="blue">15% of the year’s combined profit</Badge></h2>
          <ProjectTable rows={selected} cols={MONEY_COLS} onOpen={onOpen} />
          <div className="as-tablewrap"><table className="data-table as-table as-years">
            <thead><tr><th>Financial year</th><th className="r">Combined net profit</th><th className="r">{name}’s 15%</th></tr></thead>
            <tbody>{data.years.map(y => <tr key={y.year}><td>{y.label}</td><td className={`r${num(y.net) < 0 ? ' neg' : ''}`}>{fmtMoney(y.net)}</td><td className="r"><strong>{fmtMoney(y.share)}</strong></td></tr>)}</tbody>
          </table></div>
          <p className="faint as-note">A year that ends in a loss gives no share, never less than zero.</p>
        </section>
      )}
      {referred.length > 0 && (
        <section className="mac-card as-card">
          <h2 className="section-title">Referred projects <Badge color="purple">75% to {name}, 25% to Codelix</Badge></h2>
          <ProjectTable rows={referred} onOpen={onOpen} cols={[...MONEY_COLS, { label: `${name}’s 75%`, r: true, cell: p => <strong>{fmtMoney(p.shareAmount)}</strong> }]} />
        </section>
      )}
      <section className="mac-card as-card">
        <h2 className="section-title">How the balance is made up</h2>
        <dl className="as-sum">
          <div><dt>15% on selected projects</dt><dd>{fmtMoney(t.selectedShare)}</dd></div>
          <div><dt>75% on referred projects</dt><dd>{fmtMoney(t.referredShare)}</dd></div>
          <div><dt>Costs {name} paid, given back</dt><dd>{fmtMoney(t.reimburse)}</dd></div>
          <div className="total"><dt>Earned so far</dt><dd>{fmtMoney(t.earned)}</dd></div>
          <div><dt>Already paid out (TDS inside: {fmtMoney(t.tds)})</dt><dd>− {fmtMoney(t.paid)}</dd></div>
          <div><dt>Asked for, waiting</dt><dd>− {fmtMoney(t.requested)}</dd></div>
          <div className="total"><dt>Available to withdraw</dt><dd>{fmtMoney(t.available)}</dd></div>
        </dl>
        <p className="faint as-note">Net profit = money actually received from the client (GST taken out) minus the project’s direct costs and the team’s time on it. Office overheads are not deducted.</p>
      </section>
    </>
  );
}

function ProjectsTab({ data, onOpen }) {
  const [show, setShow] = useState('live');
  const rows = data.projects.filter(p => (show === 'live' ? LIVE.includes(p.status) : show === 'ours' ? !!p.share : true));
  return (
    <>
      <Chips label="Which projects" value={show} onChange={setShow} options={[{ value: 'live', label: 'Live' }, { value: 'ours', label: 'Under the agreement' }, { value: 'all', label: 'All' }]} />
      {rows.length === 0 ? <EmptyPanel title="No project here" text="Try another filter." /> : (
        <section className="mac-card as-card">
          <ProjectTable rows={rows} onOpen={onOpen} cols={[
            { label: 'Project', cell: nameCell },
            { label: 'Type', cell: p => p.projectType || '—' },
            { label: 'Status', cell: p => <Badge color={getStatusColor(p.status)}>{p.status || '—'}</Badge> },
            { label: 'Due', cell: p => (p.dueDate ? fmtDate(p.dueDate) : '—') },
            { label: 'Value', r: true, cell: p => fmtMoney(p.valuation) },
            { label: 'Received', r: true, cell: p => fmtMoney(p.received) },
            { label: 'Agreement', cell: p => <ShareChip share={p.share} /> },
          ]} />
        </section>
      )}
    </>
  );
}

function PipelineTab({ leads }) {
  if (!leads.length) return <EmptyPanel title="Nothing in the pipeline" text="Open leads show here until they are won or lost." />;
  return (
    <section className="mac-card as-card">
      <div className="as-tablewrap"><table className="data-table as-table">
        <thead><tr><th>Lead</th><th>Kind of project</th><th>Interest</th><th>Since</th></tr></thead>
        <tbody>{leads.map(l => (
          <tr key={l.id}><td><strong>{l.companyName || l.clientName}</strong>{l.companyName && l.clientName && <small className="faint as-under">{l.clientName}</small>}</td>
            <td>{l.projectType || '—'}</td><td>{l.interest ? <Badge color={l.interest === 'Hot' ? 'red' : l.interest === 'Warm' ? 'orange' : 'gray'}>{l.interest}</Badge> : '—'}</td><td>{l.createdDate ? fmtDate(l.createdDate) : '—'}</td></tr>
        ))}</tbody>
      </table></div>
    </section>
  );
}

function WithdrawalsTab({ data, isViewer, name, onPay, onReject, onCancel, onAsk }) {
  const rows = data.withdrawals;
  if (!rows.length) {
    return <EmptyPanel icon={RiHandCoinLine} title="No withdrawal yet" text={isViewer ? `When ${name} asks to withdraw, the request shows here for you to pay.` : 'Ask to withdraw any part of what is available. Codelix pays within 7 working days.'}
      action={!isViewer && num(data.totals.available) > 0 ? <button type="button" className="mac-btn mac-btn-primary" onClick={onAsk}><RiAddLine size={16} /> Ask to withdraw</button> : null} />;
  }
  return (
    <section className="mac-card as-card">
      <div className="as-tablewrap"><table className="data-table as-table">
        <thead><tr><th>Asked on</th><th className="r">Amount</th><th>Status</th><th className="r">TDS</th><th className="r">Paid to {name}</th><th>Details</th><th /></tr></thead>
        <tbody>{rows.map(w => {
          const [label, color] = W_STATUS[w.status] || [w.status, 'gray'];
          const late = w.status === 'REQUESTED' && w.dueDate < todayLocal();
          return (
            <tr key={w.id}>
              <td>{fmtDate(String(w.requestedAt).slice(0, 10))}</td>
              <td className="r"><strong>{fmtMoney(w.amount)}</strong></td>
              <td><Badge color={color}>{label}</Badge></td>
              <td className="r">{w.status === 'PAID' ? fmtMoney(w.tdsAmount) : '—'}</td>
              <td className="r">{w.status === 'PAID' ? fmtMoney(num(w.amount) - num(w.tdsAmount)) : '—'}</td>
              <td className="as-details">
                {w.status === 'REQUESTED' && <span className={late ? 'neg' : ''}>Pay by {fmtDate(w.dueDate)}{late ? ' (late)' : ''}</span>}
                {w.status === 'PAID' && <span>Paid {fmtDate(w.paidOn)} by {w.decidedBy}</span>}
                {w.status === 'REJECTED' && <span>By {w.decidedBy}</span>}
                {(w.note || w.decisionNote) && <small className="faint as-under">{[w.note, w.decisionNote].filter(Boolean).join(' · ')}</small>}
              </td>
              <td className="r as-actions">
                {w.status === 'REQUESTED' && isViewer && <><button type="button" className="mac-btn mac-btn-primary" onClick={() => onPay(w)}>Pay</button><button type="button" className="mac-btn mac-btn-secondary" onClick={() => onReject(w)}>Decline</button></>}
                {w.status === 'REQUESTED' && !isViewer && <button type="button" className="mac-btn mac-btn-secondary" onClick={() => onCancel(w)}><RiCloseLine size={15} /> Cancel</button>}
              </td>
            </tr>
          );
        })}</tbody>
      </table></div>
    </section>
  );
}

export default function Associate() {
  const toast = useToast();
  const { role, associateName, canView } = useAssociateAccess();
  const isViewer = role === 'viewer';
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('share');
  const [openId, setOpenId] = useState(null);
  const [asking, setAsking] = useState(false);
  const [paying, setPaying] = useState(null);
  const [confirm, setConfirm] = useState(null);   // { kind: 'reject' | 'cancel', w }

  const load = useCallback(async () => {
    setError(null);
    try { setData(await associateAPI.overview()); } catch (e) { setError(e); }
  }, []);
  useEffect(() => { if (canView) load(); }, [canView, load]);

  const name = data?.associateName || associateName;
  const open = useMemo(() => data?.projects.find(p => p.id === openId) || null, [data, openId]);
  const act = async (fn, done) => { setData(await fn()); toast.success(done); };
  const waiting = data ? data.withdrawals.filter(w => w.status === 'REQUESTED').length : 0;

  if (role === 'none') {
    return <><Header title={associateName} /><div className="page-body"><EmptyPanel title="This page is not open to you" text={`A partner who manages user access decides which partners can see ${associateName}’s share.`} /></div></>;
  }
  const t = data?.totals;
  return (
    <>
      <Header title={isViewer ? `${name} profit share` : 'My profit share'}
        subtitle={isViewer ? `What ${name} has earned under the agreement, what is paid and what is waiting` : 'What you have earned under the agreement, every project, and your withdrawals'}
        actions={data && <>
          <button type="button" className="mac-btn mac-btn-secondary" onClick={() => { setTab('share'); setTimeout(() => window.print(), 50); }} title="Print, or save as PDF"><RiPrinterLine size={15} /> Statement</button>
          {!isViewer && <button type="button" className="mac-btn mac-btn-primary" onClick={() => setAsking(true)} disabled={!(num(t.available) > 0)}><RiHandCoinLine size={15} /> Ask to withdraw</button>}
        </>} />
      <div className="page-body as">
        {error && !data ? <ErrorPanel title="Could not load the profit share" error={error} onRetry={load} /> : !data ? <SkeletonRows rows={6} /> : (
          <>
            <p className="as-printhead">{name} · profit share statement · {fmtDate(todayLocal())}</p>
            <StatTiles items={[
              { label: 'Earned so far', value: fmtMoney(t.earned), sub: 'on money actually received' },
              { label: 'Paid out', value: fmtMoney(t.paid), sub: `TDS inside: ${fmtMoney(t.tds)}` },
              { label: 'Asked for, waiting', value: fmtMoney(t.requested), sub: waiting ? `${waiting} request${waiting === 1 ? '' : 's'}` : 'nothing waiting', tone: waiting ? 'warn' : undefined, onClick: () => setTab('withdrawals') },
              { label: 'Available to withdraw', value: fmtMoney(t.available), tone: 'good' },
            ]} />
            <TabBar label="Profit share sections" value={tab} onChange={setTab}
              tabs={[['share', 'Share'], ['projects', `Projects (${data.projects.length})`], ['pipeline', `Pipeline (${data.pipeline.length})`], ['withdrawals', `Withdrawals${waiting ? ` (${waiting})` : ''}`]]} />
            {tab === 'share' && <ShareTab data={data} name={name} onOpen={p => setOpenId(p.id)} />}
            {tab === 'projects' && <ProjectsTab data={data} onOpen={p => setOpenId(p.id)} />}
            {tab === 'pipeline' && <PipelineTab leads={data.pipeline} />}
            {tab === 'withdrawals' && <WithdrawalsTab data={data} isViewer={isViewer} name={name} onAsk={() => setAsking(true)} onPay={setPaying}
              onReject={w => setConfirm({ kind: 'reject', w })} onCancel={w => setConfirm({ kind: 'cancel', w })} />}
          </>
        )}
      </div>

      {open && <ProjectDialog project={open} isViewer={isViewer} name={name} onClose={() => setOpenId(null)} onChanged={load} />}
      {asking && <RequestDialog available={t.available} onClose={() => setAsking(false)}
        onDone={async (amount, note) => { await act(() => associateAPI.request(amount, note), 'Request sent'); setAsking(false); setTab('withdrawals'); }} />}
      {paying && <PayDialog request={paying} name={name} onClose={() => setPaying(null)}
        onDone={async body => { await act(() => associateAPI.pay(paying.id, body), 'Marked as paid'); setPaying(null); }} />}
      <ConfirmDialog isOpen={!!confirm} onClose={() => setConfirm(null)} danger
        title={confirm?.kind === 'reject' ? 'Decline this request' : 'Cancel this request'} confirmLabel={confirm?.kind === 'reject' ? 'Decline' : 'Cancel request'}
        message={confirm?.kind === 'reject' ? `${name}’s request for ${fmtMoney(confirm?.w.amount)} is closed without payment. The amount goes back to what is available.` : `Your request for ${fmtMoney(confirm?.w?.amount)} is withdrawn.`}
        onConfirm={async () => {
          try { await act(() => (confirm.kind === 'reject' ? associateAPI.reject(confirm.w.id) : associateAPI.cancel(confirm.w.id)), confirm.kind === 'reject' ? 'Request declined' : 'Request cancelled'); }
          catch (e) { toast.error('Could not save', e); }
        }} />
    </>
  );
}
