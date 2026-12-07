// Strategy planner. The partners meet every three months, from January, and plan in three steps:
//   1. strengths, weaknesses, opportunities and threats — and for each, what we will do about it:
//      what, how, who and when;
//   2. the manpower that needs;
//   3. the 3 year, annual and quarterly targets.
// One plan per meeting; the next one starts as a copy of the last, so only what moved is changed.
// The company is Codelix unless another name is typed. Everything typed is saved by itself.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { RiAddLine, RiArrowLeftLine, RiArrowRightLine, RiCloseLine, RiDeleteBinLine, RiPrinterLine } from '@remixicon/react';
import Header from '../components/layout/Header';
import Modal from '../components/ui/Modal';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import { EmptyPanel, ErrorPanel, SkeletonRows, useToast } from '../components/ui/kit';
import { useAuth } from '../contexts/AuthContext';
import { usePeople } from '../lib/people';
import { DEFAULT_COMPANY, MAX_DRIVERS, PLANS, SWOT, blankDriver, blankItem, blankSheet, copySheet, manpowerTotals, quarterOptions, strategyDB } from '../lib/strategy';
import { computeNumbers, loadNumbers } from '../lib/strategyNumbers';
import StrategyNumbers from './StrategyNumbers';
import './Strategy.css';

const STEPS = [
  ['swot', 'Strengths to threats', 'What is going for us and against us, and what we will do about each'],
  ['manpower', 'Manpower', 'The people that plan needs, department by department'],
  ['targets', 'Targets', 'The 3 year, annual and quarterly numbers'],
];

// Immutable "set the value at this path" for the one JSON document
function setIn(obj, path, value) {
  if (!path.length) return value;
  const [k, ...rest] = path;
  const copy = Array.isArray(obj) ? [...obj] : { ...(obj || {}) };
  copy[k] = setIn(copy[k], rest, value);
  return copy;
}

// One cell of the sheet: grows with what is typed, like a wrapped Excel cell.
function Cell({ value, onChange, placeholder, label, strong, center }) {
  return (
    <textarea className={`st-cell${strong ? ' strong' : ''}${center ? ' center' : ''}`} rows={1} value={value ?? ''} placeholder={placeholder || ''}
      aria-label={label} onChange={e => onChange(e.target.value)} />
  );
}

// The people of the company (partners and team), for every "who" on the plan.
const PeopleCtx = createContext([]);
const splitNames = v => String(v || '').split(',').map(x => x.trim()).filter(Boolean);
const isoDate = v => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : '');
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// Names picked from the company's people, never typed. Kept as "A, B" so old plans still read.
function PeoplePick({ value, onChange, label, placeholder = 'Choose' }) {
  const people = useContext(PeopleCtx);
  const names = splitNames(value);
  const left = people.filter(p => !names.includes(p.name));
  const partners = left.filter(p => p.kind === 'partner'), team = left.filter(p => p.kind !== 'partner');
  return (
    <div className="st-people">
      {names.map(n => (
        <span className="st-chip" key={n}>{n}<button type="button" aria-label={`Remove ${n}`} onClick={() => onChange(names.filter(x => x !== n).join(', '))}><RiCloseLine size={12} /></button></span>
      ))}
      {left.length > 0 && (
        <select className="st-addperson" aria-label={label} value="" onChange={e => { if (e.target.value) onChange([...names, e.target.value].join(', ')); }}>
          <option value="">{names.length ? '+ Add' : placeholder}</option>
          {partners.length > 0 && <optgroup label="Partners">{partners.map(p => <option key={`p${p.id}`} value={p.name}>{p.name}</option>)}</optgroup>}
          {team.length > 0 && <optgroup label="Team">{team.map(p => <option key={`e${p.id}`} value={p.name}>{p.name}</option>)}</optgroup>}
        </select>
      )}
    </div>
  );
}
function DateCell({ value, onChange, label }) {
  return <input type="date" className="st-cell st-date" value={isoDate(value)} aria-label={label} onChange={e => onChange(e.target.value)} />;
}

