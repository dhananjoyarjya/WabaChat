import { useEffect, useState } from 'react';
import { HardDrive, ArrowUpRight, Trash2, AlertTriangle, X, Loader2 } from 'lucide-react';
import { PLANS, type PlanId } from '../lib/constants';
import { apiPost } from '../lib/api';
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

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <PlanBadge planId={pid} />
            <div className="text-xs text-slate-500 dark:text-slate-400">
              <span>{plan.audience}</span>
              <span aria-hidden="true" className="mx-1.5">·</span>
              <span className="font-mono-num">
                Expires {subscription?.expires_at ? new Date(subscription.expires_at).toLocaleDateString() : '—'}
              </span>
            </div>
          </div>
          <div className="text-right font-mono-num">
            <span className="text-xl font-bold text-slate-900 dark:text-slate-100">
              ₹{plan.priceInr.toLocaleString('en-IN')}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400"> / month</span>
          </div>
        </div>

        <div className="py-6">
          <div className="flex items-baseline justify-between mb-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <HardDrive className="w-4 h-4 text-slate-400" />
              <span className="tabular-nums">
                {storage.usedGb.toFixed(2)} GB of {storage.totalGb} GB used
              </span>
            </div>
            <span className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
              Remaining {Math.max(0, storage.totalGb - storage.usedGb).toFixed(2)} GB
            </span>
          </div>

          <div className="h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${pct}%`,
                background: `linear-gradient(90deg, ${plan.colorFrom}, ${plan.colorTo})`,
              }}
            />
          </div>

          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Base plan vault: {storage.baseGb} GB
            {storage.addonGb > 0 ? ` · Active 1-month add-ons: +${storage.addonGb} GB` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            onClick={() => setModalMode('upgrade')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Upgrade plan</span>
            <ArrowUpRight className="w-4 h-4" />
          </button>

          {isPro && (
            <button
              onClick={() => setModalMode('addon')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Buy extra storage</span>
            </button>
          )}

          <button
            onClick={() => setModalMode('delete')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>Delete all data</span>
          </button>
        </div>
      </div>

      {/* Plan Matrix */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Available WabaChat Tiers
          </h3>
        </div>
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {Object.values(PLANS).map((tier) => {
            const isCurrent = tier.id === pid;
            return (
              <div
                key={tier.id}
                className="px-6 py-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5">
                    <PlanBadge planId={tier.id} />
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {tier.audience}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{tier.summary}</p>
                </div>
                <div className="flex items-center gap-4">
                  <div className="text-right font-mono-num">
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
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
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                        isCurrent
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-default'
                          : 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90'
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
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) setModalMode('none');
          }}
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {modalMode === 'upgrade' && 'Upgrade WabaChat Plan'}
                {modalMode === 'addon' && 'Add Extra Storage (1 Month)'}
                {modalMode === 'full' && 'Storage Limit Reached'}
                {modalMode === 'delete' && 'Delete All Stored Data?'}
              </h3>
              <button
                onClick={() => setModalMode('none')}
                disabled={busy}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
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
                        className={`w-full flex items-center justify-between px-4 py-3 rounded-xl text-sm font-semibold border transition-colors cursor-pointer ${
                          recommended
                            ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                            : 'bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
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
                  className="w-full flex items-center justify-between px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
                >
                  <span>+100 GB Storage Pack</span>
                  <span className="font-mono-num">₹3,000 / 1 mo</span>
                </button>
                <button
                  disabled={busy}
                  onClick={() => startCheckout({ addon_gb: 200 })}
                  className="w-full flex items-center justify-between px-4 py-3 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 text-sm font-semibold cursor-pointer"
                >
                  <span>+200 GB Storage Pack</span>
                  <span className="font-mono-num">₹6,000 / 1 mo</span>
                </button>
              </div>
            )}

            {modalMode === 'full' && (
              <div className="space-y-4">
                <div className="flex items-start gap-3 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-sm">
                  <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                  <p>
                    Your storage quota is 100% full.{' '}
                    {isPro ? 'Buy an extra storage pack, ' : 'Upgrade your plan, '}
                    or delete stored data to continue archiving media.
                  </p>
                </div>
                <div className="flex flex-col gap-2">
                  {isPro ? (
                    <button
                      onClick={() => setModalMode('addon')}
                      className="w-full px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold cursor-pointer"
                    >
                      Buy extra storage
                    </button>
                  ) : (
                    <button
                      onClick={() => setModalMode('upgrade')}
                      className="w-full px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold cursor-pointer"
                    >
                      Upgrade plan
                    </button>
                  )}
                  <button
                    onClick={() => setModalMode('delete')}
                    className="w-full px-4 py-2.5 rounded-xl bg-rose-600 text-white text-sm font-semibold cursor-pointer"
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
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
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
