// "What to improve" action cards, countries and devices, sitemaps and the page check.
import { useState } from 'react';
import { Search, ExternalLink, ChevronDown, ChevronUp, TrendingUp, TrendingDown } from 'lucide-react';
import { IbcsCard, IbcsBars } from '../charts/ibcs';
import { EmptyPanel, useToast } from '../ui/kit';
import Badge from '../ui/Badge';
import { http, query } from '../../lib/http';
import { num, dayYear, pathOf } from './format';

// One idea: what it is, what to do, and the searches or pages it applies to.
export function IdeaCard({ icon: Icon, tone = 'brand', title, todo, rows, value, empty, show = 5 }) {
  const [all, setAll] = useState(false);
  const list = all ? rows : rows.slice(0, show);
  return (
    <section className={`mac-card web-idea is-${tone}`}>
      <header className="web-idea-head">
        <span className="web-idea-icon"><Icon size={18} aria-hidden="true" /></span>
        <div className="web-idea-titles">
          <h3>{title}</h3>
          <p>{todo}</p>
        </div>
        <span className="web-idea-count" aria-label={`${rows.length} found`}>{rows.length}</span>
      </header>
      {rows.length === 0 ? <p className="web-idea-done">{empty}</p> : (
        <ul className="web-idea-list">
          {list.map(r => <li key={r.key}><span className="web-idea-key" title={r.key}>{r.key}</span><span className="web-idea-val">{value(r)}</span></li>)}
        </ul>
      )}
      {rows.length > show && (
        <button type="button" className="mac-btn mac-btn-ghost web-idea-more" onClick={() => setAll(a => !a)} aria-expanded={all}>
          {all ? <>Show fewer <ChevronUp size={16} aria-hidden="true" /></> : <>Show all {rows.length} <ChevronDown size={16} aria-hidden="true" /></>}
        </button>
      )}
    </section>
  );
}

export function Movers({ rising, falling }) {
  return (
    <section className="mac-card web-idea is-neutral">
      <header className="web-idea-head">
        <span className="web-idea-icon"><TrendingUp size={18} aria-hidden="true" /></span>
        <div className="web-idea-titles">
          <h3>Rising and falling</h3>
          <p>Searches whose clicks moved most against the period before.</p>
        </div>
      </header>
      {!rising.length && !falling.length ? <p className="web-idea-done">No search moved.</p> : (
        <div className="web-movers">
          <div>
            <h4 className="is-good"><TrendingUp size={14} aria-hidden="true" /> Rising</h4>
            {rising.length ? <ul className="web-idea-list">{rising.slice(0, 4).map(r => <li key={r.key}><span className="web-idea-key" title={r.key}>{r.key}</span><span className="web-chip is-good">+{r.clicks - r.was}</span></li>)}</ul>
              : <p className="web-empty-line">Nothing rose.</p>}
          </div>
          <div>
            <h4 className="is-bad"><TrendingDown size={14} aria-hidden="true" /> Falling</h4>
            {falling.length ? <ul className="web-idea-list">{falling.slice(0, 4).map(r => <li key={r.key}><span className="web-idea-key" title={r.key}>{r.key}</span><span className="web-chip is-bad">−{r.clicks - r.now}</span></li>)}</ul>
              : <p className="web-empty-line">Nothing fell.</p>}
          </div>
        </div>
      )}
    </section>
  );
}

const titleCase = k => k[0] + k.slice(1).toLowerCase();
export function Where({ d, when }) {
  return (
    <div className="web-grid2">
      <IbcsCard who="Google Search" what="Clicks by country" when={when}><IbcsBars rows={(d.countries || []).filter(c => c.clicks > 0).slice(0, 10).map(c => ({ name: c.name, value: c.clicks }))} empty="No clicks yet." /></IbcsCard>
      <IbcsCard who="Google Search" what="Views by country" when={when}><IbcsBars tone="warn" rows={[...(d.countries || [])].sort((a, b) => b.impressions - a.impressions).slice(0, 10).map(c => ({ name: c.name, value: c.impressions }))} /></IbcsCard>
      <IbcsCard who="Google Search" what="Clicks by device" when={when}><IbcsBars share rows={(d.devices || []).map(c => ({ name: titleCase(c.key), value: c.clicks }))} /></IbcsCard>
      <IbcsCard who="Google Search" what="Average position by device" when={when}><IbcsBars tone="warn" format={v => v.toFixed(1)} rows={(d.devices || []).map(c => ({ name: titleCase(c.key), value: c.position }))} /></IbcsCard>
      {(d.appearance || []).length > 0 && <IbcsCard who="Google Search" what="Clicks by search feature" when={when}><IbcsBars rows={d.appearance.map(c => ({ name: c.key.replace(/_/g, ' ').toLowerCase(), value: c.clicks }))} /></IbcsCard>}
    </div>
  );
}

