// Users & access (partners who manage access): which laptop each partner punches from, and Reset — the only way a partner can
// move to a new laptop. Resetting removes the passkey's record here (the partner is told) and the
// partner sets up their new laptop from Partner Hours.
import { useCallback, useEffect, useState } from 'react';
import { RiComputerLine, RiRefreshLine } from '@remixicon/react';
import Badge from '../ui/Badge';
import ConfirmDialog from '../ui/ConfirmDialog';
import { ErrorPanel, SkeletonRows, useToast } from '../ui/kit';
import { fmtDateTime, partnerDeviceAPI } from '../../lib/hr';
import '../charts/ibcs.css';
import '../../pages/HR.css';

export default function PunchLaptops() {
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const [resetting, setResetting] = useState(null);

  const load = useCallback(async () => {
    setError(null);
    try { setRows(await partnerDeviceAPI.list()); }
    catch (e) { console.error(e); setError(e); }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (error && !rows) {
    // an older server without punch laptops: say nothing
    if (error?.status === 404) return null;
    return <ErrorPanel title="Could not load the punch laptops" error={error} onRetry={load} />;
  }
  if (!rows) return <SkeletonRows rows={2} />;
  return (
    <section className="mac-card ib-card" aria-label="Punch laptops">
      <header>
        <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}><RiComputerLine size={18} aria-hidden="true" />Punch laptops</strong>
        <p className="faint" style={{ margin: '4px 0 0', fontSize: 'var(--fs-sm)' }}>
          Each partner punches only from the one laptop they set up, confirming with Windows Hello or Touch ID. Reset a laptop when a partner moves to a new one; they then set up the new one from Partner Hours.
        </p>
      </header>
      {rows.length === 0 ? <p className="faint" style={{ margin: 0 }}>No partners yet.</p> : (
        <ul className="pd-devices">
          {rows.map(r => (
            <li key={r.userId}>
              <span className="pd-who">
                <strong>{r.name}</strong>
                {r.registered ? (
                  <span>
                    {r.label} · set up {fmtDateTime(r.createdAt)}{r.lastUsedAt ? ` · last punch ${fmtDateTime(r.lastUsedAt)}` : ' · not used yet'}
                    {r.synced ? ' · passkey also on their other devices (iCloud or Google)' : ''}
                  </span>
                ) : <span>Not set up yet: they set it up on their laptop from Partner Hours.</span>}
              </span>
              {r.registered ? (
                <button type="button" className="mac-btn mac-btn-secondary" onClick={() => setResetting(r)}>
                  <RiRefreshLine size={15} aria-hidden="true" />Reset
                </button>
              ) : <Badge color="orange">Not set up</Badge>}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog isOpen={!!resetting} onClose={() => setResetting(null)} confirmLabel="Reset laptop"
        title={resetting ? `Reset ${resetting.name}'s punch laptop?` : 'Reset'}
        message={resetting ? `${resetting.name} can no longer punch from ${resetting.label} until they set up a laptop again from Partner Hours. Their past sessions stay as they are. They are told by a notification.` : ''}
        onConfirm={async () => { await partnerDeviceAPI.reset(resetting.userId); toast.success(`${resetting.name}'s punch laptop is reset`); load(); }} />
    </section>
  );
}
