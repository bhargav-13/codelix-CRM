// Shown to a partner who is not in charge of the employees' attendance, in place of the team's
// attendance: it says who is, so they know who to turn to. The names come from the logins list,
// which every partner may read. Nothing here calls the attendance endpoints they are refused.
/* eslint-disable react-refresh/only-export-components */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { RiShieldUserLine } from '@remixicon/react';
import { useAuth } from '../../contexts/AuthContext';
import { accessDB, attendanceManagersOf, nameList } from '../../lib/access';

// → null while loading, then [{ userId, name }] (empty when nobody is, or the list could not be read)
export function useAttendanceManagers() {
  const [managers, setManagers] = useState(null);
  useEffect(() => {
    let live = true;
    accessDB.listLogins().then(l => { if (live) setManagers(attendanceManagersOf(l)); })
      .catch(e => { console.error(e); if (live) setManagers([]); });
    return () => { live = false; };
  }, []);
  return managers;
}

export default function NotInCharge() {
  const { isAccessAdmin } = useAuth();
  const managers = useAttendanceManagers();
  const names = managers?.length ? nameList(managers.map(m => m.name)) : '';
  const many = (managers?.length || 0) > 1;
  return (
    <section className="mac-card empty-panel" style={{ padding: '28px 24px' }} aria-label="Who looks after attendance" aria-busy={managers == null}>
      <span className="empty-icon"><RiShieldUserLine size={22} aria-hidden="true" /></span>
      <div className="empty-title">
        {managers == null ? 'Attendance is looked after by the partners in charge.'
          : names ? <>Attendance is looked after by {names}.</>
          : 'Nobody is in charge of attendance yet.'}
      </div>
      <div className="empty-text">
        {names || managers == null
          ? `Only ${many || managers == null ? 'they' : 'this partner'} can see and change the team’s attendance and decide correction requests. `
          : 'Until a partner is put in charge, nobody can see or change the team’s attendance. '}
        {isAccessAdmin
          ? <>You can change this in <Link className="link" to="/access">Users &amp; access</Link>.</>
          : 'An access admin can change this in Users & access.'}
      </div>
    </section>
  );
}
