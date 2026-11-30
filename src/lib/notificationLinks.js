// Where a notification opens. Routed by its `type` (and, where one type covers several things,
// by its wording), then checked against the pages this person can open: an employee only has
// the pages in App.jsx EMPLOYEE_MODULES plus their profile, so anything else falls back to Home.
// Returns a path for navigate(), or null when there is nothing to open (stay on the list).

const has = (n, re) => re.test(`${n?.title || ''} ${n?.body || ''}`);
const WFH = /work(ing|s)? from home|\bwfh\b/i;
const CHAT_REPORT = /reported a chat message/i;
const DELETION = /delete (their|my|your) account|account deletion/i;
const BANK = /bank details|salary bank|\bupi\b/i;

function wanted(n, { isPartner, isAccessAdmin }) {
  const type = String(n?.type || '').trim().toLowerCase();
  if (n?.taskId) return `/tasks?issue=${encodeURIComponent(n.taskId)}`;
  if (type === 'task' || type.startsWith('task_')) return '/tasks';
  if (type === 'chat') return n.channelId ? `/chat?c=${encodeURIComponent(n.channelId)}` : '/chat';
  if (type === 'leave') return '/leave';
  // corrections live on Attendance; work-from-home requests and office WFH days on Leave
  if (type === 'attendance') return has(n, WFH) ? '/leave' : '/attendance';
  if (type === 'payroll') return '/payroll';
  if (type === 'profile') {
    if (has(n, CHAT_REPORT)) return '/chat';
    if (has(n, DELETION)) return isAccessAdmin ? '/access' : '/profile';
    if (has(n, BANK)) return isPartner ? '/employees' : '/profile';
    return isAccessAdmin ? '/access' : '/profile';
  }
  if (type === 'crm' || type === 'lead' || type.startsWith('lead_') || type === 'followup') return '/crm';
  return null;
}

// The pages an employee has (keep in step with EMPLOYEE_MODULES in App.jsx)
function employeeCan(path, can) {
  const base = path.split('?')[0];
  if (base === '/tasks') return can('tasks') || can('projects') || can('timesheet');
  if (base === '/chat') return can('chat');
  return ['/', '/attendance', '/leave', '/payroll', '/profile'].includes(base);
}

export function notificationTarget(n, { isPartner = false, isAccessAdmin = false, can = () => false } = {}) {
  const to = wanted(n, { isPartner, isAccessAdmin });
  if (!to) return null;
  if (isPartner) return to;
  return employeeCan(to, can) ? to : '/';
}
