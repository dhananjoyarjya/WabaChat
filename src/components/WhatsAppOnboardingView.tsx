import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { apiPost } from '../lib/api';
import { launchMetaEmbeddedSignup, loadMetaSdk } from '../lib/metaEmbeddedSignup';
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

interface MetaPublicConfig {
  appId: string;
  configId: string;
  graphApiVersion: string;
  configured: boolean;
}

interface WhatsAppOnboardingViewProps {
  profile: Profile;
  onToast: (msg: string) => void;
  onConnected?: () => void;
  onOpenInbox?: () => void;
}

type FlowPhase = 'idle' | 'opening_popup' | 'setting_up' | 'connected' | 'error';

export function WhatsAppOnboardingView({
  profile,
  onToast,
  onConnected,
  onOpenInbox,
}: WhatsAppOnboardingViewProps) {
  const [accounts, setAccounts] = useState<WhatsAppAccountRow[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [metaConfig, setMetaConfig] = useState<MetaPublicConfig | null>(null);
  const [loadingConfig, setLoadingConfig] = useState(true);

  const [phase, setPhase] = useState<FlowPhase>('idle');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [justConnected, setJustConnected] = useState<WhatsAppAccountRow | null>(null);

  const loadData = useCallback(async () => {
    setLoadingAccounts(true);
    const { data } = await supabase
      .from('whatsapp_accounts')
      .select('id,waba_id,phone_number_id,display_phone,business_name,verify_status')
      .eq('user_id', profile.id)
      .order('created_at', { ascending: false });

    const list = (data || []) as WhatsAppAccountRow[];
    setAccounts(list);
    setLoadingAccounts(false);
  }, [profile.id]);

  const loadConfig = useCallback(async (): Promise<MetaPublicConfig> => {
    setLoadingConfig(true);
    const envFallbackAppId = (import.meta.env.VITE_META_APP_ID as string | undefined) || '';
    const envFallbackConfigId = (import.meta.env.VITE_META_CONFIG_ID as string | undefined) || '';
    try {
      const res = await fetch('/api/whatsapp/meta-config', { cache: 'no-store' });
      const cfg = (await res.json()) as MetaPublicConfig;
      if (!res.ok) throw new Error('Config fetch failed');
      const merged: MetaPublicConfig = {
        appId: cfg.appId || envFallbackAppId,
        configId: cfg.configId || envFallbackConfigId,
        graphApiVersion: cfg.graphApiVersion || 'v21.0',
        configured: Boolean((cfg.appId || envFallbackAppId) && (cfg.configId || envFallbackConfigId)),
      };
      setMetaConfig(merged);
      if (merged.appId) {
        loadMetaSdk(merged.appId, merged.graphApiVersion).catch(() => {});
      }
      return merged;
    } catch {
      const fallback: MetaPublicConfig = {
        appId: envFallbackAppId,
        configId: envFallbackConfigId,
        graphApiVersion: 'v21.0',
        configured: Boolean(envFallbackAppId && envFallbackConfigId),
      };
      setMetaConfig(fallback);
      if (fallback.appId) {
        loadMetaSdk(fallback.appId, fallback.graphApiVersion).catch(() => {});
      }
      return fallback;
    } finally {
      setLoadingConfig(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    loadConfig();
  }, [loadData, loadConfig]);

  /**
   * Step 1 -> Step 2 -> Step 3 -> Step 4 -> Step 5:
   * Launch Meta Facebook Login for Business (Embedded Signup) popup,
   * capture authorization `code` + WABA/Phone IDs, exchange on backend,
   * register & subscribe webhooks, and show Connected status card.
   */
  async function handleConnectWhatsApp() {
    setErrorMessage('');

    let activeCfg = metaConfig;
    if (!activeCfg?.appId || !activeCfg?.configId) {
      activeCfg = await loadConfig();
    }

    if (!activeCfg.appId || !activeCfg.configId) {
      setPhase('error');
      const missingParts = [
        !activeCfg.appId ? 'META_APP_ID' : null,
        !activeCfg.configId ? 'META_CONFIG_ID' : null,
      ].filter(Boolean);
      setErrorMessage(
        profile.role === 'admin'
          ? `Meta Embedded Signup requires ${missingParts.join(' and ')} to be set in your server environment variables.`
          : 'WhatsApp Embedded Signup is temporarily unavailable while our team finishes setup. Please try again shortly or reach out via Help.'
      );
      return;
    }

    setPhase('opening_popup');

    try {
      const popupResult = await launchMetaEmbeddedSignup(
        {
          appId: activeCfg.appId,
          configId: activeCfg.configId,
          graphApiVersion: activeCfg.graphApiVersion || 'v21.0',
        },
        () => setPhase('setting_up')
      );

      setPhase('setting_up');

      const res = await apiPost<{
        account: WhatsAppAccountRow;
        cloudRegistered: boolean;
      }>('/api/whatsapp/embedded-signup', {
        code: popupResult.code,
        waba_id: popupResult.wabaId,
        phone_number_id: popupResult.phoneNumberId,
        business_id: popupResult.businessId,
      });

      setJustConnected(res.account);
      setPhase('connected');
      onToast('WhatsApp Business connected successfully!');
      await loadData();
      onConnected?.();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not complete WhatsApp Embedded Signup. Please try again.';
      setErrorMessage(msg);
      setPhase('error');
      onToast(msg);
    }
  }

  return (
    <div className="space-y-5">
      {/* Step 1: Entry Card ("Connect WhatsApp") */}
      {(phase === 'idle' || phase === 'opening_popup') && (
        <div className="wbc-hero-wash rounded-[28px] p-6 sm:p-8 text-white shadow-lg space-y-6">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-2xl wbc-glass flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="space-y-2">
              <h3 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                Connect WhatsApp
              </h3>
              <p className="text-sm text-white/90 leading-relaxed max-w-2xl">
                Connect a brand-new or existing WhatsApp Business number in one guided flow. Inside Meta&apos;s popup window, you will log in with Facebook, create or select your <strong>Meta Business Portfolio</strong>, create a <strong>WhatsApp Business Account (WABA)</strong>, verify your phone number via OTP, and set your Display Name.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="wbc-glass rounded-2xl p-4 space-y-1">
              <div className="font-bold">1. Meta Business Login</div>
              <div className="text-white/80">
                Log in with Facebook, accept terms &amp; create your Business Portfolio and WABA
              </div>
            </div>
            <div className="wbc-glass rounded-2xl p-4 space-y-1">
              <div className="font-bold">2. OTP &amp; Display Name</div>
              <div className="text-white/80">
                Enter your phone number, verify via SMS/Call OTP &amp; set your business name
              </div>
            </div>
            <div className="wbc-glass rounded-2xl p-4 space-y-1">
              <div className="font-bold">3. Instant Inbox Sync</div>
              <div className="text-white/80">
                Automatically registers Cloud API, activates webhooks &amp; unlocks Inbox
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleConnectWhatsApp}
              disabled={phase === 'opening_popup' || loadingConfig}
              className="min-h-[48px] inline-flex items-center gap-2.5 px-6 py-3 rounded-2xl bg-[#111318] hover:bg-[#1e222e] text-white text-sm font-bold shadow-md cursor-pointer disabled:opacity-60 transition-colors"
            >
              {phase === 'opening_popup' || loadingConfig ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Smartphone className="w-4 h-4" />
              )}
              <span>
                {phase === 'opening_popup'
                  ? 'Waiting for Meta popup...'
                  : 'Connect WhatsApp'}
              </span>
            </button>

            {typeof window !== 'undefined' && window.self !== window.top && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[48px] inline-flex items-center gap-2 px-5 py-3 rounded-2xl wbc-glass text-white text-xs font-semibold hover:bg-white/30 transition-colors"
              >
                Open in Full Tab
              </a>
            )}

            <span className="text-xs text-white/85 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              Official Meta Embedded Signup — no manual API IDs needed
            </span>
          </div>
        </div>
      )}

      {/* Step 4: Backend Token Exchange & Setup Loading State */}
      {phase === 'setting_up' && (
        <div className="wbc-card p-8 sm:p-10 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-full bg-[#eef0fd] dark:bg-indigo-950/60 text-[#555bd6] dark:text-indigo-300 flex items-center justify-center">
            <Loader2 className="w-7 h-7 animate-spin" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
              Setting up your WhatsApp connection...
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Verifying your Meta authorization, registering your WhatsApp number on Cloud API, and activating real-time message delivery.
            </p>
          </div>
        </div>
      )}

      {/* Step 5 (Success): Connected Status Card */}
      {phase === 'connected' && justConnected && (
        <div className="wbc-card p-6 sm:p-8 border-emerald-200 dark:border-emerald-900/60 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold uppercase tracking-wide mb-1">
                  Connected
                </div>
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                  {justConnected.business_name || 'WhatsApp Business Account'}
                </h3>
                <p className="text-sm font-mono-num text-slate-600 dark:text-slate-300 mt-0.5">
                  {justConnected.display_phone || justConnected.phone_number_id}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {onOpenInbox && (
                <button
                  type="button"
                  onClick={onOpenInbox}
                  className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-[#111318] hover:bg-[#1f232e] dark:bg-[#6e73e8] text-white text-sm font-semibold cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Open Inbox</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setJustConnected(null);
                  setPhase('idle');
                }}
                className="min-h-[44px] px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Connect Another Number
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            <div className="rounded-2xl bg-[#f6f7fb] dark:bg-slate-900 px-4 py-3">
              <div className="text-slate-500 dark:text-slate-400">WABA ID</div>
              <div className="font-mono-num font-bold text-slate-900 dark:text-white mt-0.5">
                {justConnected.waba_id}
              </div>
            </div>
            <div className="rounded-2xl bg-[#f6f7fb] dark:bg-slate-900 px-4 py-3">
              <div className="text-slate-500 dark:text-slate-400">Phone Number ID</div>
              <div className="font-mono-num font-bold text-slate-900 dark:text-white mt-0.5">
                {justConnected.phone_number_id}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Step 5 (Error): Clear Error Message & Retry */}
      {phase === 'error' && (
        <div className="wbc-card p-6 sm:p-7 border-rose-200 dark:border-rose-900/60 space-y-4">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                WhatsApp connection was not completed
              </h3>
              <p className="text-sm text-rose-700 dark:text-rose-300 leading-relaxed">
                {errorMessage}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleConnectWhatsApp}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-[#111318] hover:bg-[#1f232e] dark:bg-[#6e73e8] text-white text-sm font-semibold cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Retry Connect WhatsApp</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setErrorMessage('');
                setPhase('idle');
              }}
              className="min-h-[44px] px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Back
            </button>
          </div>
        </div>
      )}

      {/* Connected WhatsApp Numbers List */}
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
              No WhatsApp number connected yet. Click <strong>Connect WhatsApp</strong> above to create your WABA and verify your number inside Meta&apos;s popup.
            </div>
          ) : (
            accounts.map((acc) => (
              <div key={acc.id} className="p-5 flex flex-wrap items-center justify-between gap-4 text-sm">
                <div>
                  <div className="font-bold text-slate-900 dark:text-slate-100">
                    {acc.business_name || 'WhatsApp Business'} ·{' '}
                    <span className="font-mono-num">{acc.display_phone || acc.phone_number_id}</span>
                  </div>
                  <div className="text-xs font-mono-num text-slate-500 mt-0.5">
                    WABA {acc.waba_id} · Phone ID {acc.phone_number_id}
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
