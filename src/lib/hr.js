// ================================================================
// Codelix OMS — Attendance, Leave and Payroll client (contract v1).
// Thin wrappers over the Spring Boot API plus the pure helpers the three
// screens share. Timezone is Asia/Kolkata everywhere; "today" and every punch
// time come from the SERVER — the helpers here only format what it sends.
// ================================================================
import { http, query, session, refreshSession, API_URL, ApiError } from './http';

const enc = encodeURIComponent;
const numOrNull = v => (v === '' || v == null || Number.isNaN(+v) ? null : +v);
const list = async p => (await p) || [];

// ─── Policy (one row) ────────────────────────────────────────────
export const policyAPI = {
  get: () => http.get('/hr/policy'),
  // the whole policy goes back, with the `version` the page holds
  save: policy => http.put('/hr/policy', policy),
};

// ─── Holidays ────────────────────────────────────────────────────
export const holidaysAPI = {
  list: year => list(http.get(`/hr/holidays${query({ year })}`)),
  create: ({ date, name }) => http.post('/hr/holidays', { date, name }),
  update: (id, { date, name, version }) => http.put(`/hr/holidays/${enc(id)}`, { date, name, version }),
  remove: id => http.del(`/hr/holidays/${enc(id)}`),
};

// ─── Attendance ──────────────────────────────────────────────────
export const attendanceAPI = {
  // Punching from the app, allowed only from the office's internet address (set in the rules).
  // network → { enabled, onOfficeNetwork, address }; punch → the same shape as today()
  network: () => http.get('/attendance/network'),
  punch: () => http.post('/attendance/punch'),
  today: () => http.get('/attendance/today'),                 // own day record + reason (day off) + serverTime
  mine: month => http.get(`/attendance/me${query({ month })}`), // { month, days, summary }
  team: month => list(http.get(`/attendance${query({ month })}`)), // partner in charge / super admin: [{ employeeId, employeeName, days, summary }]
  forEmployee: (employeeId, month) => http.get(`/attendance/${enc(employeeId)}${query({ month })}`),
  // Correcting a day by hand and removing the correction: the partner in charge of attendance, or the super admin.
  // body: { punchIn: "HH:mm"|null, punchOut: "HH:mm"|null, status?: PRESENT|HALF_DAY|ABSENT, note }
  correct: (employeeId, date, { punchIn, punchOut, status, note }) => {
    const body = { punchIn: punchIn || null, punchOut: punchOut || null, note };
    if (status) body.status = status;
    return http.put(`/attendance/${enc(employeeId)}/${enc(date)}`, body);
  },
  removeCorrection: (employeeId, date) => http.del(`/attendance/${enc(employeeId)}/${enc(date)}`),
  // partner: { configured, devices: [{ deviceKey, agentHost, lastSeenAt, lastPunchAt }], unmatched: [{ deviceUserId, scans, firstScanAt, lastScanAt }] }
  deviceSync: () => http.get('/attendance/device-sync'),
  myScans: date => list(http.get(`/attendance/me/scans${query({ date })}`)),                       // [{ time, deviceKey }]
  scansOf: (employeeId, date) => list(http.get(`/attendance/${enc(employeeId)}/${enc(date)}/scans`)), // partner
};

