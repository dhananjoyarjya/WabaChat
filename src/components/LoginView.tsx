import { useState, type FormEvent } from 'react';
import { ArrowRight, KeyRound, Loader2, Mail, ShieldCheck } from 'lucide-react';
import { WABACHAT_LOGO } from '../lib/constants';
import { supabase } from '../lib/supabase';

interface LoginViewProps {
  onSuccess: () => void;
}

const PENDING_OTP_STORAGE_KEY = 'wabachat_pending_otp';
const PENDING_OTP_TTL_MS = 15 * 60 * 1000;

function readPendingOtpEmail(): string {
  try {
    const raw = localStorage.getItem(PENDING_OTP_STORAGE_KEY);
    if (!raw) return '';
    const parsed = JSON.parse(raw) as { email?: string; sentAt?: number };
    if (parsed.email && parsed.sentAt && Date.now() - parsed.sentAt < PENDING_OTP_TTL_MS) {
      return parsed.email;
    }
    localStorage.removeItem(PENDING_OTP_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
  return '';
}

function savePendingOtpEmail(email: string) {
  try {
    localStorage.setItem(
      PENDING_OTP_STORAGE_KEY,
      JSON.stringify({ email, sentAt: Date.now() })
    );
  } catch {
    // Ignore storage access errors
  }
}

function clearPendingOtpEmail() {
  try {
    localStorage.removeItem(PENDING_OTP_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export function LoginView({ onSuccess }: LoginViewProps) {
  const initialPendingEmail = readPendingOtpEmail();
  const [step, setStep] = useState<'email' | 'otp'>(initialPendingEmail ? 'otp' : 'email');
  const [email, setEmail] = useState(initialPendingEmail);
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  async function sendOtp(targetEmail: string) {
    setError('');
    setInfo('');
    setLoading(true);
    const { error: otpErr } = await supabase.auth.signInWithOtp({
      email: targetEmail,
      options: {
        shouldCreateUser: true,
        emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
      },
    });
    setLoading(false);
    if (otpErr) {
      setError(otpErr.message);
      return false;
    }
    savePendingOtpEmail(targetEmail);
    setEmail(targetEmail);
    setStep('otp');
    return true;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setInfo('');

    if (step === 'email') {
      const normalized = email.trim().toLowerCase();
      if (!normalized || !normalized.includes('@')) {
        setError('Enter a valid work email address.');
        return;
      }
      await sendOtp(normalized);
    } else {
      const token = code.trim();
      if (!token) {
        setError('Enter the verification code sent to your email.');
        return;
      }
      setLoading(true);
      const { error: verifyErr } = await supabase.auth.verifyOtp({
        email,
        token,
        type: 'email',
      });
      setLoading(false);
      if (verifyErr) {
        setError(verifyErr.message);
        return;
      }
      clearPendingOtpEmail();
      onSuccess();
    }
  }

  async function handleResend() {
    if (!email || loading) return;
    const ok = await sendOtp(email);
    if (ok) {
      setInfo(`A new verification code was sent to ${email}.`);
    }
  }

  return (
    <div className="min-h-screen wbc-page-wash flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        {/* Centered WabaChat Brand Header Matching Reference Sign In */}
        <div className="flex flex-col items-center text-center space-y-2.5">
          <div className="w-16 h-16 rounded-full bg-gradient-to-br from-[#6d28d9] to-[#8b5cf6] p-1 shadow-[0_12px_28px_-8px_rgba(109,40,217,0.45)] flex items-center justify-center">
            <img
              src={WABACHAT_LOGO}
              alt="WabaChat logo"
              referrerPolicy="no-referrer"
              className="w-full h-full rounded-full object-cover"
            />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[#18132a] dark:text-white">
              WabaChat
            </h1>
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300 mt-0.5">
              WhatsApp Business Automation
            </p>
          </div>
        </div>

        {/* Floating White Sign In Card */}
        <div className="wbc-card p-6 sm:p-8 space-y-5">
          <div className="text-center sm:text-left">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#7c3aed] dark:text-violet-300 mb-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Secure Email Sign In</span>
            </div>
            <h2 className="text-xl font-extrabold tracking-tight text-[#18132a] dark:text-white">
              {step === 'email' ? 'Sign In' : 'Verify Email'}
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              {step === 'email'
                ? 'Enter your email address to sign in or create your WabaChat account.'
                : `Enter the verification code sent to ${email} (or tap the sign-in link in the email).`}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {step === 'email' ? (
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
                >
                  Email
                </label>
                <div className="relative">
                  <div className="w-8 h-8 rounded-full bg-[#f3eefe] dark:bg-violet-950/60 flex items-center justify-center text-[#7c3aed] dark:text-violet-300 absolute left-2.5 top-1/2 -translate-y-1/2">
                    <Mail className="w-4 h-4" />
                  </div>
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    className="w-full pl-13 pr-4 py-3 text-sm rounded-2xl border border-violet-100 dark:border-violet-900/50 bg-[#faf8ff] dark:bg-[#1e1a36] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#7c3aed]"
                  />
                </div>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="login-otp"
                  className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
                >
                  One-time verification code
                </label>
                <div className="relative">
                  <div className="w-8 h-8 rounded-full bg-[#f3eefe] dark:bg-violet-950/60 flex items-center justify-center text-[#7c3aed] dark:text-violet-300 absolute left-2.5 top-1/2 -translate-y-1/2">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <input
                    id="login-otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={8}
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="Verification code"
                    className="w-full pl-13 pr-4 py-3 text-sm font-mono-num tracking-widest rounded-2xl border border-violet-100 dark:border-violet-900/50 bg-[#faf8ff] dark:bg-[#1e1a36] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#7c3aed]"
                  />
                </div>
              </div>
            )}

            {info && (
              <div
                role="status"
                className="text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 rounded-2xl px-3.5 py-2.5"
              >
                {info}
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-2xl px-3.5 py-2.5"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl wbc-btn-primary text-sm font-bold disabled:opacity-60 cursor-pointer"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <span>{step === 'email' ? 'Send verification code' : 'Sign In'}</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            {step === 'otp' && (
              <div className="flex items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={loading}
                  className="text-xs font-semibold text-[#7c3aed] hover:text-[#6d28d9] dark:text-violet-300 py-1.5 cursor-pointer disabled:opacity-50"
                >
                  Resend code
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearPendingOtpEmail();
                    setStep('email');
                    setCode('');
                    setError('');
                    setInfo('');
                  }}
                  className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 py-1.5 cursor-pointer"
                >
                  Use a different email address
                </button>
              </div>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
