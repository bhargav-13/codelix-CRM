// Dashboard: every partner's month against their target, with the health score, and the time they
// were in together. Loads on its own and stays hidden when the server does not offer it.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { partnerAttendanceAPI, monthLabel, todayIST } from '../../lib/hr';
import { PartnerScoreboard, TogetherSummary } from '../hr/PartnerMonth';
import '../../pages/HR.css';

export default function PartnerMonthCard() {
  const [data, setData] = useState(null);
  useEffect(() => {
    let live = true;
    const load = () => {
      if (document.visibilityState !== 'visible') return;
      partnerAttendanceAPI.month(todayIST().slice(0, 7)).then(d => { if (live) setData(d); }).catch(e => console.error(e));
    };
    load();
    const id = setInterval(load, 120000);
    return () => { live = false; clearInterval(id); };
  }, []);
  if (!data?.partners?.length) return null;
  return (
    <section className="mac-card pm-dash" aria-label="Partners this month">
      <div className="hr-head-row">
        <h2 className="section-title">Partners in {monthLabel(data.month)}</h2>
        <span className="hr-note pm-legend">Even pace by now</span>
      </div>
      <PartnerScoreboard data={data} compact />
      <div className="pm-dash-foot">
        <TogetherSummary data={data} />
        <Link className="link pp-week-link" to="/partner-hours">Partner Hours →</Link>
      </div>
    </section>
  );
}
