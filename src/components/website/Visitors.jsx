// Who visited the website, from Google Analytics: six headline numbers against the period
// before, visitors by day, and where they came from, what they read, and on what.
import { useState } from 'react';
import { TrendingUp, TrendingDown, Minus, Users, UserPlus, MousePointerClick, Eye, Activity, Timer, TriangleAlert } from 'lucide-react';
import { IbcsCard, IbcsBars } from '../charts/ibcs';
import { VISITS, change } from './format';
import { Trend } from './Trend';

const ICONS = { users: Users, newUsers: UserPlus, sessions: MousePointerClick, views: Eye, engagement: Activity, avgSeconds: Timer };
const CHARTED = Object.keys(VISITS).filter(k => VISITS[k].chart);
const titleCase = k => (k ? k[0].toUpperCase() + k.slice(1) : '');

export function Visitors({ ga, when }) {
  const [metric, setMetric] = useState('users');
  if (!ga?.configured) return null;                           // no Analytics property on the server
  const head = (
    <div className="web-section-head">
      <h2 id="web-visitors" className="web-section-title">Visitors</h2>
      <p className="web-note">Everyone who came to the website, from Google Analytics (property {ga.property}). Search is one of the ways they arrive.</p>
    </div>
  );
  if (ga.error) {
    return (
      <section className="web-section" aria-labelledby="web-visitors">
        {head}
        <div className="mac-card web-ga-error" role="alert">
          <TriangleAlert size={18} aria-hidden="true" />
          <div>
            <strong>Google Analytics could not be read</strong>
            <p>{ga.error}</p>
          </div>
        </div>
      </section>
    );
  }
  const totals = ga.totals || {}, previous = ga.previous || {};
  return (
    <section className="web-section" aria-labelledby="web-visitors">
      {head}
      <div className="web-kpis is-six">
        {Object.keys(VISITS).map(m => {
          const c = change(totals[m], previous[m], m, VISITS);
          const Icon = ICONS[m];
          const Arrow = c.tone === 'flat' ? Minus : c.up ? TrendingUp : TrendingDown;
          return (
            <div key={m} className="mac-card web-kpi is-plain">
              <span className="web-kpi-top">
                <span className="web-kpi-label">{VISITS[m].label}</span>
                <span className="web-kpi-icon"><Icon size={16} aria-hidden="true" /></span>
              </span>
              <span className="web-kpi-value">{VISITS[m].fmt(totals[m])}</span>
              <span className="web-kpi-foot">
                <span className={`web-chip is-${c.tone}`}>{c.tone !== 'new' && c.tone !== 'none' && <Arrow size={13} aria-hidden="true" />}{c.chip}</span>
                {c.was != null && <span className="web-kpi-was">was {c.was}</span>}
              </span>
            </div>
          );
        })}
      </div>

      <section className="mac-card web-trend-card">
        <header className="web-trend-head">
          <div className="web-trend-titles">
            <h3 className="web-card-title">{VISITS[metric].label} by day</h3>
            <div className="web-legend">
              <span><i className="is-now" /> This period</span>
              <span><i className="is-prev" /> The period before</span>
            </div>
          </div>
          <div className="web-seg" role="group" aria-label="What to chart">
            {CHARTED.map(k => <button key={k} type="button" className={k === metric ? 'is-on' : ''} aria-pressed={k === metric} onClick={() => setMetric(k)}>{VISITS[k].short}</button>)}
          </div>
        </header>
        <Trend rows={ga.byDate || []} before={ga.previousByDate || []} metric={metric} defs={VISITS} />
      </section>

      <div className="web-grid2">
        <IbcsCard who="Google Analytics" what="Visits by where they came from" when={when}>
          <IbcsBars share rows={(ga.channels || []).map(c => ({ name: c.key, value: c.sessions }))} empty="No visits in this period." />
        </IbcsCard>
        <IbcsCard who="Google Analytics" what="Page views by page" when={when}>
          <IbcsBars tone="good" rows={(ga.pages || []).slice(0, 10).map(c => ({ name: c.key, value: c.views }))} empty="No page was viewed in this period." />
        </IbcsCard>
        <IbcsCard who="Google Analytics" what="Visitors by country" when={when}>
          <IbcsBars rows={(ga.countries || []).map(c => ({ name: c.key, value: c.users }))} empty="No visitors in this period." />
        </IbcsCard>
        <IbcsCard who="Google Analytics" what="Visitors by device" when={when}>
          <IbcsBars share rows={(ga.devices || []).map(c => ({ name: titleCase(c.key), value: c.users }))} empty="No visitors in this period." />
        </IbcsCard>
      </div>
    </section>
  );
}
