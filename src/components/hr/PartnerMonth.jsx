// A month of partner hours, as GET /partner-attendance/month sends it. The server works out every
// figure; these pieces only show them.
//   <PartnerScoreboard data compact />   one card per partner: hours / target, pace, health score
//   <TogetherHours data />               pick any two or more partners → how long all of them were in
//   <DayTimeline … />                    one day: who was in when, and the stretches together
import { useMemo, useState } from 'react';
import { RiArrowLeftSLine, RiArrowRightSLine, RiCheckLine } from '@remixicon/react';
import { Avatar } from '../ui/Avatar';
import { Tooltip } from '../ui/Tooltip';
import { fmtTime, partnerMinusText } from '../../lib/hr';
import { addDays, dayLabel, fmtHours } from '../../lib/partnerHours';
import './PartnerMonth.css';

const firstName = n => String(n || 'Partner').trim().split(/\s+/)[0];
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const HEALTH = { GOOD: ['good', 'On track'], WATCH: ['warn', 'Needs a push'], LOW: ['bad', 'Falling behind'] };
const SCORE_HELP = 'Health score out of 100: 70% keeping pace with the target, 15% days present out of the office’s working days, 15% punching out without a correction.';

const healthOf = p => HEALTH[p.health] || ['none', p.targetHours ? 'Scored from day 2' : 'No target yet'];

// What it takes from here, in one line.
function outlook(p, daysLeft) {
  if (!p.targetHours) return 'The super admin sets the target';
  const left = p.targetHours * 60 - p.minutes;
  if (left <= 0) return left === 0 ? 'Target reached' : `Target reached, ${fmtHours(-left)} over`;
  if (!daysLeft) return `Ended ${fmtHours(left)} short`;
  if (p.neededPerDayMinutes > 16 * 60) return `${fmtHours(left)} to go, ${plural(daysLeft, 'day')} left`;
  return daysLeft === 1 ? `${fmtHours(left)} to go today` : `${fmtHours(p.neededPerDayMinutes)} a day for ${daysLeft} days`;
}

function Ring({ score, tone, size = 50 }) {
  const r = 24, len = 2 * Math.PI * r;
  return (
    <Tooltip content={SCORE_HELP} delay={150}>
      <span className={`pm-ring is-${tone}`} style={{ width: size, height: size }} tabIndex={0} role="img"
        aria-label={score == null ? 'No health score yet' : `Health score ${score} out of 100. ${SCORE_HELP}`}>
        <svg viewBox="0 0 56 56" aria-hidden="true">
          <circle className="pm-ring-track" cx="28" cy="28" r={r} />
          {score > 0 && <circle className="pm-ring-bar" cx="28" cy="28" r={r} strokeDasharray={`${(score / 100) * len} ${len}`} transform="rotate(-90 28 28)" />}
        </svg>
        <b aria-hidden="true">{score ?? '–'}</b>
      </span>
    </Tooltip>
  );
}

function Meter({ label, value, detail }) {
  return (
    <li>
      <span className="pm-meter-label">{label}</span>
      <span className="pm-meter-track" aria-hidden="true"><span style={{ width: `${value ?? 0}%` }} /></span>
      <span className="pm-meter-detail">{detail}</span>
    </li>
  );
}

