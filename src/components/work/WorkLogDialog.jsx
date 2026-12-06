// "What did you work on today?" — asked at every punch out (partners and employees), and
// openable any time from Attendance / Partner Hours to fill in or change a day.
// Each line is a project the person is on, or a kind of work ("Internal meeting") that anyone
// can add with +; what one person adds, everyone can pick. Time is hours and minutes.
// Saving replaces that day's lines (see workTime.saveDay). When `required`, there is no way
// past it but saving at least one line: the punch out happens only after.
import { useEffect, useMemo, useRef, useState } from 'react';
import Modal from '../ui/Modal';
import { useToast, Field } from '../ui/kit';
import { directoryDB } from '../../lib/db';
import { workTime, workKinds } from '../../lib/work';
import { fmtMinutes, fmtDayLong } from '../../lib/hr';
import { Plus, Trash2, FolderKanban, Tag } from 'lucide-react';
import './WorkLog.css';

let seq = 0;
const blank = () => ({ key: `l${++seq}`, ref: '', h: '', m: '', note: '' });
const minutesOf = l => (Math.max(0, parseInt(l.h, 10) || 0) * 60) + Math.max(0, parseInt(l.m, 10) || 0);

/**
 * open, date (YYYY-MM-DD), workedMinutes (number or null: what the punches say so far),
 * required: punching out waits on this; submitLabel; onClose (cancel); onSaved(logs).
 */
