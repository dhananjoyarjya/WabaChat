import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { launchMetaEmbeddedSignup, loadMetaSdk } from '../lib/metaEmbeddedSignup';
import { supabase } from '../lib/supabase';
import type { Profile } from '../types';

interface MetaStatusDetails {
  derivedStatus: 'connected' | 'pending' | 'pending_review' | 'rejected' | 'restricted';
  phoneStatus: string;
  nameStatus: string;
  codeVerificationStatus: string;
  accountReviewStatus: string;
  qualityRating: string;
  displayPhone?: string;
  businessName?: string;
}

interface WhatsAppAccountRow {
  id: string;
  waba_id: string;
  phone_number_id: string;
  display_phone: string | null;
  business_name: string | null;
  verify_status: string;
  statusDetails?: MetaStatusDetails | null;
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

function parseVerifyStatus(verifyStatus: string) {
  const raw = (verifyStatus || 'pending').trim();
  const lower = raw.toLowerCase();

  if (lower.startsWith('rejected')) {
    const colonIdx = raw.indexOf(':');
    const reason = colonIdx >= 0 ? raw.slice(colonIdx + 1).trim() : '';
    return {
      tone: 'rejected' as const,
      label: 'Rejected by Meta',
      reason,
      badgeClass:
        'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200/70 dark:border-rose-800/60',
      summary:
        reason ||
        'Meta rejected your display name or WhatsApp Business verification. Review details and reconnect via Meta.',
    };
  }

  if (lower === 'restricted') {
    return {
      tone: 'restricted' as const,
      label: 'Restricted',
      reason: '',
      badgeClass:
        'bg-orange-50 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300 border border-orange-200/70 dark:border-orange-800/60',
      summary:
        'Meta placed a temporary restriction or quality warning on this number. Check your Meta Business Portfolio.',
    };
  }

  if (lower === 'pending_review') {
    return {
      tone: 'pending' as const,
      label: 'Pending Meta Review',
      reason: '',
      badgeClass:
        'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60',
      summary:
        'Your number is linked, and Meta is currently reviewing your Display Name or Business Account. Status updates automatically.',
    };
  }

  if (lower === 'pending') {
    return {
      tone: 'pending' as const,
      label: 'Verification Pending',
      reason: '',
      badgeClass:
        'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60',
      summary:
        'Phone verification or Cloud API activation is still pending with Meta. Tap Refresh Status after completing verification.',
    };
  }

  return {
    tone: 'connected' as const,
    label: 'Connected & Approved',
    reason: '',
    badgeClass:
      'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60',
    summary: 'Your WhatsApp Business number is approved by Meta and ready to send & receive messages.',
  };
}

function formatMetaField(val?: string) {
  if (!val) return '—';
  return val.replace(/_/g, ' ');
}

export function WhatsAppOnboardingView({
  profile,
  onToast,
  onConnected,
  onOpenInbox,
}: WhatsAppOnboardingViewProps) {
  const [accounts, setAccounts] = useState<WhatsAppAccountRow[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [syncingStatus, setSyncingStatus] = useState(false);
  const [metaConfig, setMetaConfig] = useState<MetaPublicConfig | null>(null);
  const [loadingConfig, setLoadingConfig] = useState(true);

  const [phase, setPhase] = useState<FlowPhase>('idle');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [justConnected, setJustConnected] = useState<WhatsAppAccountRow | null>(null);

  const loadData = useCallback(
    async (manualRefresh = false) => {
      if (manualRefresh) {
        setSyncingStatus(true);
      } else {
        setLoadingAccounts(true);
      }

      try {
        const res = await apiGet<{ accounts: WhatsAppAccountRow[] }>(
          '/api/whatsapp/accounts/status'
        );
        const list = res.accounts || [];
        setAccounts(list);
        if (manualRefresh) {
          onToast('Live Meta verification status synced.');
        }
      } catch {
        const { data } = await supabase
          .from('whatsapp_accounts')
          .select('id,waba_id,phone_number_id,display_phone,business_name,verify_status')
          .eq('user_id', profile.id)
          .order('created_at', { ascending: false });

        setAccounts((data || []) as WhatsAppAccountRow[]);
        if (manualRefresh) {
          onToast('Loaded saved account status from database.');
        }
      } finally {
        setLoadingAccounts(false);
        setSyncingStatus(false);
      }
    },
    [onToast, profile.id]
  );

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
    loadData(false);
    loadConfig();
  }, [loadData, loadConfig]);

