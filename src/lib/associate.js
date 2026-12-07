// The associate (ABbytes): an outside firm that earns a share of the profit on chosen projects.
// It is one of the employee logins, picked in Users & access: that person keeps the whole employee app
// and also gets the profit share page. Every partner sees the same figures.
//   SELECTED project → 15% of the year's combined net profit     REFERRED project → 75% of that project's net profit
// The server works every figure out; nothing here is calculated on the screen.
import { useEffect, useSyncExternalStore } from 'react';
import { http, session } from './http';

export const SHARES = [
  { key: 'SELECTED', label: 'Selected', short: '15%', hint: '15% of the combined profit of the year' },
  { key: 'REFERRED', label: 'Referred', short: '75%', hint: '75% of this project’s profit' },
];
export const shareOf = key => SHARES.find(s => s.key === key) || null;

export const associateAPI = {
  // → { role: 'associate' | 'viewer' | 'none', associateName }
  access: () => http.get('/associate/access'),
  // → { associateName, projects, pipeline, years, totals, withdrawals }
  overview: () => http.get('/associate/overview'),
  setShare: (projectId, share) => http.put(`/associate/projects/${projectId}/share`, { share: share || 'NONE' }),
  confirm: projectId => http.post(`/associate/projects/${projectId}/confirm`),
  costs: async projectId => (await http.get(`/associate/projects/${projectId}/costs`)) || [],
  // cost: { date, description, amount, paidBy: 'CODELIX' | 'ASSOCIATE' } → the project's costs
  addCost: async (projectId, cost) => (await http.post(`/associate/projects/${projectId}/costs`, cost)) || [],
  removeCost: costId => http.del(`/associate/costs/${costId}`),
  request: (amount, note) => http.post('/associate/withdrawals', { amount, note: note || null }),
  cancel: id => http.del(`/associate/withdrawals/${id}`),
  pay: (id, { tdsAmount, paidOn, note }) => http.post(`/associate/withdrawals/${id}/pay`, { tdsAmount: tdsAmount || 0, paidOn, note: note || null }),
  reject: (id, note) => http.post(`/associate/withdrawals/${id}/reject`, { note: note || null }),
  // who the associate is: access admins
  // → { associateName, member: { userId, name, email, jobTitle } | null, candidates: [same shape] }
  getMember: () => http.get('/associate/member'),
  setMember: userId => http.put('/associate/member', { userId: userId || null }),
};

// ── what I am here, asked once per sign-in ────────────────────────
let state = { role: null, associateName: 'ABbytes' };   // role null = not known yet
let inflight = null;
const subs = new Set();
const set = next => { state = next; subs.forEach(fn => fn()); };
session.onChange(() => { inflight = null; set({ role: null, associateName: 'ABbytes' }); });

export function refreshAssociateAccess() {
  if (inflight) return inflight;
  const run = associateAPI.access()
    .then(r => set({ role: r?.role || 'none', associateName: r?.associateName || 'ABbytes' }))
    .catch(() => set({ ...state, role: 'none' }))
    .finally(() => { if (inflight === run) inflight = null; });
  inflight = run;
  return run;
}

// useAssociateAccess(enabled) → { role, associateName, canView }
export function useAssociateAccess(enabled = true) {
  const s = useSyncExternalStore(fn => { subs.add(fn); return () => subs.delete(fn); }, () => state, () => state);
  useEffect(() => { if (enabled && s.role == null && !inflight) refreshAssociateAccess(); }, [enabled, s.role]);
  return { ...s, canView: s.role === 'associate' || s.role === 'viewer' };
}
