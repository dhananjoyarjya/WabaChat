import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  Phone,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { supabase } from '../lib/supabase';
import type { Profile } from '../types';

interface WhatsAppAccountRow {
  id: string;
  waba_id: string;
  phone_number_id: string;
  display_phone: string | null;
  business_name: string | null;
  verify_status: string;
}

interface WhatsAppOnboardingViewProps {
  profile: Profile;
  onToast: (msg: string) => void;
  onConnected?: () => void;
}

declare global {
  interface Window {
    FB?: {
      init: (cfg: Record<string, unknown>) => void;
      login: (
        cb: (resp: { authResponse?: { code?: string } }) => void,
        opts: Record<string, unknown>
      ) => void;
    };
    fbAsyncInit?: () => void;
  }
}

function loadFacebookSdk(appId: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.FB) {
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: true, version: 'v21.0' });
      resolve(true);
      return;
    }
    window.fbAsyncInit = () => {
      window.FB?.init({ appId, autoLogAppEvents: true, xfbml: true, version: 'v21.0' });
      resolve(true);
    };
    const existing = document.getElementById('facebook-jssdk');
    if (existing) return;
    const js = document.createElement('script');
    js.id = 'facebook-jssdk';
    js.src = 'https://connect.facebook.net/en_US/sdk.js';
    js.onerror = () => resolve(false);
    document.body.appendChild(js);
  });
}

