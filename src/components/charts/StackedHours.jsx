// Hours over time as columns, stacked by person. Drawn in SVG at the box's real width so the
// text stays sharp; when there are too many columns for the width (a long range by day on a
// phone) the plot scrolls sideways inside its own box, starting at the newest column.
//   <StackedHours periods={[{ key, label, short, byPartner: { id: minutes }, total }]}
//                 people={[{ userId, name, color }]} format={fmtHours} />
// Hover, focus or tap a column to read its figures in the line above the chart.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import './ibcs.css';

const GUTTER = 38, RIGHT = 22, TOP = 18, BOTTOM = 24, MIN_SLOT = 3.5;   // RIGHT: room for the last date label
const STEPS = [0.5, 1, 2, 4, 5, 10, 20, 25, 50, 100, 200, 500, 1000];   // hours between gridlines

function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

export default function StackedHours({ periods, people, format, height = 230, empty = 'No hours in this range.' }) {
  const [boxRef, boxW] = useWidth();
  const scrollRef = useRef(null);
  const [active, setActive] = useState(null);
  const n = periods.length;
  const maxMin = Math.max(0, ...periods.map(p => p.total));
  const wide = useMemo(() => periods.some(p => String(p.short).length > 8), [periods]);

  const plotW = Math.max(0, boxW - GUTTER - RIGHT);
  const slot = n ? Math.max(plotW / n, MIN_SLOT) : 0;
  const innerW = GUTTER + slot * n + RIGHT;
  const ready = boxW > 0;
  const scrolls = ready && innerW > boxW + 0.5;
  const barW = slot < 7 ? Math.max(1.5, slot - 1) : Math.min(38, slot * 0.7);
  const step = STEPS.find(s => maxMin / 60 / s <= 4) || 1000;
  const top = Math.max(step, Math.ceil(maxMin / 60 / step) * step) * 60;    // minutes at the top gridline
  const plotH = height - TOP - BOTTOM;
  const y = m => TOP + plotH - (m / top) * plotH;
  const every = Math.max(1, Math.ceil((wide ? 74 : 46) / (slot || 1)));
  const showValues = slot >= 52;

  // newest column in view when the plot scrolls; a new range clears the picked column
  const sig = `${n}|${periods[0]?.key}|${periods[n - 1]?.key}`;
  useEffect(() => { setActive(null); }, [sig]);
  useEffect(() => { const el = scrollRef.current; if (el) el.scrollLeft = el.scrollWidth; }, [sig, scrolls, ready]);

  if (!n || maxMin <= 0) return <p className="ib-empty">{empty}</p>;
  const shown = active != null && periods[active] ? periods[active] : null;
  const ticks = [];
  for (let h = 0; h * 60 <= top + 0.001; h += step) ticks.push(h);
  return (
    <div className="sh" ref={boxRef}>
      <p className="sh-read" aria-live="polite">
        {shown ? (
          <>
            <strong>{shown.label}</strong><span className="sh-read-total">{format(shown.total)}</span>
            {people.length > 1 && people.filter(p => shown.byPartner[p.userId]).map(p => (
              <span key={p.userId} className="sh-read-item"><i style={{ background: p.color }} aria-hidden="true" />{p.name} {format(shown.byPartner[p.userId])}</span>
            ))}
          </>
        ) : <span className="sh-read-hint">Point at or tap a column to see its hours.</span>}
      </p>
      <div className="sh-plot">
      {/* the hour scale stays put while the columns scroll under it */}
      <svg className="sh-scale" width={GUTTER} height={height} aria-hidden="true">
        {ticks.map(h => <text key={h} x={GUTTER - 6} y={y(h * 60) + 4} textAnchor="end" className="sh-tick">{h}h</text>)}
      </svg>
      <div className="sh-scroll" ref={scrollRef} tabIndex={scrolls ? 0 : undefined} role={scrolls ? 'region' : undefined} aria-label={scrolls ? 'Hours chart — scroll sideways for earlier dates' : undefined}>
        {ready && (
          <svg width={innerW} height={height} role="img" onMouseLeave={() => setActive(null)}
            aria-label={`Hours: ${periods.filter(p => p.total > 0).slice(-12).map(p => `${p.label} ${format(p.total)}`).join(', ')}`}>
            {ticks.map(h => (
              <g key={h}>
                <line x1={GUTTER} x2={innerW - RIGHT} y1={y(h * 60)} y2={y(h * 60)} className={h === 0 ? 'sh-axis' : 'sh-grid'} />
              </g>
            ))}
            {periods.map((p, i) => {
              const cx = GUTTER + slot * i + slot / 2;
              let acc = 0;
              return (
                <g key={p.key}>
                  {active === i && <rect x={cx - slot / 2} y={TOP - 6} width={slot} height={plotH + 6} className="sh-band" />}
                  {people.map(person => {
                    const m = p.byPartner[person.userId] || 0;
                    if (!m) return null;
                    const y1 = y(acc + m), h = y(acc) - y1;
                    acc += m;
                    return <rect key={person.userId} x={cx - barW / 2} y={y1} width={barW} height={Math.max(h, 0.5)} fill={person.color} />;
                  })}
                  {showValues && p.total > 0 && <text x={cx} y={y(p.total) - 5} textAnchor="middle" className="sh-val">{format(p.total)}</text>}
                  {(n - 1 - i) % every === 0 && <text x={cx} y={height - 7} textAnchor="middle" className="sh-x">{p.short}</text>}
                  <rect x={cx - slot / 2} y={0} width={slot} height={height} fill="transparent" tabIndex={-1}
                    onMouseEnter={() => setActive(i)} onClick={() => setActive(i)}><title>{`${p.label}: ${format(p.total)}`}</title></rect>
                </g>
              );
            })}
          </svg>
        )}
      </div>
      </div>
      {people.length > 1 && (
        <ul className="sh-legend" aria-label="Colours">
          {people.map(p => <li key={p.userId}><i style={{ background: p.color }} aria-hidden="true" />{p.name}</li>)}
        </ul>
      )}
    </div>
  );
}
