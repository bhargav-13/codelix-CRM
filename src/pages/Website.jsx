// Website analytics: how codelixitsolutions.com does in Google Search, read from Search Console
// by the server (partners only). The page reads top to bottom: the four headline numbers against
// the period before, the trend, the top searches and pages (with "See all" for the full sortable
// tables), the visitors from Google Analytics, what to improve, then countries and devices,
// sitemaps and a page check.
import { useState, useEffect, useMemo, useCallback } from 'react';
import Header from '../components/layout/Header';
import { IbcsCard, IbcsBars } from '../components/charts/ibcs';
import { TabBar } from '../components/hr/parts';
import { EmptyPanel, ErrorPanel, Drawer } from '../components/ui/kit';
import { MousePointerClick, Eye, Percent, ListOrdered, RefreshCw, Globe, Search, FileText, Target, MousePointer2, FileWarning, Settings2 } from 'lucide-react';
import { http, query } from '../lib/http';
import { METRICS, num, dayYear, pathOf } from '../components/website/format';
import { MetricCards, Trend } from '../components/website/Trend';
import { TopList, FullTable } from '../components/website/Tables';
import { IdeaCard, Movers, Where, Sitemaps, PageCheck } from '../components/website/Sections';
import { Visitors } from '../components/website/Visitors';
import './Website.css';

const PERIODS = [[7, '7 days'], [28, '28 days'], [90, '3 months'], [180, '6 months'], [365, '12 months'], [480, '16 months']];
const ICONS = { clicks: MousePointerClick, impressions: Eye, ctr: Percent, position: ListOrdered };

function Skeleton() {
  return (
    <div className="web-skel" aria-busy="true" aria-label="Loading the website numbers">
      <div className="web-kpis">{[0, 1, 2, 3].map(i => <div key={i} className="mac-card web-kpi"><span className="skeleton" style={{ width: '45%', height: 12 }} /><span className="skeleton" style={{ width: '60%', height: 26 }} /><span className="skeleton" style={{ width: '50%', height: 18 }} /></div>)}</div>
      <div className="mac-card web-trend-card"><span className="skeleton" style={{ width: 180, height: 14 }} /><span className="skeleton web-skel-chart" /></div>
      <div className="web-grid2">{[0, 1].map(i => <div key={i} className="mac-card web-top">{[0, 1, 2, 3, 4].map(j => <span key={j} className="skeleton" style={{ height: 14, width: `${90 - j * 10}%` }} />)}</div>)}</div>
    </div>
  );
}