function RemoveBtn({ onClick, label }) {
  return <button type="button" className="st-x" onClick={onClick} aria-label={label} title={label}><RiCloseLine size={15} /></button>;
}
function AddBtn({ onClick, children }) {
  return <button type="button" className="st-add" onClick={onClick}><RiAddLine size={14} />{children}</button>;
}

// A plain table of rows: `cols` = [{ key, label, width?, placeholder? }]
function Rows({ rows, cols, onChange, addLabel, blank, min = 0 }) {
  const set = (i, k, v) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div className="st-tablewrap">
      <table className="st-table">
        <thead><tr>{cols.map(c => <th key={c.key} style={c.width ? { width: c.width } : undefined}>{c.label}</th>)}<th className="st-xcol" /></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {cols.map(c => <td key={c.key}>{c.people ? <PeoplePick value={r[c.key]} onChange={v => set(i, c.key, v)} label={`${c.label}, row ${i + 1}`} /> : <Cell value={r[c.key]} onChange={v => set(i, c.key, v)} label={`${c.label}, row ${i + 1}`} placeholder={c.placeholder} />}</td>)}
              <td className="st-xcol">{rows.length > min && <RemoveBtn onClick={() => onChange(rows.filter((_, j) => j !== i))} label={`Remove row ${i + 1}`} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <AddBtn onClick={() => onChange([...rows, blank()])}>{addLabel}</AddBtn>
    </div>
  );
}

function Section({ title, children, tone }) {
  return (
    <section className={`mac-card st-section${tone ? ` tone-${tone}` : ''}`}>
      <h2 className="st-band">{title}</h2>
      <div className="st-body">{children}</div>
    </section>
  );
}
const Labelled = ({ label, children }) => <label className="st-field"><span>{label}</span>{children}</label>;

