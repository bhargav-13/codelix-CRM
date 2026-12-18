// Users & access, one partner's panel (partners who manage access): the laptop that partner punches
// from, and Reset — the only way a partner can move to a new laptop. Resetting removes the passkey's
// record here (the partner is told) and the partner sets up their new laptop from Partner Hours.
// Draws nothing for someone who does not punch as a partner. Give it key={userId}.
import { useCallback, useEffect, useState } from 'react';
import { RiRefreshLine } from '@remixicon/react';
import Badge from '../ui/Badge';
import ConfirmDialog from '../ui/ConfirmDialog';
import { useToast } from '../ui/kit';
import { fmtDateTime, partnerDeviceAPI } from '../../lib/hr';

export default function PunchLaptop({ userId, name, isMe = false }) {
  const toast = useToast();
  const [row, setRow] = useState(undefined);   // undefined = asking, null = not a punching partner
  const [error, setError] = useState(null);
  const [asking, setAsking] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const rows = await partnerDeviceAPI.list();
      setRow(rows.find(r => String(r.userId) === String(userId)) || null);
    } catch (e) { console.error(e); setError(e); }
  }, [userId]);
  useEffect(() => { load(); }, [load]);

  // an older server without punch laptops, or someone who does not punch as a partner: say nothing
  if (error?.status === 404 || row === null) return null;
  return (
    <section className="acc-section">
      <div className="acc-section-head">
        <h3 className="section-title">Punch laptop</h3>
        {row && !row.registered && <Badge color="orange">Not set up</Badge>}
      </div>
      {error ? (
        <div className="acc-strip bad" role="alert"><span>Could not load the punch laptop. {error.message || 'Check your connection and try again.'}</span><button type="button" onClick={load}>Retry</button></div>
      ) : !row ? <p className="acc-note">Loading…</p> : row.registered ? <>
        <p className="acc-note">
          {isMe ? 'You punch' : `${name} punches`} only from {row.label}, confirming with Windows Hello or Touch ID. Set up {fmtDateTime(row.createdAt)}
          {row.lastUsedAt ? ` · last punch ${fmtDateTime(row.lastUsedAt)}` : ' · not used yet'}
          {row.synced ? ' · passkey also on other devices (iCloud or Google)' : ''}. Reset it when {isMe ? 'you move' : `${name} moves`} to a new laptop.
        </p>
        <div className="acc-actions">
          <button type="button" className="mac-btn mac-btn-secondary" onClick={() => setAsking(true)}>
            <RiRefreshLine size={14} aria-hidden="true" /> Reset punch laptop
          </button>
        </div>
      </> : (
        <p className="acc-note">No laptop is set up. {isMe ? 'Open Partner Hours on your laptop and press Set up this laptop.' : `${name} sets it up on their own laptop from Partner Hours.`}</p>
      )}
      <ConfirmDialog isOpen={asking} onClose={() => setAsking(false)} confirmLabel="Reset laptop"
        title={`Reset ${isMe ? 'your' : `${name}'s`} punch laptop?`}
        message={isMe
          ? `You can no longer punch from ${row?.label || 'that laptop'}. To punch again, open Partner Hours on your new laptop and press Set up this laptop. Your past sessions stay as they are.`
          : `${name} can no longer punch from ${row?.label || 'that laptop'} until they set up a laptop again from Partner Hours. Their past sessions stay as they are. They are told by a notification.`}
        onConfirm={async () => { await partnerDeviceAPI.reset(userId); toast.success(`${isMe ? 'Your' : `${name}'s`} punch laptop is reset`); load(); }} />
    </section>
  );
}
