// The three small forms of Partner Hours.
//   PunchOutForm  the punch out of one session: set by the super admin, or asked for by the partner.
//                 The punch in is shown, never changed: a missed punch in is not added by anyone.
//   MeetingForm   the super admin adds a meeting for the partners who were there
//   TargetsForm   the super admin sets each partner's monthly hours
import { useState } from 'react';
import { RiCheckLine } from '@remixicon/react';
import Modal from '../ui/Modal';
import { Avatar } from '../ui/Avatar';
import { Field, FormGrid, useToast } from '../ui/kit';
import { Notice } from './parts';
import { partnerAttendanceAPI, partnerFixAPI, fmtTime, toHM, monthLabel } from '../../lib/hr';
import { addDays, dayLabel, fmtHours, minutesBetween } from '../../lib/partnerHours';
import './PartnerMonth.css';

const MAX_SESSION = 16 * 60;   // the server's limit

function useSave() {
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState('');
  async function run(work) {
    if (saving) return;
    setSaving(true); setFailure('');
    try { await work(); }
    catch (e) { setFailure(e?.message || 'Could not save. Please try again.'); setSaving(false); }
  }
  return { saving, failure, run };
}
const Foot = ({ id, onClose, saving, label }) => <>
  <button type="button" className="mac-btn mac-btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
  <button type="submit" form={id} className="mac-btn mac-btn-primary" disabled={saving}>{saving ? 'Saving…' : label}</button>
</>;
const Failure = ({ text }) => (text ? <div style={{ marginBottom: 12 }}><Notice tone="bad">{text}</Notice></div> : null);

// `ask`: the partner's request; otherwise the super admin's change. session = { id, name, date, punchIn, punchOut, note }
export function PunchOutForm({ session: s, ask, onClose, onSaved }) {
  const toast = useToast();
  const { saving, failure, run } = useSave();
  const [out, setOut] = useState(s.punchOut ? toHM(s.punchOut) : '');
  const [text, setText] = useState(ask ? '' : s.note || '');
  const [errors, setErrors] = useState({});
  const inAt = toHM(s.punchIn);
  const minutes = out ? minutesBetween(inAt, out) : 0;
  const nextDay = !!out && out <= inAt;
  function save() {
    const er = {};
    if (!out) er.out = ask ? 'Enter the time you left' : 'Enter the time they left';
    else if (minutes > MAX_SESSION) er.out = `Must be after ${fmtTime(s.punchIn)}, within 16 hours`;
    if (ask && !text.trim()) er.text = 'Say what happened';
    setErrors(er);
    if (Object.keys(er).length) return;
    run(async () => {
      if (ask) await partnerFixAPI.create({ sessionId: s.id, punchOut: out, reason: text.trim() });
      else await partnerAttendanceAPI.setPunchOut(s.id, { punchOut: out, note: text.trim() });
      toast.success(ask ? 'Request sent to the partner in charge of attendance' : 'Punch out saved');
      onSaved();
    });
  }
  return (
    <Modal isOpen onClose={() => !saving && onClose()} title={ask ? 'Ask for a punch out' : s.punchOut ? 'Change punch out' : 'Set punch out'}
      description={`${ask ? '' : `${s.name}, `}${dayLabel(s.date)}`} footer={<Foot id="pm-out" onClose={onClose} saving={saving} label={ask ? 'Send request' : 'Save punch out'} />}>
      <form id="pm-out" onSubmit={e => { e.preventDefault(); save(); }} noValidate>
        <Failure text={failure} />
        <FormGrid>
          <Field label="Punched in" hint="Cannot be changed.">
            {id => <input id={id} className="mac-input" type="time" value={inAt} disabled readOnly />}
          </Field>
          <Field label={ask ? 'You left at' : 'Left at'} required error={errors.out}
            hint={nextDay && minutes <= MAX_SESSION ? `After midnight, on ${dayLabel(addDays(s.date, 1))}` : 'Office time. After midnight is fine.'}>
            {id => <input id={id} className="mac-input" type="time" autoFocus value={out} onChange={e => { setOut(e.target.value); setErrors(x => ({ ...x, out: undefined })); }} />}
          </Field>
          <Field label={ask ? 'What happened' : 'Note'} required={ask} span={2} error={errors.text} hint={ask ? 'The session shows “By hand” with your reason once it is approved.' : 'Optional. The session shows “By hand” with your name.'}>
            {id => <textarea id={id} className="mac-input" rows={2} maxLength={ask ? 500 : 300} value={text} onChange={e => { setText(e.target.value); setErrors(x => ({ ...x, text: undefined })); }} placeholder="e.g. Forgot to punch out when leaving" />}
          </Field>
        </FormGrid>
        {out && minutes <= MAX_SESSION && <p className="pm-calc">This session will count <b>{fmtHours(minutes)}</b>.</p>}
      </form>
    </Modal>
  );
}