// ─── Partner Hours (partners, and the super admin who enters sessions by hand) ──
// A partner comes and goes at any time, any day, any number of times a day. Every in → out is a
// session; the hours are only a record and never reach payroll. Times are office local date-times.
// today / punch → { now, mine: PartnerDay, partners: [PartnerDay], missingOuts: [PartnerSession] (own; everyone's for the super admin) }
// PartnerDay     = { userId, name, date, in (a session is open now), punchIn (first in),
//                    punchOut (last out, missing while in), workedMinutes, sessions: [PartnerSession],
//                    meetings: [{ id, title, startsAt, endsAt, minutes, addedMinutes, names }] }
// PartnerSession = { id, userId, date, punchIn, punchOut, minutes (after minusMinutes), missingOut (forgot to punch out: counts for nothing), editedBy, note,
//                    minusMinutes, minusReason (taken off at punch out), officeWifi (false: not at the office, so never "together"; missing: not known) }
export const partnerAttendanceAPI = {
  today: () => http.get('/partner-attendance/today'),
  // in when nothing is open, out when a session is open; proof = signPunch() from the partner's own laptop, plus { minusMinutes, minusReason } at punch out
  punch: proof => http.post('/partner-attendance/punch', proof),
  range: (from, to) => list(http.get(`/partner-attendance${query({ from, to })}`)), // only days with sessions; max 400 days
  // "YYYY-MM" → { month, now, daysInMonth, daysLeft, partners: [hours, target, health …], groups, segments, meetings }
  month: month => http.get(`/partner-attendance/month${query({ month })}`),
  // The super admin only (the server refuses everyone else). Times are "HH:mm"; a punch out at or
  // before the punch in is the next day. Nobody can add a session or change a punch in.
  setPunchOut: (id, { punchOut, note }) => http.put(`/partner-attendance/sessions/${enc(id)}`, { punchOut, note: note || null }),
  setTarget: (userId, hours) => http.put(`/partner-attendance/targets/${enc(userId)}`, { hours }),
  addMeeting: ({ title, date, from, to, userIds }) => http.post('/partner-attendance/meetings', { title, date, from, to, userIds }),
  removeMeeting: id => http.del(`/partner-attendance/meetings/${enc(id)}`),
  removeSession: id => http.del(`/partner-attendance/sessions/${enc(id)}`),
};

// ─── Work-from-home requests ─────────────────────────────────────
// Employee: create / mine / cancel (own only). Partner: list / approve / reject.
// On an approved day the employee may punch from the app from anywhere, and the day is flagged.
export const wfhAPI = {
  create: ({ fromDate, toDate, reason }) => http.post('/attendance/wfh-requests', { fromDate, toDate: toDate || fromDate, reason }),
  mine: () => list(http.get('/attendance/wfh-requests/mine')),
  cancel: id => http.post(`/attendance/wfh-requests/${enc(id)}/cancel`),
  list: status => list(http.get(`/attendance/wfh-requests${query({ status })}`)),
  approve: (id, note) => http.post(`/attendance/wfh-requests/${enc(id)}/approve`, { note: note || null }),
  reject: (id, note) => http.post(`/attendance/wfh-requests/${enc(id)}/reject`, { note }),
};

// ─── Work from home for everyone ─────────────────────────────────
// A partner names a day (or a short run) on which the whole office works from home.
// Everyone can read the list; only a partner can add or remove.
export const officeWfhAPI = {
  list: () => list(http.get('/attendance/wfh-days')),
  create: ({ fromDate, toDate, reason }) => http.post('/attendance/wfh-days', { fromDate, toDate: toDate || fromDate, reason }),
  remove: id => http.del(`/attendance/wfh-days/${enc(id)}`),
};

// ─── "The device missed my scan" requests ────────────────────────
// Employee: create / mine / cancel (own only). Partner: list / approve / reject.
export const correctionsAPI = {
  create: ({ date, punchIn, punchOut, reason }) =>
    http.post('/attendance/correction-requests', { date, punchIn: punchIn || null, punchOut: punchOut || null, reason }),
  mine: () => list(http.get('/attendance/correction-requests/mine')),
  cancel: id => http.post(`/attendance/correction-requests/${enc(id)}/cancel`),
  list: status => list(http.get(`/attendance/correction-requests${query({ status })}`)),
  approve: (id, note) => http.post(`/attendance/correction-requests/${enc(id)}/approve`, { note: note || null }),
  reject: (id, note) => http.post(`/attendance/correction-requests/${enc(id)}/reject`, { note }),
};

// ─── The one laptop a partner punches from ─────────────────────
// Set up once by the partner (a passkey: Windows Hello, Touch ID), reset only by a partner who manages access.
// The browser side is in punchDevice.js. PartnerDevice = { userId, name, registered, label, synced, createdAt, lastUsedAt }
export const partnerDeviceAPI = {
  mine: () => http.get('/partner-attendance/device'),
  challenge: purpose => http.post('/partner-attendance/device/challenge', { purpose }),   // REGISTER | PUNCH
  register: body => http.post('/partner-attendance/device', body),
  list: () => list(http.get('/partner-attendance/devices')),                              // partners who manage access
  reset: userId => http.del(`/partner-attendance/devices/${enc(userId)}`),               // partners who manage access
};