// Strengths / weaknesses / opportunities / threats: each point, its current status, and up to five drivers.
function SwotBlock({ def, items, onChange }) {
  const setItem = (i, patch) => onChange(items.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const setDriver = (i, d, k, v) => setItem(i, { drivers: items[i].drivers.map((x, j) => (j === d ? { ...x, [k]: v } : x)) });
  return (
    <div className={`st-swot tone-${def.tone}`}>
      <div className="st-tablewrap">
        <table className="st-table">
          <colgroup>
            <col style={{ width: '17%' }} />{def.status && <col style={{ width: '10%' }} />}<col /><col style={{ width: '21%' }} /><col style={{ width: '16%' }} /><col style={{ width: 138 }} /><col style={{ width: 34 }} />
          </colgroup>
          <thead>
            <tr>
              <th rowSpan={2}>{def.one[0].toUpperCase()}{def.one.slice(1)}</th>
              {def.status && <th rowSpan={2}>Current status</th>}
              <th colSpan={4}>{def.drivers}</th>
              <th rowSpan={2} className="st-xcol" />
            </tr>
            <tr><th>What</th><th>How</th><th>Who</th><th>When</th></tr>
          </thead>
          <tbody>
            {items.map((it, i) => it.drivers.map((d, di) => (
              <tr key={`${i}-${di}`} className={di === 0 ? 'st-first' : ''}>
                {di === 0 && <td rowSpan={it.drivers.length} className="st-point"><Cell strong value={it.item} onChange={v => setItem(i, { item: v })} label={`${def.title} ${i + 1}`} placeholder={`${def.one[0].toUpperCase()}${def.one.slice(1)} ${i + 1}`} /></td>}
                {di === 0 && def.status && <td rowSpan={it.drivers.length}><Cell value={it.status} onChange={v => setItem(i, { status: v })} label={`Current status of ${def.title.toLowerCase()} ${i + 1}`} placeholder="e.g. 80%" /></td>}
                <td><div className="st-driver"><span className="st-n">{di + 1}.</span><Cell value={d.what} onChange={v => setDriver(i, di, 'what', v)} label={`Action ${di + 1}: what`} /></div></td>
                <td><Cell value={d.how} onChange={v => setDriver(i, di, 'how', v)} label={`Action ${di + 1}: how`} /></td>
                <td><PeoplePick value={d.who} onChange={v => setDriver(i, di, 'who', v)} label={`Action ${di + 1}: who`} /></td>
                <td>
                  <div className="st-driver">
                    <DateCell value={d.when} onChange={v => setDriver(i, di, 'when', v)} label={`Action ${di + 1}: when`} />
                    {it.drivers.length > 1 && <RemoveBtn onClick={() => setItem(i, { drivers: it.drivers.filter((_, j) => j !== di) })} label={`Remove action ${di + 1}`} />}
                  </div>
                </td>
                {di === 0 && (
                  <td rowSpan={it.drivers.length} className="st-xcol">
                    <div className="st-rowtools">
                      {it.drivers.length < MAX_DRIVERS && <button type="button" className="st-x" title="Add an action" aria-label={`Add an action to ${def.one} ${i + 1}`} onClick={() => setItem(i, { drivers: [...it.drivers, blankDriver()] })}><RiAddLine size={15} /></button>}
                      {items.length > 1 && <RemoveBtn onClick={() => onChange(items.filter((_, j) => j !== i))} label={`Remove ${def.title.toLowerCase()} ${i + 1}`} />}
                    </div>
                  </td>
                )}
              </tr>
            )))}
          </tbody>
        </table>
        <AddBtn onClick={() => onChange([...items, blankItem()])}>Add {/^[aeiou]/.test(def.one) ? 'an' : 'a'} {def.one}</AddBtn>
      </div>
    </div>
  );
}

// 3 year / annual / quarterly plan: targets, reach or SMART numbers, drivers and the theme.
function PlanBlock({ def, plan, onChange }) {
  const set = patch => onChange({ ...plan, ...patch });
  return (
    <Section title={def.title}>
      <div className="st-plan">
        <div className="st-plan-col">
          <h3 className="st-sub">Targets</h3>
          <Labelled label="Date"><Cell value={plan.date} onChange={v => set({ date: v })} label={`${def.title}: date`} placeholder="By when" /></Labelled>
          <Labelled label={def.revenue}><Cell strong value={plan.revenue} onChange={v => set({ revenue: v })} label={`${def.title}: ${def.revenue}`} /></Labelled>
          <Labelled label="Target profit"><Cell strong value={plan.profit} onChange={v => set({ profit: v })} label={`${def.title}: target profit`} /></Labelled>
        </div>
        <div className="st-plan-col">
          <h3 className="st-sub">{def.reach}</h3>
          <Rows rows={plan.reach} onChange={reach => set({ reach })} addLabel="Add a line" blank={() => ({ label: '', value: '' })}
            cols={[{ key: 'label', label: 'For', width: '42%' }, { key: 'value', label: 'Number / detail' }]} />
        </div>
        <div className="st-plan-col wide">
          <h3 className="st-sub">{def.drivers}</h3>
          <Rows rows={plan.drivers} onChange={drivers => set({ drivers })} addLabel="Add a driver" blank={() => ({ what: '', who: '' })} min={1}
            cols={[{ key: 'what', label: 'What' }, { key: 'who', label: 'Who', width: '34%', people: true }]} />
          <Labelled label="Theme"><Cell value={plan.theme} onChange={v => set({ theme: v })} label={`${def.title}: theme`} placeholder="One line the whole team remembers" /></Labelled>
        </div>
      </div>
    </Section>
  );
}

// Above every step: whose plan this is, when the meeting is held and who is in it.
function MeetingDetails({ sheet, set }) {
  return (
    <section className="mac-card st-details">
      <Labelled label="Company"><Cell strong value={sheet.company.name} onChange={x => set(['company', 'name'], x)} label="Company name" placeholder={DEFAULT_COMPANY} /></Labelled>
      <Labelled label="Meeting date"><DateCell value={sheet.company.date} onChange={x => set(['company', 'date'], x)} label="Meeting date" /></Labelled>
      <div className="st-field"><span>In the meeting</span><PeoplePick value={sheet.company.team} onChange={x => set(['company', 'team'], x)} label="Add someone to the meeting" placeholder="Choose people" /></div>
    </section>
  );
}

function SwotStep({ sheet, set }) {
  return SWOT.map(def => (
    <Section key={def.key} title={def.title} tone={def.tone}>
      <SwotBlock def={def} items={sheet.swot[def.key]} onChange={x => set(['swot', def.key], x)} />
    </Section>
  ));
}

function TargetsStep({ sheet, set }) {
  return PLANS.map(def => <PlanBlock key={def.key} def={def} plan={sheet.plans[def.key]} onChange={x => set(['plans', def.key], x)} />);
}

function ManpowerTab({ mp, set }) {
  const totals = useMemo(() => manpowerTotals(mp), [mp]);
  const setRow = (i, patch) => set(['manpower', 'rows'], mp.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const setCols = cols => set(['manpower', 'cols'], cols);
  const addCol = () => set(['manpower'], { ...mp, cols: [...mp.cols, { label: '', target: '' }], rows: mp.rows.map(r => ({ ...r, vals: [...(r.vals || []), ''] })) });
  const dropCol = i => set(['manpower'], { ...mp, cols: mp.cols.filter((_, j) => j !== i), rows: mp.rows.map(r => ({ ...r, vals: (r.vals || []).filter((_, j) => j !== i) })) });
  return (
    <Section title="Manpower plan">
      <p className="st-hint">People needed in each department for each period. The first row is the turnover that head count is planned for. Totals add up by themselves.</p>
      <div className="st-tablewrap">
        <table className="st-table st-grid">
          <thead>
            <tr>
              <th style={{ minWidth: 130 }}>Department</th><th style={{ minWidth: 150 }}>Designation</th><th style={{ minWidth: 80 }}>Existing</th>
              {mp.cols.map((c, i) => (
                <th key={i} style={{ minWidth: 104 }}>
                  <div className="st-driver"><Cell center strong value={c.label} onChange={x => setCols(mp.cols.map((y, j) => (j === i ? { ...y, label: x } : y)))} label={`Period ${i + 1}`} placeholder="Period" />
                    {mp.cols.length > 1 && <RemoveBtn onClick={() => dropCol(i)} label={`Remove period ${c.label || i + 1}`} />}</div>
                </th>
              ))}
              <th className="st-xcol"><button type="button" className="st-x" onClick={addCol} title="Add a period" aria-label="Add a period"><RiAddLine size={15} /></button></th>
            </tr>
            <tr className="st-targetrow">
              <th colSpan={3} style={{ textAlign: 'right' }}>Turnover target</th>
              {mp.cols.map((c, i) => <th key={i}><Cell center value={c.target} onChange={x => setCols(mp.cols.map((y, j) => (j === i ? { ...y, target: x } : y)))} label={`Turnover target for ${c.label || `period ${i + 1}`}`} placeholder="e.g. 15 Cr" /></th>)}
              <th className="st-xcol" />
            </tr>
          </thead>
          <tbody>
            {mp.rows.map((r, i) => (
              <tr key={i} className={i === 0 || mp.rows[i - 1].dept !== r.dept ? 'st-first' : ''}>
                <td><Cell strong value={r.dept} onChange={x => setRow(i, { dept: x })} label={`Department, row ${i + 1}`} /></td>
                <td><Cell value={r.role} onChange={x => setRow(i, { role: x })} label={`Designation, row ${i + 1}`} /></td>
                <td><Cell center value={r.existing} onChange={x => setRow(i, { existing: x })} label={`Existing ${r.role || 'people'}`} /></td>
                {mp.cols.map((c, ci) => <td key={ci}><Cell center value={r.vals?.[ci]} onChange={x => setRow(i, { vals: mp.cols.map((_, j) => (j === ci ? x : r.vals?.[j] ?? '')) })} label={`${r.role || r.dept}, ${c.label || `period ${ci + 1}`}`} /></td>)}
                <td className="st-xcol">{mp.rows.length > 1 && <RemoveBtn onClick={() => set(['manpower', 'rows'], mp.rows.filter((_, j) => j !== i))} label={`Remove ${r.role || r.dept || `row ${i + 1}`}`} />}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><th colSpan={2} style={{ textAlign: 'right' }}>Total people</th>{totals.map((t, i) => <th key={i} className="st-total">{t || '—'}</th>)}<th className="st-xcol" /></tr>
          </tfoot>
        </table>
        <AddBtn onClick={() => set(['manpower', 'rows'], [...mp.rows, { dept: mp.rows[mp.rows.length - 1]?.dept || '', role: '', existing: '', vals: mp.cols.map(() => '') }])}>Add a designation</AddBtn>
      </div>
      <Labelled label="Notes (e.g. conversions per month, average order value)"><Cell value={mp.notes} onChange={x => set(['manpower', 'notes'], x)} label="Manpower notes" /></Labelled>
    </Section>
  );
}

// "New meeting": which quarter it plans, and whether it starts as a copy of the open plan.
function NewMeeting({ open, onClose, current, taken, onCreate }) {
  const quarters = useMemo(() => quarterOptions(), []);
  const firstFree = quarters.find((q, i) => i > 0 && !taken.includes(q.key)) || quarters[1];
  const [quarter, setQuarter] = useState(firstFree.key);
  const [copy, setCopy] = useState(!!current);
  useEffect(() => { if (open) { setQuarter(firstFree.key); setCopy(!!current); } }, [open, current, firstFree.key]);
  const picked = quarters.find(q => q.key === quarter) || firstFree;
  const submit = e => { e.preventDefault(); onCreate(picked.title, picked.key, copy); };
  return (
    <Modal isOpen={open} onClose={onClose} title="New meeting" description="One plan per meeting. The meeting is held every three months, from January."
      footer={<><button type="button" className="mac-btn mac-btn-secondary" onClick={onClose}>Cancel</button><button type="submit" form="st-new" className="mac-btn mac-btn-primary">Start planning</button></>}>
      <form id="st-new" onSubmit={submit} noValidate className="st-stack">
        <label className="st-field"><span>Quarter this meeting plans</span>
          <select className="mac-select" value={quarter} onChange={e => setQuarter(e.target.value)}>
            {quarters.map(q => <option key={q.key} value={q.key}>{q.label}{taken.includes(q.key) ? ' (already has a plan)' : ''}</option>)}
          </select>
        </label>
        <p className="st-hint">It will be named “{picked.title}”.</p>
        {current && (
          <fieldset className="st-choice">
            <legend>Start from</legend>
            <label><input type="radio" name="st-from" checked={copy} onChange={() => setCopy(true)} /> The last plan, “{current.title || 'the open plan'}” <span className="faint">(change only what moved)</span></label>
            <label><input type="radio" name="st-from" checked={!copy} onChange={() => setCopy(false)} /> An empty plan</label>
          </fieldset>
        )}
      </form>
    </Modal>
  );
}

export default function Strategy() {
  const { displayName } = useAuth();
  const toast = useToast();
  const { people } = usePeople();
  const active = useMemo(() => people.filter(p => p.active !== false), [people]);
  const [raw, setRaw] = useState(null);
  useEffect(() => { let on = true; loadNumbers().then(r => { if (on) setRaw(r); }); return () => { on = false; }; }, []);
  const [list, setList] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [sheet, setSheet] = useState(null);
  const [opening, setOpening] = useState(false);
  const [tab, setTab] = useState('swot');
  const [saveState, setSaveState] = useState('saved');      // saved | dirty | saving | failed
  const [newOpen, setNewOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const latest = useRef(null);
  const timer = useRef(null);
  const saving = useRef(false);
  const flushAgain = useRef(() => {});

  const open = useCallback(async id => {
    setOpening(true);
    try {
      const s = await strategyDB.get(id);
      latest.current = s; setSheet(s); setSaveState('saved');
      try { localStorage.setItem('strategy.last', id); } catch { /* private window */ }
    } catch (e) { toast.error('Could not open the plan', e); }
    setOpening(false);
  }, [toast]);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const rows = await strategyDB.list();
      setList(rows);
      let last = null;
      try { last = localStorage.getItem('strategy.last'); } catch { /* private window */ }
      const first = rows.find(r => r.id === last) || rows[0];
      if (first) await open(first.id);
    } catch (e) { setLoadError(e); }
  }, [open]);
  useEffect(() => { load(); }, [load]);

  // Saves what is on screen now; if more was typed meanwhile, saves again.
  const flush = useCallback(async () => {
    if (saving.current || !latest.current) return;
    saving.current = true;
    clearTimeout(timer.current);
    const sent = latest.current;
    setSaveState('saving');
    try {
      const saved = await strategyDB.save(sent, displayName);
      setList(ls => { const line = { id: saved.id, title: saved.title, quarter: saved.quarter || '', date: saved.company?.date || '', updatedAt: saved.updatedAt, updatedBy: saved.updatedBy }; return (ls || []).some(x => x.id === saved.id) ? ls.map(x => (x.id === saved.id ? line : x)) : [line, ...(ls || [])]; });
      saving.current = false;
      if (latest.current !== sent) flushAgain.current(); else setSaveState('saved');
    } catch (e) {
      saving.current = false;
      setSaveState('failed');
      toast.error('Could not save the plan. Your changes are still on this screen', e);
    }
  }, [displayName, toast]);
  useEffect(() => { flushAgain.current = flush; }, [flush]);

  const set = useCallback((path, value) => {
    setSheet(s => { const next = setIn(s, path, value); latest.current = next; return next; });
    setSaveState('dirty');
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 900);
  }, [flush]);

  // Leaving with unsaved typing: save first (the browser warns if it could not yet).
  useEffect(() => {
    const warn = e => { if (saveState === 'dirty' || saveState === 'saving' || saveState === 'failed') { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [saveState]);
  useEffect(() => () => { clearTimeout(timer.current); }, []);

  async function create(title, quarter, copy) {
    if (saveState === 'dirty') await flush();
    const next = copy && sheet ? copySheet(sheet, title, quarter) : blankSheet(title, quarter);
    // the meeting is today and every partner is in it, until someone says otherwise
    next.company = { ...next.company, date: todayIso(), team: next.company.team || active.filter(p => p.kind === 'partner').map(p => p.name).join(', ') };
    try {
      const saved = await strategyDB.save(next, displayName);
      latest.current = saved; setSheet(saved); setSaveState('saved'); setTab('swot'); setNewOpen(false);
      setList(ls => [{ id: saved.id, title: saved.title, quarter: saved.quarter || '', date: saved.company?.date || '', updatedAt: saved.updatedAt, updatedBy: saved.updatedBy }, ...(ls || [])]);
      try { localStorage.setItem('strategy.last', saved.id); } catch { /* private window */ }
      toast.success('Plan started');
    } catch (e) { toast.error('Could not start the plan', e); }
  }

  async function remove() {
    const id = sheet.id;
    await strategyDB.remove(id);
    const rest = (list || []).filter(x => x.id !== id);
    setList(rest); setSheet(null); latest.current = null; setSaveState('saved');
    if (rest[0]) await open(rest[0].id);
    toast.success('Plan deleted');
  }

  async function pick(id) {
    if (id === sheet?.id) return;
    if (saveState === 'dirty') await flush();
    open(id);
  }

  const status = { saved: sheet?.updatedAt ? `Saved${sheet.updatedBy ? ` · ${sheet.updatedBy}` : ''}` : 'Saved', dirty: 'Saving…', saving: 'Saving…', failed: 'Not saved' }[saveState];

  const quarter = sheet?.quarter;
  const nums = useMemo(() => (raw ? computeNumbers(raw, quarter) : null), [raw, quarter]);
  // Head count from Employees into "Existing": matching rows are filled, missing ones are added.
  function fillExisting(groups) {
    const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
    const mp = latest.current.manpower;
    const rows = mp.rows.map(r => { const g = groups.find(x => same(x.dept, r.dept) && same(x.role, r.role)); return g ? { ...r, existing: String(g.count) } : r; });
    const extra = groups.filter(g => !mp.rows.some(r => same(g.dept, r.dept) && same(g.role, r.role))).map(g => ({ dept: g.dept, role: g.role, existing: String(g.count), vals: mp.cols.map(() => '') }));
    set(['manpower', 'rows'], [...rows, ...extra]);
    toast.success(extra.length ? `Filled, and added ${extra.length} job title${extra.length === 1 ? '' : 's'} the plan did not have` : 'Existing head count filled');
  }

  const stepAt = STEPS.findIndex(x => x[0] === tab);
  const taken = (list || []).map(x => x.quarter).filter(Boolean);

  return (
    <PeopleCtx.Provider value={active}>
      <Header title="Strategy Planner" subtitle="Every three months: strengths to threats and what we do about them, then manpower, then targets" />
      <div className="page-body st">
        {loadError ? <ErrorPanel title="Could not load the strategy plans" error={loadError} onRetry={load} />
          : list == null ? <SkeletonRows rows={6} />
          : list.length === 0 && !sheet ? (
            <EmptyPanel title="No meeting planned yet" text="Start the plan for your first quarterly meeting. Step 1: strengths, weaknesses, opportunities and threats, and for each what you will do, how, who and when. Step 2: manpower. Step 3: the 3 year, annual and quarterly targets."
              action={<button type="button" className="mac-btn mac-btn-primary" onClick={() => setNewOpen(true)}><RiAddLine size={16} /> New meeting</button>} />
          ) : (
            <>
              <div className="st-bar">
                <label className="st-pick"><span className="sr-only">Meeting</span>
                  <select className="mac-select" value={sheet?.id || ''} onChange={e => pick(e.target.value)} aria-label="Meeting">
                    {list.map(x => <option key={x.id} value={x.id}>{x.title || 'Untitled meeting'}</option>)}
                  </select>
                </label>
                <span className={`st-status ${saveState}`} role="status">{status}{saveState === 'failed' && <button type="button" className="link" onClick={flush}>Try again</button>}</span>
                <div className="st-actions">
                  <button type="button" className="mac-btn mac-btn-secondary" onClick={() => window.print()} title="Print, or save as PDF"><RiPrinterLine size={15} /> Print</button>
                  <button type="button" className="mac-btn mac-btn-secondary" onClick={() => setConfirmDelete(true)} disabled={!sheet}><RiDeleteBinLine size={15} /> Delete</button>
                  <button type="button" className="mac-btn mac-btn-primary" onClick={() => setNewOpen(true)}><RiAddLine size={15} /> New meeting</button>
                </div>
              </div>

              {opening || !sheet ? <SkeletonRows rows={8} /> : (
                <div className="st-doc">
                  <input className="st-title" value={sheet.title} onChange={e => set(['title'], e.target.value)} placeholder="Name of this meeting" aria-label="Name of this meeting" />
                  <MeetingDetails sheet={sheet} set={set} />

                  <div className="st-steps" role="tablist" aria-label="Steps of the plan">
                    {STEPS.map(([k, l, hint], i) => (
                      <button key={k} type="button" role="tab" aria-selected={tab === k} className={`st-step${tab === k ? ' active' : ''}`} onClick={() => setTab(k)}>
                        <span className="st-step-n">{i + 1}</span>
                        <span className="st-step-text"><strong>{l}</strong><small>{hint}</small></span>
                      </button>
                    ))}
                  </div>

                  <StrategyNumbers step={tab} nums={nums} onFillExisting={fillExisting} />

                  {tab === 'swot' && <SwotStep sheet={sheet} set={set} />}
                  {tab === 'manpower' && <ManpowerTab mp={sheet.manpower} set={set} />}
                  {tab === 'targets' && <TargetsStep sheet={sheet} set={set} />}

                  <div className="st-nav">
                    {stepAt > 0 ? <button type="button" className="mac-btn mac-btn-secondary" onClick={() => { setTab(STEPS[stepAt - 1][0]); window.scrollTo({ top: 0 }); document.querySelector('.st-steps')?.scrollIntoView({ block: 'start' }); }}><RiArrowLeftLine size={15} /> {STEPS[stepAt - 1][1]}</button> : <span />}
                    {stepAt < STEPS.length - 1 && <button type="button" className="mac-btn mac-btn-primary" onClick={() => { setTab(STEPS[stepAt + 1][0]); document.querySelector('.st-steps')?.scrollIntoView({ block: 'start' }); }}>Next: {STEPS[stepAt + 1][1]} <RiArrowRightLine size={15} /></button>}
                  </div>
                </div>
              )}
            </>
          )}
      </div>

      <NewMeeting open={newOpen} onClose={() => setNewOpen(false)} current={sheet} taken={taken} onCreate={create} />
      <ConfirmDialog isOpen={confirmDelete} onClose={() => setConfirmDelete(false)} onConfirm={remove} title="Delete this plan" confirmLabel="Delete plan"
        message={`“${sheet?.title || 'This plan'}” will be removed for every partner.`} />
    </PeopleCtx.Provider>
  );
}
