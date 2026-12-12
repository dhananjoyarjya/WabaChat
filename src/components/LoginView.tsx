import { useState, type FormEvent } from 'react';
import { ArrowRight, Mail, KeyRound, Loader2 } from 'lucide-react';
import { WABACHAT_LOGO } from '../lib/constants';
import { supabase } from '../lib/supabase';

interface LoginViewProps {
  onSuccess: () => void;
}

export function LoginView({ onSuccess }: LoginViewProps) {
  const [step, setStep] = useState<'email' | 'otp'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    if (step === 'email') {
      const normalized = email.trim().toLowerCase();
      if (!normalized || !normalized.includes('@')) {
        setError('Enter a valid work email address.');
        return;
      }
      setLoading(true);
      const { error: otpErr } = await supabase.auth.signInWithOtp({
        email: normalized,
        options: {
          shouldCreateUser: true,
          emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
        },
      });
      setLoading(false);
      if (otpErr) {
        setError(otpErr.message);
        return;
      }
      setEmail(normalized);
      setStep('otp');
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
      onSuccess();
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 px-4 py-12">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 shadow-xs">
        <div className="flex items-center gap-3 mb-6">
          <img
            src={WABACHAT_LOGO}
            alt="WabaChat logo"
            referrerPolicy="no-referrer"
            className="w-12 h-12 rounded-xl object-cover border border-slate-200 dark:border-slate-700"
          />
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              WabaChat
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              WhatsApp Business CRM & AI Workspace
            </p>
          </div>
        </div>

        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-1">
          {step === 'email' ? 'Sign in with email code' : 'Verify your email'}
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">
          {step === 'email'
            ? 'Enter your email address to sign in or create your WabaChat account.'
            : `Enter the verification code sent to ${email} (or tap the sign-in link in the email).`}
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          {step === 'email' ? (
            <div>
              <label
                htmlFor="login-email"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Email address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>
          ) : (
            <div>
              <label
                htmlFor="login-otp"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                One-time verification code
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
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
                  className="w-full pl-10 pr-4 py-2.5 text-sm font-mono-num tracking-widest rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-lg px-3 py-2"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <span>{step === 'email' ? 'Send verification code' : 'Verify and continue'}</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          {step === 'otp' && (
            <button
              type="button"
              onClick={() => {
                setStep('email');
                setCode('');
                setError('');
              }}
              className="w-full text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 py-1 cursor-pointer"
            >
              Use a different email address
            </button>
          )}
        </form>
      </div>
    </div>
  );
          }