export default function WorkLogDialog({ open, date, workedMinutes, required = false, submitLabel, onClose, onSaved }) {
  const toast = useToast();
  const [projects, setProjects] = useState(null);
  const [kinds, setKinds] = useState([]);
  const [lines, setLines] = useState([blank()]);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [adding, setAdding] = useState(null);      // { lineKey, name }
  const [addBusy, setAddBusy] = useState(false);
  const addRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    setErrors({}); setLoadError(null); setProjects(null); setAdding(null);
    Promise.all([
      directoryDB.projects(),
      workKinds.list().catch(() => []),
      workTime.list({ from: date, to: date, mine: true }).catch(() => []),
    ]).then(([p, k, logs]) => {
      if (!live) return;
      setProjects(p.filter(x => !/^(completed|cancelled|closed)$/i.test(x.status || '')));
      setKinds(k);
      const mine = logs.filter(l => l.source === 'day');
      setLines(mine.length
        ? mine.map(l => ({ key: `l${++seq}`, ref: l.projectId ? `p:${l.projectId}` : `a:${l.activityId}`, h: String(Math.floor(l.minutes / 60)), m: String(l.minutes % 60), note: l.note || '' }))
        : [blank()]);
    }).catch(e => { if (live) { console.error(e); setLoadError(e); setProjects([]); } });
    return () => { live = false; };
  }, [open, date]);

  useEffect(() => { if (adding) addRef.current?.focus(); }, [adding]);

  const total = useMemo(() => lines.reduce((s, l) => s + minutesOf(l), 0), [lines]);
  const used = new Set(lines.map(l => l.ref).filter(Boolean));
  const setLine = (key, patch) => { setLines(ls => ls.map(l => (l.key === key ? { ...l, ...patch } : l))); setErrors(er => ({ ...er, [key]: undefined, form: undefined })); };

  async function addKind() {
    const name = (adding?.name || '').trim();
    if (!name || addBusy) return;
    setAddBusy(true);
    try {
      const k = await workKinds.create(name);
      setKinds(ks => (ks.some(x => x.id === k.id) ? ks : [...ks, k].sort((a, b) => a.name.localeCompare(b.name))));
      setLine(adding.lineKey, { ref: `a:${k.id}` });
      setAdding(null);
      toast.success(`"${k.name}" added — everyone can pick it now`);
    } catch (e) { toast.error('Could not add it', e); }
    setAddBusy(false);
  }

  async function save() {
    if (saving) return;
    const er = {};
    const filled = lines.filter(l => l.ref || minutesOf(l) > 0 || l.note.trim());
    filled.forEach(l => {
      if (!l.ref) er[l.key] = 'Pick a project or kind of work';
      else if (minutesOf(l) <= 0) er[l.key] = 'Give the time spent';
      else if ((parseInt(l.m, 10) || 0) > 59) er[l.key] = 'Minutes go up to 59';
    });
    if (!filled.length) er.form = 'Add at least one project or kind of work, with its time.';
    if (total > 24 * 60) er.form = 'That is more than 24 hours.';
    setErrors(er);
    if (Object.keys(er).length) return;
    setSaving(true);
    try {
      const logs = await workTime.saveDay(date, filled.map(l => ({
        projectId: l.ref.startsWith('p:') ? l.ref.slice(2) : null,
        activityId: l.ref.startsWith('a:') ? l.ref.slice(2) : null,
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
        {loadError && <p className="hr-note">Your projects could not be loaded: {loadError.message}. You can still pick a kind of work.</p>}
        {projects == null ? <p className="hr-note">Loading your projects…</p> : (
          <ul className="wl-lines">
            {lines.map((l, i) => (
              <li key={l.key} className="wl-line">
                <div className="wl-row">
                  <Field label={i === 0 ? 'Project or kind of work' : ''} error={errors[l.key]}>
                    <div className="wl-pick">
                      <select className="mac-input" value={l.ref} aria-label={`Line ${i + 1}: project or kind of work`}
                        onChange={e => setLine(l.key, { ref: e.target.value })}>
                        <option value="">Choose…</option>
                        {projects.length > 0 && (
                          <optgroup label="Projects">
                            {projects.map(p => <option key={p.id} value={`p:${p.id}`} disabled={used.has(`p:${p.id}`) && l.ref !== `p:${p.id}`}>{p.projectName}{p.clientName ? ` — ${p.clientName}` : ''}</option>)}
                          </optgroup>
                        )}
                        {kinds.length > 0 && (
                          <optgroup label="Other work">
                            {kinds.map(k => <option key={k.id} value={`a:${k.id}`} disabled={used.has(`a:${k.id}`) && l.ref !== `a:${k.id}`}>{k.name}</option>)}
                          </optgroup>
                        )}
                      </select>
                      <button type="button" className="mac-btn mac-btn-secondary wl-icon" aria-label="Add a new kind of work" title="Add a new kind of work (everyone can pick it)"
                        onClick={() => setAdding({ lineKey: l.key, name: '' })}><Plus size={16} /></button>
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
                {adding?.lineKey === l.key && (
                  <div className="wl-add">
                    <Tag size={15} aria-hidden="true" />
                    <input ref={addRef} className="mac-input" maxLength={80} placeholder="e.g. Internal meeting, Sales call, Training"
                      value={adding.name} onChange={e => setAdding(a => ({ ...a, name: e.target.value }))}
                      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addKind(); } if (e.key === 'Escape') { e.stopPropagation(); setAdding(null); } }} />
                    <button type="button" className="mac-btn mac-btn-primary" onClick={addKind} disabled={addBusy || !adding.name.trim()}>{addBusy ? 'Adding…' : 'Add'}</button>
                    <button type="button" className="mac-btn mac-btn-ghost" onClick={() => setAdding(null)}>Cancel</button>
                  </div>
                )}
                <input className="mac-input wl-note" maxLength={2000} placeholder="What you did (optional)" aria-label={`Line ${i + 1}: note`}
                  value={l.note} onChange={e => setLine(l.key, { note: e.target.value })} />
              </li>
            ))}
          </ul>
        )}
        {errors.form && <p className="wl-error" role="alert">{errors.form}</p>}
        <button type="button" className="mac-btn mac-btn-ghost wl-more" onClick={() => setLines(ls => [...ls, blank()])} disabled={lines.length >= 30}>
          <FolderKanban size={15} aria-hidden="true" /> Add another project
        </button>
      </div>
    </Modal>
  );
}
