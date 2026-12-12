import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronRight,
  HardDrive,
  Layers,
  Loader2,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { apiPost } from '../lib/api';
import { PLANS, type PlanId } from '../lib/constants';
import { supabase } from '../lib/supabase';
import type { Profile, StorageState, Subscription } from '../types';
import { PlanBadge } from './PlanBadge';

interface PlanBillingViewProps {
  profile: Profile;
  subscription: Subscription | null;
  storage: StorageState;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
  openUpgradeSignal?: number;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.Razorpay) return resolve(true);
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
}

export function PlanBillingView({
  profile,
  subscription,
  storage,
  onRefresh,
  onToast,
  openUpgradeSignal,
}: PlanBillingViewProps) {
  const pid = (subscription?.plan_id || 'trial') as PlanId;
  const plan = PLANS[pid] || PLANS.trial;
  const isPro = pid === 'pro';
  const pct = storage.totalGb > 0 ? Math.min(100, (storage.usedGb / storage.totalGb) * 100) : 0;

  const [modalMode, setModalMode] = useState<'none' | 'upgrade' | 'addon' | 'full' | 'delete'>('none');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (openUpgradeSignal && openUpgradeSignal > 0) {
      setModalMode('upgrade');
    }
  }, [openUpgradeSignal]);

  useEffect(() => {
    if (pct >= 100) {
      setModalMode('full');
    } else if (isPro && pct >= 80) {
      setModalMode('addon');
    }
  }, [pct, isPro]);

  async function startCheckout(payload: { plan?: PlanId; addon_gb?: 100 | 200 }) {
    setBusy(true);
    try {
      const order = await apiPost<{ key: string; order_id: string; amount: number; currency: string }>(
        '/api/razorpay/create-order',
        { action: 'create_order', ...payload },
        'razorpay-checkout'
      );

      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        throw new Error('Could not load Razorpay Checkout SDK.');
      }

      const rzp = new window.Razorpay({
        key: order.key,
        order_id: order.order_id,
        amount: order.amount,
        currency: order.currency || 'INR',
        name: 'WabaChat',
        description: payload.plan
          ? `${PLANS[payload.plan].name} Plan`
          : `+${payload.addon_gb} GB Extra Storage (1 Month)`,
        prefill: { email: profile.email },
        handler: async (response: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          try {
            await apiPost(
              '/api/razorpay/verify-payment',
              {
                action: 'verify_payment',
                ...response,
                ...payload,
              },
              'razorpay-checkout'
            );
            onToast('Payment verified. Your WabaChat plan has been updated.');
          } catch {
            onToast('Payment received. Finalizing plan update...');
          }
          setModalMode('none');
          await onRefresh();
        },
      });
      rzp.open();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Checkout could not be initialized.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteAll() {
    setBusy(true);
    try {
      const { error } = await supabase.rpc('delete_all_my_data');
      if (error) throw new Error(error.message);
      setModalMode('none');
      onToast('All stored media and messages deleted. Login and plan preserved.');
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete data.');
    } finally {
      setBusy(false);
    }
  }

  const nextRecommended: Record<PlanId, PlanId> = {
    trial: 'lite',
    lite: 'starter',
    starter: 'business',
    growth: 'business',
    business: 'pro',
    pro: 'pro',
  };

  const initials = (profile.full_name || profile.email).slice(0, 2).toUpperCase();

  return (
    <div className="space-y-6">
      {/* Atmospheric Account / Plan Profile Header (Inspired by Reference Right Screen) */}
      <section className="wbc-hero-wash rounded-[28px] p-6 sm:p-8 text-white shadow-[0_18px_40px_-20px_rgba(92,98,216,0.42)] space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-full bg-white/25 backdrop-blur-md flex items-center justify-center text-lg font-extrabold ring-2 ring-white/40">
              {initials}
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                  {profile.full_name || profile.email.split('@')[0]}
                </h1>
                <PlanBadge planId={pid} />
              </div>
              <p className="text-xs text-white/85 mt-1">
                <span>{profile.email}</span>
                <span aria-hidden="true" className="mx-1.5">·</span>
                <span className="font-mono-num">
                  Expires {subscription?.expires_at ? new Date(subscription.expires_at).toLocaleDateString() : '—'}
                </span>
              </p>
            </div>
          </div>

          <div className="text-left sm:text-right font-mono-num wbc-glass px-4 py-2.5 rounded-2xl">
            <div className="text-xl font-extrabold">
              ₹{plan.priceInr.toLocaleString('en-IN')}
            </div>
            <div className="text-[11px] text-white/80">per month · {plan.audience}</div>
          </div>
        </div>

        {/* Frosted Storage Vault Meter */}
        <div className="wbc-glass rounded-2xl p-4 sm:p-5 space-y-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold">
              <HardDrive className="w-4 h-4 text-white/90" />
              <span className="tabular-nums">
                {storage.usedGb.toFixed(2)} GB of {storage.totalGb} GB used
              </span>
            </div>
            <span className="text-xs font-mono-num text-white/85">
              Remaining {Math.max(0, storage.totalGb - storage.usedGb).toFixed(2)} GB
            </span>
          </div>

          <div className="h-3 rounded-full bg-white/25 overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-300 bg-white"
              style={{ width: `${pct}%` }}
            />
          </div>

          <p className="text-xs text-white/80">
            Base plan vault: {storage.baseGb} GB
            {storage.addonGb > 0 ? ` · Active 1-month add-ons: +${storage.addonGb} GB` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => setModalMode('upgrade')}
            className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-[#111318] hover:bg-[#1e222e] text-white text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
          >
            <span>Upgrade plan</span>
            <ArrowUpRight className="w-4 h-4" />
          </button>

          {isPro && (
            <button
              onClick={() => setModalMode('addon')}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl wbc-glass text-white hover:bg-white/30 text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Buy extra storage</span>
            </button>
          )}
        </div>
      </section>

      {/* iOS-Style Grouped Section: Account Actions */}
      <div className="space-y-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1">
          Account & Storage Controls
        </h2>
        <div className="wbc-card overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
          <button
            type="button"
            onClick={() => setModalMode('upgrade')}
            className="w-full px-5 py-4 flex items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3.5">
              <div className="w-9 h-9 rounded-full bg-[#f2f3f8] dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200">
                <Layers className="w-4 h-4" />
              </div>
              <div className="text-left">
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  Compare & Switch Subscription Tier
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Instant Razorpay activation from Bronze to Grand Master
                </div>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => setModalMode('delete')}
            className="w-full px-5 py-4 flex items-center justify-between gap-4 hover:bg-rose-50/50 dark:hover:bg-rose-950/20 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3.5">
              <div className="w-9 h-9 rounded-full bg-rose-50 dark:bg-rose-950/40 flex items-center justify-center text-rose-600 dark:text-rose-400">
                <Trash2 className="w-4 h-4" />
              </div>
              <div className="text-left">
                <div className="text-sm font-bold text-rose-600 dark:text-rose-400">
                  Delete all stored media & messages
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Frees vault space while keeping login and active plan intact
                </div>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-rose-400 shrink-0" />
          </button>
        </div>
      </div>

      {/* Grouped WabaChat Tiers Matrix */}
      <div className="space-y-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1">
          Available WabaChat Tiers
        </h2>
        <div className="wbc-card overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
          {Object.values(PLANS).map((tier) => {
            const isCurrent = tier.id === pid;
            return (
              <div
                key={tier.id}
                className="px-5 py-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/60 dark:hover:bg-slate-800/30 transition-colors"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5">
                    <PlanBadge planId={tier.id} />
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {tier.audience}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{tier.summary}</p>
                </div>
                <div className="flex items-center gap-4">
                  <div className="text-right font-mono-num">
                    <div className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                      ₹{tier.priceInr.toLocaleString('en-IN')}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {tier.storageGb} GB storage
                    </div>
                  </div>
                  {tier.id !== 'trial' && (
                    <button
                      disabled={busy || isCurrent}
                      onClick={() => startCheckout({ plan: tier.id })}
                      className={`px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        isCurrent
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-default'
                          : 'bg-[#111318] dark:bg-white text-white dark:text-[#111318] hover:opacity-90'
                      }`}
                    >
                      {isCurrent ? 'Current plan' : 'Select'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Modal Overlay */}
      {modalMode !== 'none' && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) setModalMode('none');
          }}
        >
          <div className="w-full max-w-md wbc-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-[#eef0fd] text-[#555bd6] flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {modalMode === 'upgrade' && 'Upgrade WabaChat Plan'}
                  {modalMode === 'addon' && 'Add Extra Storage (1 Month)'}
                  {modalMode === 'full' && 'Storage Limit Reached'}
                  {modalMode === 'delete' && 'Delete All Stored Data?'}
                </h3>
              </div>
              <button
                onClick={() => setModalMode('none')}
                disabled={busy}
                aria-label="Close modal"
                className="p-2 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalMode === 'upgrade' && (
              <div className="space-y-2.5">
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                  Choose a monthly subscription powered by Razorpay.
                </p>
                {Object.values(PLANS)
                  .filter((p) => p.id !== 'trial')
                  .map((p) => {
                    const recommended = p.id === nextRecommended[pid];
                    return (
                      <button
                        key={p.id}
                        disabled={busy}
                        onClick={() => startCheckout({ plan: p.id })}
                        className={`w-full flex items-center justify-between px-4 py-3.5 rounded-2xl text-sm font-semibold border transition-colors cursor-pointer ${
                          recommended
                            ? 'bg-[#111318] text-white border-[#111318] dark:bg-[#6e73e8] dark:border-[#6e73e8]'
                            : 'bg-[#f6f7fb] dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span>{p.name}</span>
                        <span className="font-mono-num">
                          ₹{p.priceInr.toLocaleString('en-IN')} · {p.storageGb} GB
                        </span>
                      </button>
                    );
                  })}
              </div>
            )}

            {modalMode === 'addon' && (
              <div className="space-y-3">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {pct >= 80
                    ? 'Your Grand Master storage vault is almost full. Add extra capacity valid for 1 month.'
                    : 'Purchase a 1-month extra storage pack for your Grand Master vault.'}
                </p>
                <button
                  disabled={busy}
                  onClick={() => startCheckout({ addon_gb: 100 })}
                  className="w-full flex items-center justify-between px-4 py-3.5 rounded-2xl bg-[#111318] dark:bg-[#6e73e8] text-white text-sm font-semibold cursor-pointer"
                >
                  <span>+100 GB Storage Pack</span>
                  <span className="font-mono-num">₹3,000 / 1 mo</span>
                </button>
                <button
                  disabled={busy}
                  onClick={() => startCheckout({ addon_gb: 200 })}
                  className="w-full flex items-center justify-between px-4 py-3.5 rounded-2xl bg-[#f6f7fb] dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 text-sm font-semibold cursor-pointer"
                >
                  <span>+200 GB Storage Pack</span>
                  <span className="font-mono-num">₹6,000 / 1 mo</span>
                </button>
              </div>
            )}

            {modalMode === 'full' && (
              <div className="space-y-4">
                <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-sm">
                  <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                  <p>
                    Your storage quota is 100% full.{' '}
                    {isPro ? 'Buy an extra storage pack, ' : 'Upgrade your plan, '}
                    or delete stored data to continue archiving media.
                  </p>
                </div>
                <div className="flex flex-col gap-2.5">
                  {isPro ? (
                    <button
                      onClick={() => setModalMode('addon')}
                      className="w-full px-4 py-3 rounded-2xl bg-[#111318] dark:bg-[#6e73e8] text-white text-sm font-semibold cursor-pointer"
                    >
                      Buy extra storage
                    </button>
                  ) : (
                    <button
                      onClick={() => setModalMode('upgrade')}
                      className="w-full px-4 py-3 rounded-2xl bg-[#111318] dark:bg-[#6e73e8] text-white text-sm font-semibold cursor-pointer"
                    >
                      Upgrade plan
                    </button>
                  )}
                  <button
                    onClick={() => setModalMode('delete')}
                    className="w-full px-4 py-3 rounded-2xl bg-rose-600 text-white text-sm font-semibold cursor-pointer"
                  >
                    Delete all stored data
                  </button>
                </div>
              </div>
            )}

            {modalMode === 'delete' && (
              <div className="space-y-4">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  This permanently deletes all stored media, WhatsApp message history, support transcripts, and knowledge articles. Your login and active plan remain intact.
                </p>
                <button
                  disabled={busy}
                  onClick={handleDeleteAll}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Yes, delete all stored data</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