export function WhatsAppOnboardingView({
  profile,
  onToast,
  onConnected,
}: WhatsAppOnboardingViewProps) {
  const [mode, setMode] = useState<'embedded' | 'register' | 'existing'>('embedded');
  const [accounts, setAccounts] = useState<WhatsAppAccountRow[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [metaConfig, setMetaConfig] = useState<{ appId: string; configId: string }>({
    appId: '',
    configId: '',
  });
  const [busy, setBusy] = useState(false);

  // Step-by-step New Phone Number Registration (OTP + PIN)
  const [regStep, setRegStep] = useState<1 | 2 | 3>(1);
  const [regWabaId, setRegWabaId] = useState('');
  const [regToken, setRegToken] = useState('');
  const [regName, setRegName] = useState('');
  const [regCc, setRegCc] = useState('91');
  const [regPhone, setRegPhone] = useState('');
  const [regMethod, setRegMethod] = useState<'SMS' | 'VOICE'>('SMS');
  const [regPhoneId, setRegPhoneId] = useState('');
  const [regDisplayPhone, setRegDisplayPhone] = useState('');
  const [regOtp, setRegOtp] = useState('');
  const [regPin, setRegPin] = useState('');

  // Link Existing Number
  const [wabaId, setWabaId] = useState('');
  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [waToken, setWaToken] = useState('');

  const loadAccounts = useCallback(async () => {
    setLoadingAccounts(true);
    const { data } = await supabase
      .from('whatsapp_accounts')
      .select('id,waba_id,phone_number_id,display_phone,business_name,verify_status')
      .eq('user_id', profile.id)
      .order('created_at', { ascending: false });
    setAccounts((data || []) as WhatsAppAccountRow[]);
    setLoadingAccounts(false);
  }, [profile.id]);

  useEffect(() => {
    loadAccounts();
    apiGet<{ appId: string; configId: string }>('/api/whatsapp/meta-config')
      .then(setMetaConfig)
      .catch(() => {});
  }, [loadAccounts]);

  async function handleEmbeddedSignup() {
    if (!metaConfig.appId || !metaConfig.configId) {
      setMode('register');
      onToast('Switch to Register New Number (OTP) to activate your WhatsApp number right away.');
      return;
    }

    setBusy(true);
    const ok = await loadFacebookSdk(metaConfig.appId);
    if (!ok || !window.FB) {
      setBusy(false);
      onToast('Could not load Meta Embedded Signup popup. Please allow popups or use Register New Number.');
      return;
    }

    let capturedWaba = '';
    let capturedPhoneId = '';

    const messageHandler = (event: MessageEvent) => {
      if (event.origin !== 'https://www.facebook.com' && event.origin !== 'https://web.facebook.com') {
        return;
      }
      try {
        const parsed = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (parsed?.type === 'WA_EMBEDDED_SIGNUP' && parsed?.event === 'FINISH') {
          capturedWaba = parsed.data?.waba_id || '';
          capturedPhoneId = parsed.data?.phone_number_id || '';
        }
      } catch {
        // Ignore non-JSON postMessages
      }
    };

    window.addEventListener('message', messageHandler);

    window.FB.login(
      (response) => {
        window.removeEventListener('message', messageHandler);
        const code = response.authResponse?.code;
        if (!code) {
          setBusy(false);
          onToast('Meta signup was cancelled before completion.');
          return;
        }
        apiPost('/api/whatsapp/embedded-signup', {
          code,
          waba_id: capturedWaba || undefined,
          phone_number_id: capturedPhoneId || undefined,
        })
          .then(async () => {
            onToast('WhatsApp Business number registered and connected!');
            await loadAccounts();
            onConnected?.();
          })
          .catch((err) => {
            onToast(err instanceof Error ? err.message : 'Meta signup connection failed.');
          })
          .finally(() => setBusy(false));
      },
      {
        config_id: metaConfig.configId,
        response_type: 'code',
        override_default_response_type: true,
        extras: {
          setup: {},
          featureType: '',
          sessionInfoVersion: '3',
        },
      }
    );
  }

  async function handleRegStart(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiPost<{
        phone_number_id: string;
        display_phone: string;
      }>('/api/whatsapp/register-number/start', {
        waba_id: regWabaId.trim(),
        access_token: regToken.trim(),
        cc: regCc.trim(),
        phone_number: regPhone.trim(),
        verified_name: regName.trim(),
        code_method: regMethod,
      });
      setRegPhoneId(res.phone_number_id);
      setRegDisplayPhone(res.display_phone);
      setRegStep(2);
      onToast(`Verification OTP sent via ${regMethod} to ${res.display_phone}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not send WhatsApp OTP.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRegVerify(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPost('/api/whatsapp/register-number/verify', {
        phone_number_id: regPhoneId,
        access_token: regToken.trim(),
        code: regOtp.trim(),
      });
      setRegStep(3);
      onToast('Phone number verified! Now set your 6-digit security PIN to go live.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Invalid OTP code.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRegActivate(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPost('/api/whatsapp/register-number/activate', {
        waba_id: regWabaId.trim(),
        phone_number_id: regPhoneId,
        access_token: regToken.trim(),
        pin: regPin.trim(),
        display_phone: regDisplayPhone,
        business_name: regName.trim(),
      });
      onToast('Your new WhatsApp API number is live!');
      setRegStep(1);
      setRegPhone('');
      setRegOtp('');
      setRegPin('');
      await loadAccounts();
      onConnected?.();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Activation failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleConnectExisting(e: FormEvent) {
    e.preventDefault();
    if (!wabaId.trim() || !phoneNumberId.trim() || !waToken.trim()) return;
    setBusy(true);
    try {
      await apiPost('/api/whatsapp/connect', {
        waba_id: wabaId.trim(),
        phone_number_id: phoneNumberId.trim(),
        access_token: waToken.trim(),
      });
      setWabaId('');
      setPhoneNumberId('');
      setWaToken('');
      onToast('WhatsApp Business number connected!');
      await loadAccounts();
      onConnected?.();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Connection failed.');
    } finally {
      setBusy(false);
    }
  }

  const inputCls =
    'w-full px-4 py-2.5 text-sm rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#f6f7fb] dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#6e73e8]';
  const primaryBtnCls =
    'min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-2xl bg-[#111318] hover:bg-[#1f232e] dark:bg-[#6e73e8] dark:hover:bg-[#5c62d8] text-white text-sm font-semibold cursor-pointer transition-colors disabled:opacity-50';

  return (
    <div className="space-y-5">
      {/* Mode Switcher */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-full bg-[#efeff5] dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
        {(
          [
            { id: 'embedded', label: '1-Click Meta Signup' },
            { id: 'register', label: 'Register New Number (OTP)' },
            { id: 'existing', label: 'Link Existing API' },
          ] as const
        ).map((tab) => {
          const active = mode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMode(tab.id)}
              className={`px-4 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                active
                  ? 'bg-[#111318] text-white dark:bg-white dark:text-[#111318] shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#111318]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Mode 1: Interakt-Style 1-Click Meta Embedded Signup */}
      {mode === 'embedded' && (
        <div className="wbc-hero-wash rounded-[28px] p-6 sm:p-8 text-white shadow-lg space-y-5">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-2xl wbc-glass flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-xl font-extrabold tracking-tight">
                Connect &amp; Register WhatsApp in 1 Click
              </h3>
              <p className="text-sm text-white/90 leading-relaxed">
                Launch Meta&apos;s official WhatsApp Business onboarding flow right here—create or select your WhatsApp Business Account, verify a brand-new phone number via OTP, and automatically start receiving chats in your Inbox.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="wbc-glass rounded-2xl p-3.5">
              <div className="font-bold">1. Facebook Business Login</div>
              <div className="text-white/80 mt-0.5">Authorize your Business Portfolio</div>
            </div>
            <div className="wbc-glass rounded-2xl p-3.5">
              <div className="font-bold">2. Verify New Number</div>
              <div className="text-white/80 mt-0.5">Receive SMS or Voice OTP from Meta</div>
            </div>
            <div className="wbc-glass rounded-2xl p-3.5">
              <div className="font-bold">3. Instant Activation</div>
              <div className="text-white/80 mt-0.5">Auto-linked to your WabaChat Inbox</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleEmbeddedSignup}
              disabled={busy}
              className="min-h-[48px] inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-[#111318] hover:bg-[#1e222e] text-white text-sm font-bold shadow-md cursor-pointer disabled:opacity-60"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Smartphone className="w-4 h-4" />}
              <span>
                {metaConfig.configId
                  ? 'Continue with Meta WhatsApp Signup'
                  : 'Register New Number with OTP'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setMode('register')}
              className="min-h-[48px] px-5 py-3 rounded-2xl wbc-glass text-white text-xs font-semibold hover:bg-white/30 cursor-pointer"
            >
              Manual OTP Wizard
            </button>
          </div>
        </div>
      )}

      {/* Mode 2: Guided New Number Registration (SMS/Voice OTP + 6-digit PIN) */}
      {mode === 'register' && (
        <div className="wbc-card p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Register New WhatsApp Business Number
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Step {regStep} of 3 · {regStep === 1 ? 'Number details & OTP' : regStep === 2 ? 'Verify OTP code' : 'Set security PIN & Go live'}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3].map((stepNum) => (
                <span
                  key={stepNum}
                  className={`w-7 h-7 rounded-full text-xs font-bold flex items-center justify-center font-mono-num ${
                    regStep >= stepNum
                      ? 'bg-[#111318] text-white dark:bg-[#6e73e8]'
                      : 'bg-slate-100 text-slate-400 dark:bg-slate-800'
                  }`}
                >
                  {stepNum}
                </span>
              ))}
            </div>
          </div>

          {regStep === 1 && (
            <form onSubmit={handleRegStart} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    Business Display Name
                  </label>
                  <input
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="e.g. Acme Store Support"
                    required
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    OTP Verification Method
                  </label>
                  <select
                    value={regMethod}
                    onChange={(e) => setRegMethod(e.target.value as 'SMS' | 'VOICE')}
                    className={inputCls}
                  >
                    <option value="SMS">SMS Text Message</option>
                    <option value="VOICE">Voice Phone Call</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    Country Code
                  </label>
                  <input
                    value={regCc}
                    onChange={(e) => setRegCc(e.target.value)}
                    placeholder="91"
                    required
                    className={`${inputCls} font-mono-num`}
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    New Phone Number (not on personal WhatsApp)
                  </label>
                  <input
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="9876543210"
                    required
                    className={`${inputCls} font-mono-num`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  value={regWabaId}
                  onChange={(e) => setRegWabaId(e.target.value)}
                  placeholder="Meta WABA ID"
                  required
                  className={`${inputCls} font-mono-num`}
                />
                <input
                  type="password"
                  value={regToken}
                  onChange={(e) => setRegToken(e.target.value)}
                  placeholder="Meta System User Token"
                  required
                  className={inputCls}
                />
              </div>

              <button type="submit" disabled={busy} className={primaryBtnCls}>
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Phone className="w-4 h-4" />}
                <span>Add Number &amp; Send OTP</span>
              </button>
            </form>
          )}

          {regStep === 2 && (
            <form onSubmit={handleRegVerify} className="space-y-4">
              <div className="p-4 rounded-2xl bg-[#f6f7fb] dark:bg-slate-900 text-sm text-slate-700 dark:text-slate-300">
                Enter the 6-digit verification code Meta sent to{' '}
                <strong className="font-mono-num">{regDisplayPhone}</strong>.
              </div>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={regOtp}
                onChange={(e) => setRegOtp(e.target.value)}
                placeholder="6-digit OTP code"
                required
                className={`${inputCls} font-mono-num tracking-widest`}
              />
              <div className="flex items-center gap-3">
                <button type="submit" disabled={busy} className={primaryBtnCls}>
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                  <span>Verify OTP Code</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRegStep(1)}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Back
                </button>
              </div>
            </form>
          )}

          {regStep === 3 && (
            <form onSubmit={handleRegActivate} className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-800 dark:text-emerald-200 flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {regDisplayPhone} is verified! Set a 6-digit two-step PIN to activate Cloud API messaging.
                </span>
              </div>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={regPin}
                onChange={(e) => setRegPin(e.target.value)}
                placeholder="6-digit Security PIN (e.g. 123456)"
                required
                className={`${inputCls} font-mono-num tracking-widest`}
              />
              <button type="submit" disabled={busy} className={primaryBtnCls}>
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                <span>Activate WhatsApp Number</span>
              </button>
            </form>
          )}
        </div>
      )}

      {/* Mode 3: Direct API Link */}
      {mode === 'existing' && (
        <form onSubmit={handleConnectExisting} className="wbc-card p-6 space-y-4">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Link Existing WhatsApp Business API Number
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              value={wabaId}
              onChange={(e) => setWabaId(e.target.value)}
              placeholder="WhatsApp Business Account ID (WABA ID)"
              required
              className={`${inputCls} font-mono-num`}
            />
            <input
              value={phoneNumberId}
              onChange={(e) => setPhoneNumberId(e.target.value)}
              placeholder="Phone Number ID"
              required
              className={`${inputCls} font-mono-num`}
            />
          </div>
          <input
            type="password"
            value={waToken}
            onChange={(e) => setWaToken(e.target.value)}
            placeholder="System User Permanent Access Token"
            required
            className={inputCls}
          />
          <button type="submit" disabled={busy} className={primaryBtnCls}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Verify &amp; Connect Number</span>
          </button>
        </form>
      )}

      {/* Connected Numbers List */}
      <div className="space-y-2">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1">
          Your Connected WhatsApp Numbers
        </h4>
        <div className="wbc-card overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
          {loadingAccounts ? (
            <div className="p-6 flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-[#6e73e8]" />
              <span>Checking connected WhatsApp numbers...</span>
            </div>
          ) : accounts.length === 0 ? (
            <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
              No WhatsApp number connected yet. Register or connect a number above to start messaging customers.
            </div>
          ) : (
            accounts.map((acc) => (
              <div key={acc.id} className="p-5 flex items-center justify-between gap-4 text-sm">
                <div>
                  <div className="font-bold text-slate-900 dark:text-slate-100">
                    {acc.business_name || 'WhatsApp Business'} ·{' '}
                    <span className="font-mono-num">{acc.display_phone || acc.phone_number_id}</span>
                  </div>
                  <div className="text-xs font-mono-num text-slate-500 mt-0.5">
                    Phone ID {acc.phone_number_id}
                  </div>
                </div>
                <span className="px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-xs font-bold text-emerald-600 dark:text-emerald-400 capitalize">
                  {acc.verify_status}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
