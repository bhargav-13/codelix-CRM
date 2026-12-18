// A partner punches only from the one laptop they set up. The laptop holds a passkey made by the
// operating system — Windows Hello on Windows, Touch ID (or the login password) on a Mac — and
// every punch is signed by it after the partner confirms with their fingerprint, face or PIN.
// The server checks the signature (PartnerDeviceService); clearing the browser does not remove the
// passkey, and only a partner who manages access can reset the laptop.
import { partnerDeviceAPI } from './hr';

const b64 = buf => {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64 = str => {
  const s = String(str).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
};

/** A phone or tablet (an iPad says it is a Mac, but it has a touch screen). */
export function isPhoneOrTablet() {
  if (typeof navigator === 'undefined') return false;
  if (navigator.userAgentData?.mobile) return true;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  return /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
}

/** "Windows · Chrome", "Mac · Safari" — only to recognise the laptop in a list. */
export function deviceLabel() {
  const ua = navigator.userAgent || '';
  const os = /Windows/.test(ua) ? 'Windows' : /Macintosh|Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Laptop';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'browser';
  return `${os} · ${browser}`;
}

/** 'ok' | 'maybe' (passkeys work, but no fingerprint / face / PIN was found) | 'no' */
export async function passkeySupport() {
  if (typeof window === 'undefined' || !window.PublicKeyCredential || !navigator.credentials) return 'no';
  try {
    return (await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()) ? 'ok' : 'maybe';
  } catch { return 'maybe'; }
}

// The browser's own errors, in words a partner can act on.
function explain(e, when) {
  const name = e?.name || '';
  if (name === 'NotAllowedError') {
    return when === 'punch'
      ? 'The punch was cancelled, or this is not the laptop you set up. Confirm with Windows Hello or Touch ID on your own laptop.'
      : 'Setting up was cancelled or timed out. Try again and confirm with Windows Hello or Touch ID.';
  }
  if (name === 'InvalidStateError') return 'This laptop already has a passkey for Codelix OMS. Ask a partner who manages access to reset your punch laptop (Users & Access), then try again.';
  if (name === 'SecurityError') return 'Punching needs the secure (https) Codelix OMS website.';
  if (name === 'NotSupportedError') return 'This browser cannot use Windows Hello or Touch ID. Use Chrome, Edge or Safari on your laptop.';
  if (name === 'AbortError') return 'It was stopped. Try again.';
  return e?.message || 'Something went wrong. Try again.';
}
const fail = (e, when) => {
  if (e?.status) throw e;                     // an ApiError from the server: its message is already readable
  const err = new Error(explain(e, when));
  err.cause = e;
  throw err;
};

/** Once, on the partner's own laptop: the operating system makes the passkey, the server keeps its public half. */
export async function setUpThisLaptop() {
  if (isPhoneOrTablet()) throw new Error('Set up your laptop, not a phone or tablet: open Codelix OMS on your laptop.');
  try {
    const c = await partnerDeviceAPI.challenge('REGISTER');
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge: unb64(c.challenge),
        rp: { name: 'Codelix OMS' },          // id: this website's own address
        user: { id: unb64(c.userHandle), name: c.userName, displayName: c.displayName || c.userName },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
        attestation: 'none',
        timeout: 120000,
      },
    });
    const r = cred.response;
    const publicKey = r.getPublicKey?.();
    if (!publicKey || !r.getAuthenticatorData) {
      throw Object.assign(new Error(), { name: 'NotSupportedError' });
    }
    return await partnerDeviceAPI.register({
      challengeId: c.challengeId,
      credentialId: b64(cred.rawId),
      publicKey: b64(publicKey),
      algorithm: r.getPublicKeyAlgorithm(),
      authenticatorData: b64(r.getAuthenticatorData()),
      clientDataJSON: b64(r.clientDataJSON),
      label: deviceLabel(),
    });
  } catch (e) { return fail(e, 'setup'); }
}

/** The proof a punch needs: this laptop's passkey signs a one-time challenge, after the partner confirms. */
export async function signPunch() {
  if (isPhoneOrTablet()) throw new Error('Partners punch only from their own laptop. Open Codelix OMS there.');
  try {
    const c = await partnerDeviceAPI.challenge('PUNCH');
    const cred = await navigator.credentials.get({
      publicKey: {
        challenge: unb64(c.challenge),
        allowCredentials: [{ type: 'public-key', id: unb64(c.credentialId) }],
        userVerification: 'required',
        timeout: 60000,
      },
    });
    const r = cred.response;
    return {
      challengeId: c.challengeId,
      credentialId: b64(cred.rawId),
      authenticatorData: b64(r.authenticatorData),
      clientDataJSON: b64(r.clientDataJSON),
      signature: b64(r.signature),
    };
  } catch (e) { return fail(e, 'punch'); }
}