// ─── Punches made from home ──────────────────────────────────────
// On a work-from-home day a punch from outside the office is not stored straight away: it waits
// for the partner in charge of attendance, and counts from the time it was made once approved.
// The punch itself creates the request (attendanceAPI.punch); today() lists what is still waiting.
// PunchRequest = { id, employeeId, employeeName, date, punchedAt, kind: IN|OUT, status, decidedBy, decidedAt, decisionNote }
export const punchRequestsAPI = {
  mine: () => list(http.get('/attendance/punch-requests/mine')),
  cancel: id => http.post(`/attendance/punch-requests/${enc(id)}/cancel`),
  list: status => list(http.get(`/attendance/punch-requests${query({ status })}`)),
  approve: (id, note) => http.post(`/attendance/punch-requests/${enc(id)}/approve`, { note: note || null }),
  reject: (id, note) => http.post(`/attendance/punch-requests/${enc(id)}/reject`, { note }),
};

// ─── A partner's "I forgot to punch out" requests ───────────────
// Partner: create / mine / cancel (own). The partner in charge of attendance (never for their own)
// or the super admin: list / approve / reject. A missed punch in cannot be asked for.
export const partnerFixAPI = {
  create: ({ sessionId, punchOut, reason }) => http.post('/partner-attendance/fix-requests', { sessionId, punchOut, reason }),
  mine: () => list(http.get('/partner-attendance/fix-requests/mine')),
  cancel: id => http.post(`/partner-attendance/fix-requests/${enc(id)}/cancel`),
  list: status => list(http.get(`/partner-attendance/fix-requests${query({ status })}`)),
  approve: (id, note) => http.post(`/partner-attendance/fix-requests/${enc(id)}/approve`, { note: note || null }),
  reject: (id, note) => http.post(`/partner-attendance/fix-requests/${enc(id)}/reject`, { note }),
};

// ─── Salary bank details / UPI change requests ──────────────────
// The employee asks; the HR record changes only when a partner approves.
export const bankChangesAPI = {
  create: ({ upiId, bankDetails, reason }) => http.post('/bank-change-requests', { upiId: upiId || null, bankDetails: bankDetails || null, reason }),
  mine: () => list(http.get('/bank-change-requests/mine')),
  cancel: id => http.post(`/bank-change-requests/${enc(id)}/cancel`),
  list: status => list(http.get(`/bank-change-requests${query({ status })}`)),
  approve: (id, note) => http.post(`/bank-change-requests/${enc(id)}/approve`, { note: note || null }),
  reject: (id, note) => http.post(`/bank-change-requests/${enc(id)}/reject`, { note }),
};

// ─── Leave ───────────────────────────────────────────────────────
export const leaveAPI = {
  // `date` (YYYY-MM-DD, optional): the balance of the leave year that day falls in; default this one.
  balance: date => http.get(`/leave/balance${query({ date })}`),
  balanceFor: (employeeId, date) => http.get(`/leave/balance/${enc(employeeId)}${query({ date })}`),
  mine: () => list(http.get('/leave/requests/mine')),
  request: ({ fromDate, toDate, halfDay, reason }) =>
    http.post('/leave/requests', { fromDate, toDate, halfDay: !!halfDay && fromDate === toDate, reason }),
  cancel: id => http.post(`/leave/requests/${enc(id)}/cancel`),
  list: status => list(http.get(`/leave/requests${query({ status })}`)),   // partner
  approve: (id, note) => http.post(`/leave/requests/${enc(id)}/approve`, { note: note || null }),
  reject: (id, note) => http.post(`/leave/requests/${enc(id)}/reject`, { note }),
};

// ─── Salary advances ───────────────────────────────────
export const advancesAPI = {
  mine: () => list(http.get('/employees/me/advances')),               // employee: own, read-only
  list: employeeId => list(http.get(`/employees/${enc(employeeId)}/advances`)),
  give: (employeeId, { amount, date, method, account, note, recoverPerMonth }) =>
    http.post(`/employees/${enc(employeeId)}/advances`, {
      amount: +amount, date, method, account, note: note || null, recoverPerMonth: numOrNull(recoverPerMonth) ?? 0,
    }),
  remove: (employeeId, advanceId) => http.del(`/employees/${enc(employeeId)}/advances/${enc(advanceId)}`),
};

// ─── Payroll ─────────────────────────────────────────────────────
const pdfPath = (runId, employeeId) => `/payroll/runs/${enc(runId)}/payslips/${enc(employeeId)}/pdf`;