  /**
   * Step 1 -> Step 2 -> Step 3 -> Step 4 -> Step 5:
   * Launch Meta Facebook Login for Business (Embedded Signup) popup,
   * capture authorization `code` + WABA/Phone IDs, exchange on backend,
   * register & subscribe webhooks, and show live verification status card.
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
        statusDetails?: MetaStatusDetails | null;
      }>('/api/whatsapp/embedded-signup', {
        code: popupResult.code,
        waba_id: popupResult.wabaId,
        phone_number_id: popupResult.phoneNumberId,
        business_id: popupResult.businessId,
      });

      const connectedRow: WhatsAppAccountRow = {
        ...res.account,
        statusDetails: res.statusDetails || null,
      };
      setJustConnected(connectedRow);
      setPhase('connected');

      const parsed = parseVerifyStatus(res.account.verify_status);
      onToast(
        parsed.tone === 'connected'
          ? 'WhatsApp Business connected and approved!'
          : `WhatsApp number linked (${parsed.label}).`
      );
      await loadData(false);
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

  const justConnectedMeta = justConnected ? parseVerifyStatus(justConnected.verify_status) : null;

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
              <div className="font-bold">3. Instant Status &amp; Sync</div>
              <div className="text-white/80">
                Registers Cloud API, activates Meta approval webhooks &amp; tracks live verification
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleConnectWhatsApp}
              disabled={phase === 'opening_popup' || loadingConfig}
              className="min-h-[48px] inline-flex items-center gap-2.5 px-6 py-3 rounded-2xl bg-white text-[#6d28d9] hover:bg-violet-50 text-sm font-bold shadow-md cursor-pointer disabled:opacity-60 transition-colors"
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
              Official Meta Embedded Signup — automatic approval tracking
            </span>
          </div>
        </div>
      )}

      {/* Step 4: Backend Token Exchange & Setup Loading State */}
      {phase === 'setting_up' && (
        <div className="wbc-card p-8 sm:p-10 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-full bg-[#f3eefe] dark:bg-violet-950/60 text-[#7c3aed] dark:text-violet-300 flex items-center justify-center">
            <Loader2 className="w-7 h-7 animate-spin" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-lg font-extrabold text-[#18132a] dark:text-white">
              Setting up your WhatsApp connection...
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Verifying your Meta authorization, registering your WhatsApp number on Cloud API, and checking Meta&apos;s approval status.
            </p>
          </div>
        </div>
      )}

      {/* Step 5 (Completion): Live Status Card (Connected / Pending Review / Rejected / Restricted) */}
      {phase === 'connected' && justConnected && justConnectedMeta && (
        <div
          className={`wbc-card p-6 sm:p-8 space-y-5 ${
            justConnectedMeta.tone === 'rejected'
              ? 'border-rose-200 dark:border-rose-900/60'
              : justConnectedMeta.tone === 'pending' || justConnectedMeta.tone === 'restricted'
              ? 'border-amber-200 dark:border-amber-900/60'
              : 'border-emerald-200 dark:border-emerald-900/60'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div
                className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                  justConnectedMeta.tone === 'rejected'
                    ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400'
                    : justConnectedMeta.tone === 'restricted'
                    ? 'bg-orange-50 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400'
                    : justConnectedMeta.tone === 'pending'
                    ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400'
                    : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {justConnectedMeta.tone === 'rejected' ? (
                  <AlertCircle className="w-6 h-6" />
                ) : justConnectedMeta.tone === 'restricted' ? (
                  <AlertTriangle className="w-6 h-6" />
                ) : justConnectedMeta.tone === 'pending' ? (
                  <Clock className="w-6 h-6" />
                ) : (
                  <CheckCircle2 className="w-6 h-6" />
                )}
              </div>
              <div>
                <div
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg text-[11px] font-bold uppercase tracking-wide mb-1.5 ${justConnectedMeta.badgeClass}`}
                >
                  {justConnectedMeta.label}
                </div>
                <h3 className="text-lg font-extrabold text-[#18132a] dark:text-white">
                  {justConnected.business_name || 'WhatsApp Business Account'}
                </h3>
                <p className="text-sm font-mono-num text-slate-600 dark:text-slate-300 mt-0.5">
                  {justConnected.display_phone || justConnected.phone_number_id}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 max-w-xl">
                  {justConnectedMeta.summary}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {onOpenInbox && justConnectedMeta.tone !== 'rejected' && (
                <button
                  type="button"
                  onClick={onOpenInbox}
                  className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl wbc-btn-primary text-sm font-semibold cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Open Inbox</span>
                </button>
              )}
              {justConnectedMeta.tone === 'rejected' && (
                <button
                  type="button"
                  onClick={handleConnectWhatsApp}
                  className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl wbc-btn-primary text-sm font-semibold cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Reconnect / Fix in Meta</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setJustConnected(null);
                  setPhase('idle');
                }}
                className="min-h-[44px] px-4 py-2.5 rounded-2xl border border-violet-200 dark:border-violet-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-violet-50 dark:hover:bg-violet-950/40 cursor-pointer"
              >
                Connect Another Number
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-violet-100 dark:border-violet-900/40 text-xs">
            <div className="rounded-2xl bg-[#faf8ff] dark:bg-[#1e1a36] px-4 py-3">
              <div className="text-slate-500 dark:text-slate-400">WABA ID</div>
              <div className="font-mono-num font-bold text-[#18132a] dark:text-white mt-0.5">
                {justConnected.waba_id}
              </div>
            </div>
            <div className="rounded-2xl bg-[#faf8ff] dark:bg-[#1e1a36] px-4 py-3">
              <div className="text-slate-500 dark:text-slate-400">Phone Number ID</div>
              <div className="font-mono-num font-bold text-[#18132a] dark:text-white mt-0.5">
                {justConnected.phone_number_id}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Step 5 (Error): Clear Error Message, Meta Diagnostics & Retry */}
      {phase === 'error' && (
        <div className="wbc-card p-6 sm:p-7 border-rose-200 dark:border-rose-900/60 space-y-4">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-bold text-[#18132a] dark:text-white">
                WhatsApp connection was not completed
              </h3>
              <p className="text-sm text-rose-700 dark:text-rose-300 leading-relaxed">
                {errorMessage}
              </p>
            </div>
          </div>

          <div className="rounded-2xl bg-[#faf8ff] dark:bg-[#1e1a36] border border-violet-100 dark:border-violet-900/50 p-4 space-y-2.5 text-xs text-slate-600 dark:text-slate-300">
            <div className="font-bold text-[#18132a] dark:text-white">
              If Facebook showed &ldquo;This Page Isn&apos;t Available&rdquo; or &ldquo;Sorry, something went wrong&rdquo;, check these Meta App settings:
            </div>
            <ul className="list-disc pl-4 space-y-1.5 leading-relaxed">
              <li>
                <strong>App Mode / User Role:</strong> Switch your Meta App to <strong>Live</strong> mode, or make sure the Facebook account logged into this browser is added as an Admin/Developer/Tester under <em>App Roles</em>.
              </li>
              <li>
                <strong>Embedded Signup Config:</strong> In <em>Facebook Login for Business → Configurations</em>, confirm config <span className="font-mono-num font-semibold">{metaConfig?.configId || '—'}</span> uses the <strong>WhatsApp Embedded Signup</strong> variation with <code>whatsapp_business_management</code> and <code>whatsapp_business_messaging</code>.
              </li>
              <li>
                <strong>Allowed JS SDK Domain &amp; Redirect URI:</strong> Add this exact domain in <em>Facebook Login for Business → Settings</em> and <em>App Settings → Basic</em>:
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <code className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#131022] border border-violet-200 dark:border-violet-800 font-mono text-[11px] text-[#18132a] dark:text-violet-200 break-all">
                    {typeof window !== 'undefined' ? window.location.origin : ''}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      if (typeof window !== 'undefined' && navigator.clipboard) {
                        navigator.clipboard.writeText(window.location.origin);
                        onToast('Domain copied for Meta Dashboard.');
                      }
                    }}
                    className="px-2.5 py-1 rounded-lg bg-violet-100 dark:bg-violet-900/60 text-[#6d28d9] dark:text-violet-200 font-semibold hover:bg-violet-200 cursor-pointer"
                  >
                    Copy Domain
                  </button>
                </div>
              </li>
              <li>
                <strong>Browser Cookies / Ad-Blockers:</strong> Disable popup/ad-blockers or clear <code>facebook.com</code> cookies on mobile Chrome if Facebook gets stuck on <code>connect/uiserver.php</code>.
              </li>
            </ul>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleConnectWhatsApp}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl wbc-btn-primary text-sm font-semibold cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Retry Connect WhatsApp</span>
            </button>
            {typeof window !== 'undefined' && window.self !== window.top && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl border border-violet-200 dark:border-violet-800 text-xs font-semibold text-[#6d28d9] dark:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-950/40"
              >
                Open in Full Tab
              </a>
            )}
            <button
              type="button"
              onClick={() => {
                setErrorMessage('');
                setPhase('idle');
              }}
              className="min-h-[44px] px-4 py-2.5 rounded-2xl border border-violet-200 dark:border-violet-800 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-violet-50 dark:hover:bg-violet-950/40 cursor-pointer"
            >
              Back
            </button>
          </div>
        </div>
      )}

      {/* Connected WhatsApp Numbers & Live Meta Verification Status */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-3 px-1">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Your Connected WhatsApp Numbers
          </h4>
          <button
            type="button"
            onClick={() => loadData(true)}
            disabled={syncingStatus || loadingAccounts}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-[#161329] border border-violet-100 dark:border-violet-900/50 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-violet-50 dark:hover:bg-violet-950/40 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingStatus ? 'animate-spin' : ''}`} />
            <span>{syncingStatus ? 'Syncing with Meta...' : 'Refresh Status'}</span>
          </button>
        </div>

        <div className="wbc-card overflow-hidden divide-y divide-violet-100/70 dark:divide-violet-900/40">
          {loadingAccounts ? (
            <div className="p-6 flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-[#7c3aed]" />
              <span>Checking live Meta verification status...</span>
            </div>
          ) : accounts.length === 0 ? (
            <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
              No WhatsApp number connected yet. Click <strong>Connect WhatsApp</strong> above to create your WABA and verify your number inside Meta&apos;s popup.
            </div>
          ) : (
            accounts.map((acc) => {
              const statusMeta = parseVerifyStatus(acc.verify_status);
              const d = acc.statusDetails;
              return (
                <div key={acc.id} className="p-5 space-y-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="font-bold text-[#18132a] dark:text-slate-100 text-sm">
                        {acc.business_name || 'WhatsApp Business'} ·{' '}
                        <span className="font-mono-num">{acc.display_phone || acc.phone_number_id}</span>
                      </div>
                      <div className="text-xs font-mono-num text-slate-500 mt-0.5">
                        WABA {acc.waba_id} · Phone ID {acc.phone_number_id}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold ${statusMeta.badgeClass}`}
                      >
                        {statusMeta.tone === 'rejected' ? (
                          <AlertCircle className="w-3.5 h-3.5" />
                        ) : statusMeta.tone === 'restricted' ? (
                          <AlertTriangle className="w-3.5 h-3.5" />
                        ) : statusMeta.tone === 'pending' ? (
                          <Clock className="w-3.5 h-3.5" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        <span>{statusMeta.label}</span>
                      </span>

                      {statusMeta.tone === 'rejected' && (
                        <button
                          type="button"
                          onClick={handleConnectWhatsApp}
                          className="px-3 py-1 rounded-lg wbc-btn-primary text-xs font-semibold cursor-pointer"
                        >
                          Reconnect
                        </button>
                      )}
                    </div>
                  </div>

                  {statusMeta.tone !== 'connected' && (
                    <div
                      className={`rounded-xl px-3.5 py-2.5 text-xs ${
                        statusMeta.tone === 'rejected'
                          ? 'bg-rose-50/80 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
                          : 'bg-amber-50/80 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {statusMeta.reason
                        ? `Meta rejection reason: ${statusMeta.reason}`
                        : statusMeta.summary}
                    </div>
                  )}

                  {d && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                      <div className="rounded-xl bg-[#faf8ff] dark:bg-[#1e1a36] px-3 py-2">
                        <div className="text-slate-400 font-medium">Phone Status</div>
                        <div className="font-bold text-slate-800 dark:text-slate-200 mt-0.5 uppercase">
                          {formatMetaField(d.phoneStatus)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#faf8ff] dark:bg-[#1e1a36] px-3 py-2">
                        <div className="text-slate-400 font-medium">Display Name</div>
                        <div className="font-bold text-slate-800 dark:text-slate-200 mt-0.5 uppercase">
                          {formatMetaField(d.nameStatus)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#faf8ff] dark:bg-[#1e1a36] px-3 py-2">
                        <div className="text-slate-400 font-medium">Account Review</div>
                        <div className="font-bold text-slate-800 dark:text-slate-200 mt-0.5 uppercase">
                          {formatMetaField(d.accountReviewStatus)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#faf8ff] dark:bg-[#1e1a36] px-3 py-2">
                        <div className="text-slate-400 font-medium">Quality Rating</div>
                        <div className="font-bold text-slate-800 dark:text-slate-200 mt-0.5 uppercase">
                          {formatMetaField(d.qualityRating)}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

