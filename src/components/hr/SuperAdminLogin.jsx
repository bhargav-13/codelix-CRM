// Users & access: the super admin login. One separate login (not a partner, not an employee)
// whose only job is to enter or change a punch by hand. An access admin sets its ID (an email)
// and its password here, changes either later, or switches the login off.
// A saved password is never read back or shown — only typed in afresh.
import { useCallback, useEffect, useState } from 'react';
import { RiEyeLine, RiEyeOffLine, RiLockPasswordLine, RiMailLine, RiShieldKeyholeLine, RiShutDownLine } from '@remixicon/react';
import Badge from '../ui/Badge';
import Modal from '../ui/Modal';
import ConfirmDialog from '../ui/ConfirmDialog';
import { TextInput } from '../ui/Input';
import { IconButton } from '../ui/Button';
import { Field, useToast } from '../ui/kit';
import { Notice } from './parts';
import { accessDB } from '../../lib/access';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN = 8;
// what each form asks for and says
const MODES = {
  setup: { title: 'Set up the super admin login', save: 'Create login', email: true, password: true,
    description: 'Choose the ID (an email) and the password the super admin signs in with.' },
  password: { title: 'Change the super admin’s password', save: 'Change password', password: true,
    description: 'The super admin is signed out everywhere and must sign in with the new password.' },
  email: { title: 'Change the super admin’s ID', save: 'Change ID', email: true,
    description: 'The ID is the email typed at sign-in. The password stays the same.' },
};
const failText = e => (e?.status === 0 ? 'The server cannot be reached. Check your connection and try again.'
  : e?.status === 403 ? 'Only people who manage access can change the super admin login.'
  : e?.message || 'Could not save. Please try again.');

function LoginForm({ mode, account, onClose, onSaved }) {
  const spec = MODES[mode];
  const [email, setEmail] = useState(account?.email || '');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState('');
  const [saving, setSaving] = useState(false);
  const clear = k => { setErrors(e => (e[k] ? { ...e, [k]: undefined } : e)); setFailure(''); };

  async function save() {
    if (saving) return;
    const id = email.trim();
    const er = {};
    if (spec.email) {
      if (!id) er.email = 'Enter the email the super admin signs in with';
      else if (!EMAIL.test(id)) er.email = 'This does not look like an email address';
      else if (mode === 'email' && id.toLowerCase() === String(account?.email || '').toLowerCase()) er.email = 'This is already the ID';
    }
    if (spec.password) {
      if (pw.length < MIN) er.pw = `Use at least ${MIN} characters`;
      if (!pw2) er.pw2 = 'Type the password again to confirm it';
      else if (pw !== pw2) er.pw2 = 'The two passwords do not match';
    }
    setErrors(er);
    if (Object.keys(er).length) return;
    setSaving(true); setFailure('');
    try {
      const saved = await accessDB.setSuperAdmin({ email: spec.email ? id : account.email, password: spec.password ? pw : undefined });
      onSaved(saved, mode);
    } catch (e) {
      // a taken email belongs next to the email box
      if (spec.email && /email/i.test(e?.message || '') && e?.status !== 0 && e?.status !== 403) setErrors({ email: e.message });
      else setFailure(failText(e));
    }
    setSaving(false);
  }

  const type = show ? 'text' : 'password';
  const eye = <IconButton size="small" icon={show ? RiEyeOffLine : RiEyeLine} label={show ? 'Hide passwords' : 'Show passwords'} aria-pressed={show} onClick={() => setShow(s => !s)} />;
  return (
    <Modal isOpen onClose={() => !saving && onClose()} title={spec.title} description={spec.description} size="sm"
      footer={<>
        <button type="button" className="mac-btn mac-btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
        <button type="submit" form="super-admin-form" className="mac-btn mac-btn-primary" disabled={saving}>{saving ? 'Saving…' : spec.save}</button>
      </>}>
      <form id="super-admin-form" onSubmit={e => { e.preventDefault(); save(); }} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {failure && <Notice tone="bad">{failure}</Notice>}
        {account?.exists && !account.active && <Notice tone="info" icon={RiShutDownLine}>The login is switched off. Saving switches it on again.</Notice>}
        {spec.email && (
          <Field label="ID (email)" required error={errors.email} hint="Use an address no partner or employee signs in with.">
            {id => <TextInput id={id} type="email" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={320} leftIcon={RiMailLine}
              hasError={!!errors.email} value={email} onChange={e => { setEmail(e.target.value); clear('email'); }} />}
          </Field>
        )}
        {spec.password && (
          <>
            <Field label={mode === 'setup' ? 'Password' : 'New password'} required error={errors.pw} hint={`At least ${MIN} characters. It is not shown again after you save, so note it down.`}>
              {id => <TextInput id={id} type={type} autoComplete="new-password" hasError={!!errors.pw} right={eye}
                value={pw} onChange={e => { setPw(e.target.value); clear('pw'); }} />}
            </Field>
            <Field label="Confirm password" required error={errors.pw2}>
              {id => <TextInput id={id} type={type} autoComplete="new-password" hasError={!!errors.pw2}
                value={pw2} onChange={e => { setPw2(e.target.value); clear('pw2'); }} />}
            </Field>
          </>
        )}
      </form>
    </Modal>
  );
}

