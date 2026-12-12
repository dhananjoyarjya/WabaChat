import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Bell,
  Bot,
  Briefcase,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  FolderOpen,
  Link2,
  Loader2,
  Megaphone,
  MessageCircle,
  MessageSquare,
  Plus,
  Search,
  Send,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Users,
  Webhook,
  Zap,
} from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { WORKSPACE_MODULES } from '../lib/constants';
import { enablePushNotifications } from '../lib/firebaseMessaging';
import { supabase } from '../lib/supabase';
import type { HealthStatus, Profile, StorageState, Subscription } from '../types';

interface WorkspaceModulesViewProps {
  profile: Profile;
  subscription: Subscription | null;
  storage: StorageState;
  onToast: (msg: string) => void;
  onGoToTab: (tab: string) => void;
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
        icon: <Webhook className="w-4 h-4" />,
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
}: WorkspaceModulesViewProps) {
  const [activeModule, setActiveModule] = useState<string | null>(null);
  const [initialConvoId, setInitialConvoId] = useState<string | null>(null);
  const [category, setCategory] = useState<CategoryFilter>('All');
  const [showFilters, setShowFilters] = useState(false);
  const [search, setSearch] = useState('');

  // Live Hub preview state from Supabase
  const [hubLoading, setHubLoading] = useState(true);
  const [hubCounts, setHubCounts] = useState({
    conversations: 0,
    contacts: 0,
    campaigns: 0,
    waConnected: 0,
  });
  const [recentConvos, setRecentConvos] = useState<HubPreviewConvo[]>([]);

  useEffect(() => {
    let mounted = true;
    async function loadHubSummary() {
      setHubLoading(true);
      const [convRes, contactCountRes, campCountRes, waCountRes] = await Promise.all([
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
          .select('id', { count: 'exact', head: true })
          .eq('user_id', profile.id),
      ]);

      if (!mounted) return;
      const convoList = (convRes.data || []) as unknown as HubPreviewConvo[];
      setRecentConvos(convoList);
      setHubCounts({
        conversations: convoList.length,
        contacts: contactCountRes.count || 0,
        campaigns: campCountRes.count || 0,
        waConnected: waCountRes.count || 0,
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
        onToast={onToast}
        onGoToTab={onGoToTab}
      />
    );
  }

  const displayName = profile.full_name || profile.email.split('@')[0];

  return (
    <div className="space-y-6">
      {/* Atmospheric Lavender-Periwinkle Hub Hero (Inspired by Reference Screen 1) */}
      <section className="wbc-hero-wash rounded-[28px] p-5 sm:p-7 shadow-[0_18px_40px_-20px_rgba(92,98,216,0.45)] space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-full bg-[#111318] text-white flex items-center justify-center text-sm font-bold shadow-sm ring-2 ring-white/40">
              {getInitials(displayName)}
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                {displayName}
              </h1>
              <p className="text-xs text-white/80 font-medium">
                {profile.email}
              </p>
            </div>
          </div>

          <button
            onClick={() => onGoToTab('My Plan')}
            className="wbc-glass px-3.5 py-2 rounded-full text-xs font-semibold text-white hover:bg-white/30 transition-colors cursor-pointer"
          >
            Vault {storage.usedGb.toFixed(2)} / {storage.totalGb} GB
          </button>
        </div>

        {/* Frosted Search Bar + Filter Circle Button */}
        <div className="flex items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-white/85 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search modules, inbox, CRM..."
              className="w-full wbc-glass pl-11 pr-4 py-3 rounded-full text-sm text-white placeholder:text-white/75 focus:outline-none focus:ring-2 focus:ring-white/60"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-label="Toggle module category filters"
            className={`w-11 h-11 rounded-full wbc-glass flex items-center justify-center text-white shrink-0 transition-transform active:scale-95 cursor-pointer ${
              showFilters || category !== 'All' ? 'ring-2 ring-white/80' : ''
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </div>

        {/* 3 Pastel Highlight Tiles (Inbox / Contacts / Campaigns — 100% Live Counts) */}
        <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
          <button
            type="button"
            onClick={() => setActiveModule('Shared Inbox')}
            className="wbc-tile-apricot rounded-[22px] p-3.5 sm:p-5 text-left relative overflow-hidden min-h-[104px] sm:min-h-[124px] flex flex-col justify-between shadow-sm hover:scale-[1.01] transition-transform cursor-pointer"
          >
            <div>
              <div className="text-sm sm:text-base font-bold text-[#111318]">Inbox</div>
              <div className="text-[11px] sm:text-xs font-semibold text-slate-600 font-mono-num mt-0.5">
                {hubCounts.conversations} Threads
              </div>
            </div>
            <div className="self-end w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#e6612d] text-white flex items-center justify-center shadow-xs">
              <Zap className="w-4 h-4" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveModule('Contacts')}
            className="wbc-tile-mint rounded-[22px] p-3.5 sm:p-5 text-left relative overflow-hidden min-h-[104px] sm:min-h-[124px] flex flex-col justify-between shadow-sm hover:scale-[1.01] transition-transform cursor-pointer"
          >
            <div>
              <div className="text-sm sm:text-base font-bold text-[#111318]">Contacts</div>
              <div className="text-[11px] sm:text-xs font-semibold text-slate-600 font-mono-num mt-0.5">
                {hubCounts.contacts} Saved
              </div>
            </div>
            <div className="self-end w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#159950] text-white flex items-center justify-center shadow-xs">
              <FolderOpen className="w-4 h-4" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveModule('Campaigns')}
            className="wbc-tile-lavender rounded-[22px] p-3.5 sm:p-5 text-left relative overflow-hidden min-h-[104px] sm:min-h-[124px] flex flex-col justify-between shadow-sm hover:scale-[1.01] transition-transform cursor-pointer"
          >
            <div>
              <div className="text-sm sm:text-base font-bold text-[#111318]">Campaigns</div>
              <div className="text-[11px] sm:text-xs font-semibold text-slate-600 font-mono-num mt-0.5">
                {hubCounts.campaigns} Runs
              </div>
            </div>
            <div className="self-end w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#8b5cf6] text-white flex items-center justify-center shadow-xs">
              <Megaphone className="w-4 h-4" />
            </div>
          </button>
        </div>
      </section>

      {/* Optional Category Filter Strip */}
      {(showFilters || category !== 'All') && (
        <div className="flex items-center gap-1.5 p-1.5 wbc-card rounded-full overflow-x-auto no-scrollbar">
          {(['All', 'Messaging', 'Automation', 'Commerce', 'Platform'] as CategoryFilter[]).map(
            (cat) => (
              <button
                key={cat}
                onClick={() => setCategory(cat)}
                className={`px-4 py-2 text-xs font-semibold rounded-full whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  category === cat
                    ? 'bg-[#111318] text-white dark:bg-white dark:text-[#111318] shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-[#111318] dark:hover:text-white'
                }`}
              >
                {cat}
              </button>
            )
          )}
        </div>
      )}

      {/* Split Desktop Overview: Live WhatsApp Chats + Quick Channel Connect */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Unread WhatsApp Chats
            </h2>
            <button
              type="button"
              onClick={() => setActiveModule('Shared Inbox')}
              className="text-xs font-semibold text-[#6e73e8] hover:underline cursor-pointer"
            >
              Open Apple Inbox
            </button>
          </div>

          <div className="wbc-card overflow-hidden divide-y divide-slate-100 dark:divide-slate-800/80">
            {hubLoading ? (
              <div className="p-5 flex items-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-[#6e73e8]" />
                <span>Syncing WhatsApp conversations...</span>
              </div>
            ) : recentConvos.length === 0 ? (
              <div className="p-5 text-sm text-slate-500 dark:text-slate-400">
                No inbound WhatsApp messages yet. Connect your Meta Cloud API number below to receive live customer messages.
              </div>
            ) : (
              recentConvos.map((convo, index) => {
                const name = convo.contacts?.name || convo.contacts?.phone || 'Customer';
                const avatarTones = [
                  'bg-[#ffe3dc] text-[#c84321]',
                  'bg-[#e2ecff] text-[#3a5cd4]',
                  'bg-[#dcf7e8] text-[#117a41]',
                  'bg-[#f1e5ff] text-[#7338c9]',
                ];
                return (
                  <button
                    key={convo.id}
                    type="button"
                    onClick={() => {
                      setInitialConvoId(convo.id);
                      setActiveModule('Shared Inbox');
                    }}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-3.5 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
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
                        <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {convo.last_preview || 'Tap to view WhatsApp thread'}
                        </div>
                      </div>
                    </div>
                    <div className="w-7 h-7 rounded-full bg-[#111318] dark:bg-white text-white dark:text-[#111318] text-[11px] font-bold font-mono-num flex items-center justify-center shrink-0">
                      <ChevronRight className="w-3.5 h-3.5" />
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Channel & Quick Actions Column */}
        <div className="lg:col-span-5 space-y-2.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1">
            Channels & Quick Actions
          </h2>

          <div className="space-y-3">
            <button
              type="button"
              onClick={() => setActiveModule('WhatsApp Account')}
              className="w-full wbc-card px-5 py-4 flex items-center justify-between gap-3 hover:border-[#6e73e8]/50 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[#f2f3f8] dark:bg-slate-800 flex items-center justify-center text-[#111318] dark:text-white">
                  <Plus className="w-4 h-4" />
                </div>
                <div className="text-left">
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    {hubCounts.waConnected > 0 ? 'Manage WhatsApp Channel' : 'Connect WhatsApp Channel'}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {hubCounts.waConnected > 0
                      ? `${hubCounts.waConnected} Meta Cloud number active`
                      : 'Link WABA ID & Phone Number ID'}
                  </div>
                </div>
              </div>
              <span className="w-7 h-7 rounded-full bg-[#111318] dark:bg-white text-white dark:text-[#111318] text-xs font-bold font-mono-num flex items-center justify-center shrink-0">
                {hubCounts.waConnected}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onGoToTab('Chat with Us')}
              className="w-full wbc-card px-5 py-4 flex items-center justify-between gap-3 hover:border-[#6e73e8]/50 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full wbc-tile-lavender flex items-center justify-center text-[#7c3aed]">
                  <MessageSquare className="w-4 h-4" />
                </div>
                <div className="text-left">
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    Live Support Desk
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Chat directly with a WabaChat specialist
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </button>
          </div>
        </div>
      </div>

      {/* 26 Workspace Modules Grid */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Workspace Modules ({filteredModules.length})
          </h2>
          {category !== 'All' && (
            <button
              type="button"
              onClick={() => setCategory('All')}
              className="text-xs font-semibold text-[#6e73e8] hover:underline cursor-pointer"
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
                className="text-left wbc-card hover:border-[#6e73e8]/50 p-4 sm:p-5 transition-all hover:-translate-y-0.5 cursor-pointer group flex items-start justify-between gap-3"
              >
                <div className="min-w-0 space-y-2">
                  <div className={`w-9 h-9 rounded-full flex items-center justify-center ${style.bg}`}>
                    {style.icon}
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-[#6e73e8] transition-colors truncate">
                      {mod.name}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                      {mod.subtitle}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-[#6e73e8] shrink-0 mt-1 transition-colors" />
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
  onToast: (msg: string) => void;
  onGoToTab: (tab: string) => void;
}

function ModuleDetailWorkspace({
  moduleId,
  initialConvoId,
  profile,
  storage,
  onBack,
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
  const [webhooks, setWebhooks] = useState<Array<{ id: string; url: string; events: string[]; enabled: boolean }>>([]);
  const [health, setHealth] = useState<HealthStatus | null>(null);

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

  const [wabaId, setWabaId] = useState('');
  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [waToken, setWaToken] = useState('');

  const [whUrl, setWhUrl] = useState('');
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
        whRes,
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
        supabase.from('webhook_endpoints').select('id,url,events,enabled').eq('user_id', profile.id).order('created_at', { ascending: false }),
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
      setWebhooks((whRes.data || []) as typeof webhooks);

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

      if (['Integrations', 'API & Webhooks', 'WhatsApp Account', 'Dashboard'].includes(moduleId)) {
        apiGet<HealthStatus>('/api/health').then(setHealth).catch(() => {});
      }
    } finally {
      setLoading(false);
    }
  }, [moduleId, profile.id, selectedConvo]);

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

  async function connectWhatsapp(e: FormEvent) {
    e.preventDefault();
    if (!wabaId.trim() || !phoneNumberId.trim() || !waToken.trim()) return;
    setBusy(true);
    try {
      await apiPost('/api/whatsapp/connect', {
        waba_id: wabaId.trim(),
        phone_number_id: phoneNumberId.trim(),
        access_token: waToken.trim(),
      });
      setWabaId('');
      setPhoneNumberId('');
      setWaToken('');
      onToast('Meta WhatsApp Cloud API connected.');
      loadModuleData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Connection failed');
    } finally {
      setBusy(false);
    }
  }

  async function addWebhook(e: FormEvent) {
    e.preventDefault();
    if (!whUrl.trim()) return;
    setBusy(true);
    const { error } = await supabase.from('webhook_endpoints').insert({
      user_id: profile.id,
      url: whUrl.trim(),
      secret: crypto.randomUUID(),
    });
    setBusy(false);
    if (error) return onToast(error.message);
    setWhUrl('');
    onToast('Webhook endpoint saved.');
    loadModuleData();
  }

  async function handleEnablePush() {
    setBusy(true);
    const res = await enablePushNotifications();
    setBusy(false);
    if (res.ok) {
      onToast('Firebase push notifications enabled for this device.');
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
          ? `Sent ${res.sent} FCM push notification.`
          : 'Token registered. Configure FIREBASE_SERVICE_ACCOUNT_JSON on server to dispatch live FCM pushes.'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Push dispatch failed');
    } finally {
      setBusy(false);
    }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const inputCls =
    'px-4 py-2.5 text-sm rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#f6f7fb] dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#6e73e8]';
  const primaryBtnCls =
    'px-5 py-2.5 rounded-2xl bg-[#111318] hover:bg-[#1f232e] dark:bg-[#6e73e8] dark:hover:bg-[#5c62d8] text-white text-sm font-semibold cursor-pointer transition-colors disabled:opacity-50';

  const filteredConversations = conversations.filter((c) => {
    if (inboxFilter === 'all') return true;
    if (inboxFilter === 'open') return c.status !== 'closed';
    return c.status === 'closed';
  });

  const activeThread = conversations.find((c) => c.id === selectedConvo) || null;
  const gradClasses = ['wbc-grad-coral', 'wbc-grad-ocean', 'wbc-grad-violet'];

  return (
    <div className="space-y-5">
      {/* Apple Detail Header */}
      <div className="flex items-center justify-between gap-4">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full wbc-card text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-[#111318] cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>All modules</span>
        </button>
        <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
          {moduleId}
        </h2>
      </div>

      {loading ? (
        <div className="wbc-card p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-[#6e73e8]" />
          <span>Loading {moduleId}...</span>
        </div>
      ) : (
        <>
          {(moduleId === 'Dashboard' || moduleId === 'Analytics') && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                {[
                  { label: 'Contacts', value: counts.contacts, tone: 'wbc-tile-mint text-[#117a41]' },
                  { label: 'Conversations', value: counts.conversations, tone: 'wbc-tile-apricot text-[#c84321]' },
                  { label: 'Campaigns', value: counts.campaigns, tone: 'wbc-tile-lavender text-[#6b2fd6]' },
                  { label: 'Active Deals', value: counts.deals, tone: 'wbc-card' },
                  { label: 'Templates', value: counts.templates, tone: 'wbc-card' },
                  { label: 'Automations', value: counts.automations, tone: 'wbc-card' },
                  { label: 'Payment Links', value: counts.paymentLinks, tone: 'wbc-card' },
                  { label: 'Storage Used (GB)', value: storage.usedGb.toFixed(2), tone: 'wbc-card' },
                ].map((stat) => (
                  <div key={stat.label} className={`${stat.tone} rounded-[22px] p-5 border border-slate-200/70 dark:border-slate-800`}>
                    <div className="text-xs font-semibold opacity-75">{stat.label}</div>
                    <div className="mt-2 text-2xl font-extrabold font-mono-num">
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
                  Manage Plan & Vault
                </button>
              </div>
            </div>
          )}

          {/* Apple-Inbox Conversation Feed + Thread View (Matching Reference Center Screen) */}
          {(moduleId === 'Shared Inbox' || moduleId === 'Instagram' || moduleId === 'Voice / Calling') && (
            <div className="space-y-4">
              {/* Segmented Obsidian Switcher */}
              <div className="flex items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#efeff5] dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
                  {(
                    [
                      { id: 'all', label: 'Ongoing', count: conversations.length },
                      {
                        id: 'open',
                        label: 'Open',
                        count: conversations.filter((c) => c.status !== 'closed').length,
                      },
                      {
                        id: 'closed',
                        label: 'Completed',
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
                        className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                          active
                            ? 'bg-[#111318] text-white dark:bg-white dark:text-[#111318] shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-[#111318]'
                        }`}
                      >
                        <span>{seg.label}</span>
                        <span
                          className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono-num ${
                            active
                              ? 'bg-white/20 text-white dark:bg-slate-900/15 dark:text-[#111318]'
                              : 'bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {seg.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Gradient Feed Cards Column */}
                <div className="lg:col-span-5 space-y-3.5 max-h-[540px] overflow-y-auto pr-0.5">
                  {filteredConversations.length === 0 ? (
                    <div className="wbc-card p-6 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      No inbound WhatsApp conversations in this filter yet. Connect your Meta WhatsApp Account and point your webhook to receive live messages.
                    </div>
                  ) : (
                    filteredConversations.map((c, idx) => {
                      const name = c.contacts?.name || c.contacts?.phone || 'Customer';
                      const phone = c.contacts?.phone || 'WhatsApp';
                      const isSelected = selectedConvo === c.id;
                      const gradCls = gradClasses[idx % gradClasses.length];
                      const timeStr = new Date(c.last_message_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      });

                      return (
                        <div key={c.id} className="space-y-1.5">
                          <div className="flex items-center justify-between px-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            <span># WhatsApp · {phone}</span>
                            <span className="font-mono-num">{timeStr}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setSelectedConvo(c.id)}
                            className={`w-full text-left rounded-[22px] p-4 sm:p-5 text-white transition-all cursor-pointer ${gradCls} ${
                              isSelected
                                ? 'ring-3 ring-[#111318] dark:ring-white shadow-lg'
                                : 'opacity-95 hover:opacity-100 shadow-sm'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-10 h-10 rounded-full bg-white/25 backdrop-blur-sm flex items-center justify-center text-xs font-bold text-white shrink-0">
                                  {getInitials(name)}
                                </div>
                                <div className="min-w-0">
                                  <div className="text-sm font-bold truncate">{name}</div>
                                  <div className="text-[11px] font-mono-num text-white/80">
                                    {timeStr}
                                  </div>
                                </div>
                              </div>
                              <span className="px-2.5 py-0.5 rounded-full bg-white text-[#111318] text-[11px] font-bold shrink-0">
                                {c.status === 'closed' ? 'Done' : 'New'}
                              </span>
                            </div>

                            <p className="mt-3 text-xs sm:text-sm text-white/95 line-clamp-2 leading-relaxed">
                              {c.last_preview || 'Tap to view WhatsApp thread'}
                            </p>

                            {isSelected && (
                              <div className="mt-3 rounded-2xl bg-white/22 backdrop-blur-sm px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold">
                                <span className="truncate">Active thread · {phone}</span>
                                <span className="font-mono-num uppercase text-[10px] tracking-wide">
                                  {c.status}
                                </span>
                              </div>
                            )}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Live Conversation Thread Panel */}
                <div className="lg:col-span-7 wbc-card flex flex-col h-[540px] overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-[#111318] text-white flex items-center justify-center text-xs font-bold shrink-0">
                        {activeThread
                          ? getInitials(activeThread.contacts?.name || activeThread.contacts?.phone || 'WA')
                          : 'WA'}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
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

                  <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-[#f7f8fc] dark:bg-slate-950/50">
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
                                ? 'bg-[#111318] text-white dark:bg-[#6e73e8]'
                                : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-100 dark:border-slate-700'
                            }`}
                          >
                            <div>{m.body}</div>
                            <div
                              className={`mt-1 text-[10px] font-mono-num ${
                                m.direction === 'outbound' ? 'text-white/65' : 'text-slate-400'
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
                    className="p-3.5 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex gap-2.5"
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
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-2xl bg-[#111318] dark:bg-[#6e73e8] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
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
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {contacts.map((c) => (
                      <div key={c.id} className="px-5 py-3.5 flex items-center justify-between gap-4 text-sm">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-full wbc-tile-mint text-[#149e52] flex items-center justify-center text-xs font-bold shrink-0">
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
              <div className="wbc-card divide-y divide-slate-100 dark:divide-slate-800">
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
              <div className="wbc-card divide-y divide-slate-100 dark:divide-slate-800">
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
              <div className="wbc-card divide-y divide-slate-100 dark:divide-slate-800">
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
              <div className="wbc-card divide-y divide-slate-100 dark:divide-slate-800">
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
                        className="px-3.5 py-1.5 rounded-full border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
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
              <div className="wbc-card divide-y divide-slate-100 dark:divide-slate-800">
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
              <div className="wbc-card divide-y divide-slate-100 dark:divide-slate-800">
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
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#6e73e8] hover:underline"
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
              <div className="wbc-card divide-y divide-slate-100 dark:divide-slate-800">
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
            <div className="space-y-4">
              <form
                onSubmit={connectWhatsapp}
                className="wbc-card p-6 space-y-4"
              >
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Connect Meta WhatsApp Cloud API
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    value={wabaId}
                    onChange={(e) => setWabaId(e.target.value)}
                    placeholder="WhatsApp Business Account ID (WABA ID)"
                    required
                    className={`${inputCls} font-mono-num`}
                  />
                  <input
                    value={phoneNumberId}
                    onChange={(e) => setPhoneNumberId(e.target.value)}
                    placeholder="Phone Number ID"
                    required
                    className={`${inputCls} font-mono-num`}
                  />
                </div>
                <input
                  type="password"
                  value={waToken}
                  onChange={(e) => setWaToken(e.target.value)}
                  placeholder="System User Permanent Access Token"
                  required
                  className={`w-full ${inputCls}`}
                />
                <button type="submit" disabled={busy} className={primaryBtnCls}>
                  Verify & Connect Number
                </button>
              </form>
              {waAccounts.map((acc) => (
                <div
                  key={acc.id}
                  className="wbc-card p-5 flex items-center justify-between text-sm"
                >
                  <div>
                    <div className="font-bold text-slate-900 dark:text-slate-100">
                      {acc.business_name || 'WhatsApp Business'} · {acc.display_phone || acc.phone_number_id}
                    </div>
                    <div className="text-xs font-mono-num text-slate-500 mt-0.5">
                      WABA {acc.waba_id} · Phone ID {acc.phone_number_id}
                    </div>
                  </div>
                  <span className="text-xs font-bold text-emerald-600">{acc.verify_status}</span>
                </div>
              ))}
            </div>
          )}

          {moduleId === 'Notifications' && (
            <div className="wbc-card p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full wbc-tile-lavender flex items-center justify-center text-[#7c3aed]">
                  <Bell className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Firebase Cloud Messaging (Push Notifications Only)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Project wabachat-ca83f · Push alerts for incoming WhatsApp & live support messages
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
                  className="px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Send Test FCM Push
                </button>
              </div>
            </div>
          )}

          {moduleId === 'Click-to-WhatsApp' && (
            <div className="wbc-card p-6 space-y-4">
              <div className="flex items-center gap-2.5 text-base font-bold text-slate-900 dark:text-slate-100">
                <div className="w-9 h-9 rounded-full wbc-tile-mint flex items-center justify-center text-[#149e52]">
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
                <div className="p-3.5 rounded-2xl bg-[#f6f7fb] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs break-all">
                  {`https://wa.me/${waMePhone.replace(/\D/g, '')}?text=${encodeURIComponent(waMeText)}`}
                </div>
              )}
            </div>
          )}

          {(['API & Webhooks', 'Integrations', 'Team', 'Security'].includes(moduleId)) && (
            <div className="space-y-4">
              <div className="wbc-card p-6 space-y-3">
                <div className="flex items-center gap-2.5 text-base font-bold text-slate-900 dark:text-slate-100">
                  <div className="w-9 h-9 rounded-full bg-[#eef0fd] text-[#555bd6] flex items-center justify-center">
                    {moduleId === 'Security' ? (
                      <Shield className="w-4 h-4" />
                    ) : moduleId === 'Team' ? (
                      <Users className="w-4 h-4" />
                    ) : (
                      <Webhook className="w-4 h-4" />
                    )}
                  </div>
                  <span>{moduleId} Endpoints & Readiness</span>
                </div>
                <div className="space-y-1.5 text-xs font-mono-num text-slate-600 dark:text-slate-400">
                  <div>Meta Webhook Callback: {origin}/api/webhooks/meta</div>
                  <div>Razorpay Webhook Callback: {origin}/api/webhooks/razorpay</div>
                </div>
                {health && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-2 text-xs">
                    {Object.entries(health.integrations).map(([k, ok]) => (
                      <div key={k} className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                        <CheckCircle2 className={`w-3.5 h-3.5 ${ok ? 'text-emerald-600' : 'text-slate-300'}`} />
                        <span>{k}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {moduleId === 'API & Webhooks' && (
                <>
                  <form
                    onSubmit={addWebhook}
                    className="wbc-card p-5 flex flex-wrap gap-3"
                  >
                    <input
                      type="url"
                      value={whUrl}
                      onChange={(e) => setWhUrl(e.target.value)}
                      placeholder="https://your-server.com/wabachat-events"
                      required
                      className={`flex-1 min-w-[220px] ${inputCls}`}
                    />
                    <button type="submit" disabled={busy} className={primaryBtnCls}>
                      Register webhook
                    </button>
                  </form>
                  <div className="wbc-card divide-y divide-slate-100 dark:divide-slate-800">
                    {webhooks.map((w) => (
                      <div key={w.id} className="p-4 flex items-center justify-between text-xs font-mono-num">
                        <span className="truncate mr-3">{w.url}</span>
                        <span className="font-semibold text-emerald-600 shrink-0">
                          {w.enabled ? 'Enabled' : 'Disabled'}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
