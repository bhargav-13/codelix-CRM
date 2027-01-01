// The partner's punch laptop, for a punch card: is this the place to punch from, and if it is not
// set up yet, set it up. state:
//   loading — still asking
//   phone   — a phone or tablet: partners punch only from their laptop
//   none    — no laptop set up yet: the button sets this one up
//   ready   — set up; a punch asks for Windows Hello / Touch ID and is signed
//   off     — not a partner, or the server does not offer it (an older server): punch as before
import { useCallback, useEffect, useState } from 'react';
import { RiComputerLine, RiFingerprintLine, RiSmartphoneLine } from '@remixicon/react';
import { partnerAttendanceAPI, partnerDeviceAPI } from '../../lib/hr';
import { isPhoneOrTablet, passkeySupport, setUpThisLaptop, signPunch } from '../../lib/punchDevice';

export function usePunchDevice(enabled = true) {
  const [device, setDevice] = useState(null);
  const [state, setState] = useState('loading');
  const [support, setSupport] = useState('ok');
  const [settingUp, setSettingUp] = useState(false);

  const load = useCallback(async () => {
    if (!enabled) { setState('off'); return; }
    if (isPhoneOrTablet()) { setState('phone'); return; }
    passkeySupport().then(setSupport);
    try {
      const d = await partnerDeviceAPI.mine();
      setDevice(d);
      setState(d?.registered ? 'ready' : 'none');
    } catch (e) {
      setState(e?.status === 404 ? 'off' : 'none');
    }
  }, [enabled]);
  useEffect(() => { load(); }, [load]);

  const setUp = useCallback(async () => {
    setSettingUp(true);
    try {
      const d = await setUpThisLaptop();
      setDevice(d);
      setState('ready');
      return d;
    } finally { setSettingUp(false); }
  }, []);

  /** Punch with this laptop's signature (asks for the fingerprint / PIN first). minus: { minusMinutes, minusReason } at punch out. */
  const punch = useCallback(async minus => {
    if (state === 'off') return partnerAttendanceAPI.punch(minus);
    return partnerAttendanceAPI.punch({ ...await signPunch(), ...minus });
  }, [state]);

  return { state, device, support, settingUp, setUp, punch, reload: load };
}

/** The button on a punch card when the laptop cannot punch yet; null when it can. */
export function DeviceGate({ dev, className, onSetUp }) {
  if (dev.state === 'ready' || dev.state === 'off' || dev.state === 'loading') return null;
  if (dev.state === 'phone') {
    return (
      <button type="button" className={`mac-btn mac-btn-secondary ${className || ''}`} disabled title="Partners punch only from their own laptop">
        <RiSmartphoneLine size={18} aria-hidden="true" />Use your laptop
      </button>
    );
  }
  return (
    <button type="button" className={`mac-btn mac-btn-primary ${className || ''}`} onClick={onSetUp} disabled={dev.settingUp}>
      <RiComputerLine size={18} aria-hidden="true" />{dev.settingUp ? 'Setting up…' : 'Set up this laptop'}
    </button>
  );
}

/** One line under the punch card about where punching works. */
export function deviceNote(dev) {
  if (dev.state === 'phone') return { icon: RiSmartphoneLine, text: 'Partners punch only from their own laptop. Open Codelix OMS there to punch in or out.' };
  if (dev.state === 'none') {
    return {
      icon: RiComputerLine,
      text: dev.support === 'no'
        ? 'This browser cannot use Windows Hello or Touch ID. Open Codelix OMS in Chrome, Edge or Safari on your own laptop.'
        : 'Punching works only from your own laptop. Set it up once on that laptop: you confirm with Windows Hello or Touch ID, and from then on every punch does the same. Only a partner who manages access can change it later, in Users & Access.',
    };
  }
  if (dev.state === 'ready' && dev.device) {
    return { icon: RiFingerprintLine, text: `Punching from ${dev.device.label}. Each punch asks for Windows Hello or Touch ID.` };
  }
  return null;
}

/** That line, drawn. */
export function DeviceLine({ dev }) {
  const note = deviceNote(dev);
  if (!note) return null;
  const Icon = note.icon;
  return (
    <p className={`pd-line ${dev.state === 'ready' ? '' : 'is-warn'}`}>
      <Icon size={15} aria-hidden="true" /><span>{note.text}</span>
    </p>
  );
}
