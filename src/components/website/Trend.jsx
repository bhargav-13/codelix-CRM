// The four headline numbers (each picks what the chart shows) and the trend chart:
// this period as a filled line, the period before as a thin dashed line, a tooltip
// that follows the mouse or a finger, and arrow keys to step through the days.
import { useEffect, useId, useRef, useState } from 'react';
import { TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { METRICS, change, day, niceTicks } from './format';

export function MetricCards({ totals, previous, metric, onPick, icons }) {
  return (
    <div className="web-kpis" role="group" aria-label="Headline numbers. Pick one to chart it">
      {Object.keys(METRICS).map(m => {
        const c = change(totals[m], previous[m], m);
        const Icon = icons[m];
        const Arrow = c.tone === 'flat' ? Minus : c.up ? TrendingUp : TrendingDown;
        return (
          <button key={m} type="button" className={`mac-card web-kpi ${m === metric ? 'is-on' : ''}`} aria-pressed={m === metric} onClick={() => onPick(m)}
            aria-label={`${METRICS[m].label}: ${METRICS[m].fmt(totals[m])}, ${c.text}`}>
            <span className="web-kpi-top">
              <span className="web-kpi-label">{METRICS[m].label}</span>
              {Icon && <span className="web-kpi-icon"><Icon size={16} aria-hidden="true" /></span>}
            </span>
            <span className="web-kpi-value">{METRICS[m].fmt(totals[m])}</span>
            <span className="web-kpi-foot">
              <span className={`web-chip is-${c.tone}`}>{c.tone !== 'new' && c.tone !== 'none' && <Arrow size={13} aria-hidden="true" />}{c.chip}</span>
              {c.was != null && <span className="web-kpi-was">was {c.was}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function useWidth(ref, fallback = 800) {
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

export function Trend({ rows, before, metric, defs = METRICS }) {
  const box = useRef(null);
  const W = useWidth(box);
  const gid = useId().replace(/:/g, '');
  const [hover, setHover] = useState(null);
  if (!rows.length) return <div ref={box} className="web-chart-empty">Google has no data for this period yet.</div>;

  const narrow = W < 520;
  const H = narrow ? 220 : 300, L = narrow ? 36 : 48, R = narrow ? 8 : 16, T = 16, B = 30;
  const m = defs[metric];
  const vals = rows.map(r => +r[metric] || 0), prev = before.slice(0, rows.length).map(r => +r[metric] || 0);
  const flip = metric === 'position';                         // position 1 is the top
  const nonZero = [...vals, ...prev].filter(Boolean);
  const rawHi = Math.max(1, ...vals, ...prev);
  const rawLo = flip ? Math.max(0, Math.min(rawHi, ...nonZero) - 1) : 0;
  const ticks = niceTicks(rawLo, rawHi, narrow ? 3 : 4).filter(t => t >= 0);
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const x = i => L + (rows.length > 1 ? (i / (rows.length - 1)) * (W - L - R) : (W - L - R) / 2);
  const y = v => { const t = (v - lo) / Math.max(1e-9, hi - lo); return flip ? T + t * (H - T - B) : H - B - t * (H - T - B); };
  const line = list => list.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const area = `${line(vals)} L${x(vals.length - 1).toFixed(1)} ${H - B} L${x(0).toFixed(1)} ${H - B} Z`;
  const labelW = narrow ? 44 : 50;                            // about how wide "27 Nov" is
  const every = Math.max(1, Math.ceil(rows.length / Math.max(2, Math.floor((W - L - R) / (labelW + 24)))));

  const pick = e => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left;
    setHover(Math.max(0, Math.min(rows.length - 1, Math.round(((px - L) / (W - L - R)) * (rows.length - 1)))));
  };
  const onKey = e => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setHover(h => Math.max(0, Math.min(rows.length - 1, (h ?? (e.key === 'ArrowRight' ? -1 : rows.length)) + (e.key === 'ArrowRight' ? 1 : -1))));
    } else if (e.key === 'Escape') setHover(null);
  };

  const h = hover != null && hover < rows.length ? hover : null;
  const tipX = h != null ? Math.min(Math.max(x(h), 84), W - 84) : 0;
  const tipBelow = h != null && y(vals[h]) < 90;
  return (
    <div ref={box} className="web-chart" tabIndex={0} onKeyDown={onKey} onBlur={() => setHover(null)}
      aria-label={`${m.label} by day, ${day(rows[0].key)} to ${day(rows[rows.length - 1].key)}. Use the left and right arrow keys to read each day.`}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true"
        onPointerMove={pick} onPointerDown={pick} onPointerLeave={e => { if (e.pointerType === 'mouse') setHover(null); }}>
        <defs>
          <linearGradient id={`g${gid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" className="web-fill-top" />
            <stop offset="100%" className="web-fill-bottom" />
          </linearGradient>
        </defs>
        {ticks.map(t => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="web-gridline" />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" className="web-axis">{m.axis(t)}</text>
          </g>
        ))}
        {rows.map((r, i) => i === rows.length - 1 || (i % every === 0 && x(rows.length - 1) - x(i) >= labelW * 1.5 + 8)
          ? <text key={r.key} x={x(i)} y={H - 8} textAnchor={i === 0 ? 'start' : i === rows.length - 1 ? 'end' : 'middle'} className="web-axis">{day(r.key)}</text> : null)}
        <path d={area} fill={`url(#g${gid})`} />
        {prev.length > 1 && <path d={line(prev)} className="web-line is-prev" />}
        <path d={line(vals)} className="web-line" />
        {h != null && (
          <g>
            <line x1={x(h)} x2={x(h)} y1={T} y2={H - B} className="web-cursor" />
            {prev[h] != null && <circle cx={x(h)} cy={y(prev[h])} r="4" className="web-dot is-prev" />}
            <circle cx={x(h)} cy={y(vals[h])} r="6" className="web-dot" />
          </g>
        )}
      </svg>
      {h != null && (
        <div className={`web-tip ${tipBelow ? 'is-below' : ''}`} style={{ left: tipX, top: y(vals[h]) }} role="status">
          <span className="web-tip-date">{day(rows[h].key)}</span>
          <strong>{m.fmt(vals[h])} <em>{m.short.toLowerCase()}</em></strong>
          {before[h] && <span className="web-tip-prev">{day(before[h].key)}: {m.fmt(prev[h])}</span>}
        </div>
      )}
    </div>
  );
}
