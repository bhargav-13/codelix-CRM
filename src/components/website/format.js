// Formatting helpers for the Website analytics page.
export const num = n => Math.round(+n || 0).toLocaleString('en-IN');
export const day = iso => (iso ? new Date(iso.slice(0, 10) + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');
export const dayYear = iso => (iso ? new Date(iso.slice(0, 10) + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const pathOf = url => { try { const u = new URL(url); return (u.pathname + u.search) || '/'; } catch { return url; } };

export const METRICS = {
  clicks: { label: 'Clicks', short: 'Clicks', fmt: n => num(n), axis: n => num(n), better: 'up' },
  impressions: { label: 'Impressions', short: 'Views', fmt: n => num(n), axis: n => (n >= 1000 ? `${+(n / 1000).toFixed(1)}k` : num(n)), better: 'up' },
  ctr: { label: 'CTR', short: 'CTR', fmt: n => `${(+n || 0).toFixed(2)}%`, axis: n => `${+(+n).toFixed(1)}%`, better: 'up' },
  position: { label: 'Average position', short: 'Position', fmt: n => (+n || 0).toFixed(1), axis: n => `${Math.round(n)}`, better: 'down' },
};

// Minutes and seconds of an average visit: "1m 25s".
export const duration = s => { const t = Math.round(+s || 0); return t >= 60 ? `${Math.floor(t / 60)}m ${t % 60}s` : `${t}s`; };

// The visitor numbers from Google Analytics. `chart` marks the ones that also come day by day.
export const VISITS = {
  users: { label: 'Visitors', short: 'Visitors', fmt: n => num(n), axis: n => num(n), better: 'up', chart: true },
  newUsers: { label: 'New visitors', short: 'New', fmt: n => num(n), axis: n => num(n), better: 'up' },
  sessions: { label: 'Visits', short: 'Visits', fmt: n => num(n), axis: n => num(n), better: 'up', chart: true },
  views: { label: 'Page views', short: 'Page views', fmt: n => num(n), axis: n => (n >= 1000 ? `${+(n / 1000).toFixed(1)}k` : num(n)), better: 'up', chart: true },
  engagement: { label: 'Engaged visits', short: 'Engaged', fmt: n => `${(+n || 0).toFixed(1)}%`, axis: n => `${Math.round(n)}%`, better: 'up' },
  avgSeconds: { label: 'Average visit', short: 'Avg visit', fmt: duration, axis: duration, better: 'up' },
};

// The change against the period before, as a short chip: "+1.4%", "−12.1" (places, for position).
// tone: good | bad | flat | new | none. For position, lower is better. `defs` is the set of
// numbers the metric belongs to (the search numbers unless told otherwise).
export function change(now, before, metric, defs = METRICS) {
  const a = +now || 0, b = +before || 0;
  const was = defs[metric].fmt(b);
  if (!b) return a ? { chip: 'New', tone: 'new', was: null, text: 'New this period' } : { chip: '—', tone: 'none', was: null, text: 'No data before' };
  const pct = ((a - b) / b) * 100;
  const flat = Math.abs(pct) < 0.5;
  const good = defs[metric].better === 'up' ? pct > 0 : pct < 0;
  const sign = v => (v > 0 ? '+' : v < 0 ? '−' : '');
  const chip = metric === 'position'
    ? `${sign(a - b)}${Math.abs(a - b).toFixed(1)}`
    : `${sign(pct)}${Math.abs(pct).toFixed(Math.abs(pct) < 10 ? 1 : 0)}%`;
  return { chip, tone: flat ? 'flat' : good ? 'good' : 'bad', up: a > b, was, text: `${chip} vs the period before (${was})` };
}

// Round numbers for a value axis: about `count` steps from lo to hi.
export function niceTicks(lo, hi, count = 4) {
  const span = Math.max(1e-9, hi - lo);
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) || 10 * mag;
  const start = Math.floor(lo / step) * step, end = Math.ceil(hi / step) * step;
  const out = [];
  for (let v = start; v <= end + step / 2; v += step) out.push(+v.toFixed(6));
  return out;
}
