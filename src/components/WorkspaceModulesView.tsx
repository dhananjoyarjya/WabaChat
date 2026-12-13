import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  Bot,
  Briefcase,
  ChevronRight,
  CreditCard,
  ExternalLink,
  HardDrive,
  Link2,
  Loader2,
  Megaphone,
  MessageCircle,
  MessageSquare,
  MessageSquareText,
  Plus,
  Search,
  Send,
  Settings as SettingsIcon,
  Shield,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react';
import { apiPost } from '../lib/api';
import { PLANS, WORKSPACE_MODULES, type PlanId } from '../lib/constants';
import { enablePushNotifications } from '../lib/firebaseMessaging';
import { supabase } from '../lib/supabase';
import type { Profile, QuickReply, StorageState, Subscription } from '../types';
import { QuickRepliesView } from './QuickRepliesView';
import { WhatsAppOnboardingView } from './WhatsAppOnboardingView';

interface WorkspaceModulesViewProps {
  profile: Profile;
  subscription: Subscription | null;
  storage: StorageState;
  onToast: (msg: string) => void;
  onGoToTab: (tab: string) => void;
  onUseQuickReply?: (reply: QuickReply) => void;
  requestedModule?: string | null;
  onClearRequestedModule?: () => void;
}

type CategoryFilter = 'All' | 'Messaging' | 'Automation' | 'Commerce' | 'Platform';

interface HubPreviewConvo {
  id: string;
  contact_id: string;
  last_preview: string | null;
  last_message_at: string;
  status: string;
  contacts?: { name: string; phone: string };
}

function getCategoryStyle(category: string) {
  switch (category) {
    case 'Messaging':
      return {
        bg: 'wbc-tile-apricot text-[#d95b26]',
        icon: <MessageCircle className="w-4 h-4" />,
      };
    case 'Automation':
      return {
        bg: 'wbc-tile-lavender text-[#7c3aed]',
        icon: <Sparkles className="w-4 h-4" />,
      };
    case 'Commerce':
      return {
        bg: 'wbc-tile-mint text-[#149e52]',
        icon: <Briefcase className="w-4 h-4" />,
      };
    default:
      return {
        bg: 'bg-[#eef0fd] text-[#555bd6] dark:bg-indigo-950/60 dark:text-indigo-300',
        icon: <Shield className="w-4 h-4" />,
      };
  }
}

