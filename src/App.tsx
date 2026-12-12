import { useCallback, useEffect, useState } from 'react';
import {
  CreditCard,
  FileText,
  HelpCircle,
  Home,
  Inbox,
  Loader2,
  LogOut,
  MessageCircle,
  Search,
  Sparkles,
  UserCheck,
  UserCog,
  Users,
} from 'lucide-react';
import { AdminPortalView } from './components/AdminPortalView';
import { AiAgentView } from './components/AiAgentView';
import { CustomerInboxView } from './components/CustomerInboxView';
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

function NavIcon({ name, active }: { name: string; active: boolean }) {
  const cls = `w-4 h-4 shrink-0 ${active ? 'stroke-[2.3]' : 'stroke-[1.9]'}`;
  switch (name) {
    case 'Inbox':
      return <Inbox className={cls} />;
    case 'Home':
      return <Home className={cls} />;
    case 'Help':
      return <HelpCircle className={cls} />;
    case 'Messages':
      return <MessageCircle className={cls} />;
    case 'My Plan':
      return <CreditCard className={cls} />;
    case 'AI':
      return <Sparkles className={cls} />;
    case 'Terms':
      return <FileText className={cls} />;
    case 'Customer lookup':
      return <Search className={cls} />;
    case 'Customers':
      return <Users className={cls} />;
    case 'Assign plan':
      return <UserCog className={cls} />;
    case 'Employees':
      return <UserCheck className={cls} />;
    default:
      return <Inbox className={cls} />;
  }
}

function shortMobileLabel(name: string) {
  switch (name) {
    case 'My Plan':
      return 'Plan';
    case 'Customer lookup':
      return 'Lookup';
    case 'Assign plan':
      return 'Assign';
    default:
      return name;
  }
}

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
  const [requestedModule, setRequestedModule] = useState<string | null>(null);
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
      setTab((prev) => prev || 'Inbox');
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
      <div className="min-h-screen wbc-hero-wash flex items-center justify-center p-6">
        <div className="wbc-card px-6 py-4 flex items-center gap-3 text-sm font-semibold text-slate-800 dark:text-slate-100">
          <Loader2 className="w-4 h-4 animate-spin text-[#6e73e8]" />
          <span>Connecting to WabaChat...</span>
        </div>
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
      : ['Inbox', 'Home', 'My Plan', 'AI', 'Help', 'Terms'];

  const currentTab = navItems.includes(tab) ? tab : navItems[0];
  const isInboxScreen = currentTab === 'Inbox' || currentTab === 'Help' || currentTab === 'Messages';

  return (
    <div
      className={`min-h-screen flex flex-col pb-24 md:pb-10 transition-colors ${
        isInboxScreen
          ? 'bg-white dark:bg-[#0b0d14]'
          : 'bg-[#f5f6fb] dark:bg-[#0b0d14]'
      }`}
    >
      {/* Desktop Top Navigation Bar (Clean Apple Inbox / Capsule Shell) */}
      <header className="sticky top-0 z-30 bg-white/88 dark:bg-[#11131d]/90 backdrop-blur-xl border-b border-slate-200/75 dark:border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-4">
          {/* Zone 1: Brand */}
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <img
              src={WABACHAT_LOGO}
              alt="WabaChat"
              referrerPolicy="no-referrer"
              className="w-7 h-7 md:w-8 md:h-8 rounded-xl object-cover shadow-xs"
            />
            <span className="text-base font-extrabold tracking-tight text-[#111318] dark:text-white whitespace-nowrap shrink-0">
              WabaChat
            </span>
          </div>

          {/* Zone 2: Desktop Navigation Capsules */}
          <nav
            aria-label="Workspace navigation"
            className="hidden md:flex items-center gap-1 p-1 rounded-full bg-[#f2f3f8] dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800"
          >
            {navItems.map((item) => {
              const active = item === currentTab;
              return (
                <button
                  key={item}
                  onClick={() => setTab(item)}
                  className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                    active
                      ? 'bg-[#111318] text-white shadow-xs dark:bg-white dark:text-[#111318]'
                      : 'text-slate-600 dark:text-slate-400 hover:text-[#111318] dark:hover:text-white'
                  }`}
                >
                  <NavIcon name={item} active={active} />
                  <span>{item}</span>
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Sign out action */}
          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden lg:inline text-xs font-medium text-slate-500 dark:text-slate-400 max-w-[180px] truncate">
              {profile.email}
            </span>
            <button
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-3.5 sm:px-6 pt-4 sm:pt-6 pb-4">
        {profile.role === 'customer' && (
          <>
            {currentTab === 'Inbox' && (
              <CustomerInboxView
                profile={profile}
                onToast={showToast}
                onOpenConnectNumber={() => {
                  setRequestedModule('WhatsApp Account');
                  setTab('Home');
                }}
              />
            )}
            {currentTab === 'Home' && (
              <WorkspaceModulesView
                profile={profile}
                subscription={subscription}
                storage={storage}
                onToast={showToast}
                onGoToTab={setTab}
                requestedModule={requestedModule}
                onClearRequestedModule={() => setRequestedModule(null)}
              />
            )}
            {currentTab === 'Help' && (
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
            onGoToTab={setTab}
          />
        )}
      </main>

      {/* Mobile Bottom Floating Obsidian Dock (Single-line compact height < 15%) */}
      <nav
        aria-label="Mobile dock navigation"
        className="md:hidden fixed bottom-3 left-3 right-3 z-40 rounded-[28px] bg-white/95 dark:bg-[#141722]/95 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800 shadow-[0_12px_36px_-10px_rgba(17,19,24,0.22)] px-2 py-1.5"
      >
        <div className="flex items-center justify-around gap-1">
          {navItems.map((item) => {
            const active = item === currentTab;
            return (
              <button
                key={item}
                onClick={() => setTab(item)}
                className={`min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                  active
                    ? 'bg-[#111318] text-white dark:bg-white dark:text-[#111318] shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <NavIcon name={item} active={active} />
                {active && (
                  <span className="truncate max-w-[74px] text-[11px] font-bold">
                    {shortMobileLabel(item)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {toast && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-2xl bg-[#111318] dark:bg-white text-white dark:text-[#111318] text-xs font-semibold shadow-xl max-w-[90vw] text-center"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