export default function Website() {
  const [days, setDays] = useState(28);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [metric, setMetric] = useState('clicks');
  const [more, setMore] = useState('where');
  const [all, setAll] = useState(null);           // 'searches' | 'pages' while the full table is open

  const fetchNow = useCallback(fresh => http.get(`/website/analytics${query({ days, fresh: fresh || undefined })}`)
    .then(res => { setData(res); setError(null); }, e => { console.error(e); setError(e); })
    .finally(() => setLoading(false)), [days]);
  const load = fresh => { setLoading(true); setError(null); return fetchNow(fresh); };
  useEffect(() => { fetchNow(false); }, [fetchNow]);

  const d = data?.configured ? data : null;
  const queries = useMemo(() => {
    const before = new Map((d?.previousQueries || []).map(r => [r.key, r.clicks]));
    return (d?.queries || []).map(r => ({ ...r, was: before.has(r.key) ? before.get(r.key) : null }));
  }, [d]);
  const pages = d?.pages || [];
  const ideas = useMemo(() => {
    const q = queries;
    const brand = q.filter(r => /codelix/i.test(r.key));
    const brandClicks = brand.reduce((s, r) => s + r.clicks, 0), every = q.reduce((s, r) => s + r.clicks, 0);
    return {
      almost: q.filter(r => r.position > 10 && r.position <= 20 && r.impressions >= 10).sort((a, b) => b.impressions - a.impressions),
      lowCtr: q.filter(r => r.position <= 10 && r.impressions >= 20 && r.ctr < 3).sort((a, b) => b.impressions - a.impressions),
      rising: q.filter(r => r.was != null && r.clicks > r.was).sort((a, b) => (b.clicks - b.was) - (a.clicks - a.was)),
      falling: [...(d?.previousQueries || [])].map(p => ({ ...p, now: q.find(r => r.key === p.key)?.clicks || 0 })).filter(p => p.clicks > p.now).sort((a, b) => (b.clicks - b.now) - (a.clicks - a.now)),
      pagesLowCtr: (d?.pages || []).filter(r => r.impressions >= 100 && r.ctr < 1).sort((a, b) => b.impressions - a.impressions),
      brandClicks, otherClicks: Math.max(0, every - brandClicks),
    };
  }, [queries, d]);

  const site = d ? String(d.site).replace('sc-domain:', '') : '';
  const when = d ? `${dayYear(d.from)} – ${dayYear(d.to)}` : '';

  return (
    <div>
      <Header title="Website" subtitle={d ? `${site} in Google Search · ${when}` : 'How the website does in Google Search'}
        actions={<>
          <select className="mac-select web-period" aria-label="Period" value={days} onChange={e => { setLoading(true); setError(null); setDays(+e.target.value); }}>{PERIODS.map(([v, l]) => <option key={v} value={v}>Last {l}</option>)}</select>
          <button className="mac-btn mac-btn-secondary" onClick={() => load(true)} disabled={loading} aria-label="Refresh from Google">
            <RefreshCw size={15} className={loading ? 'web-spin' : ''} aria-hidden="true" /> <span className="web-hide-phone">Refresh</span>
          </button>
        </>} />
      <div className="page-body web-page">
        {loading && !data ? <Skeleton /> : error && !d ? <ErrorPanel title="Could not load the website numbers" error={error} onRetry={() => load(false)} /> : !d ? (
          <EmptyPanel icon={Settings2} title="Website analytics is not set up yet"
            text="The server needs the Google Search Console service-account key (GSC_KEY_B64) in its settings. Once it is added and the server is redeployed, this page fills in by itself."
            action={<button type="button" className="mac-btn mac-btn-secondary" onClick={() => load(true)} disabled={loading}><RefreshCw size={15} aria-hidden="true" /> Check again</button>} />
        ) : (
          <div className={`web-stack ${loading ? 'is-loading' : ''}`} aria-busy={loading || undefined}>
            {error && <div className="web-banner" role="alert">Could not refresh: {error.message || 'check your connection'}. Showing the numbers from {new Date(d.fetchedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}. <button type="button" className="crm-link web-linkbtn" onClick={() => load(true)}>Try again</button></div>}

            <MetricCards totals={d.totals} previous={d.previous} metric={metric} onPick={setMetric} icons={ICONS} />

            <section className="mac-card web-trend-card">
              <header className="web-trend-head">
                <div className="web-trend-titles">
                  <h2 className="web-card-title">{METRICS[metric].label} by day</h2>
                  <div className="web-legend">
                    <span><i className="is-now" /> This period</span>
                    <span><i className="is-prev" /> The period before</span>
                  </div>
                </div>
                <div className="web-seg" role="group" aria-label="What to chart">
                  {Object.entries(METRICS).map(([k, m]) => <button key={k} type="button" className={k === metric ? 'is-on' : ''} aria-pressed={k === metric} onClick={() => setMetric(k)}>{m.short}</button>)}
                </div>
              </header>
              <Trend rows={d.byDate || []} before={d.previousByDate || []} metric={metric} />
            </section>

            <div className="web-grid2">
              <TopList title="Top searches" icon={Search} rows={queries} change noun="searches" onAll={() => setAll('searches')} />
              <TopList title="Top pages" icon={FileText} rows={pages} link total={d.totals.clicks} noun="pages" onAll={() => setAll('pages')} />
            </div>

            <Visitors ga={d.ga} when={when} />

            <section className="web-section" aria-labelledby="web-improve">
              <div className="web-section-head">
                <h2 id="web-improve" className="web-section-title">What to improve</h2>
                <p className="web-note">Ideas worked out from the searches and pages above, biggest first.</p>
              </div>
              <div className="web-ideas">
                <IdeaCard icon={Target} tone="warn" title="Almost on page one" rows={ideas.almost}
                  todo="Searches where the site sits at position 11 to 20. A better title, more content or a few links can move these onto the first page."
                  value={r => `pos ${r.position.toFixed(1)} · ${num(r.impressions)} views`} empty="No search is waiting just off page one." />
                <IdeaCard icon={MousePointer2} tone="brand" title="Seen but not clicked" rows={ideas.lowCtr}
                  todo="On page one, shown often, yet under 3% click. The title and description shown in Google are worth rewriting."
                  value={r => `${r.ctr.toFixed(1)}% of ${num(r.impressions)} views`} empty="Every page-one search is getting its clicks." />
                <IdeaCard icon={FileWarning} tone="bad" title="Pages shown a lot, clicked little" rows={ideas.pagesLowCtr.map(r => ({ ...r, key: pathOf(r.key) }))}
                  todo="Pages with 100+ views and under 1% click. Check that the page answers what people searched for."
                  value={r => `${r.ctr.toFixed(2)}% of ${num(r.impressions)} views`} empty="No page stands out." />
                <Movers rising={ideas.rising} falling={ideas.falling} />
                <IbcsCard who={`Top ${num(queries.length)} searches`} what="Clicks by kind of search" when={when}>
                  <IbcsBars share rows={[{ name: '“Codelix” searches', value: ideas.brandClicks, tone: 'brand' }, { name: 'Other searches', value: ideas.otherClicks, tone: 'good' }]} />
                  <p className="web-note">Searches for “Codelix” come from people who already know us; other searches bring in new people.</p>
                </IbcsCard>
              </div>
            </section>

            <section className="web-section web-more" aria-labelledby="web-more">
              <div className="web-section-head">
                <h2 id="web-more" className="web-section-title">More detail</h2>
              </div>
              <TabBar label="More detail" value={more} onChange={setMore} tabs={[['where', 'Countries and devices'], ['sitemaps', `Sitemaps (${(d.sitemaps || []).length})`], ['check', 'Check a page']]} />
              {more === 'where' && <Where d={d} when={when} />}
              {more === 'sitemaps' && <Sitemaps sitemaps={d.sitemaps || []} />}
              {more === 'check' && <PageCheck />}
            </section>

            <p className="web-note web-foot"><Globe size={13} aria-hidden="true" /> From Google Search Console{d.ga?.configured && !d.ga.error ? ' and Google Analytics' : ''}. Google's numbers run about two days behind, so the period ends on {dayYear(d.to)}. Refreshed {new Date(d.fetchedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}; kept for 15 minutes.</p>

            <Drawer page isOpen={!!all} onClose={() => setAll(null)} back="Website"
              title={all === 'pages' ? `All pages (${num(pages.length)})` : `All searches (${num(queries.length)})`}
              subtitle={`${site} in Google Search · ${when}`}>
              {all === 'searches' && <FullTable rows={queries} first="Search" change />}
              {all === 'pages' && <FullTable rows={pages} first="Page" link />}
            </Drawer>
          </div>
        )}
      </div>
    </div>
  );
}