export const payrollAPI = {
  runs: () => list(http.get('/payroll/runs')),
  start: month => http.post('/payroll/runs', { month }),
  recalculate: id => http.post(`/payroll/runs/${enc(id)}/recalculate`),
  updateLine: (id, employeeId, { bonus, otherDeduction, advanceRecovery, note, version }) =>
    http.put(`/payroll/runs/${enc(id)}/lines/${enc(employeeId)}`, {
      bonus: numOrNull(bonus) ?? 0, otherDeduction: numOrNull(otherDeduction) ?? 0,
      advanceRecovery: numOrNull(advanceRecovery) ?? 0, note: note || null, version,
    }),
  approve: id => http.post(`/payroll/runs/${enc(id)}/approve`),
  reopen: id => http.post(`/payroll/runs/${enc(id)}/reopen`),
  pay: (id, { date, method, account }) => http.post(`/payroll/runs/${enc(id)}/pay`, { date, method, account }),
  remove: id => http.del(`/payroll/runs/${enc(id)}`),
  myPayslips: () => list(http.get('/payroll/payslips/mine')),
  payslip: (runId, employeeId) => http.get(`/payroll/runs/${enc(runId)}/payslips/${enc(employeeId)}`),
  // The PDF needs the Authorization header, so it is fetched as a blob — the
  // token never goes in a URL. One refresh + retry on 401, like lib/http.js.
  async payslipPdf(runId, employeeId) {
    const call = () => {
      const token = session.getAccessToken();
      return fetch(`${API_URL}/api/v1${pdfPath(runId, employeeId)}`, {
        headers: { Accept: 'application/pdf', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
    };
    let res;
    try {
      res = await call();
      if (res.status === 401) { const auth = await refreshSession(); if (auth) res = await call(); }
    } catch {
      throw new ApiError('Cannot reach the server. Check your connection.', 0, null);
    }
    if (!res.ok) {
      let body = null;
      try { body = JSON.parse(await res.text()); } catch { /* not JSON */ }
      const fromServer = Array.isArray(body?.errors) ? body.errors.map(e => e?.message).filter(Boolean).join('; ') : body?.message;
      const fallback = res.status === 401 ? 'Your session has ended. Please sign in again.'
        : res.status === 403 ? 'You do not have permission to open this payslip.'
        : res.status === 404 ? 'This payslip is not available yet.'
        : 'Could not get the payslip PDF. Please try again.';
      throw new ApiError((res.status !== 401 && fromServer) || fallback, res.status, body);
    }
    return res.blob();
  },
};

// Fetch the payslip PDF and hand it to the browser through an object URL.
// mode 'open' shows it in a new tab (falls back to a download when the browser
// blocks the tab); mode 'download' saves it under `filename`.
export async function openPayslipPdf(runId, employeeId, { filename = 'payslip.pdf', mode = 'download' } = {}) {
  const blob = await payrollAPI.payslipPdf(runId, employeeId);
  const url = URL.createObjectURL(blob.type ? blob : new Blob([blob], { type: 'application/pdf' }));
  const tab = mode === 'open' ? window.open(url, '_blank', 'noopener') : null;
  if (!tab) {
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// ================================================================
// Pure helpers
// ================================================================
const TZ = 'Asia/Kolkata';
const pad = n => String(n).padStart(2, '0');
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const WEEKDAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
export const WEEKDAY_LABEL = { MON: 'Mon', TUE: 'Tue', WED: 'Wed', THU: 'Thu', FRI: 'Fri', SAT: 'Sat', SUN: 'Sun' };
const JS_DAY = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

// status → what to show. `tone` picks the colour class (hr-s-<tone>), `short`
// is the letter in the compact partner grid, `legend` the wording in the legend
// when it differs from the label. NOT_TRACKED is a day before the office
// started recording attendance: paid, never an absence, always neutral grey.
export const ATTENDANCE_STATUS = {
  PRESENT:    { label: 'Present',    short: 'P', tone: 'present' },
  LATE:       { label: 'Late',       short: 'L', tone: 'late' },
  HALF_DAY:   { label: 'Half day',   short: '½', tone: 'half' },
  ABSENT:     { label: 'Absent',     short: 'A', tone: 'absent' },
  ON_LEAVE:   { label: 'On leave',   short: 'LV', tone: 'leave' },
  HOLIDAY:    { label: 'Holiday',    short: 'H', tone: 'holiday' },
  WEEKLY_OFF: { label: 'Weekly off', short: '–', tone: 'off' },
  NOT_MARKED: { label: 'Not marked', short: '·', tone: 'none' },
  NOT_TRACKED: { label: 'Not tracked', short: '∅', tone: 'untracked', legend: 'Before attendance started' },
};
// A status this build does not know (a newer server) still gets a readable
// label and the neutral tone - it can never crash a screen or show as red.
const unknownLabel = s => { const t = String(s).replace(/_/g, ' ').trim().toLowerCase(); return t ? t.charAt(0).toUpperCase() + t.slice(1) : '—'; };
export const statusMeta = s =>
  (typeof s === 'string' && Object.hasOwn(ATTENDANCE_STATUS, s) ? ATTENDANCE_STATUS[s] : null)
  || { label: s == null || s === '' ? '—' : unknownLabel(s), short: '?', tone: 'none' };
export const LEGEND = ['PRESENT', 'LATE', 'HALF_DAY', 'ABSENT', 'ON_LEAVE', 'HOLIDAY', 'WEEKLY_OFF', 'NOT_MARKED', 'NOT_TRACKED'];

// Badge colours (see components/ui/Badge.jsx)
export const LEAVE_STATUS = {
  PENDING:   { label: 'Pending',   color: 'orange' },
  APPROVED:  { label: 'Approved',  color: 'green' },
  REJECTED:  { label: 'Rejected',  color: 'red' },
  CANCELLED: { label: 'Cancelled', color: 'gray' },
};
export const leaveMeta = s => LEAVE_STATUS[s] || { label: s || '—', color: 'gray' };
export const RUN_STATUS = {
  DRAFT:    { label: 'Draft',    color: 'orange' },
  APPROVED: { label: 'Approved', color: 'blue' },
  PAID:     { label: 'Paid',     color: 'green' },
};
export const runMeta = s => RUN_STATUS[s] || { label: s || '—', color: 'gray' };
export const RUN_STEPS = ['DRAFT', 'APPROVED', 'PAID'];

// 465 → "7h 45m"
export function fmtMinutes(mins) {
  const m = Math.max(0, Math.round(+mins || 0));
  if (!m) return '0h';
  const h = Math.floor(m / 60), r = m % 60;
  return h && r ? `${h}h ${r}m` : h ? `${h}h` : `${r}m`;
}
// 1 → "1 day", 0.5 → "½ day", 2.5 → "2.5 days"
export function fmtDays(n) {
  const v = +n || 0;
  if (v === 0.5) return '½ day';
  return `${Number.isInteger(v) ? v : v.toFixed(1)} day${v === 1 ? '' : 's'}`;
}
export const fmtNum = n => { const v = +n || 0; return Number.isInteger(v) ? String(v) : v.toFixed(1); };

// ─── Leave balance wording ───────────────────────────────────────
// Two ways the office can give paid leave (the policy's leaveCreditMonthly):
//  • month by month (`b.monthly`): every calendar month has its own allowance - 12 a year = 1 a
//    month - and what is not taken is NOT carried over. `earned`, `used`, `pending`, `remaining`
//    are then for `b.month` only; `usedYear` and `entitled` are the leave year's.
//  • all at once: the figures are the whole leave year's.
export const leaveEarned = b => (b?.earned != null ? +b.earned : +b?.entitled || 0);
// "December" from the balance's month (YYYY-MM)
export const balanceMonth = b => (b?.month ? MONTH_NAMES[+String(b.month).slice(5, 7) - 1] || '' : '');
const plural = n => (+n === 1 ? '' : 's');
// Month by month: "December: 0 of 1 paid leave left · Used 1 · Pending 0 · 3 of 12 used this year"
// All at once:    "12 a year · Used 1 · Pending 3 · Left 8"
export const balanceSummary = b => (!b ? '' : b.monthly
  ? `${balanceMonth(b)}: ${fmtNum(b.remaining)} of ${fmtNum(leaveEarned(b))} paid leave left · Used ${fmtNum(b.used)} · Pending ${fmtNum(b.pending)} · ${fmtNum(b.usedYear)} of ${fmtNum(b.entitled)} used this year`
  : `${fmtNum(b.entitled)} a year · Used ${fmtNum(b.used)} · Pending ${fmtNum(b.pending)} · Left ${fmtNum(b.remaining)}`);
// On a request card: "December: 0 of 1 paid leave left" / "Left: 8 of 12 a year"
export const balanceLeftText = b => (!b ? '' : b.monthly
  ? `${balanceMonth(b)}: ${fmtNum(b.remaining)} of ${fmtNum(leaveEarned(b))} paid leave left`
  : `Left: ${fmtNum(b.remaining)} of ${fmtNum(b.entitled)} a year`);
// "1 paid leave a month, not carried over" - only when leave is given month by month
export function monthlyCreditHint(b) {
  if (!b?.monthly) return '';
  const n = leaveEarned(b);
  return `${fmtNum(n)} paid leave${plural(n)} a month, not carried over`;
}
// Paid / unpaid flag of a leave request, from what the server worked out (paidDays / unpaidDays).
// → { text, tone: 'good' | 'warn' | 'bad' } or null when the request holds no days any more.
export function paidFlag(req) {
  if (!req || req.status === 'REJECTED' || req.status === 'CANCELLED') return null;
  const paid = +req.paidDays || 0, unpaid = +req.unpaidDays || 0;
  if (paid + unpaid <= 0) return null;
  if (unpaid <= 0) return { text: 'Paid', tone: 'good' };
  if (paid <= 0) return { text: 'Unpaid', tone: 'bad' };
  return { text: `Partly paid · ${fmtNum(paid)} paid, ${fmtNum(unpaid)} unpaid`, tone: 'warn' };
}

const HM = /^(\d{1,2}):(\d{2})/;
const asDate = v => { const d = v instanceof Date ? v : new Date(v); return Number.isNaN(d.getTime()) ? null : d; };
// ISO timestamp (or "HH:mm") → "10:05 am", always in office time
export function fmtTime(v) {
  if (!v) return '—';
  const m = typeof v === 'string' ? HM.exec(v) : null;
  const d = m ? new Date(2000, 0, 1, +m[1], +m[2]) : asDate(v);
  if (!d) return String(v);
  return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, ...(m ? {} : { timeZone: TZ }) });
}
// ISO timestamp → "HH:mm" in office time, for <input type="time">
export function toHM(v) {
  if (!v) return '';
  const m = typeof v === 'string' ? HM.exec(v) : null;
  if (m) return `${pad(+m[1])}:${m[2]}`;
  const d = asDate(v);
  if (!d) return '';
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
  const get = t => parts.find(p => p.type === t)?.value || '00';
  return `${get('hour') === '24' ? '00' : get('hour')}:${get('minute')}`;
}
// A Date → "10:05:09 am" in office time (the live clock)
export const fmtClock = d => d.toLocaleTimeString('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true });
export const fmtLongDate = d => d.toLocaleDateString('en-IN', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

// Calendar date in office time as YYYY-MM-DD
export const dateIST = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
export const todayIST = () => dateIST(new Date());

// ─── Months ("YYYY-MM") ──────────────────────────────────────────
export const currentMonth = () => todayIST().slice(0, 7);
export function shiftMonth(month, by) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + by, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
export const lastCompletedMonth = () => shiftMonth(currentMonth(), -1);
export function monthLabel(month) {
  const [y, m] = String(month || '').split('-').map(Number);
  return y && m ? `${MONTH_NAMES[m - 1]} ${y}` : String(month || '');
}
export function daysInMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}
export const monthDates = month => Array.from({ length: daysInMonth(month) }, (_, i) => `${month}-${pad(i + 1)}`);
// "2026-11-19" → "THU"
export function weekdayOf(date) {
  const [y, m, d] = String(date).split('-').map(Number);
  return JS_DAY[new Date(y, m - 1, d).getDay()];
}
export const dayOfMonth = date => +String(date).slice(8, 10);

// Weekly offs (the days outside the policy's working days). Saturday and Sunday until the policy
// has been read once; every calendar draws these days in red, whatever else the day says.
let offWeekdays = new Set(['SAT', 'SUN']);
let offLoaded = null;
export function loadWeeklyOffs() {
  offLoaded ||= http.get('/hr/policy')
    .then(p => { if (Array.isArray(p?.workingDays) && p.workingDays.length) offWeekdays = new Set(JS_DAY.filter(d => !p.workingDays.includes(d))); })
    .catch(() => { offLoaded = null; });
  return offLoaded;
}
export const isWeeklyOff = date => offWeekdays.has(weekdayOf(date));
// The colour of a day in a calendar: a weekly off stays a weekly off (red) unless something
// happened on it (worked, on leave, a holiday).
export function dayTone(status, date) {
  const s = status || 'NOT_MARKED';
  if (s === 'WEEKLY_OFF' || ((s === 'NOT_MARKED' || s === 'NOT_TRACKED') && isWeeklyOff(date))) return 'off';
  return statusMeta(s).tone;
}
export const fmtDayLong = date => {
  const [y, m, d] = String(date).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
};
export function addDays(date, n) {
  const [y, m, d] = String(date).split('-').map(Number);
  const x = new Date(y, m - 1, d + n);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

// Working days a leave request covers, the way the server counts them:
// policy working days only, holidays left out, 0.5 for a half day.
// → { days, known } — `known` is false when the policy could not be read.
export function countLeaveDays({ fromDate, toDate, halfDay }, policy, holidayDates) {
  if (!fromDate || !toDate || toDate < fromDate) return { days: 0, known: true };
  const working = Array.isArray(policy?.workingDays) ? policy.workingDays : null;
  let days = 0;
  for (let d = fromDate, i = 0; d <= toDate && i < 400; d = addDays(d, 1), i++) {
    if (working && !working.includes(weekdayOf(d))) continue;
    if (holidayDates?.has(d)) continue;
    days++;
  }
  if (halfDay && fromDate === toDate) days = days ? 0.5 : 0;
  return { days, known: !!working };
}

// Who is in / late / not marked / on leave on `date`, from the partner month rows.
export function daySummary(rows, date) {
  const out = { in: [], late: [], notMarked: [], onLeave: [], absent: [], off: false, total: 0 };
  let offCount = 0;
  for (const r of rows || []) {
    const day = (r.days || []).find(d => d.date === date);
    if (!day) continue;
    out.total++;
    const who = { id: r.employeeId, name: r.employeeName, day };
    if (day.status === 'HOLIDAY' || day.status === 'WEEKLY_OFF') { offCount++; continue; }
    if (day.status === 'ON_LEAVE') { out.onLeave.push(who); continue; }
    if (day.punchIn) { out.in.push(who); if (day.status === 'LATE') out.late.push(who); continue; }
    if (day.status === 'ABSENT') out.absent.push(who);
    else out.notMarked.push(who);
  }
  out.off = out.total > 0 && offCount === out.total;
  return out;
}

// ─── "Entered by hand" ───────────────────────────────────────────
// Only the super admin may enter or change a punch by hand, and every such record says so wherever
// it is shown (see components/hr/ByHand.jsx). These helpers pull the facts out of a record:
//   an employee's day  → corrected, correctedBy, correctedAt, correctionNote (older servers: note)
//   a partner session  → editedBy (empty when the partner punched it themselves), note
// → null when the record was not touched by hand, else { by, at, note }.
export const dayByHand = day => (day?.corrected || day?.source === 'CORRECTION'
  ? { by: day.correctedBy || '', at: day.correctedAt || '', note: day.correctionNote || day.note || '' } : null);
export const sessionByHand = s => (s?.editedBy ? { by: s.editedBy, at: s.editedAt || '', note: s.note || '' } : null);
// A partner's day: the by-hand facts of its sessions rolled into one, or null when every session was punched.
export function partnerDayByHand(day) {
  const hand = (day?.sessions || []).map(sessionByHand).filter(Boolean);
  if (!hand.length) return null;
  return { by: [...new Set(hand.map(h => h.by))].join(', '), at: '', note: hand.length === 1 ? hand[0].note : '' };
}
// "Today’s hours include a session entered by hand by Super admin" — '' when every session was punched
export function partnerDayHandText(day) {
  const h = partnerDayByHand(day);
  return h ? `Today’s hours include a session entered by hand${h.by ? ` by ${h.by}` : ''}${h.note ? ` · “${h.note}”` : ''}` : '';
}
// "1 Dec 2026, 10:05 am" in office time
export const fmtDateTime = v => {
  const d = asDate(v);
  return d ? d.toLocaleString('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }) : '';
};
// "Entered by hand by Super admin · 24 Nov 2026, 6:12 pm · “Forgot to punch out”"
export const byHandText = h => (!h ? '' : [`Entered by hand${h.by ? ` by ${h.by}` : ''}`, fmtDateTime(h.at), h.note ? `“${h.note}”` : ''].filter(Boolean).join(' · '));
export const ONLY_SUPER_ADMIN = 'Only the partner in charge of attendance or the super admin can change a punch by hand.';

// Payroll totals: what the server sent, else the sum of the lines.
const TOTAL_KEYS = ['gross', 'unpaidDeduction', 'advanceRecovery', 'bonus', 'otherDeduction', 'net', 'alreadyPaid', 'payable'];
export function runTotals(run) {
  const lines = run?.lines || [];
  const out = {};
  for (const k of TOTAL_KEYS) {
    const sent = run?.totals?.[k];
    out[k] = sent != null && !Number.isNaN(+sent) ? +sent : lines.reduce((s, l) => s + (+l[k] || 0), 0);
  }
  out.employees = lines.length;
  return out;
}
// Everything taken off the gross on one line
export const lineDeductions = l => (+l.unpaidDeduction || 0) + (+l.otherDeduction || 0);

// "on Wed, 2 Dec" or "from Wed, 2 Dec to Fri, 4 Dec" for a work-from-home request
export function wfhSpan(r) {
  const short = d => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  return r.fromDate === r.toDate ? `on ${short(r.fromDate)}` : `from ${short(r.fromDate)} to ${short(r.toDate)}`;
}

// ─── Partner Hours wording (dashboard card + the Partner Hours page) ─
// `now` is the server's clock in ms, so "so far" figures tick without asking again.
const sessionEnd = (s, now) => (s.punchOut ? new Date(s.punchOut).getTime() : now || Date.now());
export const partnerSessionMinutes = (s, now) => (s?.missingOut ? 0 : s?.punchOut && s.minutes != null ? +s.minutes || 0
  : Math.max(0, Math.floor((sessionEnd(s, now) - new Date(s.punchIn).getTime()) / 60000)));
export const partnerOpenSession = day => (day?.sessions || []).find(s => !s.punchOut && !s.missingOut) || null;
export const partnerDayMinutes = (day, now) => (day?.sessions || []).reduce((sum, s) => sum + partnerSessionMinutes(s, now), 0)
  + (day?.meetings || []).reduce((sum, m) => sum + (m.addedMinutes || 0), 0);
const sessionCount = n => `${n} session${n === 1 ? '' : 's'}`;
// "6h 40m today in 3 sessions"
export const partnerDayTotal = (day, now) => `${fmtMinutes(partnerDayMinutes(day, now))} today in ${sessionCount((day?.sessions || []).length)}`;
// What was taken off a session at punch out: "1h taken off: Lunch", or '' when nothing was
export const partnerMinusText = s => (s?.minusMinutes > 0 ? `${fmtMinutes(s.minusMinutes)} taken off${s.minusReason ? `: ${s.minusReason}` : ''}` : '');
// Mine: { state: 'in' | 'out' | 'none', text, sub }
export function partnerMyStatus(day, now) {
  const open = partnerOpenSession(day);
  const n = (day?.sessions || []).length;
  if (open) return { state: 'in', text: `You are in since ${fmtTime(open.punchIn)} · ${partnerSessionMinutes(open, now) < 1 ? 'under 1m' : fmtMinutes(partnerSessionMinutes(open, now))} this session`, sub: n > 1 ? partnerDayTotal(day, now) : '' };
  if (n) return { state: 'out', text: `You are out · ${partnerDayTotal(day, now)}`, sub: `Last out at ${fmtTime(day.punchOut)}` };
  return { state: 'none', text: 'Not in yet today', sub: '' };
}
// Another partner: "In since 10:05 am" / "Out · 6h 40m today" / "Not in today"
export function partnerOtherStatus(day, now) {
  const open = partnerOpenSession(day);
  if (open) return { state: 'in', text: `In since ${fmtTime(open.punchIn)}` };
  if ((day?.sessions || []).length) return { state: 'out', text: `Out · ${fmtMinutes(partnerDayMinutes(day, now))} today` };
  return { state: 'none', text: 'Not in today' };
}
