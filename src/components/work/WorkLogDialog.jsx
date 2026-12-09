// "What did you work on today?" — asked at every punch out (partners and employees), and
// openable any time from Attendance / Partner Hours to fill in or change a day.
// Each line is one pick from a fixed list: a current project the person is on, a past project
// (the Past Projects list), or Marketing, R&D, Meeting, Other development. Nobody adds their own
// kinds of work any more. Time is hours and minutes.
// Saving replaces that day's lines (see workTime.saveDay). When `required`, there is no way
// past it but saving at least one line: the punch out happens only after.
import { useEffect, useMemo, useState } from 'react';
import Modal from '../ui/Modal';
import { useToast, Field } from '../ui/kit';
import { directoryDB } from '../../lib/db';
import { workTime, workKinds, pastProjects } from '../../lib/work';
import { fmtMinutes, fmtDayLong } from '../../lib/hr';
import { Plus, Trash2 } from 'lucide-react';
import './WorkLog.css';

let seq = 0;
const blank = () => ({ key: `l${++seq}`, ref: '', h: '', m: '', note: '' });
// A line's pick: p:<current project> | x:<past project> | a:<kind of work>
const refOf = l => (l.projectId ? `p:${l.projectId}` : l.existingProjectId ? `x:${l.existingProjectId}` : l.activityId ? `a:${l.activityId}` : '');
const idOf = (ref, kind) => (ref.startsWith(`${kind}:`) ? ref.slice(2) : null);
const minutesOf = l => (Math.max(0, parseInt(l.h, 10) || 0) * 60) + Math.max(0, parseInt(l.m, 10) || 0);

/**
 * open, date (YYYY-MM-DD), workedMinutes (number or null: what the punches say so far),
 * required: punching out waits on this; submitLabel; onClose (cancel); onSaved(logs).
 */