export function MeetingForm({ partners, today, onClose, onSaved }) {
  const toast = useToast();
  const { saving, failure, run } = useSave();
  const [v, setV] = useState({ title: '', date: today, from: '', to: '', userIds: [] });
  const [errors, setErrors] = useState({});
  const set = (k, val) => { setV(x => ({ ...x, [k]: val })); setErrors(e => ({ ...e, [k]: undefined })); };
  const toggle = id => set('userIds', v.userIds.includes(id) ? v.userIds.filter(x => x !== id) : [...v.userIds, id]);
  const valid = v.from && v.to && v.to > v.from;
  function save() {
    const er = {};
    if (!v.title.trim()) er.title = 'Say what the meeting was';
    if (!v.date) er.date = 'Pick the day';
    else if (v.date > today) er.date = 'Add it once it is over';
    if (!v.from) er.from = 'Enter the start';
    if (!v.to) er.to = 'Enter the end';
    else if (v.from && v.to <= v.from) er.to = 'Must be after the start';
    if (!v.userIds.length) er.userIds = 'Choose who was there';
    setErrors(er);
    if (Object.keys(er).length) return;
    run(async () => {
      await partnerAttendanceAPI.addMeeting({ ...v, title: v.title.trim() });
      toast.success('Meeting added');
      onSaved();
    });
  }
  return (
    <Modal isOpen onClose={() => !saving && onClose()} title="Add meeting" description="Counts towards the hours of everyone who was there."
      footer={<Foot id="pm-meeting" onClose={onClose} saving={saving} label="Add meeting" />}>
      <form id="pm-meeting" onSubmit={e => { e.preventDefault(); save(); }} noValidate>
        <Failure text={failure} />
        <FormGrid>
          <Field label="What was it" required span={2} error={errors.title}>
            {id => <input id={id} className="mac-input" maxLength={150} autoFocus value={v.title} onChange={e => set('title', e.target.value)} placeholder="e.g. Client meeting at their office" />}
          </Field>
          <Field label="Date" required span={2} error={errors.date}>
            {id => <input id={id} className="mac-input" type="date" max={today} value={v.date} onChange={e => set('date', e.target.value)} />}
          </Field>
          <Field label="From" required error={errors.from}>
            {id => <input id={id} className="mac-input" type="time" value={v.from} onChange={e => set('from', e.target.value)} />}
          </Field>
          <Field label="To" required error={errors.to}>
            {id => <input id={id} className="mac-input" type="time" value={v.to} onChange={e => set('to', e.target.value)} />}
          </Field>
          <div className={`field ${errors.userIds ? 'has-error' : ''}`} style={{ gridColumn: 'span 2' }}>
            <span className="field-label" id="pm-who-label">Who was there<span className="field-req" aria-hidden="true"> *</span></span>
            <div className="pm-pick-people" role="group" aria-labelledby="pm-who-label">
              {partners.map(p => {
                const on = v.userIds.includes(p.userId);
                return <button key={p.userId} type="button" className={`pm-person ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={() => toggle(p.userId)}><Avatar name={p.name} size={28} title="" />{p.name}{on && <RiCheckLine size={15} aria-hidden="true" />}</button>;
              })}
            </div>
            {errors.userIds && <span className="field-error" role="alert">{errors.userIds}</span>}
          </div>
        </FormGrid>
        {valid && <p className="pm-calc"><b>{fmtHours(minutesBetween(v.from, v.to))}</b> each. Time they were already punched in for is not counted twice.</p>}
      </form>
    </Modal>
  );
}

export function TargetsForm({ partners, month, onClose, onSaved }) {
  const toast = useToast();
  const { saving, failure, run } = useSave();
  const [v, setV] = useState(() => Object.fromEntries(partners.map(p => [p.userId, p.targetHours ? String(p.targetHours) : ''])));
  const bad = val => val !== '' && !(Number.isInteger(+val) && +val >= 1 && +val <= 744);
  function save() {
    if (partners.some(p => bad(v[p.userId]))) return;
    const changed = partners.filter(p => v[p.userId] !== '' && +v[p.userId] !== p.targetHours);
    run(async () => {
      for (const p of changed) await partnerAttendanceAPI.setTarget(p.userId, +v[p.userId]);
      if (changed.length) toast.success('Targets saved');
      onSaved();
    });
  }
  return (
    <Modal isOpen size="sm" onClose={() => !saving && onClose()} title="Monthly targets" description={`From ${monthLabel(month)} on. Earlier months keep the target they had.`}
      footer={<Foot id="pm-targets" onClose={onClose} saving={saving} label="Save targets" />}>
      <form id="pm-targets" onSubmit={e => { e.preventDefault(); save(); }} noValidate>
        <Failure text={failure} />
        <div className="pm-target-list">
          {partners.map(p => (
            <label key={p.userId} className="pm-target-row">
              <Avatar name={p.name} size={32} title="" />
              <span>{p.name}{bad(v[p.userId]) && <span className="field-error" role="alert" style={{ display: 'block' }}>1 to 744 hours</span>}</span>
              <input className="mac-input" type="number" min={1} max={744} inputMode="numeric" aria-label={`${p.name}: hours a month`} value={v[p.userId]} onChange={e => setV(x => ({ ...x, [p.userId]: e.target.value }))} />
            </label>
          ))}
        </div>
      </form>
    </Modal>
  );
}
