// Searches and pages: a short "top" list for the overview, and the full sortable table
// (opened from "See all") that turns into one card per row on a phone.
import { useMemo, useState } from 'react';
import { ExternalLink, SearchX, ArrowRight, ArrowUp, ArrowDown } from 'lucide-react';
import { Toolbar, EmptyPanel } from '../ui/kit';
import { num, pathOf } from './format';

// clicks now against clicks in the period before; `was` is null when the search is new
export function ClickChange({ now, was }) {
  if (was === undefined) return null;
  if (was == null) return <span className="web-chip is-new">New</span>;
  if (now === was) return <span className="web-chip is-none" aria-label="No change">—</span>;
  const d = now - was;
  return <span className={`web-chip ${d > 0 ? 'is-good' : 'is-bad'}`}>{d > 0 ? '+' : '−'}{Math.abs(d)}</span>;
}

function Key({ value, link }) {
  return link
    ? <a className="web-keylink" href={value} target="_blank" rel="noreferrer" title={value}>{pathOf(value)}<ExternalLink size={12} aria-hidden="true" /></a>
    : <span className="web-keytext" title={value}>{value}</span>;
}

function Bar({ value, max }) {
  return <span className="web-bar" aria-hidden="true"><span style={{ width: `${max ? Math.max(2, (value / max) * 100) : 0}%` }} /></span>;
}

export function TopList({ title, icon: Icon, rows, link, change, total, noun, onAll, limit = 8 }) {
  const top = useMemo(() => [...rows].sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, limit), [rows, limit]);
  const max = Math.max(1, ...top.map(r => r.clicks));
  return (
    <section className="mac-card web-top">
      <header className="web-card-head">
        <h2 className="web-card-title">{Icon && <span className="web-title-icon"><Icon size={16} aria-hidden="true" /></span>}{title}</h2>
        <span className="web-card-sub">by clicks</span>
      </header>
      {top.length === 0 ? <p className="web-empty-line">No {noun} in this period.</p> : (
        <ol className="web-top-list">
          {top.map((r, i) => (
            <li key={r.key}>
              <span className="web-rank">{i + 1}</span>
              <div className="web-top-main">
                <Key value={r.key} link={link} />
                <span className="web-top-meta">{num(r.impressions)} views · {(+r.ctr).toFixed(1)}% CTR · position {(+r.position).toFixed(1)}</span>
                <Bar value={r.clicks} max={max} />
              </div>
              <div className="web-top-num">
                <strong>{num(r.clicks)}</strong>
                {change ? <ClickChange now={r.clicks} was={r.was} /> : total ? <span className="web-share">{Math.round((r.clicks / total) * 100)}%</span> : null}
              </div>
            </li>
          ))}
        </ol>
      )}
      {rows.length > 0 && (
        <button type="button" className="mac-btn mac-btn-ghost web-seeall" onClick={onAll}>
          See all {num(rows.length)} {noun} <ArrowRight size={16} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}

const COLS = [['clicks', 'Clicks'], ['impressions', 'Impressions'], ['ctr', 'CTR'], ['position', 'Position']];
const firstDir = k => (k === 'key' || k === 'position' ? 1 : -1);

export function FullTable({ rows, first, link, change }) {
  const [sort, setSort] = useState({ k: 'clicks', dir: -1 });
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(50);
  const list = useMemo(() => rows.filter(r => !q || String(r.key).toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (sort.k === 'key' ? String(a.key).localeCompare(String(b.key)) : sort.k === 'change' ? ((a.clicks - (a.was ?? 0)) - (b.clicks - (b.was ?? 0))) : (+a[sort.k] || 0) - (+b[sort.k] || 0)) * sort.dir), [rows, q, sort]);
  const totalClicks = rows.reduce((s, r) => s + (+r.clicks || 0), 0);
  const maxClicks = Math.max(1, ...rows.map(r => +r.clicks || 0));
  const by = k => setSort(s => ({ k, dir: s.k === k ? -s.dir : firstDir(k) }));
  const th = (k, label, cls = 'num') => (
    <th className={cls} aria-sort={sort.k === k ? (sort.dir > 0 ? 'ascending' : 'descending') : undefined}>
      <button type="button" className={`web-th ${sort.k === k ? 'is-on' : ''}`} onClick={() => by(k)}>
        {label}{sort.k === k ? (sort.dir > 0 ? <ArrowUp size={13} aria-hidden="true" /> : <ArrowDown size={13} aria-hidden="true" />) : null}
      </button>
    </th>
  );
  const sortKeys = [['key', first], ...COLS, ...(change ? [['change', 'Change']] : [])];
  return (
    <div className="web-full">
      <Toolbar search={q} onSearch={setQ} placeholder={`Filter ${first.toLowerCase()}s`} right={<span>{num(list.length)} of {num(rows.length)}</span>}>
        <label className="web-sortpick">
          <span>Sort</span>
          <select className="mac-select" value={`${sort.k}:${sort.dir}`} onChange={e => { const [k, dir] = e.target.value.split(':'); setSort({ k, dir: +dir }); }} aria-label="Sort by">
            {sortKeys.flatMap(([k, l]) => [[`${k}:-1`, `${l}, ${k === 'key' ? 'Z to A' : 'high to low'}`], [`${k}:1`, `${l}, ${k === 'key' ? 'A to Z' : 'low to high'}`]])
              .map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
      </Toolbar>
      {list.length === 0 ? <EmptyPanel icon={SearchX} title="Nothing matches" text="Clear the filter to see everything." /> : (
        <div className="mac-card web-tcard">
          <table className="data-table web-table">
            <thead><tr>{th('key', first, 'web-col-key')}{th('clicks', 'Clicks')}{change && th('change', 'Change')}{th('impressions', 'Impressions')}{th('ctr', 'CTR')}{th('position', 'Position')}</tr></thead>
            <tbody>
              {list.slice(0, limit).map(r => (
                <tr key={r.key}>
                  <td className="web-col-key"><Key value={r.key} link={link} /></td>
                  <td className="num web-col-clicks" data-label="Clicks">
                    <span className="web-clicks"><Bar value={+r.clicks || 0} max={maxClicks} /><strong>{num(r.clicks)}</strong>
                      {totalClicks > 0 && <em>{((r.clicks / totalClicks) * 100).toFixed(r.clicks / totalClicks < 0.1 ? 1 : 0)}%</em>}</span>
                  </td>
                  {change && <td className="num" data-label="Change"><ClickChange now={r.clicks} was={r.was} /></td>}
                  <td className="num" data-label="Views">{num(r.impressions)}</td>
                  <td className="num" data-label="CTR">{(+r.ctr).toFixed(2)}%</td>
                  <td className="num" data-label="Position">{(+r.position).toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.length > limit && <button type="button" className="mac-btn mac-btn-secondary web-more-btn" onClick={() => setLimit(l => l + 100)}>Show {num(Math.min(100, list.length - limit))} more</button>}
    </div>
  );
}