function PartnerCard({ p, daysLeft, compact }) {
  const [tone, word] = healthOf(p);
  const target = (p.targetHours || 0) * 60;
  const pct = v => `${Math.min(100, target ? (v / target) * 100 : 0)}%`;
  const hours = Math.floor(p.minutes / 60);
  return (
    <li className="pm-card">
      <div className="pm-head">
        <Avatar name={p.name} size={36} status={p.in ? 'online' : undefined} />
        <div className="pm-who">
          <strong>{p.name}</strong>
          <span className={`pm-word is-${tone}`}>{word}</span>
        </div>
        <Ring score={p.score} tone={tone} />
      </div>
      <div className="pm-hours">
        <span title={fmtHours(p.minutes)}><b>{hours}</b>{p.targetHours ? <> / {p.targetHours}</> : ''} <small>hours</small></span>
        {target > 0 && <span className="pm-pct">{Math.floor((p.minutes / target) * 100)}%</span>}
      </div>
      <div className="pm-bar" role="img" aria-label={target ? `${hours} of ${p.targetHours} hours${daysLeft ? `. An even pace would be ${fmtHours(p.expectedMinutes)} by now` : ''}` : `${hours} hours`}>
        <span className={`pm-bar-fill is-${tone}`} style={{ width: pct(p.minutes) }} />
        {target > 0 && daysLeft > 0 && <span className="pm-bar-pace" style={{ left: pct(p.expectedMinutes) }} title={`Even pace by now: ${fmtHours(p.expectedMinutes)}`} />}
      </div>
      <p className="pm-outlook">{outlook(p, daysLeft)}</p>
      {!compact && (
        <ul className="pm-meters">
          <Meter label="Pace" value={p.paceScore} detail={!target ? '–' : daysLeft ? `${fmtHours(p.expectedMinutes)} expected by now` : `${fmtHours(target)} expected`} />
          <Meter label="Presence" value={p.presenceScore} detail={`${plural(p.daysPresent, 'day')} in, ${p.workingDays} working`} />
          <Meter label="Punch outs" value={p.punchScore} detail={p.missedPunchOuts ? `${p.missedPunchOuts} missed or corrected` : 'None missed'} />
        </ul>
      )}
      {!compact && p.meetingMinutes > 0 && <p className="pm-extra">Includes {fmtHours(p.meetingMinutes)} of meetings</p>}
    </li>
  );
}

export function PartnerScoreboard({ data, compact = false }) {
  return (
    <ul className="pm-cards">
      {data.partners.map(p => <PartnerCard key={p.userId} p={p} daysLeft={data.daysLeft} compact={compact} />)}
    </ul>
  );
}

const keyOf = ids => [...ids].sort().join('|');
function Faces({ people, size = 26 }) {
  return <span className="pm-faces" aria-hidden="true">{people.map(p => <Avatar key={p.userId} name={p.name} size={size} title="" />)}</span>;
}
const namesOf = (people, all) => (people.length === all && all > 2 ? `All ${all}` : people.map(p => firstName(p.name)).join(' + '));

