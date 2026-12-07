// Strategy sheets: the partners' planning sheet for the quarterly / annual meeting, laid out like
// the Excel it replaces (company details and baseline → vision → strengths, weaknesses,
// opportunities, threats with their drivers → 3 year, annual and quarterly plan → manpower → data).
// Each sheet is one JSON document in the partner-only settings store; a small index lists them.
import { settingsDB } from './db';

const INDEX_KEY = 'strategy.meetings';
const sheetKey = id => `strategy.meeting.${id}`;
const uid = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`).replace(/-/g, '').slice(0, 20);

export const SWOT = [
  { key: 'strengths', title: 'Strengths', one: 'strength', drivers: 'What we will do to make the most of it', status: true, tone: 'good' },
  { key: 'weaknesses', title: 'Weaknesses', one: 'weakness', drivers: 'What we will do to remove it', status: true, tone: 'bad' },
  { key: 'opportunities', title: 'Opportunities', one: 'opportunity', drivers: 'What we will do to capture it', status: false, tone: 'info' },
  { key: 'threats', title: 'Threats', one: 'threat', drivers: 'What we will do to reduce it', status: false, tone: 'warn' },
];
export const PLANS = [
  { key: 'three', title: '3 year plan', reach: 'Spread / reach', drivers: 'Drivers / capabilities to achieve the 3 year plan', revenue: 'Target revenue / turnover' },
  { key: 'annual', title: 'Annual plan', reach: 'SMART nos.', drivers: 'Drivers / initiatives to achieve the annual plan', revenue: 'Target revenue' },
  { key: 'quarter', title: 'Quarterly plan', reach: 'SMART nos.', drivers: 'Drivers / actions to achieve the quarterly plan', revenue: 'Target revenue' },
];
export const MAX_DRIVERS = 5;
export const DEFAULT_COMPANY = 'Codelix';

// The meeting is held every three months, from January: Jan-Mar, Apr-Jun, Jul-Sep, Oct-Dec.
const Q_NAMES = ['Jan–Mar', 'Apr–Jun', 'Jul–Sep', 'Oct–Dec'];
const Q_MONTH = ['January', 'April', 'July', 'October'];
// The quarter running now and the eight after it: [{ key: '2027-Q1', label: 'Jan–Mar 2027', title: 'January 2027 meeting · Jan–Mar 2027' }]
export function quarterOptions(today = new Date()) {
  const out = [];
  let y = today.getFullYear(), q = Math.floor(today.getMonth() / 3);
  for (let i = 0; i < 9; i++) {
    out.push({ key: `${y}-Q${q + 1}`, label: `${Q_NAMES[q]} ${y}`, title: `${Q_MONTH[q]} ${y} meeting · ${Q_NAMES[q]} ${y}` });
    q += 1; if (q > 3) { q = 0; y += 1; }
  }
  return out;
}

const driver = () => ({ what: '', how: '', who: '', when: '' });
export const blankItem = () => ({ item: '', status: '', drivers: [driver()] });
export const blankDriver = driver;
const REACH = ['Existing pipeline', 'New pipeline', 'Geographic locations', 'Industry', 'Client', 'Sales'];
const plan = () => ({ date: '', revenue: '', profit: '', reach: REACH.map(label => ({ label, value: '' })), drivers: [{ what: '', who: '' }], theme: '' });
const MANPOWER = [
  ['Management', 'CEO'], ['Sales', 'CMO'], ['Sales', 'Sales Manager'], ['Sales', 'Sales Executive'], ['Sales', 'BDE'], ['Sales', 'Intern'],
  ['Tech', 'CTO'], ['Tech', 'Tech Lead'], ['Tech', 'SDE'], ['Tech', 'Designer'], ['Tech', 'Intern'], ['QA & Security', 'Tester'],
  ['Finance', 'CFO'], ['Finance', 'Senior Analyst'], ['Finance', 'Junior Analyst'], ['Legal', 'Legal Head'], ['HR', 'HR Head'], ['HR', 'HR Executive'], ['Admin', ''],
];
const MP_COLS = ['Jan Feb Mar', 'Apr May Jun', 'Jul Aug Sep', 'Oct Nov Dec', '2 year', '3 year'];
const DATA_ROWS = ['Turnover', 'Profit', 'Product line', 'Geographical location', 'Client', 'Departments', 'Sub contracts', 'Labours', 'Employees'];

// A new, empty sheet with the same rows as the Excel.
export function blankSheet(title = '', quarter = '') {
  const y = new Date().getFullYear();
  const fy = n => `${String(y + n).slice(2)}-${String(y + n + 1).slice(2)}`;
  return {
    id: uid(), title, quarter, updatedAt: '', updatedBy: '',
    company: { date: '', name: DEFAULT_COMPANY, team: '' },
    baseline: [{ label: 'Last year', period: '', turnover: '', profit: '' }, { label: 'Last year 1st quarter', period: '', turnover: '', profit: '' }],
    vision: { purpose: '', values: ['', '', '', '', ''], bhag: '', promise: '', actions: [driver()] },
    swot: { strengths: [blankItem()], weaknesses: [blankItem()], opportunities: [blankItem()], threats: [blankItem()] },
    plans: { three: plan(), annual: plan(), quarter: plan() },
    manpower: { cols: MP_COLS.map(label => ({ label, target: '' })), rows: MANPOWER.map(([dept, role]) => ({ dept, role, existing: '', vals: MP_COLS.map(() => '') })), notes: '' },
    data: { years: [fy(2), fy(1), fy(0), fy(-1), fy(-2), fy(-3)], rows: DATA_ROWS.map(label => ({ label, vals: ['', '', '', '', '', ''] })) },
  };
}

// The next meeting starts from the last sheet: everything is kept, under a new name.
export function copySheet(sheet, title, quarter = '') {
  const copy = JSON.parse(JSON.stringify(sheet));
  return { ...copy, id: uid(), title, quarter, company: { ...copy.company, date: '' }, updatedAt: '', updatedBy: '' };
}

// Older or partly saved sheets get whatever is missing, so the page never meets a hole.
export function normalise(raw) {
  const base = blankSheet();
  const s = { ...base, ...(raw || {}) };
  s.company = { ...base.company, ...(raw?.company || {}) };
  if (!String(s.company.name || '').trim()) s.company.name = DEFAULT_COMPANY;
  s.vision = { ...base.vision, ...(raw?.vision || {}) };
  s.swot = { ...base.swot, ...(raw?.swot || {}) };
  s.plans = Object.fromEntries(PLANS.map(p => [p.key, { ...base.plans[p.key], ...(raw?.plans?.[p.key] || {}) }]));
  s.manpower = { ...base.manpower, ...(raw?.manpower || {}) };
  s.data = { ...base.data, ...(raw?.data || {}) };
  return s;
}

const num = v => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
// Head count per column: [existing, ...each period]
export function manpowerTotals(mp) {
  const out = [0, ...mp.cols.map(() => 0)];
  for (const r of mp.rows) { out[0] += num(r.existing); mp.cols.forEach((_, i) => { out[i + 1] += num(r.vals?.[i]); }); }
  return out;
}

export const strategyDB = {
  // [{ id, title, date, updatedAt, updatedBy }], newest first
  list: async () => ((await settingsDB.get(INDEX_KEY)) || []).filter(x => x && x.id && !x.deleted),
  get: async id => { const raw = await settingsDB.get(sheetKey(id)); return raw ? normalise(raw) : null; },
  // Saves the sheet and its line in the index. → the saved sheet
  save: async (sheet, who) => {
    const saved = { ...sheet, updatedAt: new Date().toISOString(), updatedBy: who || '' };
    await settingsDB.set(sheetKey(saved.id), saved);
    const index = (await settingsDB.get(INDEX_KEY)) || [];
    const line = { id: saved.id, title: saved.title, quarter: saved.quarter || '', date: saved.company?.date || '', updatedAt: saved.updatedAt, updatedBy: saved.updatedBy };
    const next = index.some(x => x.id === saved.id) ? index.map(x => (x.id === saved.id ? line : x)) : [line, ...index];
    await settingsDB.set(INDEX_KEY, next);
    return saved;
  },
  // Taken off the list; the sheet itself is kept in the store in case it is wanted back.
  remove: async id => {
    const index = (await settingsDB.get(INDEX_KEY)) || [];
    await settingsDB.set(INDEX_KEY, index.filter(x => x.id !== id));
  },
};
