// The partner in charge of attendance (and the super admin): every request about a punch, in one
// list, decided right on the card (no popup): Approve, or Reject with a reason.
//   • Missed or wrong punch — an employee asks to correct one of their days
//   • Punch from home       — on a work-from-home day an employee's punch from outside the office
//                             waits here; approving it counts it from the moment it was made
//   • Partner punch out     — a partner forgot to punch out of a session; never decided by the
//                             partner who asked. A missed punch in is not added.
// "Approve all" approves every waiting request that can be approved, one after another.
import { useState, useEffect, useCallback } from 'react';
import Badge from '../ui/Badge';
import Kpis from '../crm/Kpis';
import ConfirmDialog from '../ui/ConfirmDialog';
import { useToast, SkeletonRows, EmptyPanel, ErrorPanel, Chips, Avatar, Field } from '../ui/kit';
import { useAuth } from '../../contexts/AuthContext';
import { correctionsAPI, punchRequestsAPI, partnerFixAPI, leaveMeta, fmtTime, fmtDayLong, todayIST } from '../../lib/hr';
import { ArrowRight, Check, CheckCheck, CheckCircle2, Clock, Home, Hourglass, Pencil, UserRound, X, XCircle } from 'lucide-react';

const FILTERS = [['PENDING', 'Waiting'], ['APPROVED', 'Approved'], ['REJECTED', 'Rejected'], ['ALL', 'All']];
const KINDS = [['all', 'All kinds'], ['fix', 'Missed or wrong punch'], ['home', 'Punch from home'], ['partner', 'Partner punch out']];
const daysAgo = (date, today) => Math.round((new Date(`${today}T00:00:00`) - new Date(`${date}T00:00:00`)) / 86400000);
const ago = n => (n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`);

function Times({ label, a, b, empty, tone }) {
  return (
    <div className={`req-times ${tone || ''}`}>
      <span className="req-times-label">{label}</span>
      {a || b ? (
        <div className="req-times-row">
          <span><small>In</small><b>{a || '—'}</b></span>
          <span><small>Out</small><b>{b || '—'}</b></span>
        </div>
      ) : <span className="req-times-empty">{empty}</span>}
    </div>
  );
}

// The three kinds as one shape.
const fromCorrection = r => ({
  key: `fix-${r.id}`, kind: 'fix', id: r.id, name: r.employeeName, date: r.date, status: r.status, reason: r.reason,
  recordedIn: r.recordedIn ? fmtTime(r.recordedIn) : '', recordedOut: r.recordedOut ? fmtTime(r.recordedOut) : '',
  askedIn: r.punchIn || (r.recordedIn ? 'Keep' : ''), askedOut: r.punchOut || (r.recordedOut || r.punchIn ? 'Keep' : ''),
  decidedBy: r.decidedBy, decisionNote: r.decisionNote, createdAt: r.createdAt, api: correctionsAPI,
});
const fromPunch = r => ({
  key: `home-${r.id}`, kind: 'home', id: r.id, name: r.employeeName, date: r.date, status: r.status,
  punchedAt: r.punchedAt, punchKind: r.kind, address: r.address,
  decidedBy: r.decidedBy, decisionNote: r.decisionNote, createdAt: r.createdAt || r.punchedAt, api: punchRequestsAPI,
});
const fromPartner = r => ({
  key: `partner-${r.id}`, kind: 'partner', id: r.id, userId: r.userId, name: r.name, date: r.date, status: r.status, reason: r.reason,
  isNew: !r.sessionId,
  recordedIn: r.recordedIn ? fmtTime(r.recordedIn) : '', recordedOut: r.recordedOut ? fmtTime(r.recordedOut) : '',
  askedIn: r.punchIn ? fmtTime(r.punchIn) : '', askedOut: r.punchOut ? fmtTime(r.punchOut) : (r.punchIn ? 'Still in' : ''),
  decidedBy: r.decidedBy, decisionNote: r.decisionNote, createdAt: r.createdAt, api: partnerFixAPI,
});
const KIND_LABEL = { fix: 'Missed or wrong punch', home: 'Punch from home', partner: 'Forgot to punch out' };
const KIND_ICON = { fix: Pencil, home: Home, partner: UserRound };
const done = r => (r.kind === 'home' ? `${r.name}'s punch now counts.` : r.kind === 'partner' ? `${r.name}'s punch out is set.` : `${r.name}'s day is corrected.`);
// Asked before missed punch ins stopped being added: it can only be rejected.
const refused = r => r.kind === 'partner' && r.isNew;
const pendingOf = list => list.filter(r => r.status === 'PENDING');

/** All three lists, one shape; a list the server does not offer yet is simply left out. */
export async function loadAttendanceRequests(status) {
  const [fixes, home, partners] = await Promise.all([
    correctionsAPI.list(status),
    punchRequestsAPI.list(status).catch(() => []),
    partnerFixAPI.list(status).catch(() => []),
  ]);
  return [...fixes.map(fromCorrection), ...home.map(fromPunch), ...partners.map(fromPartner)]
    .sort((a, b) => (a.status === 'PENDING') === (b.status === 'PENDING')
      ? String(b.createdAt || b.date).localeCompare(String(a.createdAt || a.date))
      : a.status === 'PENDING' ? -1 : 1);
}

export default function CorrectionRequests({ onCount }) {
  const toast = useToast();
  const { user, isSuperAdmin } = useAuth();
  const [today] = useState(todayIST);
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState('PENDING');
  const [kind, setKind] = useState('all');
  const [decide, setDecide] = useState(null);       // { key, kind: 'approve' | 'reject', note }
  const [noteError, setNoteError] = useState('');
  const [busy, setBusy] = useState(false);
  const [allOpen, setAllOpen] = useState(false);

  // A partner never decides their own session request.
  const own = r => r.kind === 'partner' && !isSuperAdmin && String(r.userId) === String(user?.id);

  const load = useCallback(async () => {
    setError(null);
    try { const list = await loadAttendanceRequests(); setItems(list); onCount?.(pendingOf(list).length); }
    catch (e) { console.error(e); setError(e); }
  }, [onCount]);
  useEffect(() => { load(); }, [load]);

  async function submit(req) {
    if (!decide || busy) return;
    if (decide.kind === 'reject' && !decide.note.trim()) { setNoteError('Say why, so they know what to fix'); return; }
    setBusy(true);
    try {
      if (decide.kind === 'approve') await req.api.approve(req.id, decide.note.trim());
      else await req.api.reject(req.id, decide.note.trim());
      toast.success(decide.kind === 'approve' ? `Approved. ${done(req)}` : `Rejected. ${req.name} has been told why.`);
      setDecide(null);
      load();
    } catch (e) { toast.error('Could not save the decision', e); }
    setBusy(false);
  }

  // Oldest first, one at a time: a punch from home before a correction of the same day.
  async function approveAll() {
    const list = pendingOf(shownOf(items)).filter(r => !own(r) && !refused(r))
      .sort((a, b) => String(a.createdAt || a.date).localeCompare(String(b.createdAt || b.date)));
    let ok = 0;
    const failed = [];
    for (const r of list) {
      try { await r.api.approve(r.id, ''); ok += 1; }
      catch (e) { failed.push(`${r.name} (${fmtDayLong(r.date)}): ${e?.message || 'could not be approved'}`); }
    }
    await load();
    if (failed.length) {
      toast.error(`${ok} approved, ${failed.length} could not be`, { message: failed.slice(0, 3).join(' · ') });
    } else toast.success(`${ok} request${ok === 1 ? '' : 's'} approved`);
  }

  const shownOf = list => (list || []).filter(r => kind === 'all' || r.kind === kind);

  if (error && !items) return <ErrorPanel title="Could not load the requests" error={error} onRetry={load} />;
  if (!items) return <SkeletonRows rows={4} />;
  const ofKind = shownOf(items);
  const count = s => ofKind.filter(r => r.status === s).length;
  const shown = ofKind.filter(r => filter === 'ALL' || r.status === filter);
  const oldest = pendingOf(ofKind).map(r => r.createdAt || r.date).sort()[0];
  const approvable = pendingOf(ofKind).filter(r => !own(r) && !refused(r));
  const kindCount = k => pendingOf(items).filter(r => k === 'all' || r.kind === k).length;
  return (
    <>
      <Kpis cols={3} items={[
        { label: 'Waiting for you', value: count('PENDING'), icon: Hourglass, tone: count('PENDING') ? 'warn' : 'good', active: filter === 'PENDING',
          sub: count('PENDING') ? `Oldest asked ${ago(daysAgo(String(oldest).slice(0, 10), today))}` : 'Nothing to decide', onClick: () => setFilter('PENDING') },
        { label: 'Approved', value: count('APPROVED'), icon: CheckCircle2, tone: 'good', active: filter === 'APPROVED', sub: 'Counted as asked', onClick: () => setFilter('APPROVED') },
        { label: 'Rejected', value: count('REJECTED'), icon: XCircle, tone: 'bad', active: filter === 'REJECTED', sub: 'Left as recorded', onClick: () => setFilter('REJECTED') },
      ]} />

      <div className="hr-head-row">
        <Chips label="Show" value={filter} onChange={setFilter} options={FILTERS.map(([value, label]) => ({ value, label, count: value === 'ALL' ? ofKind.length : count(value) }))} />
        {approvable.length > 0 && filter === 'PENDING' && (
          <button type="button" className="mac-btn mac-btn-primary" onClick={() => setAllOpen(true)}>
            <CheckCheck size={15} aria-hidden="true" /> Approve all ({approvable.length})
          </button>
        )}
      </div>
      <div className="hr-head-row">
        <Chips label="Kind" value={kind} onChange={setKind} options={KINDS.map(([value, label]) => ({ value, label, count: kindCount(value) || undefined }))} />
      </div>
      <p className="hr-note" style={{ marginTop: 0 }}>
        Employees ask when a punch is missing or wrong; on a work-from-home day their punches from outside the office wait here; partners ask for a punch out they forgot.
        Approving writes it in — the original punches stay underneath.
      </p>

      {shown.length === 0 ? (
        <EmptyPanel icon={CheckCircle2} title={filter === 'PENDING' ? 'Nothing waiting' : 'No requests here'} text={filter === 'PENDING' ? 'New requests appear here.' : 'Try another filter.'} />
      ) : (
        <div className="req-list">
          {shown.map(r => {
            const m = leaveMeta(r.status);
            const open = decide?.key === r.key;
            const KindIcon = KIND_ICON[r.kind];
            return (
              <article key={r.key} className={`mac-card req-card is-${String(r.status).toLowerCase()}`}>
                <header className="req-head">
                  <Avatar name={r.name} size={40} />
                  <div className="req-title">
                    <h3>{r.name}</h3>
                    <p>{fmtDayLong(r.date)} · {ago(daysAgo(r.date, today))}</p>
                  </div>
                  <span className="req-badges">
                    <Badge color={r.kind === 'home' ? 'purple' : r.kind === 'partner' ? 'blue' : 'gray'} icon={KindIcon}>{r.kind === 'partner' && r.isNew ? 'Missed punch in' : KIND_LABEL[r.kind]}</Badge>
                    <Badge color={m.color}>{m.label}</Badge>
                  </span>
                </header>

                {r.kind === 'home' ? (
                  <div className="req-compare">
                    <Times label={r.punchKind === 'IN' ? 'Punched in from home' : 'Punched out from home'} tone="is-new"
                      a={r.punchKind === 'IN' ? fmtTime(r.punchedAt) : ''} b={r.punchKind === 'IN' ? '' : fmtTime(r.punchedAt)} empty="" />
                  </div>
                ) : (
                  <div className="req-compare">
                    <Times label="Recorded now" a={r.recordedIn} b={r.recordedOut} empty={r.kind === 'partner' && r.isNew ? 'No session' : 'Nothing recorded'} />
                    <ArrowRight size={18} aria-hidden="true" className="req-arrow" />
                    <Times label="Asked for" tone="is-new" a={r.askedIn} b={r.askedOut} empty="No times given" />
                  </div>
                )}

                {r.reason && <blockquote className="req-reason">{r.reason}</blockquote>}
                {r.kind === 'home' && r.status === 'PENDING' && (
                  <p className="hr-note" style={{ margin: 0 }}>Work from home was approved for this day. Approve to count this punch at {fmtTime(r.punchedAt)}.</p>
                )}

                {r.decisionNote && <p className="req-decision"><Clock size={14} aria-hidden="true" /> {r.status === 'REJECTED' ? 'Rejected: ' : 'Note: '}{r.decisionNote}{r.decidedBy ? ` (${r.decidedBy})` : ''}</p>}

                {r.status === 'PENDING' && own(r) && (
                  <p className="hr-note" style={{ margin: 0 }}>This is your own request: another partner in charge of attendance or the super admin decides it.</p>
                )}
                {r.status === 'PENDING' && !own(r) && !open && (
                  <footer className="req-actions">
                    <button type="button" className="mac-btn mac-btn-secondary" onClick={() => { setDecide({ key: r.key, kind: 'reject', note: '' }); setNoteError(''); }}><X size={15} /> Reject</button>
{!refused(r) && <button type="button" className="mac-btn mac-btn-primary" onClick={() => { setDecide({ key: r.key, kind: 'approve', note: '' }); setNoteError(''); }}><Check size={15} /> Approve</button>}
                  </footer>
                )}
                {open && (
                  <div className={`req-decide is-${decide.kind}`}>
                    <Field label={decide.kind === 'reject' ? 'Why is it rejected? (they will see this)' : 'Note for them (optional)'} required={decide.kind === 'reject'} error={noteError}>
                      <textarea className="mac-input" rows={2} autoFocus value={decide.note} onChange={e => { setDecide(d => ({ ...d, note: e.target.value })); setNoteError(''); }}
                        placeholder={decide.kind === 'reject' ? 'e.g. The door camera shows you left at 5 pm' : 'e.g. Please punch out before leaving next time'} />
                    </Field>
                    <footer className="req-actions">
                      <button type="button" className="mac-btn mac-btn-secondary" onClick={() => setDecide(null)} disabled={busy}>Back</button>
                      <button type="button" className={`mac-btn ${decide.kind === 'reject' ? 'mac-btn-danger' : 'mac-btn-primary'}`} onClick={() => submit(r)} disabled={busy}>
                        {busy ? 'Saving…' : decide.kind === 'approve' ? (r.kind === 'home' ? 'Approve the punch' : r.kind === 'partner' ? 'Approve and set the punch out' : 'Approve and correct the day') : 'Reject the request'}
                      </button>
                    </footer>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog isOpen={allOpen} onClose={() => setAllOpen(false)} onConfirm={approveAll} danger={false}
        title={`Approve all ${approvable.length} waiting request${approvable.length === 1 ? '' : 's'}?`} confirmLabel="Approve all"
        message={`Each one is written in as asked${kind === 'all' ? '' : ` (only "${KINDS.find(k => k[0] === kind)?.[1]}")`}. Anything that cannot be approved — for example a month whose payroll is already final — stays waiting and is listed.`} />
    </>
  );
}