// Every combination with time together: the picker answers "these exact people", the list compares.
export function TogetherHours({ data }) {
  const people = data.partners;
  const byId = useMemo(() => new Map(people.map(p => [p.userId, p])), [people]);
  const groups = useMemo(() => data.groups.map(g => ({ ...g, key: keyOf(g.userIds), people: people.filter(p => g.userIds.includes(p.userId)) })), [data.groups, people]);
  const [picked, setPicked] = useState(null);                 // null = everyone
  const ids = picked ? picked.filter(id => byId.has(id)) : people.map(p => p.userId);
  const group = groups.find(g => g.key === keyOf(ids));
  const toggle = id => setPicked(ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]);
  const sizes = [...new Set(groups.map(g => g.people.length))];
  const most = Math.max(1, ...groups.map(g => g.minutes));
  const enough = ids.length >= 2;
  return (
    <div className="pm-together">
      <div className="pm-pick">
        <span className="pm-pick-label" id="pm-pick-label">Pick who</span>
        <div className="pm-pick-people" role="group" aria-labelledby="pm-pick-label">
          {people.map(p => {
            const on = ids.includes(p.userId);
            return (
              <button key={p.userId} type="button" className={`pm-person ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={() => toggle(p.userId)}>
                <Avatar name={p.name} size={28} title="" />{firstName(p.name)}
                {on && <RiCheckLine size={15} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
        <div className="pm-answer" aria-live="polite">
          <strong>{enough ? fmtHours(group?.minutes) : 'Pick two or more'}</strong>
          {enough && <span>{group ? `at the office together, over ${plural(group.days, 'day')}` : 'Not together at the office this month'}</span>}
          {group && ids.length < people.length && <span className="faint">{group.onlyMinutes ? `${fmtHours(group.onlyMinutes)} of it with nobody else in` : 'Someone else was always in too'}</span>}
        </div>
      </div>
      <div className="pm-groups">
        {groups.length === 0 && <p className="hr-note">No two partners have been at the office together this month.</p>}
        {sizes.map(size => (
          <section key={size} aria-label={`${size} partners together`}>
            <h3>{size === people.length ? 'Everyone' : `${size} together`}</h3>
            <ul>
              {groups.filter(g => g.people.length === size).map(g => (
                <li key={g.key}>
                  <button type="button" className={`pm-group ${enough && g.key === keyOf(ids) ? 'is-on' : ''}`} onClick={() => setPicked(g.userIds)}>
                    <Faces people={g.people} />
                    <span className="pm-group-name">{namesOf(g.people, people.length)}</span>
                    <span className="pm-group-track" aria-hidden="true"><span style={{ width: `${(g.minutes / most) * 100}%` }} /></span>
                    <b>{fmtHours(g.minutes)}</b>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

/** The dashboard's short version: everyone, then the three and the two with the most time together. */
export function TogetherSummary({ data }) {
  const all = data.partners.length;
  const top = [...new Set(data.groups.map(g => g.userIds.length))].slice(0, 3).map(size => data.groups.find(g => g.userIds.length === size));
  if (!top.length) return <p className="hr-note">No two partners have been at the office together this month.</p>;
  return (
    <ul className="pm-summary">
      {top.map(g => {
        const people = data.partners.filter(p => g.userIds.includes(p.userId));
        return <li key={keyOf(g.userIds)}><Faces people={people} size={24} /><span>{namesOf(people, all)}</span><b>{fmtHours(g.minutes)}</b></li>;
      })}
    </ul>
  );
}

// ── One day ──────────────────────────────────────────────────────
const HOUR = 3600000;
const hourLabel = h => `${h % 12 || 12}${h % 24 < 12 ? 'am' : 'pm'}`;

// `days`: the month's rows of GET /partner-attendance. `colors`: { userId: css colour }
export function DayTimeline({ data, days, date, min, max, onDate, colors, now }) {
  const start = new Date(`${date}T00:00:00+05:30`).getTime();
  const at = v => (new Date(v).getTime() - start) / HOUR;       // hours after that day's midnight
  const rows = data.partners.map(p => {
    const day = days.find(d => d.date === date && String(d.userId) === String(p.userId));
    const bars = (day?.sessions || []).filter(s => !s.missingOut).map(s => ({ id: s.id, a: at(s.punchIn), b: s.punchOut ? at(s.punchOut) : at(now), open: !s.punchOut, away: s.officeWifi !== true,
      text: [`${fmtTime(s.punchIn)} – ${s.punchOut ? fmtTime(s.punchOut) : 'now'}`, partnerMinusText(s), s.officeWifi !== true && (s.officeWifi === false ? 'not on office Wi-Fi' : 'office Wi-Fi not recorded')].filter(Boolean).join(', ') }));
    const meets = (day?.meetings || []).map(m => ({ id: m.id, a: at(m.startsAt), b: at(m.endsAt), meeting: true, text: `${m.title}, ${fmtTime(m.startsAt)} – ${fmtTime(m.endsAt)}` }));
    return { p, bars: [...bars, ...meets], minutes: day?.workedMinutes || 0, missing: (day?.sessions || []).filter(s => s.missingOut) };
  });
  const bars = rows.flatMap(r => r.bars);
  const from = bars.length ? Math.floor(Math.min(...bars.map(b => b.a))) : 9;
  const to = Math.max(from + 6, bars.length ? Math.ceil(Math.max(...bars.map(b => b.b))) : 21);
  const pos = h => `${((h - from) / (to - from)) * 100}%`;
  const step = to - from > 14 ? 3 : to - from > 8 ? 2 : 1;
  const ticks = [];
  for (let h = from; h <= to; h += step) ticks.push(h);
  // Only stretches made of this day's own bars: a night that began the day before belongs to that day.
  const together = data.segments.map(s => ({ ...s, a: at(s.from), b: at(s.to) }))
    .filter(s => s.b > from && s.a < to && s.userIds.every(id => rows.find(r => r.p.userId === id)?.bars.some(b => !b.away && b.a < s.b && b.b > s.a)));
  // whole minutes, cut like each partner's own total, so an open session does not read a minute more here
  const mins = list => Math.floor(list.reduce((m, s) => m + (s.b - s.a) * 60, 0) + 0.001);
  const everyone = mins(together.filter(s => s.userIds.length === data.partners.length));
  const some = mins(together);
  return (
    <div className="pm-day">
      <div className="pm-day-head">
        <div className="hr-month" role="group" aria-label="Day">
          <button type="button" className="icon-btn" onClick={() => onDate(addDays(date, -1))} disabled={date <= min} aria-label="Previous day"><RiArrowLeftSLine size={18} /></button>
          <span className="hr-month-label" aria-live="polite">{dayLabel(date)}</span>
          <button type="button" className="icon-btn" onClick={() => onDate(addDays(date, 1))} disabled={date >= max} aria-label="Next day"><RiArrowRightSLine size={18} /></button>
        </div>
        <p className="hr-note">{some ? `${everyone ? `All ${data.partners.length} together ${fmtHours(everyone)}. ` : ''}Two or more together ${fmtHours(some)}.` : bars.length ? 'Nobody was together at the office this day.' : 'Nobody was in this day.'}</p>
      </div>
      <div className="pm-chart">
        {rows.map(r => (
          <div key={r.p.userId} className="pm-row">
            <span className="pm-row-name">{firstName(r.p.name)}</span>
            <span className="pm-lane">
              {r.bars.map(b => (
                <span key={b.id} className={`pm-session ${b.meeting ? 'is-meeting' : ''} ${b.open ? 'is-open' : ''} ${b.away ? 'is-away' : ''}`} style={{ left: pos(b.a), width: `calc(${pos(b.b)} - ${pos(b.a)})`, '--c': colors[r.p.userId] }}
                  title={`${r.p.name}: ${b.text}`} role="img" aria-label={`${r.p.name}: ${b.text}`} />
              ))}
              {r.missing.length > 0 && <span className="pm-missing">In at {fmtTime(r.missing[0].punchIn)}, no punch out</span>}
            </span>
            <b className="pm-row-sum">{r.minutes ? fmtHours(r.minutes) : '–'}</b>
          </div>
        ))}
        <div className="pm-row is-together">
          <span className="pm-row-name">Together</span>
          <span className="pm-lane">
            {together.map(s => {
              const names = data.partners.filter(p => s.userIds.includes(p.userId)).map(p => firstName(p.name)).join(', ');
              const text = `${names}: ${fmtTime(s.from)} – ${fmtTime(s.to)}`;
              return <span key={s.from} className="pm-seg" data-all={s.userIds.length === data.partners.length || undefined} style={{ left: pos(s.a), width: `calc(${pos(s.b)} - ${pos(s.a)})`, '--n': s.userIds.length / data.partners.length }} title={text} role="img" aria-label={text}>{s.userIds.length}</span>;
            })}
          </span>
          <b className="pm-row-sum">{some ? fmtHours(some) : '–'}</b>
        </div>
        <div className="pm-row pm-axis" aria-hidden="true"><span /><span className="pm-lane">{ticks.map(h => <span key={h} style={{ left: pos(h) }}>{hourLabel(((h % 24) + 24) % 24)}</span>)}</span><span /></div>
      </div>
      <ul className="pm-key" aria-label="What the bars mean">
        <li><span className="pm-key-bar" aria-hidden="true"><span className="pm-session" /></span><span><b>On office Wi-Fi</b>Counts as together</span></li>
        <li><span className="pm-key-bar" aria-hidden="true"><span className="pm-session is-away" /></span><span><b>Not on office Wi-Fi, or not recorded</b>Hours count, but not as together</span></li>
        <li><span className="pm-key-bar" aria-hidden="true"><span className="pm-session is-meeting" /></span><span><b>Meeting</b>Counts as together</span></li>
        <li><span className="pm-key-bar" aria-hidden="true"><span className="pm-seg" style={{ '--n': 0.5 }}>2</span></span><span><b>Together</b>The number is how many partners</span></li>
      </ul>
    </div>
  );
}
