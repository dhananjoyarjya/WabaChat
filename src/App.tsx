import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AdminPortalView } from './components/AdminPortalView';
import { AiAgentView } from './components/AiAgentView';
import { EmployeePortalView } from './components/EmployeePortalView';
import { LoginView } from './components/LoginView';
import { PlanBillingView } from './components/PlanBillingView';
import { SchemaSetupView } from './components/SchemaSetupView';
import { SupportChatView } from './components/SupportChatView';
import { TermsView } from './components/TermsView';
import { WorkspaceModulesView } from './components/WorkspaceModulesView';
import { apiGet, apiPost } from './lib/api';
import { PLANS, WABACHAT_LOGO, type PlanId } from './lib/constants';
import { initOptionalAnalytics, subscribeForegroundPush } from './lib/firebaseMessaging';
import { supabase } from './lib/supabase';
import type { HealthStatus, Profile, StorageState, Subscription } from './types';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [storage, setStorage] = useState<StorageState>({
    totalGb: 1,
    usedGb: 0,
    baseGb: 1,
    addonGb: 0,
    bytesUsed: 0,
  });

  const [tab, setTab] = useState<string>('');
  const [upgradeSignal, setUpgradeSignal] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 3500);
  }, []);

  const loadPlanAndStorage = useCallback(async (userId: string) => {
    const [{ data: subs }, { data: addons }, { data: usage }] = await Promise.all([
      supabase
        .from('subscriptions')
        .select('*')
        .eq('user_id', userId)
        .eq('status', 'active')
        .order('starts_at', { ascending: false })
        .limit(1),
      supabase
        .from('storage_addons')
        .select('gb')
        .eq('user_id', userId)
        .gt('expires_at', new Date().toISOString()),
      supabase.from('storage_usage').select('bytes_used').eq('user_id', userId).maybeSingle(),
    ]);

    const activeSub = (subs?.[0] as Subscription | undefined) || null;
    setSubscription(activeSub);

    const pid = (activeSub?.plan_id || 'trial') as PlanId;
    const baseGb = Number(activeSub?.custom_storage_gb ?? PLANS[pid].storageGb);
    const addonGb = (addons || []).reduce((sum, row) => sum + Number(row.gb || 0), 0);
    const bytesUsed = Number(usage?.bytes_used || 0);
    const usedGb = Number((bytesUsed / 1073741824).toFixed(2));

    setStorage({
      totalGb: baseGb + addonGb,
      usedGb,
      baseGb,
      addonGb,
      bytesUsed,
    });
  }, []);

  const boot = useCallback(async () => {
    setBooting(true);
    setSchemaMissing(null);

    try {
      const health = await apiGet<HealthStatus>('/api/health');
      if (!health.schemaReady) {
        setSchemaMissing(health.schemaError || 'Database tables not provisioned yet.');
        setBooting(false);
        return;
      }
    } catch {
      // Proceed to direct Supabase check if /api/health unreachable
    }

    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session) {
      setProfile(null);
      setBooting(false);
      return;
    }

    const { data: p, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', session.user.id)
      .maybeSingle();

    if (error) {
      if (error.code === 'PGRST205' || error.message?.includes('schema cache')) {
        setSchemaMissing(error.message);
      } else {
        setProfile(null);
      }
      setBooting(false);
      return;
    }

    let resolvedProfile = p as Profile | null;
    if (!resolvedProfile) {
      try {
        const res = await apiPost<{ profile: Profile }>('/api/auth/ensure-profile', {});
        resolvedProfile = res.profile;
      } catch {
        setProfile(null);
        setBooting(false);
        return;
      }
    }

    const userProfile = resolvedProfile;
    setProfile(userProfile);

    supabase
      .from('profiles')
      .update({ last_seen: new Date().toISOString() })
      .eq('id', userProfile.id)
      .then(() => {});

    if (userProfile.role === 'customer') {
      await loadPlanAndStorage(userProfile.id);
      setTab((prev) => prev || 'Home');
    } else if (userProfile.role === 'employee') {
      setTab((prev) => prev || 'Messages');
    } else {
      setTab((prev) => prev || 'Customers');
    }

    setBooting(false);
  }, [loadPlanAndStorage]);

  useEffect(() => {
    boot();
    initOptionalAnalytics();
    let unsubPush: (() => void) | undefined;
    subscribeForegroundPush((title, body) => {
      showToast(`${title}: ${body}`);
    }).then((fn) => {
      unsubPush = fn;
    });

    const {
      data: { subscription: authSub },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN') {
        boot();
      } else if (event === 'SIGNED_OUT') {
        setProfile(null);
        setTab('');
      }
    });

    return () => {
      unsubPush?.();
      authSub.unsubscribe();
    };
  }, [boot, showToast]);

  async function handleSignOut() {
    if (profile?.role === 'employee') {
      await supabase.from('employee_presence').upsert({
        employee_id: profile.id,
        online: false,
        last_offline: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
    }
    await supabase.auth.signOut();
    setProfile(null);
    setTab('');
  }

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-500 text-sm gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Connecting to WabaChat...</span>
      </div>
    );
  }

  if (schemaMissing) {
    return (
      <SchemaSetupView
        schemaError={schemaMissing}
        onRetry={boot}
        onSignOut={profile ? handleSignOut : undefined}
      />
    );
  }

  if (!profile) {
    return <LoginView onSuccess={boot} />;
  }

  const navItems =
    profile.role === 'admin'
      ? ['Customers', 'Assign plan', 'Employees']
      : profile.role === 'employee'
      ? ['Messages', 'Customer lookup']
      : ['Home', 'Chat with Us', 'My Plan', 'AI', 'Terms'];

  const currentTab = navItems.includes(tab) ? tab : navItems[0];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Three-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Title */}
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <img
              src={WABACHAT_LOGO}
              alt="WabaChat"
              referrerPolicy="no-referrer"
              className="w-7 h-7 rounded-lg object-cover"
            />
            <span className="text-base font-extrabold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
              WabaChat
            </span>
          </div>

          {/* Zone 2: Single-line Navigation Links */}
          <nav className="flex items-center gap-6 overflow-x-auto no-scrollbar">
            {navItems.map((item) => {
              const active = item === currentTab;
              return (
                <button
                  key={item}
                  onClick={() => setTab(item)}
                  className={`py-1 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                    active
                      ? 'border-emerald-600 text-slate-900 dark:text-slate-100'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {item}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            <button
              onClick={handleSignOut}
              className="px-4 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
        <div className="flex flex-wrap items-baseline justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {currentTab}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              <span>{profile.email}</span>
              <span aria-hidden="true" className="mx-1.5">·</span>
              <span className="capitalize">{profile.role} workspace</span>
            </p>
          </div>
        </div>

        {profile.role === 'customer' && (
          <>
            {currentTab === 'Home' && (
              <WorkspaceModulesView
                profile={profile}
                subscription={subscription}
                storage={storage}
                onToast={showToast}
                onGoToTab={setTab}
              />
            )}
            {currentTab === 'Chat with Us' && (
              <SupportChatView profile={profile} onToast={showToast} />
            )}
            {currentTab === 'My Plan' && (
              <PlanBillingView
                profile={profile}
                subscription={subscription}
                storage={storage}
                onRefresh={() => loadPlanAndStorage(profile.id)}
                onToast={showToast}
                openUpgradeSignal={upgradeSignal}
              />
            )}
            {currentTab === 'AI' && (
              <AiAgentView
                profile={profile}
                subscription={subscription}
                onUpgradeClick={() => {
                  setTab('My Plan');
                  setUpgradeSignal((n) => n + 1);
                }}
                onToast={showToast}
              />
            )}
            {currentTab === 'Terms' && <TermsView />}
          </>
        )}

        {profile.role === 'employee' && (
          <EmployeePortalView
            profile={profile}
            activeTab={currentTab as 'Messages' | 'Customer lookup'}
            onToast={showToast}
          />
        )}

        {profile.role === 'admin' && (
          <AdminPortalView
            activeTab={currentTab as 'Customers' | 'Assign plan' | 'Employees'}
            onToast={showToast}
          />
        )}
      </main>

      {toast && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
      }