function getInitials(label: string) {
  const clean = label.trim();
  if (!clean) return 'WA';
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

export function WorkspaceModulesView({
  profile,
  subscription,
  storage,
  onToast,
  onGoToTab,
  onUseQuickReply,
  requestedModule,
  onClearRequestedModule,
}: WorkspaceModulesViewProps) {
  const [activeModule, setActiveModule] = useState<string | null>(null);
  const [initialConvoId, setInitialConvoId] = useState<string | null>(null);
  const [category, setCategory] = useState<CategoryFilter>('All');
  const [showFilters, setShowFilters] = useState(false);
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (requestedModule) {
      setActiveModule(requestedModule === '__HUB__' ? null : requestedModule);
      onClearRequestedModule?.();
    }
  }, [requestedModule, onClearRequestedModule]);

  // Live Hub preview state from Supabase
  const [hubLoading, setHubLoading] = useState(true);
  const [hubCounts, setHubCounts] = useState({
    conversations: 0,
    contacts: 0,
    campaigns: 0,
    waConnected: 0,
  });
  const [primaryWa, setPrimaryWa] = useState<{
    display_phone: string | null;
    business_name: string | null;
    verify_status: string;
  } | null>(null);
  const [recentConvos, setRecentConvos] = useState<HubPreviewConvo[]>([]);

  useEffect(() => {
    let mounted = true;
    async function loadHubSummary() {
      setHubLoading(true);
      const [convRes, contactCountRes, campCountRes, waRes] = await Promise.all([
        supabase
          .from('whatsapp_conversations')
          .select('id,contact_id,last_preview,last_message_at,status,contacts(name,phone)')
          .eq('user_id', profile.id)
          .order('last_message_at', { ascending: false })
          .limit(5),
        supabase
          .from('contacts')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', profile.id),
        supabase
          .from('campaigns')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', profile.id),
        supabase
          .from('whatsapp_accounts')
          .select('display_phone,business_name,verify_status')
          .eq('user_id', profile.id)
          .order('created_at', { ascending: false }),
      ]);

      if (!mounted) return;
      const convoList = (convRes.data || []) as unknown as HubPreviewConvo[];
      const waList = (waRes.data || []) as Array<{
        display_phone: string | null;
        business_name: string | null;
        verify_status: string;
      }>;
      setRecentConvos(convoList);
      setPrimaryWa(waList[0] || null);
      setHubCounts({
        conversations: convoList.length,
        contacts: contactCountRes.count || 0,
        campaigns: campCountRes.count || 0,
        waConnected: waList.length,
      });
      setHubLoading(false);
    }

    loadHubSummary();
    return () => {
      mounted = false;
    };
  }, [profile.id, activeModule]);

  const filteredModules = WORKSPACE_MODULES.filter((m) => {
    const matchCat = category === 'All' || m.category === category;
    const matchSearch =
      !search.trim() ||
      m.name.toLowerCase().includes(search.toLowerCase()) ||
      m.subtitle.toLowerCase().includes(search.toLowerCase());
    return matchCat && matchSearch;
  });

  if (activeModule) {
    return (
      <ModuleDetailWorkspace
        moduleId={activeModule}
        initialConvoId={initialConvoId}
        profile={profile}
        subscription={subscription}
        storage={storage}
        onBack={() => {
          setActiveModule(null);
          setInitialConvoId(null);
        }}
        onSelectModule={setActiveModule}
        onUseQuickReply={onUseQuickReply}
        onToast={onToast}
        onGoToTab={onGoToTab}
      />
    );
  }

  const displayName = profile.full_name || profile.email.split('@')[0];
  const currentPlanId = (subscription?.plan_id || 'trial') as PlanId;
  const currentPlan = PLANS[currentPlanId] || PLANS.trial;
  const daysLeft = subscription?.expires_at
    ? Math.max(0, Math.ceil((new Date(subscription.expires_at).getTime() - Date.now()) / 86400000))
    : null;

  const quickTiles = [
    {
      label: 'Chats',
      sub: `${hubCounts.conversations} threads`,
      tone: 'bg-violet-50 dark:bg-violet-950/60 text-[#7c3aed] dark:text-violet-300',
      icon: <MessageCircle className="w-5 h-5" />,
      onClick: () => onGoToTab('Inbox'),
    },
    {
      label: 'Campaigns',
      sub: `${hubCounts.campaigns} runs`,
      tone: 'bg-fuchsia-50 dark:bg-fuchsia-950/60 text-[#a21caf] dark:text-fuchsia-300',
      icon: <Megaphone className="w-5 h-5" />,
      onClick: () => setActiveModule('Campaigns'),
    },
    {
      label: 'Automation',
      sub: 'Bot & flows',
      tone: 'bg-purple-50 dark:bg-purple-950/60 text-[#7e22ce] dark:text-purple-300',
      icon: <Zap className="w-5 h-5" />,
      onClick: () => setActiveModule('Automation'),
    },
    {
      label: 'AI Assistant',
      sub: currentPlanId === 'pro' ? 'Configured' : 'Grand Master',
      tone: 'bg-pink-50 dark:bg-pink-950/60 text-[#be185d] dark:text-pink-300',
      icon: <Sparkles className="w-5 h-5" />,
      onClick: () => onGoToTab('AI'),
    },
    {
      label: 'Contacts',
      sub: `${hubCounts.contacts} saved`,
      tone: 'bg-indigo-50 dark:bg-indigo-950/60 text-[#4f46e5] dark:text-indigo-300',
      icon: <Users className="w-5 h-5" />,
      onClick: () => setActiveModule('Contacts'),
    },
    {
      label: 'Analytics',
      sub: 'Live stats',
      tone: 'bg-emerald-50 dark:bg-emerald-950/60 text-[#059669] dark:text-emerald-300',
      icon: <BarChart3 className="w-5 h-5" />,
      onClick: () => setActiveModule('Analytics'),
    },
    {
      label: 'Storage',
      sub: `${storage.usedGb.toFixed(1)}/${storage.totalGb} GB`,
      tone: 'bg-sky-50 dark:bg-sky-950/60 text-[#0284c7] dark:text-sky-300',
      icon: <HardDrive className="w-5 h-5" />,
      onClick: () => onGoToTab('My Plan'),
    },
    {
      label: 'Subscription',
      sub: currentPlan.name,
      tone: 'bg-amber-50 dark:bg-amber-950/60 text-[#d97706] dark:text-amber-300',
      icon: <CreditCard className="w-5 h-5" />,
      onClick: () => onGoToTab('My Plan'),
    },
    {
      label: 'WhatsApp',
      sub: hubCounts.waConnected > 0 ? 'Connected' : 'Setup',
      tone: 'bg-emerald-50 dark:bg-emerald-950/60 text-[#159950] dark:text-emerald-300',
      icon: <Smartphone className="w-5 h-5" />,
      onClick: () => setActiveModule('WhatsApp Account'),
    },
    {
      label: 'Quick Replies',
      sub: '/shortcuts',
      tone: 'bg-violet-50 dark:bg-violet-950/60 text-[#7c3aed] dark:text-violet-300',
      icon: <MessageSquareText className="w-5 h-5" />,
      onClick: () => setActiveModule('Quick Replies'),
    },
    {
      label: 'Settings',
      sub: 'Preferences',
      tone: 'bg-slate-100 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200',
      icon: <SettingsIcon className="w-5 h-5" />,
      onClick: () => setActiveModule('Settings'),
    },
  ];

  return (
    <div className="space-y-5">
      {/* Reference-Matched Royal-Violet Welcome Hero + Connected Number Card */}
      <section className="wbc-hero-wash rounded-[28px] p-5 sm:p-7 shadow-[0_18px_40px_-20px_rgba(109,40,217,0.42)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
              Welcome, {displayName}
            </h1>
            <p className="text-xs text-white/85 font-medium mt-0.5">
              <span>{currentPlan.name} Plan</span>
              {daysLeft !== null && (
                <>
                  <span aria-hidden="true" className="mx-1.5">·</span>
                  <span className="tabular-nums">{daysLeft} days left</span>
                </>
              )}
              <span aria-hidden="true" className="mx-1.5">·</span>
              <span className="tabular-nums">
                {storage.usedGb.toFixed(2)} / {storage.totalGb} GB Vault
              </span>
            </p>
          </div>

          <button
            type="button"
            onClick={() => onGoToTab('My Plan')}
            className="px-4 py-2 rounded-xl bg-white text-[#6d28d9] text-xs font-bold shadow-xs hover:bg-violet-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Upgrade
          </button>
        </div>

        {/* White Connected WhatsApp Number Status Card Inside Hero */}
        <button
          type="button"
          onClick={() => setActiveModule('WhatsApp Account')}
          className="w-full rounded-2xl bg-white/95 dark:bg-[#191532] px-4 py-3.5 flex items-center justify-between gap-3 shadow-sm hover:bg-white transition-colors cursor-pointer text-left"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-xs">
              <MessageCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {primaryWa ? 'Connected Number' : 'WhatsApp Cloud API'}
              </div>
              <div className="text-sm font-extrabold text-[#18132a] dark:text-white font-mono-num truncate">
                {primaryWa
                  ? `${primaryWa.display_phone || primaryWa.business_name || 'WhatsApp Business'} · ${
                      primaryWa.verify_status === 'connected' ? 'Approved' : primaryWa.verify_status
                    }`
                  : 'Tap to connect your WhatsApp Business number'}
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
        </button>

        {/* Search Modules Bar + Category Filter Button */}
        <div className="flex items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-white/85 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search modules, inbox, CRM..."
              className="w-full wbc-glass pl-11 pr-4 py-2.5 rounded-2xl text-sm text-white placeholder:text-white/75 focus:outline-none focus:ring-2 focus:ring-white/60"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-label="Toggle module category filters"
            className={`w-11 h-11 rounded-2xl wbc-glass flex items-center justify-center text-white shrink-0 transition-transform active:scale-95 cursor-pointer ${
              showFilters || category !== 'All' ? 'ring-2 ring-white/80' : ''
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </div>
      </section>

      {/* Optional Category Filter Strip */}
      {(showFilters || category !== 'All') && (
        <div className="flex items-center gap-1.5 p-1.5 wbc-card rounded-2xl overflow-x-auto no-scrollbar">
          {(['All', 'Messaging', 'Automation', 'Commerce', 'Platform'] as CategoryFilter[]).map(
            (cat) => (
              <button
                key={cat}
                onClick={() => setCategory(cat)}
                className={`px-4 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  category === cat
                    ? 'bg-[#7c3aed] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-[#6d28d9] dark:hover:text-white'
                }`}
              >
                {cat}
              </button>
            )
          )}
        </div>
      )}

      {/* Quick Shortcut Tile Grid */}
      <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 sm:gap-3">
        {quickTiles.map((tile) => (
          <button
            key={tile.label}
            type="button"
            onClick={tile.onClick}
            className="wbc-card p-3 sm:p-3.5 flex flex-col items-center justify-center text-center gap-2 hover:border-[#7c3aed]/40 hover:-translate-y-0.5 transition-all cursor-pointer min-h-[92px]"
          >
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${tile.tone}`}>
              {tile.icon}
            </div>
            <div className="min-w-0 w-full">
              <div className="text-xs font-bold text-[#18132a] dark:text-white truncate">
                {tile.label}
              </div>
              <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {tile.sub}
              </div>
            </div>
          </button>
        ))}
      </div>

      {/* Split Desktop Overview: Recent WhatsApp Chats + Quick Channel Connect */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Recent WhatsApp Chats
            </h2>
            <button
              type="button"
              onClick={() => onGoToTab('Inbox')}
              className="text-xs font-semibold text-[#7c3aed] hover:underline cursor-pointer"
            >
              Open Inbox
            </button>
          </div>

          <div className="wbc-card overflow-hidden divide-y divide-violet-100/70 dark:divide-violet-900/40">
            {hubLoading ? (
              <div className="p-5 flex items-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-[#7c3aed]" />
                <span>Syncing WhatsApp conversations...</span>
              </div>
            ) : recentConvos.length === 0 ? (
              <div className="p-5 text-sm text-slate-500 dark:text-slate-400">
                No WhatsApp messages yet. Connect your WhatsApp Business number to start messaging customers.
              </div>
            ) : (
              recentConvos.map((convo, index) => {
                const name = convo.contacts?.name || convo.contacts?.phone || 'Customer';
                const avatarTones = [
                  'bg-[#f3eefe] text-[#6d28d9]',
                  'bg-[#e8f0fe] text-[#4338ca]',
                  'bg-[#e6f9ef] text-[#059669]',
                  'bg-[#fce7f3] text-[#be185d]',
                ];
                return (
                  <button
                    key={convo.id}
                    type="button"
                    onClick={() => {
                      setInitialConvoId(convo.id);
                      setActiveModule('Shared Inbox');
                    }}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-3.5 text-left hover:bg-violet-50/50 dark:hover:bg-violet-950/30 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                          avatarTones[index % avatarTones.length]
                        }`}
                      >
                        {getInitials(name)}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#18132a] dark:text-white truncate">
                          {name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {convo.last_preview || 'Tap to view WhatsApp thread'}
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Channel & Quick Actions Column */}
        <div className="lg:col-span-5 space-y-2.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1">
            Channels &amp; Support
          </h2>

          <div className="space-y-3">
            <button
              type="button"
              onClick={() => setActiveModule('WhatsApp Account')}
              className="w-full wbc-card px-5 py-4 flex items-center justify-between gap-3 hover:border-[#7c3aed]/50 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-emerald-50 dark:bg-emerald-950/50 flex items-center justify-center text-emerald-600 dark:text-emerald-300">
                  <Plus className="w-4 h-4" />
                </div>
                <div className="text-left">
                  <div className="text-sm font-bold text-[#18132a] dark:text-white">
                    {hubCounts.waConnected > 0 ? 'Manage WhatsApp Numbers' : 'Connect WhatsApp'}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {hubCounts.waConnected > 0
                      ? `${hubCounts.waConnected} WhatsApp number linked`
                      : 'Create Business Portfolio, WABA & verify phone in Meta popup'}
                  </div>
                </div>
              </div>
              <span className="text-xs font-bold font-mono-num text-[#7c3aed] dark:text-violet-300 shrink-0">
                {hubCounts.waConnected}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onGoToTab('Help')}
              className="w-full wbc-card px-5 py-4 flex items-center justify-between gap-3 hover:border-[#7c3aed]/50 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[#f3eefe] dark:bg-violet-950/60 flex items-center justify-center text-[#7c3aed] dark:text-violet-300">
                  <MessageSquare className="w-4 h-4" />
                </div>
                <div className="text-left">
                  <div className="text-sm font-bold text-[#18132a] dark:text-white">
                    Live Support Helpline
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Chat with a customer support specialist
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </button>
          </div>
        </div>
      </div>

      {/* All Workspace Modules Grid */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Workspace Modules ({filteredModules.length})
          </h2>
          {category !== 'All' && (
            <button
              type="button"
              onClick={() => setCategory('All')}
              className="text-xs font-semibold text-[#7c3aed] hover:underline cursor-pointer"
            >
              Show all
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {filteredModules.map((mod) => {
            const style = getCategoryStyle(mod.category);
            return (
              <button
                key={mod.id}
                onClick={() => setActiveModule(mod.id)}
                className="text-left wbc-card hover:border-[#7c3aed]/45 p-4 sm:p-5 transition-all hover:-translate-y-0.5 cursor-pointer group flex items-start justify-between gap-3"
              >
                <div className="min-w-0 space-y-2">
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${style.bg}`}>
                    {style.icon}
                  </div>
                  <div>
                    <div className="text-sm font-bold text-[#18132a] dark:text-white group-hover:text-[#7c3aed] transition-colors truncate">
                      {mod.name}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                      {mod.subtitle}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-[#7c3aed] shrink-0 mt-1 transition-colors" />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

interface ModuleDetailProps {
  moduleId: string;
  initialConvoId?: string | null;
  profile: Profile;
  subscription: Subscription | null;
  storage: StorageState;
  onBack: () => void;
  onSelectModule: (id: string) => void;
  onUseQuickReply?: (reply: QuickReply) => void;
  onToast: (msg: string) => void;
  onGoToTab: (tab: string) => void;
}

function ModuleDetailWorkspace({
  moduleId,
  initialConvoId,
  profile,
  storage,
  onBack,
  onSelectModule,
  onUseQuickReply,
  onToast,
  onGoToTab,
}: ModuleDetailProps) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Real DB states
  const [counts, setCounts] = useState({
    contacts: 0,
    conversations: 0,
    templates: 0,
    campaigns: 0,
    deals: 0,
    orders: 0,
    paymentLinks: 0,
    automations: 0,
  });
  const [contacts, setContacts] = useState<Array<{ id: string; name: string; phone: string; stage: string; language: string; opted_in: boolean }>>([]);
  const [conversations, setConversations] = useState<Array<{ id: string; contact_id: string; last_preview: string; last_message_at: string; status: string; contacts?: { name: string; phone: string } }>>([]);
  const [inboxFilter, setInboxFilter] = useState<'all' | 'open' | 'closed'>('all');
  const [selectedConvo, setSelectedConvo] = useState<string | null>(initialConvoId || null);
  const [waMessages, setWaMessages] = useState<Array<{ id: string; direction: string; body: string; status: string; created_at: string }>>([]);
  const [templates, setTemplates] = useState<Array<{ id: string; name: string; category: string; language: string; body: string; status: string }>>([]);
  const [campaigns, setCampaigns] = useState<Array<{ id: string; name: string; status: string; sent_count: number; target_tag: string | null; created_at: string }>>([]);
  const [automations, setAutomations] = useState<Array<{ id: string; name: string; kind: string; trigger_keyword: string; response_text: string; enabled: boolean }>>([]);
  const [deals, setDeals] = useState<Array<{ id: string; title: string; value_inr: number; stage: string }>>([]);
  const [catalog, setCatalog] = useState<Array<{ id: string; sku: string; name: string; price_inr: number; in_stock: boolean }>>([]);
  const [orders, setOrders] = useState<Array<{ id: string; total_inr: number; status: string; created_at: string }>>([]);
  const [paymentLinks, setPaymentLinks] = useState<Array<{ id: string; title: string; amount_inr: number; short_url: string | null; status: string }>>([]);
  const [articles, setArticles] = useState<Array<{ id: string; title: string; content_en: string }>>([]);
  const [waAccounts, setWaAccounts] = useState<Array<{ id: string; waba_id: string; phone_number_id: string; display_phone: string | null; business_name: string | null; verify_status: string }>>([]);

  // Forms
  const [replyText, setReplyText] = useState('');
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cLang, setCLang] = useState('en');

  const [tName, setTName] = useState('');
  const [tBody, setTBody] = useState('');

  const [campName, setCampName] = useState('');
  const [campTag, setCampTag] = useState('');

  const [autoName, setAutoName] = useState('');
  const [autoKeyword, setAutoKeyword] = useState('');
  const [autoReply, setAutoReply] = useState('');

  const [dealTitle, setDealTitle] = useState('');
  const [dealValue, setDealValue] = useState('');

  const [sku, setSku] = useState('');
  const [prodName, setProdName] = useState('');
  const [prodPrice, setProdPrice] = useState('');

  const [plTitle, setPlTitle] = useState('');
  const [plAmount, setPlAmount] = useState('');

  const [kbTitle, setKbTitle] = useState('');
  const [kbContent, setKbContent] = useState('');

  const [waMePhone, setWaMePhone] = useState('');
  const [waMeText, setWaMeText] = useState('Hi, I would like to learn more.');

  const loadModuleData = useCallback(async () => {
    setLoading(true);
    try {
      const [
        cRes,
        convRes,
        tRes,
        campRes,
        autoRes,
        dealRes,
        catRes,
        ordRes,
        plRes,
        kbRes,
        waRes,
      ] = await Promise.all([
        supabase.from('contacts').select('id,name,phone,stage,language,opted_in').eq('user_id', profile.id).order('created_at', { ascending: false }),
        supabase.from('whatsapp_conversations').select('id,contact_id,last_preview,last_message_at,status,contacts(name,phone)').eq('user_id', profile.id).order('last_message_at', { ascending: false }),
        supabase.from('templates').select('id,name,category,language,body,status').eq('user_id', profile.id).order('created_at', { ascending: false }),
        supabase.from('campaigns').select('id,name,status,sent_count,target_tag,created_at').eq('user_id', profile.id).order('created_at', { ascending: false }),
        supabase.from('automations').select('id,name,kind,trigger_keyword,response_text,enabled').eq('user_id', profile.id).order('created_at', { ascending: false }),
        supabase.from('crm_deals').select('id,title,value_inr,stage').eq('user_id', profile.id).order('created_at', { ascending: false }),
        supabase.from('catalog_items').select('id,sku,name,price_inr,in_stock').eq('user_id', profile.id).order('created_at', { ascending: false }),
        supabase.from('orders').select('id,total_inr,status,created_at').eq('user_id', profile.id).order('created_at', { ascending: false }),
        supabase.from('payment_links').select('id,title,amount_inr,short_url,status').eq('user_id', profile.id).order('created_at', { ascending: false }),
        supabase.from('knowledge_articles').select('id,title,content_en').eq('user_id', profile.id).order('created_at', { ascending: false }),
        supabase.from('whatsapp_accounts').select('id,waba_id,phone_number_id,display_phone,business_name,verify_status').eq('user_id', profile.id).order('created_at', { ascending: false }),
      ]);

      const cList = (cRes.data || []) as typeof contacts;
      const convList = (convRes.data || []) as unknown as typeof conversations;
      setContacts(cList);
      setConversations(convList);
      if (!selectedConvo && convList[0]) {
        setSelectedConvo(convList[0].id);
      }
      setTemplates((tRes.data || []) as typeof templates);
      setCampaigns((campRes.data || []) as typeof campaigns);
      setAutomations((autoRes.data || []) as typeof automations);
      setDeals((dealRes.data || []) as typeof deals);
      setCatalog((catRes.data || []) as typeof catalog);
      setOrders((ordRes.data || []) as typeof orders);
      setPaymentLinks((plRes.data || []) as typeof paymentLinks);
      setArticles((kbRes.data || []) as typeof articles);
      setWaAccounts((waRes.data || []) as typeof waAccounts);

      setCounts({
        contacts: cList.length,
        conversations: convList.length,
        templates: (tRes.data || []).length,
        campaigns: (campRes.data || []).length,
        deals: (dealRes.data || []).length,
        orders: (ordRes.data || []).length,
        paymentLinks: (plRes.data || []).length,
        automations: (autoRes.data || []).length,
      });
    } finally {
      setLoading(false);
    }
  }, [profile.id, selectedConvo]);

  useEffect(() => {
    loadModuleData();
  }, [loadModuleData]);

  useEffect(() => {
    if (!selectedConvo) return;
    supabase
      .from('whatsapp_messages')
      .select('id,direction,body,status,created_at')
      .eq('conversation_id', selectedConvo)
      .order('created_at', { ascending: true })
      .then(({ data }) => {
        if (data) setWaMessages(data);
      });
  }, [selectedConvo]);

  async function addContact(e: FormEvent) {
    e.preventDefault();
    if (!cName.trim() || !cPhone.trim()) return;
    setBusy(true);
    const { error } = await supabase.from('contacts').insert({
      user_id: profile.id,
      name: cName.trim(),
      phone: cPhone.trim(),
      language: cLang,
      stage: moduleId === 'Leads' ? 'lead' : 'customer',
    });
    setBusy(false);
    if (error) return onToast(error.message);
    setCName('');
    setCPhone('');
    onToast('Contact saved.');
    loadModuleData();
  }

  async function sendInboxReply(e: FormEvent) {
    e.preventDefault();
    if (!replyText.trim() || !selectedConvo) return;
    const convo = conversations.find((c) => c.id === selectedConvo);
    if (!convo?.contacts?.phone) return;
    setBusy(true);
    try {
      await apiPost('/api/whatsapp/send', {
        conversation_id: convo.id,
        contact_id: convo.contact_id,
        to_phone: convo.contacts.phone,
        body: replyText.trim(),
      });
      setReplyText('');
      onToast('Sent via WhatsApp Cloud API.');
      const { data } = await supabase
        .from('whatsapp_messages')
        .select('id,direction,body,status,created_at')
        .eq('conversation_id', selectedConvo)
        .order('created_at', { ascending: true });
      if (data) setWaMessages(data);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Send failed');
    } finally {
      setBusy(false);
    }
  }

  async function addTemplate(e: FormEvent) {
    e.preventDefault();
    if (!tName.trim() || !tBody.trim()) return;
    setBusy(true);
    const { error } = await supabase.from('templates').insert({
      user_id: profile.id,
      name: tName.trim().toLowerCase().replace(/\s+/g, '_'),
      body: tBody.trim(),
      category: 'MARKETING',
      language: 'en_US',
    });
    setBusy(false);
    if (error) return onToast(error.message);
    setTName('');
    setTBody('');
    onToast('Template saved.');
    loadModuleData();
  }

  async function addCampaign(e: FormEvent) {
    e.preventDefault();
    if (!campName.trim()) return;
    setBusy(true);
    const { error } = await supabase.from('campaigns').insert({
      user_id: profile.id,
      name: campName.trim(),
      target_tag: campTag.trim() || null,
      status: 'draft',
    });
    setBusy(false);
    if (error) return onToast(error.message);
    setCampName('');
    setCampTag('');
    onToast('Campaign created.');
    loadModuleData();
  }

  async function addAutomation(e: FormEvent) {
    e.preventDefault();
    if (!autoName.trim() || !autoKeyword.trim() || !autoReply.trim()) return;
    const kind =
      moduleId === 'Chatbot Builder'
        ? 'chatbot'
        : moduleId === 'Workflow Builder'
        ? 'workflow'
        : moduleId === 'Flows'
        ? 'flow'
        : 'automation';
    setBusy(true);
    const { error } = await supabase.from('automations').insert({
      user_id: profile.id,
      name: autoName.trim(),
      kind,
      trigger_keyword: autoKeyword.trim(),
      response_text: autoReply.trim(),
    });
    setBusy(false);
    if (error) return onToast(error.message);
    setAutoName('');
    setAutoKeyword('');
    setAutoReply('');
    onToast('Automation rule saved.');
    loadModuleData();
  }

  async function addDeal(e: FormEvent) {
    e.preventDefault();
    if (!dealTitle.trim()) return;
    setBusy(true);
    const { error } = await supabase.from('crm_deals').insert({
      user_id: profile.id,
      title: dealTitle.trim(),
      value_inr: Number(dealValue) || 0,
      stage: 'new',
    });
    setBusy(false);
    if (error) return onToast(error.message);
    setDealTitle('');
    setDealValue('');
    onToast('Deal added to pipeline.');
    loadModuleData();
  }

  async function advanceDeal(id: string, current: string) {
    const stages = ['new', 'qualified', 'proposal', 'won'];
    const next = stages[(stages.indexOf(current) + 1) % stages.length];
    await supabase.from('crm_deals').update({ stage: next }).eq('id', id);
    loadModuleData();
  }

  async function addCatalogItem(e: FormEvent) {
    e.preventDefault();
    if (!sku.trim() || !prodName.trim() || !prodPrice) return;
    setBusy(true);
    const { error } = await supabase.from('catalog_items').insert({
      user_id: profile.id,
      sku: sku.trim(),
      name: prodName.trim(),
      price_inr: Number(prodPrice),
    });
    setBusy(false);
    if (error) return onToast(error.message);
    setSku('');
    setProdName('');
    setProdPrice('');
    onToast('Catalog item added.');
    loadModuleData();
  }

  async function createPaymentLink(e: FormEvent) {
    e.preventDefault();
    if (!plTitle.trim() || !plAmount) return;
    setBusy(true);
    try {
      await apiPost('/api/razorpay/create-payment-link', {
        title: plTitle.trim(),
        amount_inr: Number(plAmount),
        customer_name: profile.full_name || profile.email,
      });
      setPlTitle('');
      setPlAmount('');
      onToast('Razorpay Payment Link created.');
      loadModuleData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Payment link failed');
    } finally {
      setBusy(false);
    }
  }

  async function addKnowledge(e: FormEvent) {
    e.preventDefault();
    if (!kbTitle.trim() || !kbContent.trim()) return;
    setBusy(true);
    const { error } = await supabase.from('knowledge_articles').insert({
      user_id: profile.id,
      title: kbTitle.trim(),
      content_en: kbContent.trim(),
    });
    setBusy(false);
    if (error) return onToast(error.message);
    setKbTitle('');
    setKbContent('');
    onToast('English knowledge article saved.');
    loadModuleData();
  }

  async function handleEnablePush() {
    setBusy(true);
    const res = await enablePushNotifications();
    setBusy(false);
    if (res.ok) {
      onToast('Push notifications enabled for this device.');
    } else {
      onToast(res.error || 'Could not enable push notifications.');
    }
  }

  async function handleTestPush() {
    setBusy(true);
    try {
      const res = await apiPost<{ sent: number }>('/api/notifications/send-test', {});
      onToast(
        res.sent > 0
          ? `Sent ${res.sent} push notification.`
          : 'Push alerts registered for this device.'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Push dispatch failed');
    } finally {
      setBusy(false);
    }
  }
  const inputCls =
    'px-4 py-2.5 text-sm rounded-2xl border border-violet-100 dark:border-violet-900/50 bg-[#faf8ff] dark:bg-[#1e1a36] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#7c3aed]';
  const primaryBtnCls =
    'px-5 py-2.5 rounded-2xl wbc-btn-primary text-sm font-semibold cursor-pointer disabled:opacity-50';

  const filteredConversations = conversations.filter((c) => {
    if (inboxFilter === 'all') return true;
    if (inboxFilter === 'open') return c.status !== 'closed';
    return c.status === 'closed';
  });

  const activeThread = conversations.find((c) => c.id === selectedConvo) || null;

  return (
    <div className="space-y-5">
      {/* Lavender Header */}
      <div className="wbc-hero-wash rounded-[24px] p-4 sm:p-5 flex items-center justify-between gap-4 text-white shadow-sm">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl wbc-glass text-xs font-bold text-white hover:bg-white/30 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back</span>
        </button>
        <h2 className="text-base sm:text-lg font-extrabold tracking-tight truncate">
          {moduleId}
        </h2>
      </div>

      {loading ? (
        <div className="wbc-card p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-[#7c3aed]" />
          <span>Loading {moduleId}...</span>
        </div>
      ) : (
        <>
          {(moduleId === 'Dashboard' || moduleId === 'Analytics') && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                {[
                  { label: 'Contacts', value: counts.contacts, tone: 'wbc-card text-[#6d28d9]' },
                  { label: 'Conversations', value: counts.conversations, tone: 'wbc-card text-[#7c3aed]' },
                  { label: 'Campaigns', value: counts.campaigns, tone: 'wbc-card text-[#9333ea]' },
                  { label: 'Active Deals', value: counts.deals, tone: 'wbc-card' },
                  { label: 'Templates', value: counts.templates, tone: 'wbc-card' },
                  { label: 'Automations', value: counts.automations, tone: 'wbc-card' },
                  { label: 'Payment Links', value: counts.paymentLinks, tone: 'wbc-card' },
                  { label: 'Storage Used (GB)', value: storage.usedGb.toFixed(2), tone: 'wbc-card' },
                ].map((stat) => (
                  <div key={stat.label} className={`${stat.tone} p-5`}>
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">{stat.label}</div>
                    <div className="mt-2 text-2xl font-extrabold font-mono-num text-[#18132a] dark:text-white">
                      {stat.value}
                    </div>
                  </div>
                ))}
              </div>
              <div className="wbc-card p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    WhatsApp Business Cloud Connection
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {waAccounts.length > 0
                      ? `Connected: ${waAccounts[0].business_name || waAccounts[0].display_phone || waAccounts[0].phone_number_id}`
                      : 'No WhatsApp Business phone number connected yet.'}
                  </p>
                </div>
                <button
                  onClick={() => onGoToTab('My Plan')}
                  className={primaryBtnCls}
                >
                  Manage Plan &amp; Vault
                </button>
              </div>
            </div>
          )}

          {/* Clean White Conversation Feed + Royal Violet Thread View */}
          {(moduleId === 'Shared Inbox' || moduleId === 'Instagram' || moduleId === 'Voice / Calling') && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-[#f3eefe] dark:bg-[#1d1836] border border-violet-200/70 dark:border-violet-800/40">
                  {(
                    [
                      { id: 'all', label: 'All', count: conversations.length },
                      {
                        id: 'open',
                        label: 'Open',
                        count: conversations.filter((c) => c.status !== 'closed').length,
                      },
                      {
                        id: 'closed',
                        label: 'Closed',
                        count: conversations.filter((c) => c.status === 'closed').length,
                      },
                    ] as const
                  ).map((seg) => {
                    const active = inboxFilter === seg.id;
                    return (
                      <button
                        key={seg.id}
                        type="button"
                        onClick={() => setInboxFilter(seg.id)}
                        className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                          active
                            ? 'bg-[#7c3aed] text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-[#6d28d9]'
                        }`}
                      >
                        <span>{seg.label}</span>
                        <span className="text-[11px] font-mono-num opacity-80">
                          ({seg.count})
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-5 wbc-card overflow-hidden divide-y divide-violet-100/70 dark:divide-violet-900/40 max-h-[540px] overflow-y-auto">
                  {filteredConversations.length === 0 ? (
                    <div className="p-6 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      No WhatsApp conversations in this filter yet. Start a new chat from your Inbox or register your WhatsApp number first.
                    </div>
                  ) : (
                    filteredConversations.map((c, idx) => {
                      const name = c.contacts?.name || c.contacts?.phone || 'Customer';
                      const phone = c.contacts?.phone || 'WhatsApp';
                      const isSelected = selectedConvo === c.id;
                      const tones = [
                        'bg-[#f3eefe] text-[#6d28d9]',
                        'bg-[#e8f0fe] text-[#4338ca]',
                        'bg-[#e6f9ef] text-[#059669]',
                        'bg-[#fce7f3] text-[#be185d]',
                      ];
                      const timeStr = new Date(c.last_message_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      });

                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setSelectedConvo(c.id)}
                          className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                            isSelected
                              ? 'bg-[#f3eefe]/90 dark:bg-violet-950/50'
                              : 'hover:bg-violet-50/40 dark:hover:bg-violet-950/20'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                                tones[idx % tones.length]
                              }`}
                            >
                              {getInitials(name)}
                            </div>
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-[#18132a] dark:text-white truncate">
                                {name}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                {c.last_preview || phone}
                              </div>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-[11px] font-mono-num text-slate-400">{timeStr}</div>
                            <div className="text-[10px] font-bold text-[#7c3aed] dark:text-violet-300 mt-0.5">
                              {c.status === 'closed' ? 'Closed' : 'Open'}
                            </div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>

                {/* Live Conversation Thread Panel */}
                <div className="lg:col-span-7 wbc-card flex flex-col h-[540px] overflow-hidden">
                  <div className="px-5 py-4 border-b border-violet-100 dark:border-violet-900/40 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#6d28d9] to-[#8b5cf6] text-white flex items-center justify-center text-xs font-bold shrink-0">
                        {activeThread
                          ? getInitials(activeThread.contacts?.name || activeThread.contacts?.phone || 'WA')
                          : 'WA'}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#18132a] dark:text-white truncate">
                          {activeThread
                            ? activeThread.contacts?.name || activeThread.contacts?.phone || 'Customer'
                            : 'Select a conversation'}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                          {activeThread?.contacts?.phone || 'WhatsApp Cloud Thread'}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-[#faf8ff] dark:bg-[#100d1f]">
                    {waMessages.length === 0 ? (
                      <div className="text-center py-20 text-xs text-slate-400">
                        <MessageSquare className="w-7 h-7 mx-auto mb-2 opacity-60" />
                        Select a conversation to view WhatsApp messages.
                      </div>
                    ) : (
                      waMessages.map((m) => (
                        <div
                          key={m.id}
                          className={`flex ${m.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-sm shadow-xs ${
                              m.direction === 'outbound'
                                ? 'bg-[#7c3aed] text-white'
                                : 'bg-white dark:bg-[#1b1733] text-slate-900 dark:text-slate-100 border border-violet-100 dark:border-violet-800/40'
                            }`}
                          >
                            <div>{m.body}</div>
                            <div
                              className={`mt-1 text-[10px] font-mono-num ${
                                m.direction === 'outbound' ? 'text-white/70' : 'text-slate-400'
                              }`}
                            >
                              {new Date(m.created_at).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <form
                    onSubmit={sendInboxReply}
                    className="p-3.5 border-t border-violet-100 dark:border-violet-900/40 bg-white dark:bg-[#161329] flex gap-2.5"
                  >
                    <input
                      type="text"
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Reply via Meta Cloud API..."
                      className={`flex-1 ${inputCls}`}
                    />
                    <button
                      type="submit"
                      disabled={busy || !selectedConvo || !replyText.trim()}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-2xl wbc-btn-primary text-xs font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Send</span>
                    </button>
                  </form>
                </div>
              </div>
            </div>
          )}

          {(moduleId === 'Contacts' || moduleId === 'Leads') && (
            <div className="space-y-4">
              <form
                onSubmit={addContact}
                className="wbc-card p-5 grid grid-cols-1 sm:grid-cols-4 gap-3"
              >
                <input
                  value={cName}
                  onChange={(e) => setCName(e.target.value)}
                  placeholder="Full name"
                  required
                  className={inputCls}
                />
                <input
                  value={cPhone}
                  onChange={(e) => setCPhone(e.target.value)}
                  placeholder="Phone (e.g. 919876543210)"
                  required
                  className={`${inputCls} font-mono-num`}
                />
                <select
                  value={cLang}
                  onChange={(e) => setCLang(e.target.value)}
                  className={inputCls}
                >
                  <option value="en">English</option>
                  <option value="hi">Hindi</option>
                  <option value="ta">Tamil</option>
                  <option value="es">Spanish</option>
                </select>
                <button
                  type="submit"
                  disabled={busy}
                  className={`inline-flex items-center justify-center gap-1.5 ${primaryBtnCls}`}
                >
                  <Plus className="w-4 h-4" />
                  <span>Add contact</span>
                </button>
              </form>

              <div className="wbc-card overflow-hidden">
                {contacts.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    No contacts yet. Add your first opted-in WhatsApp contact above.
                  </div>
                ) : (
                  <div className="divide-y divide-violet-100/70 dark:divide-violet-900/40">
                    {contacts.map((c) => (
                      <div key={c.id} className="px-5 py-3.5 flex items-center justify-between gap-4 text-sm">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-full bg-[#e6f9ef] dark:bg-emerald-950/50 text-[#059669] dark:text-emerald-300 flex items-center justify-center text-xs font-bold shrink-0">
                            {getInitials(c.name)}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 dark:text-slate-100 truncate">{c.name}</div>
                            <div className="text-xs font-mono-num text-slate-500">{c.phone}</div>
                          </div>
                        </div>
                        <div className="text-xs font-medium text-slate-500 shrink-0">
                          {c.stage} · {c.language} · {c.opted_in ? 'Opted in' : 'Opted out'}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {moduleId === 'Templates' && (
            <div className="space-y-4">
              <form
                onSubmit={addTemplate}
                className="wbc-card p-5 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    value={tName}
                    onChange={(e) => setTName(e.target.value)}
                    placeholder="Template name (e.g. order_confirmation)"
                    required
                    className={inputCls}
                  />
                  <button type="submit" disabled={busy} className={primaryBtnCls}>
                    Create template
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={tBody}
                  onChange={(e) => setTBody(e.target.value)}
                  placeholder="Hello {{1}}, your order #{{2}} is confirmed."
                  required
                  className={`w-full ${inputCls}`}
                />
              </form>
              <div className="wbc-card divide-y divide-violet-100/70 dark:divide-violet-900/40">
                {templates.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">No templates created yet.</div>
                ) : (
                  templates.map((t) => (
                    <div key={t.id} className="p-4 sm:p-5 flex items-start justify-between gap-4">
                      <div>
                        <div className="font-mono-num text-sm font-bold text-slate-900 dark:text-slate-100">
                          {t.name}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{t.body}</p>
                      </div>
                      <span className="text-xs font-semibold text-slate-500 shrink-0">
                        {t.category} · {t.status}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {moduleId === 'Campaigns' && (
            <div className="space-y-4">
              <form
                onSubmit={addCampaign}
                className="wbc-card p-5 grid grid-cols-1 sm:grid-cols-3 gap-3"
              >
                <input
                  value={campName}
                  onChange={(e) => setCampName(e.target.value)}
                  placeholder="Campaign name"
                  required
                  className={inputCls}
                />
                <input
                  value={campTag}
                  onChange={(e) => setCampTag(e.target.value)}
                  placeholder="Target contact tag (optional)"
                  className={inputCls}
                />
                <button type="submit" disabled={busy} className={primaryBtnCls}>
                  Create campaign
                </button>
              </form>
              <div className="wbc-card divide-y divide-violet-100/70 dark:divide-violet-900/40">
                {campaigns.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">No campaigns created yet.</div>
                ) : (
                  campaigns.map((c) => (
                    <div key={c.id} className="p-4 sm:p-5 flex items-center justify-between text-sm">
                      <span className="font-bold text-slate-900 dark:text-slate-100">{c.name}</span>
                      <span className="text-xs font-mono-num text-slate-500">
                        {c.status} · Sent {c.sent_count}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {['Automation', 'Chatbot Builder', 'Workflow Builder', 'Flows'].includes(moduleId) && (
            <div className="space-y-4">
              <form
                onSubmit={addAutomation}
                className="wbc-card p-5 grid grid-cols-1 sm:grid-cols-4 gap-3"
              >
                <input
                  value={autoName}
                  onChange={(e) => setAutoName(e.target.value)}
                  placeholder="Rule name"
                  required
                  className={inputCls}
                />
                <input
                  value={autoKeyword}
                  onChange={(e) => setAutoKeyword(e.target.value)}
                  placeholder="Trigger keyword (e.g. price)"
                  required
                  className={inputCls}
                />
                <input
                  value={autoReply}
                  onChange={(e) => setAutoReply(e.target.value)}
                  placeholder="Automated WhatsApp reply"
                  required
                  className={inputCls}
                />
                <button
                  type="submit"
                  disabled={busy}
                  className={`inline-flex items-center justify-center gap-1.5 ${primaryBtnCls}`}
                >
                  <Bot className="w-4 h-4" />
                  <span>Save rule</span>
                </button>
              </form>
              <div className="wbc-card divide-y divide-violet-100/70 dark:divide-violet-900/40">
                {automations.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">No automation rules yet.</div>
                ) : (
                  automations.map((a) => (
                    <div key={a.id} className="p-4 sm:p-5 flex items-center justify-between gap-4 text-sm">
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          {a.name} · Keyword: <span className="font-mono-num">{a.trigger_keyword}</span>
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">{a.response_text}</div>
                      </div>
                      <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                        {a.enabled ? 'Active' : 'Paused'}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {(moduleId === 'Sales CRM' || moduleId === 'Pipeline') && (
            <div className="space-y-4">
              <form
                onSubmit={addDeal}
                className="wbc-card p-5 grid grid-cols-1 sm:grid-cols-3 gap-3"
              >
                <input
                  value={dealTitle}
                  onChange={(e) => setDealTitle(e.target.value)}
                  placeholder="Deal title"
                  required
                  className={inputCls}
                />
                <input
                  type="number"
                  value={dealValue}
                  onChange={(e) => setDealValue(e.target.value)}
                  placeholder="Value (INR)"
                  className={`${inputCls} font-mono-num`}
                />
                <button type="submit" disabled={busy} className={primaryBtnCls}>
                  Add deal
                </button>
              </form>
              <div className="wbc-card divide-y divide-violet-100/70 dark:divide-violet-900/40">
                {deals.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">No CRM deals yet.</div>
                ) : (
                  deals.map((d) => (
                    <div key={d.id} className="p-4 sm:p-5 flex items-center justify-between gap-4 text-sm">
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100">{d.title}</div>
                        <div className="text-xs font-mono-num text-slate-500 mt-0.5">
                          ₹{Number(d.value_inr).toLocaleString('en-IN')} · Stage: {d.stage}
                        </div>
                      </div>
                      <button
                        onClick={() => advanceDeal(d.id, d.stage)}
                        className="px-3.5 py-1.5 rounded-xl border border-violet-200/80 dark:border-violet-800/50 text-xs font-semibold text-[#6d28d9] dark:text-violet-300 hover:bg-[#f3eefe] dark:hover:bg-violet-950/40 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Advance stage
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {(moduleId === 'Catalog' || moduleId === 'Orders') && (
            <div className="space-y-4">
              {moduleId === 'Catalog' && (
                <form
                  onSubmit={addCatalogItem}
                  className="wbc-card p-5 grid grid-cols-1 sm:grid-cols-4 gap-3"
                >
                  <input
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    placeholder="SKU"
                    required
                    className={`${inputCls} font-mono-num`}
                  />
                  <input
                    value={prodName}
                    onChange={(e) => setProdName(e.target.value)}
                    placeholder="Product name"
                    required
                    className={inputCls}
                  />
                  <input
                    type="number"
                    value={prodPrice}
                    onChange={(e) => setProdPrice(e.target.value)}
                    placeholder="Price (INR)"
                    required
                    className={`${inputCls} font-mono-num`}
                  />
                  <button type="submit" disabled={busy} className={primaryBtnCls}>
                    Add item
                  </button>
                </form>
              )}
              <div className="wbc-card divide-y divide-violet-100/70 dark:divide-violet-900/40">
                {moduleId === 'Catalog' ? (
                  catalog.length === 0 ? (
                    <div className="p-8 text-center text-sm text-slate-500">No catalog products yet.</div>
                  ) : (
                    catalog.map((item) => (
                      <div key={item.id} className="p-4 sm:p-5 flex items-center justify-between text-sm">
                        <span>
                          <span className="font-mono-num text-xs text-slate-400 mr-2">{item.sku}</span>
                          <span className="font-bold text-slate-900 dark:text-slate-100">{item.name}</span>
                        </span>
                        <span className="font-mono-num font-bold">
                          ₹{Number(item.price_inr).toLocaleString('en-IN')}
                        </span>
                      </div>
                    ))
                  )
                ) : orders.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">No WhatsApp orders recorded yet.</div>
                ) : (
                  orders.map((o) => (
                    <div key={o.id} className="p-4 sm:p-5 flex items-center justify-between text-sm">
                      <span className="font-mono-num font-bold">
                        ₹{Number(o.total_inr).toLocaleString('en-IN')}
                      </span>
                      <span className="text-xs font-semibold text-slate-500">{o.status}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {moduleId === 'Payment Links' && (
            <div className="space-y-4">
              <form
                onSubmit={createPaymentLink}
                className="wbc-card p-5 grid grid-cols-1 sm:grid-cols-3 gap-3"
              >
                <input
                  value={plTitle}
                  onChange={(e) => setPlTitle(e.target.value)}
                  placeholder="Invoice / link description"
                  required
                  className={inputCls}
                />
                <input
                  type="number"
                  min={1}
                  value={plAmount}
                  onChange={(e) => setPlAmount(e.target.value)}
                  placeholder="Amount (INR)"
                  required
                  className={`${inputCls} font-mono-num`}
                />
                <button type="submit" disabled={busy} className={primaryBtnCls}>
                  Create Razorpay Link
                </button>
              </form>
              <div className="wbc-card divide-y divide-violet-100/70 dark:divide-violet-900/40">
                {paymentLinks.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">No payment links generated yet.</div>
                ) : (
                  paymentLinks.map((p) => (
                    <div key={p.id} className="p-4 sm:p-5 flex items-center justify-between gap-4 text-sm">
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100">{p.title}</div>
                        <div className="text-xs font-mono-num text-slate-500 mt-0.5">
                          ₹{Number(p.amount_inr).toLocaleString('en-IN')} · {p.status}
                        </div>
                      </div>
                      {p.short_url && (
                        <a
                          href={p.short_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#7c3aed] dark:text-violet-400 hover:underline whitespace-nowrap shrink-0"
                        >
                          <span>Open link</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {moduleId === 'Knowledge Base' && (
            <div className="space-y-4">
              <form
                onSubmit={addKnowledge}
                className="wbc-card p-5 space-y-3"
              >
                <input
                  value={kbTitle}
                  onChange={(e) => setKbTitle(e.target.value)}
                  placeholder="Article title (English only)"
                  required
                  className={`w-full ${inputCls}`}
                />
                <textarea
                  rows={3}
                  value={kbContent}
                  onChange={(e) => setKbContent(e.target.value)}
                  placeholder="Write product FAQs, shipping rules, or return policy in English..."
                  required
                  className={`w-full ${inputCls}`}
                />
                <button type="submit" disabled={busy} className={primaryBtnCls}>
                  Save English Knowledge Article
                </button>
              </form>
              <div className="wbc-card divide-y divide-violet-100/70 dark:divide-violet-900/40">
                {articles.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">No training articles yet.</div>
                ) : (
                  articles.map((a) => (
                    <div key={a.id} className="p-4 sm:p-5">
                      <div className="font-bold text-sm text-slate-900 dark:text-slate-100">{a.title}</div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{a.content_en}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {moduleId === 'WhatsApp Account' && (
            <WhatsAppOnboardingView
              profile={profile}
              onToast={onToast}
              onConnected={loadModuleData}
              onOpenInbox={() => onGoToTab('Inbox')}
            />
          )}

          {moduleId === 'Notifications' && (
            <div className="wbc-card p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[#f3eefe] dark:bg-violet-950/60 flex items-center justify-center text-[#7c3aed] dark:text-violet-300">
                  <Bell className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#18132a] dark:text-white">
                    Push Notifications
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Browser push alerts for incoming WhatsApp &amp; workspace activity
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-3">
                <button onClick={handleEnablePush} disabled={busy} className={primaryBtnCls}>
                  Enable Browser Push Alerts
                </button>
                <button
                  onClick={handleTestPush}
                  disabled={busy}
                  className="px-4 py-2.5 rounded-2xl border border-violet-200/80 dark:border-violet-800/50 text-sm font-semibold text-[#6d28d9] dark:text-violet-300 hover:bg-[#f3eefe] dark:hover:bg-violet-950/40 cursor-pointer"
                >
                  Send Test Push
                </button>
              </div>
            </div>
          )}

          {moduleId === 'Click-to-WhatsApp' && (
            <div className="wbc-card p-6 space-y-4">
              <div className="flex items-center gap-2.5 text-base font-bold text-[#18132a] dark:text-white">
                <div className="w-9 h-9 rounded-full bg-[#e6f9ef] dark:bg-emerald-950/50 flex items-center justify-center text-[#059669] dark:text-emerald-300">
                  <Link2 className="w-4 h-4" />
                </div>
                <span>Click-to-WhatsApp Link Generator</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  value={waMePhone}
                  onChange={(e) => setWaMePhone(e.target.value)}
                  placeholder="Business WhatsApp number with country code"
                  className={`${inputCls} font-mono-num`}
                />
                <input
                  value={waMeText}
                  onChange={(e) => setWaMeText(e.target.value)}
                  placeholder="Pre-filled greeting message"
                  className={inputCls}
                />
              </div>
              {waMePhone.replace(/\D/g, '') && (
                <div className="p-3.5 rounded-2xl bg-[#faf8ff] dark:bg-[#1e1a36] border border-violet-200/70 dark:border-violet-800/40 font-mono text-xs break-all text-[#18132a] dark:text-slate-100">
                  {`https://wa.me/${waMePhone.replace(/\D/g, '')}?text=${encodeURIComponent(waMeText)}`}
                </div>
              )}
            </div>
          )}

          {moduleId === 'Team' && (
            <div className="wbc-card p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[#f3eefe] dark:bg-violet-950/60 text-[#6d28d9] dark:text-violet-300 flex items-center justify-center">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#18132a] dark:text-white">
                    Workspace Team
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Active workspace member &amp; Shared Inbox access
                  </p>
                </div>
              </div>
              <div className="rounded-2xl border border-violet-200/70 dark:border-violet-800/40 bg-[#faf8ff] dark:bg-[#1e1a36] p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-[#18132a] dark:text-white">
                    {profile.full_name || profile.email}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">{profile.email}</div>
                </div>
                <span className="text-xs font-bold text-[#059669] dark:text-emerald-400 whitespace-nowrap shrink-0">
                  Workspace Owner
                </span>
              </div>
            </div>
          )}

          {moduleId === 'Security' && (
            <div className="wbc-card p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[#f3eefe] dark:bg-violet-950/60 text-[#6d28d9] dark:text-violet-300 flex items-center justify-center">
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#18132a] dark:text-white">
                    Privacy &amp; Data Protection
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Encrypted credential vault and workspace data isolation
                  </p>
                </div>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Your WhatsApp Business credentials, customer contacts, and message history are strictly isolated to your workspace account and protected with encryption at rest.
              </p>
                <button
                type="button"
                onClick={() => onGoToTab('Terms')}
                className={primaryBtnCls}
              >
                View Privacy &amp; Terms
              </button>
            </div>
          )}

          {moduleId === 'Quick Replies' && (
            <QuickRepliesView
              profile={profile}
              onToast={onToast}
              onUseQuickReply={onUseQuickReply}
            />
          )}

          {moduleId === 'Settings' && (
            <div className="space-y-4">
              <div className="wbc-card p-5 sm:p-6">
                <h3 className="text-base font-extrabold text-[#18132a] dark:text-white">
                  Workspace Settings
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Configure Quick Replies, connected WhatsApp Business numbers, notifications, and privacy.
                </p>
              </div>
              <div className="wbc-card overflow-hidden divide-y divide-violet-100/70 dark:divide-violet-900/40">
                {[
                  {
                    id: 'Quick Replies',
                    title: 'Quick Replies',
                    desc: 'Save frequently used messages, shortcuts, and media attachments',
                    icon: <MessageSquareText className="w-5 h-5" />,
                    tone: 'bg-[#f3eefe] dark:bg-violet-950/60 text-[#7c3aed] dark:text-violet-300',
                  },
                  {
                    id: 'WhatsApp Account',
                    title: 'WhatsApp Number (WABA)',
                    desc: 'Connect and monitor your Meta WhatsApp Cloud API number',
                    icon: <Smartphone className="w-5 h-5" />,
                    tone: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-300',
                  },
                  {
                    id: 'Team',
                    title: 'Team & Users',
                    desc: 'Workspace owner and Shared Inbox access',
                    icon: <Users className="w-5 h-5" />,
                    tone: 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300',
                  },
                  {
                    id: 'Notifications',
                    title: 'Notifications',
                    desc: 'Manage browser push alerts for live WhatsApp replies',
                    icon: <Bell className="w-5 h-5" />,
                    tone: 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-300',
                  },
                  {
                    id: 'Security',
                    title: 'Privacy & Security',
                    desc: 'Workspace isolation, retention, and encrypted credentials',
                    icon: <Shield className="w-5 h-5" />,
                    tone: 'bg-slate-100 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200',
                  },
                ].map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => onSelectModule(row.id)}
                    className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-violet-50/50 dark:hover:bg-violet-950/30 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${row.tone}`}
                      >
                        {row.icon}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#18132a] dark:text-white truncate">
                          {row.title}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {row.desc}
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
