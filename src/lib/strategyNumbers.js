// What the app already knows, worked out for the strategy meeting: money, pipeline, people, delivery.
// Read-only: nothing here is saved on the plan.
import { clientsDB, employeesDB, projectsDB, transactionsDB } from './db';
import { addMonths, computeReceivables, currentMonth, DEFAULT_PL_OPTIONS, fyEndMonth, fyLabel, fyStartMonth, fyStartYear, gstClientSet, monthKey, rangeLabel, summarize } from './finance';
import { insights, isOpen } from './crm';
import { isOverdue, workTasks, workTime } from './work';

const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const soft = p => p.catch(e => { console.error('strategy numbers', e); return null; });

// Everything is fetched once per visit; a part that fails comes back null and its numbers are left out.
export async function loadNumbers() {
  const from = new Date(); from.setDate(from.getDate() - 90);
  const [clients, txs, employees, projects, tasks, logs] = await Promise.all([
    soft(clientsDB.getAll()), soft(transactionsDB.getAll()), soft(employeesDB.getAll()), soft(projectsDB.getAll()),
    soft(workTasks.list()), soft(workTime.list({ from: iso(from), to: iso(new Date()) })),
  ]);
  return { clients, txs, employees, projects, tasks, logs };
}

const top = (map, n = 5) => Object.entries(map).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, n);
const add = (map, k, v) => { if (k) map[k] = (map[k] || 0) + v; };

// quarter: '2027-Q1' (calendar quarter the meeting plans). → the figures each step shows
export function computeNumbers(raw, quarter) {
  const now = currentMonth();
  const m = /^(\d{4})-Q([1-4])$/.exec(quarter || '');
  const qStart = m ? monthKey(+m[1], (+m[2] - 1) * 3) : monthKey(+now.slice(0, 4), Math.floor((+now.slice(5, 7) - 1) / 3) * 3);
  const out = {};

  if (raw.txs) {
    const ctx = { gstClients: gstClientSet(raw.projects || []) };
    const fy = fyStartYear(now);
    const row = (label, start, end) => {
      const to = end > now ? now : end;
      if (start > now) return null;
      const s = summarize(raw.txs, start, to, DEFAULT_PL_OPTIONS, ctx);
      return { label, range: rangeLabel(start, to) + (end > now ? ' (so far)' : ''), revenue: s.revenue, expense: s.expense, profit: s.profit, margin: s.margin };
    };
    out.money = [
      row('Quarter before this plan', addMonths(qStart, -3), addMonths(qStart, -1)),
      row('Same quarter, a year earlier', addMonths(qStart, -12), addMonths(qStart, -10)),
      row('Last 12 full months', addMonths(now, -12), addMonths(now, -1)),
      row(fyLabel(fy), fyStartMonth(fy), fyEndMonth(fy)),
      row(fyLabel(fy - 1), fyStartMonth(fy - 1), fyEndMonth(fy - 1)),
    ].filter(Boolean);
    const since = addMonths(now, -12), byClient = {};
    raw.txs.forEach(t => { if (t.type === 'Credit' && t.clientName && (t.date || '').slice(0, 7) >= since) add(byClient, t.clientName.trim(), +t.amount || 0); });
    out.topClients = top(byClient);
  }

  if (raw.clients) {
    const ins = insights(raw.clients);
    const from = `${addMonths(qStart, -3)}-01`, to = `${qStart}-01`;
    const inQ = d => d && d >= from && d < to;
    const wonQ = raw.clients.filter(c => c.status === 'Won' && inQ(c.closedDate));
    const value = c => Number(c.finalPrice) || Number(c.proposalValue) || 0;
    const wonBy = key => top(raw.clients.filter(c => c.status === 'Won').reduce((mp, c) => { add(mp, c[key] || 'Not set', value(c)); return mp; }, {}), 4);
    out.crm = {
      open: ins.open, openValue: ins.openValue, hot: raw.clients.filter(c => isOpen(c) && c.interest === 'Hot').length,
      winRate: ins.winRate, avgDaysToWin: ins.avgDaysToWin, wonValue: ins.wonValue,
      newLastQ: raw.clients.filter(c => inQ(c.createdDate)).length, wonLastQ: wonQ.length, wonValueLastQ: wonQ.reduce((s, c) => s + value(c), 0),
      lostReasons: (ins.lostReasons || []).slice(0, 4).map(r => ({ name: r.name, value: r.count })), wonReasons: (ins.wonReasons || []).slice(0, 4).map(r => ({ name: r.name, value: r.count })),
      byIndustry: wonBy('industry'), bySource: wonBy('source'),
      rateByIndustry: (ins.byIndustry || []).filter(g => g.winRate != null).slice(0, 5),
    };
  }

  if (raw.employees) {
    const active = raw.employees.filter(e => (e.status || 'Active') === 'Active');
    const groups = {};
    active.forEach(e => {
      const dept = e.department || 'Not set', role = e.role || 'Not set', k = `${dept}|${role}`;
      groups[k] = groups[k] || { dept, role, count: 0, salary: 0 };
      groups[k].count += 1;
      if (!e.salaryType || /month/i.test(e.salaryType)) groups[k].salary += +e.salaryAmount || 0;
    });
    const rows = Object.values(groups).sort((a, b) => a.dept.localeCompare(b.dept) || b.count - a.count);
    out.people = { total: active.length, salary: rows.reduce((s, r) => s + r.salary, 0), rows };
  }

  if (raw.projects) {
    const today = iso(new Date());
    const live = raw.projects.filter(p => p.status === 'In Progress' || p.status === 'Pending');
    out.projects = { live: live.length, late: live.filter(p => p.dueDate && p.dueDate < today).map(p => p.projectName), toCollect: computeReceivables(raw.projects) };
  }

  if (raw.tasks) {
    const open = raw.tasks.filter(t => t.status !== 'Done'), late = open.filter(isOverdue), by = {};
    late.forEach(t => (t.assignees || []).forEach(a => add(by, a.name, 1)));
    out.tasks = { open: open.length, late: late.length, lateBy: top(by, 4) };
  }

  if (raw.logs) {
    const person = {}, project = {};
    raw.logs.forEach(l => { add(person, l.personName, l.minutes / 60); add(project, l.projectName || l.existingProjectName || l.activityName || 'Other', l.minutes / 60); });
    out.hours = { total: raw.logs.reduce((s, l) => s + l.minutes / 60, 0), byPerson: top(person, 6), byProject: top(project, 5) };
  }
  return out;
}
