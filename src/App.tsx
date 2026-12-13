import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronRight,
  CreditCard,
  FileText,
  HelpCircle,
  Inbox,
  LayoutGrid,
  Loader2,
  LogOut,
  MessageCircle,
  MoreVertical,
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
import { PLANS, WORKSPACE_MODULES, type PlanId } from './lib/constants';
import { initOptionalAnalytics, subscribeForegroundPush } from './lib/firebaseMessaging';
import { supabase } from './lib/supabase';
import type { HealthStatus, Profile, QuickReply, StorageState, Subscription } from './types';

function NavIcon({ name, active }: { name: string; active: boolean }) {
  const cls = `w-4 h-4 shrink-0 ${active ? 'stroke-[2.3]' : 'stroke-[1.9]'}`;
  switch (name) {
    case 'Inbox':
      return <Inbox className={cls} />;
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
  const [pendingQuickReply, setPendingQuickReply] = useState<QuickReply | null>(null);
  const [upgradeSignal, setUpgradeSignal] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function handleOutsideClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === 'Escape') setMenuOpen(false);
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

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
      <div className="min-h-screen wbc-page-wash flex items-center justify-center p-6">
        <div className="wbc-card px-6 py-4 flex items-center gap-3 text-sm font-semibold text-[#18132a] dark:text-slate-100">
          <Loader2 className="w-4 h-4 animate-spin text-[#7c3aed]" />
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
      : ['Inbox', 'My Plan', 'AI', 'Help', 'Terms'];

  const currentTab =
    navItems.includes(tab) || (profile.role === 'customer' && tab === 'Workspace')
      ? tab
      : navItems[0];

  return (
    <div className="min-h-screen wbc-page-wash flex flex-col pb-20 md:pb-10 transition-colors">
      {/* 3-Zone Frosted Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/85 dark:bg-[#141126]/90 backdrop-blur-xl border-b border-violet-100 dark:border-violet-900/40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-4">
          {/* Zone 1: Text-only Brand */}
          <button
            type="button"
            onClick={() => setTab(navItems[0])}
            className="text-lg font-extrabold tracking-tight text-[#18132a] dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            WabaChat
          </button>

          {/* Zone 2: Desktop Navigation */}
          <nav
            aria-label="Workspace navigation"
            className="hidden md:flex items-center gap-1 p-1 rounded-2xl bg-[#f3eefe] dark:bg-[#1d1836] border border-violet-200/70 dark:border-violet-800/40"
          >
            {navItems.map((item) => {
              const active = item === currentTab;
              return (
                <button
                  key={item}
                  onClick={() => setTab(item)}
                  className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                    active
                      ? 'bg-[#7c3aed] text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#6d28d9] dark:hover:text-white'
                  }`}
                >
                  <NavIcon name={item} active={active} />
                  <span>{item}</span>
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Sign out + WhatsApp-style 3-dot menu */}
          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden lg:inline text-xs font-medium text-slate-500 dark:text-slate-400 max-w-[180px] truncate">
              {profile.email}
            </span>
            <button
              onClick={handleSignOut}
              className="h-10 inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-violet-200 dark:border-violet-800/60 bg-white/90 dark:bg-[#1b1733] text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>

            {profile.role === 'customer' && (
              <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  aria-label="More features menu"
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                  onClick={() => setMenuOpen((prev) => !prev)}
                  className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                    menuOpen || currentTab === 'Workspace'
                      ? 'bg-[#7c3aed] text-white shadow-xs'
                      : 'border border-violet-200 dark:border-violet-800/60 bg-white/90 dark:bg-[#1b1733] text-[#18132a] dark:text-slate-100 hover:bg-[#f3eefe] dark:hover:bg-violet-950/50'
                  }`}
                >
                  <MoreVertical className="w-4 h-4" />
                </button>

                {menuOpen && (
                  <div
                    role="menu"
                    aria-label="Workspace features"
                    className="absolute right-0 mt-2 w-72 rounded-2xl bg-white dark:bg-[#161329] border border-violet-100 dark:border-violet-800/60 shadow-xl py-2 z-50"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setRequestedModule('__HUB__');
                        setTab('Workspace');
                        setMenuOpen(false);
                      }}
                      className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#f3eefe] dark:hover:bg-violet-950/50 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <LayoutGrid className="w-4 h-4 text-[#7c3aed] shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#18132a] dark:text-white truncate">
                            All Features &amp; Dashboard
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            Connected number, quick tiles &amp; tools
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </button>

                    <div className="my-1.5 border-t border-violet-100 dark:border-violet-900/40" />

                    <div className="max-h-[60vh] overflow-y-auto divide-y divide-violet-50 dark:divide-violet-900/20">
                      {WORKSPACE_MODULES.map((mod) => (
                        <button
                          key={mod.id}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setRequestedModule(mod.id);
                            setTab('Workspace');
                            setMenuOpen(false);
                          }}
                          className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#f3eefe]/70 dark:hover:bg-violet-950/40 transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#18132a] dark:text-slate-100 truncate">
                              {mod.name}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {mod.subtitle}
                            </div>
                          </div>
                          <ChevronRight className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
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
                  setTab('Workspace');
                }}
                onOpenQuickReplies={() => {
                  setRequestedModule('Quick Replies');
                  setTab('Workspace');
                }}
                pendingQuickReply={pendingQuickReply}
                onClearPendingQuickReply={() => setPendingQuickReply(null)}
              />
            )}
            {currentTab === 'Workspace' && (
              <WorkspaceModulesView
                profile={profile}
                subscription={subscription}
                storage={storage}
                onToast={showToast}
                onGoToTab={setTab}
                onUseQuickReply={(reply) => {
                  setPendingQuickReply(reply);
                  setTab('Inbox');
                }}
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

      {/* Mobile Bottom Tab Bar (Clean Frosted White with Icon + Label) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#141126]/95 backdrop-blur-xl border-t border-violet-100 dark:border-violet-900/40 shadow-[0_-8px_24px_-12px_rgba(109,40,217,0.16)] px-1.5 py-1.5"
      >
        <div className="flex items-center justify-around gap-0.5">
          {navItems.map((item) => {
            const active = item === currentTab;
            return (
              <button
                key={item}
                onClick={() => setTab(item)}
                className={`min-h-[46px] flex-1 flex flex-col items-center justify-center gap-0.5 px-1 py-1 rounded-xl transition-all cursor-pointer ${
                  active
                    ? 'bg-[#f3eefe] dark:bg-violet-950/60 text-[#7c3aed] dark:text-violet-300'
                    : 'text-slate-500 dark:text-slate-400 hover:text-[#6d28d9] dark:hover:text-white'
                }`}
              >
                <NavIcon name={item} active={active} />
                <span className="truncate max-w-[56px] text-[10px] font-bold leading-tight">
                  {shortMobileLabel(item)}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {toast && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-2xl bg-[#6d28d9] text-white text-xs font-semibold shadow-xl max-w-[90vw] text-center"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