export function Sitemaps({ sitemaps }) {
  if (!sitemaps.length) return <EmptyPanel icon={ExternalLink} title="No sitemap submitted" text="Submit the sitemap in Google Search Console so Google finds every page." />;
  return (
    <div className="mac-card web-tcard">
      <table className="data-table web-table web-sitemaps">
        <thead><tr><th className="web-col-key">Sitemap</th><th className="num">Pages listed</th><th>Status</th><th>Submitted</th><th>Last read by Google</th></tr></thead>
        <tbody>{sitemaps.map(s => (
          <tr key={s.path}>
            <td className="web-col-key"><a className="web-keylink" href={s.path} target="_blank" rel="noreferrer" title={s.path}>{pathOf(s.path)}<ExternalLink size={12} aria-hidden="true" /></a></td>
            <td className="num" data-label="Pages listed">{num(s.submitted)}</td>
            <td data-label="Status"><Badge color={s.errors ? 'red' : s.warnings ? 'orange' : s.pending ? 'gray' : 'green'}>{s.errors ? `${s.errors} error${s.errors === 1 ? '' : 's'}` : s.warnings ? `${s.warnings} warning${s.warnings === 1 ? '' : 's'}` : s.pending ? 'Waiting' : 'OK'}</Badge></td>
            <td data-label="Submitted">{dayYear(s.lastSubmitted)}</td>
            <td data-label="Last read by Google">{dayYear(s.lastDownloaded)}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export function PageCheck() {
  const toast = useToast();
  const [url, setUrl] = useState('https://www.codelixitsolutions.com/');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  async function check(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setRes(null);
    try { setRes(await http.get(`/website/inspect${query({ url: url.trim() })}`)); }
    catch (err) { toast.error('Could not check this page', err); }
    setBusy(false);
  }
  const ix = res?.result?.indexStatusResult || {}, mob = res?.result?.mobileUsabilityResult, rich = res?.result?.richResultsResult;
  const ok = ix.verdict === 'PASS';
  return (
    <section className="mac-card web-check">
      <p className="web-note">Ask Google how it sees one page of the website: whether it is in the index, when it was last read, and which address Google treats as the main one.</p>
      <form onSubmit={check} className="web-check-form">
        <input className="mac-input" type="url" inputMode="url" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://www.codelixitsolutions.com/…" aria-label="Page address" />
        <button className="mac-btn mac-btn-primary" disabled={busy || !url.trim()}><Search size={15} aria-hidden="true" /> {busy ? 'Checking…' : 'Check'}</button>
      </form>
      {busy && <div className="web-check-busy" aria-busy="true"><span className="skeleton" /><span className="skeleton" /><span className="skeleton" /></div>}
      {res && (
        <div className="web-check-result">
          <div className={`web-verdict is-${ok ? 'good' : ix.verdict === 'NEUTRAL' ? 'warn' : 'bad'}`}>
            <Badge color={ok ? 'green' : ix.verdict === 'NEUTRAL' ? 'orange' : 'red'}>{ok ? 'Yes, indexed' : ix.verdict === 'NEUTRAL' ? 'Not indexed' : ix.verdict ? 'Problem' : 'Unknown'}</Badge>
            <span><span className="web-verdict-label">In Google · </span>{ix.coverageState || 'No status'}</span>
          </div>
          <dl className="kv">
            <dt>Last read by Google</dt><dd>{ix.lastCrawlTime ? new Date(ix.lastCrawlTime).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'Never'}</dd>
            <dt>Read as</dt><dd>{ix.crawledAs === 'MOBILE' ? 'Mobile phone' : ix.crawledAs === 'DESKTOP' ? 'Desktop' : '—'}</dd>
            <dt>Fetch</dt><dd>{ix.pageFetchState === 'SUCCESSFUL' ? 'Successful' : ix.pageFetchState || '—'}</dd>
            <dt>Allowed by robots.txt</dt><dd>{ix.robotsTxtState === 'ALLOWED' ? 'Yes' : ix.robotsTxtState === 'DISALLOWED' ? 'No, blocked' : '—'}</dd>
            <dt>Main address (Google)</dt><dd className="web-break">{ix.googleCanonical || '—'}</dd>
            <dt>Main address (ours)</dt><dd className="web-break">{ix.userCanonical || '—'}</dd>
            <dt>Found in sitemaps</dt><dd>{(ix.sitemap || []).length ? ix.sitemap.map(pathOf).join(', ') : 'None'}</dd>
            {mob && <><dt>Mobile friendly</dt><dd>{mob.verdict === 'PASS' ? 'Yes' : mob.verdict === 'VERDICT_UNSPECIFIED' ? '—' : 'Has issues'}</dd></>}
            {rich && <><dt>Rich results</dt><dd>{(rich.detectedItems || []).map(i => i.richResultType).join(', ') || (rich.verdict === 'PASS' ? 'Valid' : '—')}</dd></>}
            {res.result?.inspectionResultLink && <><dt>Full report</dt><dd><a className="crm-link" href={res.result.inspectionResultLink} target="_blank" rel="noreferrer">Open in Search Console <ExternalLink size={12} aria-hidden="true" /></a></dd></>}
          </dl>
        </div>
      )}
    </section>
  );
}
