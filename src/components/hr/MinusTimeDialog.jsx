// The first thing asked when a partner punches out: take anything off this session, such as lunch
// or a break? Nothing is taken off unless they say so, and the reason is optional. The punch times
// stay as they are; only the hours counted are less.
import { useState } from 'react';
import Modal from '../ui/Modal';
import { Chips, Field } from '../ui/kit';
import { fmtTime, partnerSessionMinutes } from '../../lib/hr';
import { fmtHours } from '../../lib/partnerHours';
import './MinusTimeDialog.css';

const QUICK = [0, 30, 60, 90, 120];
const digits = v => v.replace(/\D/g, '').slice(0, 2);

/** session: the open one; now: server clock in ms; onNext({ minusMinutes, minusReason }) goes on to the next step. */
export default function MinusTimeDialog({ session, now, onClose, onNext }) {
  const [h, setH] = useState('');
  const [m, setM] = useState('');
  const [reason, setReason] = useState('');
  const worked = partnerSessionMinutes(session, now);
  const minus = (+h || 0) * 60 + (+m || 0);
  const problem = (+m || 0) > 59 ? 'Minutes go up to 59.'
    : minus > 0 && minus >= worked ? `Take off less than the ${fmtHours(worked)} of this session.` : '';
  const pick = v => { setH(v ? String(Math.floor(v / 60)) : ''); setM(v ? String(v % 60) : ''); };
  function next(e) {
    e.preventDefault();
    if (!problem) onNext({ minusMinutes: minus, minusReason: minus ? reason.trim() : '' });
  }
  return (
    <Modal isOpen onClose={onClose} title="Take off any time?"
      description={`In since ${fmtTime(session.punchIn)}. Take off lunch, a break or anything else that was not work.`}
      footer={<>
        <button type="button" className="mac-btn mac-btn-secondary" onClick={onClose}>Not now (stay punched in)</button>
        <button type="submit" form="minus-form" className="mac-btn mac-btn-primary" disabled={!!problem}>{minus ? `Take off ${fmtHours(minus)}` : 'Nothing to take off'}</button>
      </>}>
      <form id="minus-form" className="mt" onSubmit={next}>
        <Chips label="Time to take off" value={minus} onChange={pick}
          options={QUICK.filter(v => !v || v < worked).map(v => ({ value: v, label: v ? fmtHours(v) : 'None' }))} />
        <div className="mt-time">
          <Field label="Hours">{id => <input id={id} className="mac-input" inputMode="numeric" placeholder="0" value={h} onChange={e => setH(digits(e.target.value))} />}</Field>
          <Field label="Minutes">{id => <input id={id} className="mac-input" inputMode="numeric" placeholder="00" value={m} onChange={e => setM(digits(e.target.value))} />}</Field>
        </div>
        {problem && <p className="mt-problem" role="alert">{problem}</p>}
        {minus > 0 && <Field label="Reason (optional)">{id => <input id={id} className="mac-input" maxLength={200} placeholder="Lunch" value={reason} onChange={e => setReason(e.target.value)} />}</Field>}
        <dl className="mt-sum" aria-live="polite">
          <div><dt>Punched in for</dt><dd>{fmtHours(worked)}</dd></div>
          <div><dt>Taken off</dt><dd>{minus ? `− ${fmtHours(minus)}` : '0h'}</dd></div>
          <div className="is-total"><dt>Counts as</dt><dd>{problem ? '–' : fmtHours(worked - minus)}</dd></div>
        </dl>
      </form>
    </Modal>
  );
}