export default function SuperAdminLogin() {
  const toast = useToast();
  const [account, setAccount] = useState(null);     // { exists, email, active }; null while loading
  const [error, setError] = useState(null);
  const [mode, setMode] = useState(null);           // a key of MODES while its form is open
  const [confirm, setConfirm] = useState(null);     // 'off' | 'on'
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try { setAccount((await accessDB.getSuperAdmin()) || { exists: false, active: false }); }
    catch (e) { console.error(e); setError(e); }
  }, []);
  useEffect(() => { load(); }, [load]);

  function saved(next, how) {
    setAccount(next); setMode(null);
    toast.success(how === 'setup' ? 'The super admin login is ready' : how === 'password' ? 'Password changed — the super admin must sign in again' : `The super admin now signs in with ${next?.email}`);
  }
  async function switchTo(on) {
    setBusy(true);
    try {
      setAccount(on ? await accessDB.setSuperAdmin({ email: account.email }) : await accessDB.disableSuperAdmin());
      toast.success(on ? 'The super admin login is on again' : 'The super admin login is switched off');
    } catch (e) { toast.error(on ? 'Could not switch the login on' : 'Could not switch the login off', e); }
    setBusy(false);
  }

  const state = !account ? null : !account.exists ? { label: 'Not set up', color: 'gray' } : account.active ? { label: 'On', color: 'green' } : { label: 'Switched off', color: 'red' };
  return (
    <section className="mac-card acc-super" aria-label="Super admin login" aria-busy={!account && !error}>
      <div className="acc-super-head">
        <span className="acc-super-icon"><RiShieldKeyholeLine size={20} aria-hidden="true" /></span>
        <div className="acc-super-title">
          <h2 className="section-title">Super admin login</h2>
          <p className="acc-note">The only login that can enter or change a punch by hand: an employee’s day in Attendance, a partner’s session in Partner Hours. It opens nothing else, and every such entry is marked “By hand”.</p>
        </div>
        {state && <Badge color={state.color} dot>{state.label}</Badge>}
      </div>

      {error && !account ? (
        <div className="acc-strip bad" role="alert"><span>Could not load the super admin login. {error.message || 'Check your connection and try again.'}</span><button type="button" onClick={load}>Retry</button></div>
      ) : !account ? <p className="acc-note">Loading…</p> : (
        <>
          <dl className="acc-super-facts">
            <div><dt>ID (email)</dt><dd>{account.exists ? account.email : 'Not set yet'}</dd></div>
            <div><dt>Password</dt><dd>{account.exists ? 'Set · never shown' : 'Not set yet'}</dd></div>
          </dl>
          <div className="acc-actions">
            {!account.exists ? (
              <button type="button" className="mac-btn mac-btn-primary" onClick={() => setMode('setup')}><RiShieldKeyholeLine size={16} aria-hidden="true" />Set ID and password</button>
            ) : (
              <>
                {!account.active && <button type="button" className="mac-btn mac-btn-primary" onClick={() => setConfirm('on')} disabled={busy}><RiShutDownLine size={16} aria-hidden="true" />Switch on</button>}
                <button type="button" className="mac-btn mac-btn-secondary" onClick={() => setMode('password')} disabled={busy}><RiLockPasswordLine size={16} aria-hidden="true" />Change password</button>
                <button type="button" className="mac-btn mac-btn-secondary" onClick={() => setMode('email')} disabled={busy}><RiMailLine size={16} aria-hidden="true" />Change ID</button>
                {account.active && <button type="button" className="mac-btn mac-btn-danger" onClick={() => setConfirm('off')} disabled={busy}><RiShutDownLine size={16} aria-hidden="true" />{busy ? 'Saving…' : 'Switch off'}</button>}
              </>
            )}
          </div>
          {!account.exists && <p className="acc-note">Until it is set up, nobody can enter or change a punch by hand.</p>}
          {account.exists && !account.active && <p className="acc-note">While it is switched off, nobody can enter or change a punch by hand.</p>}
        </>
      )}

      {mode && <LoginForm mode={mode} account={account} onClose={() => setMode(null)} onSaved={saved} />}
      <ConfirmDialog isOpen={!!confirm} onClose={() => setConfirm(null)} onConfirm={() => { switchTo(confirm === 'on'); }}
        danger={confirm !== 'on'}
        title={confirm === 'on' ? 'Switch the super admin login on' : 'Switch the super admin login off'}
        confirmLabel={confirm === 'on' ? 'Switch on' : 'Switch off'}
        message={confirm === 'on'
          ? `The super admin can sign in again with ${account?.email || 'its ID'} and the password it had.`
          : 'The super admin is signed out and cannot sign in. Nobody can enter or change a punch by hand until you switch it on again. Its ID and password are kept.'} />
    </section>
  );
}