export default function WorkLogDialog({ open, date, workedMinutes, required = false, submitLabel, onClose, onSaved }) {
  const toast = useToast();
  const [projects, setProjects] = useState(null);
  const [kinds, setKinds] = useState([]);
  const [past, setPast] = useState([]);
  const [lines, setLines] = useState([blank()]);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(null);

  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    setErrors({}); setLoadError(null); setProjects(null);
    Promise.all([
      directoryDB.projects(),
      workKinds.list().catch(() => []),
      pastProjects.list().catch(() => []),
      workTime.list({ from: date, to: date, mine: true }).catch(() => []),
    ]).then(([p, k, old, logs]) => {
      if (!live) return;
      setProjects(p.filter(x => !/^(completed|cancelled|closed)$/i.test(x.status || '')));
      setKinds(k);
      setPast(old);
      const mine = logs.filter(l => l.source === 'day');
      setLines(mine.length
        ? mine.map(l => ({ key: `l${++seq}`, ref: refOf(l), h: String(Math.floor(l.minutes / 60)), m: String(l.minutes % 60), note: l.note || '' }))
        : [blank()]);
    }).catch(e => { if (live) { console.error(e); setLoadError(e); setProjects([]); } });
    return () => { live = false; };
  }, [open, date]);

  const total = useMemo(() => lines.reduce((s, l) => s + minutesOf(l), 0), [lines]);
  const used = new Set(lines.map(l => l.ref).filter(Boolean));
  const setLine = (key, patch) => { setLines(ls => ls.map(l => (l.key === key ? { ...l, ...patch } : l))); setErrors(er => ({ ...er, [key]: undefined, form: undefined })); };

  async function save() {
    if (saving) return;
    const er = {};
    const filled = lines.filter(l => l.ref || minutesOf(l) > 0 || l.note.trim());
    filled.forEach(l => {
      if (!l.ref) er[l.key] = 'Pick what you worked on';
      else if (minutesOf(l) <= 0) er[l.key] = 'Give the time spent';
      else if ((parseInt(l.m, 10) || 0) > 59) er[l.key] = 'Minutes go up to 59';
    });
    if (!filled.length) er.form = 'Add at least one line, with its time.';
    if (total > 24 * 60) er.form = 'That is more than 24 hours.';
    setErrors(er);
    if (Object.keys(er).length) return;
    setSaving(true);
    try {
      const logs = await workTime.saveDay(date, filled.map(l => ({
        projectId: idOf(l.ref, 'p'), existingProjectId: idOf(l.ref, 'x'), activityId: idOf(l.ref, 'a'),
        minutes: minutesOf(l), note: l.note.trim(),
      })));
      onSaved?.(logs);
    } catch (e) { toast.error('Could not save your work', e); }
    setSaving(false);
  }

  const gap = workedMinutes != null ? workedMinutes - total : null;
  return (
    <Modal isOpen={open} onClose={() => { if (!saving) onClose?.(); }} size="lg"
      title={required ? 'Before you punch out: what did you work on?' : 'What did you work on?'}
      description={`${fmtDayLong(date)} · one line per project or kind of work, with hours and minutes`}
      footer={<>
        <button type="button" className="mac-btn mac-btn-secondary" onClick={onClose} disabled={saving}>{required ? 'Not now (stay punched in)' : 'Cancel'}</button>
        <button type="button" className="mac-btn mac-btn-primary" onClick={save} disabled={saving || projects == null}>{saving ? 'Saving…' : submitLabel || 'Save'}</button>
      </>}>
      <div className="wl">
        <div className="wl-sum" role="status">
          {workedMinutes != null && <span><small>Worked</small><b>{fmtMinutes(workedMinutes)}</b></span>}
          <span><small>Logged here</small><b>{fmtMinutes(total)}</b></span>
          {gap != null && gap !== 0 && <span className={gap > 0 ? 'is-gap' : 'is-over'}><small>{gap > 0 ? 'Not logged' : 'More than worked'}</small><b>{fmtMinutes(Math.abs(gap))}</b></span>}
        </div>
        {loadError && <p className="hr-note">Your projects could not be loaded: {loadError.message}. You can still pick a past project or a kind of work.</p>}
        {projects == null ? <p className="hr-note">Loading your projects…</p> : (
          <ul className="wl-lines">
            {lines.map((l, i) => (
              <li key={l.key} className="wl-line">
                <div className="wl-row">
                  <Field label={i === 0 ? 'What you worked on' : ''} error={errors[l.key]}>
                    <div className="wl-pick">
                      <select className="mac-input" value={l.ref} aria-label={`Line ${i + 1}: what you worked on`}
                        onChange={e => setLine(l.key, { ref: e.target.value })}>
                        <option value="">Choose…</option>
                        {projects.length > 0 && (
                          <optgroup label="Current projects">
                            {projects.map(p => <option key={p.id} value={`p:${p.id}`} disabled={used.has(`p:${p.id}`) && l.ref !== `p:${p.id}`}>{p.projectName}{p.clientName ? ` — ${p.clientName}` : ''}</option>)}
                          </optgroup>
                        )}
                        {past.length > 0 && (
                          <optgroup label="Past projects">
                            {past.map(p => <option key={p.id} value={`x:${p.id}`} disabled={used.has(`x:${p.id}`) && l.ref !== `x:${p.id}`}>{p.projectName}</option>)}
                          </optgroup>
                        )}
                        {kinds.length > 0 && (
                          <optgroup label="Other work">
                            {kinds.map(k => <option key={k.id} value={`a:${k.id}`} disabled={used.has(`a:${k.id}`) && l.ref !== `a:${k.id}`}>{k.name}</option>)}
                          </optgroup>
                        )}
                      </select>
                    </div>
                  </Field>
                  <Field label={i === 0 ? 'Hours' : ''}>
                    <input className="mac-input wl-num" type="number" inputMode="numeric" min="0" max="24" placeholder="0" aria-label={`Line ${i + 1}: hours`}
                      value={l.h} onChange={e => setLine(l.key, { h: e.target.value.replace(/\D/g, '').slice(0, 2) })} />
                  </Field>
                  <Field label={i === 0 ? 'Minutes' : ''}>
                    <input className="mac-input wl-num" type="number" inputMode="numeric" min="0" max="59" step="5" placeholder="00" aria-label={`Line ${i + 1}: minutes`}
                      value={l.m} onChange={e => setLine(l.key, { m: e.target.value.replace(/\D/g, '').slice(0, 2) })} />
                  </Field>
                  <button type="button" className="mac-btn mac-btn-ghost wl-icon wl-del" aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1}
                    onClick={() => setLines(ls => ls.filter(x => x.key !== l.key))}><Trash2 size={16} /></button>
                </div>
                <input className="mac-input wl-note" maxLength={2000} placeholder="What you did (optional)" aria-label={`Line ${i + 1}: note`}
                  value={l.note} onChange={e => setLine(l.key, { note: e.target.value })} />
              </li>
            ))}
          </ul>
        )}
        {errors.form && <p className="wl-error" role="alert">{errors.form}</p>}
        <button type="button" className="mac-btn mac-btn-ghost wl-more" onClick={() => setLines(ls => [...ls, blank()])} disabled={lines.length >= 30}>
          <Plus size={15} aria-hidden="true" /> Add another line
        </button>
      </div>
    </Modal>
  );
}
