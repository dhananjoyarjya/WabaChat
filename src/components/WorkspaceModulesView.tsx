import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Bell,
  Bot,
  CheckCircle2,
  ExternalLink,
  Link2,
  Loader2,
  MessageSquare,
  Plus,
  Send,
  Shield,
  Users,
  Webhook,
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

export function WorkspaceModulesView({
  profile,
  subscription,
  storage,
  onToast,
  onGoToTab,
}: WorkspaceModulesViewProps) {
  const [activeModule, setActiveModule] = useState<string | null>(null);
  const [category, setCategory] = useState<CategoryFilter>('All');
  const [search, setSearch] = useState('');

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
        profile={profile}
        subscription={subscription}
        storage={storage}
        onBack={() => setActiveModule(null)}
        onToast={onToast}
        onGoToTab={onGoToTab}
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          {(['All', 'Messaging', 'Automation', 'Commerce', 'Platform'] as CategoryFilter[]).map(
            (cat) => (
              <button
                key={cat}
                onClick={() => setCategory(cat)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  category === cat
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {cat}
              </button>
            )
          )}
        </div>

        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter modules..."
          className="w-full sm:w-64 px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
        {filteredModules.map((mod) => (
          <button
            key={mod.id}
            onClick={() => setActiveModule(mod.id)}
            className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-500/60 dark:hover:border-emerald-500/60 rounded-2xl p-5 transition-colors cursor-pointer group"
          >
            <div className="text-xs text-slate-500 dark:text-slate-400 mb-1.5">
              {mod.category}
            </div>
            <div className="text-base font-bold text-slate-900 dark:text-slate-100 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
              {mod.name}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {mod.subtitle}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

interface ModuleDetailProps {
  moduleId: string;
  profile: Profile;
  subscription: Subscription | null;
  storage: StorageState;
  onBack: () => void;
  onToast: (msg: string) => void;
  onGoToTab: (tab: string) => void;
}

function ModuleDetailWorkspace({
  moduleId,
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
  const [selectedConvo, setSelectedConvo] = useState<string | null>(null);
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

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-4">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>All modules</span>
        </button>
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{moduleId}</h2>
      </div>

      {loading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading {moduleId}...</span>
        </div>
      ) : (
        <>
          {(moduleId === 'Dashboard' || moduleId === 'Analytics') && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'Contacts', value: counts.contacts },
                  { label: 'Conversations', value: counts.conversations },
                  { label: 'Campaigns', value: counts.campaigns },
                  { label: 'Active Deals', value: counts.deals },
                  { label: 'Templates', value: counts.templates },
                  { label: 'Automations', value: counts.automations },
                  { label: 'Payment Links', value: counts.paymentLinks },
                  { label: 'Storage Used (GB)', value: storage.usedGb.toFixed(2) },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5"
                  >
                    <div className="text-xs text-slate-500 dark:text-slate-400">{stat.label}</div>
                    <div className="mt-2 text-2xl font-bold font-mono-num text-slate-900 dark:text-slate-100">
                      {stat.value}
                    </div>
                  </div>
                ))}
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    WhatsApp Business Cloud Connection
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {waAccounts.length > 0
                      ? `Connected: ${waAccounts[0].business_name || waAccounts[0].display_phone || waAccounts[0].phone_number_id}`
                      : 'No WhatsApp Business phone number connected yet.'}
                  </p>
                </div>
                <button
                  onClick={() => onGoToTab('My Plan')}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Manage Plan & Vault
                </button>
              </div>
            </div>
          )}

          {(moduleId === 'Shared Inbox' || moduleId === 'Instagram' || moduleId === 'Voice / Calling') && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <div className="border-r border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 max-h-[440px] overflow-y-auto">
                {conversations.length === 0 ? (
                  <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
                    No inbound WhatsApp conversations yet. Connect your Meta WhatsApp Account and point your webhook to receive live messages.
                  </div>
                ) : (
                  conversations.map((c) => (
                    <button
                      key={c.id}
                      onClick={() => setSelectedConvo(c.id)}
                      className={`w-full text-left p-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer ${
                        selectedConvo === c.id ? 'bg-emerald-50/60 dark:bg-emerald-950/30' : ''
                      }`}
                    >
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {c.contacts?.name || c.contacts?.phone || 'Customer'}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {c.last_preview || 'No messages'}
                      </div>
                    </button>
                  ))
                )}
              </div>
              <div className="lg:col-span-2 flex flex-col h-[440px]">
                <div className="flex-1 overflow-y-auto p-5 space-y-3">
                  {waMessages.length === 0 ? (
                    <div className="text-center py-16 text-xs text-slate-400">
                      <MessageSquare className="w-6 h-6 mx-auto mb-2 opacity-60" />
                      Select a conversation to view WhatsApp messages.
                    </div>
                  ) : (
                    waMessages.map((m) => (
                      <div
                        key={m.id}
                        className={`flex ${m.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[75%] rounded-2xl px-4 py-2 text-sm ${
                            m.direction === 'outbound'
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {m.body}
                        </div>
                      </div>
                    ))
                  )}
                </div>
                <form
                  onSubmit={sendInboxReply}
                  className="p-3 border-t border-slate-200 dark:border-slate-800 flex gap-2"
                >
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Reply via Meta Cloud API..."
                    className="flex-1 px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={busy || !selectedConvo || !replyText.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send</span>
                  </button>
                </form>
              </div>
            </div>
          )}

          {(moduleId === 'Contacts' || moduleId === 'Leads') && (
            <div className="space-y-4">
              <form
                onSubmit={addContact}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-4 gap-3"
              >
                <input
                  value={cName}
                  onChange={(e) => setCName(e.target.value)}
                  placeholder="Full name"
                  required
                  className="px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <input
                  value={cPhone}
                  onChange={(e) => setCPhone(e.target.value)}
                  placeholder="Phone (e.g. 919876543210)"
                  required
                  className="px-3.5 py-2 text-sm font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <select
                  value={cLang}
                  onChange={(e) => setCLang(e.target.value)}
                  className="px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="en">English</option>
                  <option value="hi">Hindi</option>
                  <option value="ta">Tamil</option>
                  <option value="es">Spanish</option>
                </select>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add contact</span>
                </button>
              </form>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                {contacts.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    No contacts yet. Add your first opted-in WhatsApp contact above.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {contacts.map((c) => (
                      <div key={c.id} className="px-5 py-3 flex items-center justify-between gap-4 text-sm">
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-slate-100">{c.name}</div>
                          <div className="text-xs font-mono-num text-slate-500">{c.phone}</div>
                        </div>
                        <div className="text-xs text-slate-500">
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
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    value={tName}
                    onChange={(e) => setTName(e.target.value)}
                    placeholder="Template name (e.g. order_confirmation)"
                    required
                    className="px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold cursor-pointer"
                  >
                    Create template
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={tBody}
                  onChange={(e) => setTBody(e.target.value)}
                  placeholder="Hello {{1}}, your order #{{2}} is confirmed."
                  required
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </form>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200 dark:divide-slate-800">
                {templates.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">No templates created yet.</div>
                ) : (
                  templates.map((t) => (
                    <div key={t.id} className="p-4 flex items-start justify-between gap-4">
                      <div>
                        <div className="font-mono-num text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {t.name}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{t.body}</p>
                      </div>
                      <span className="text-xs text-slate-500">{t.category} · {t.status}</span>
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
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-3 gap-3"
              >
                <input
                  value={campName}
                  onChange={(e) => setCampName(e.target.value)}
                  placeholder="Campaign name"
                  required
                  className="px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <input
                  value={campTag}
                  onChange={(e) => setCampTag(e.target.value)}
                  placeholder="Target contact tag (optional)"
                  className="px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold cursor-pointer"
                >
                  Create campaign
                </button>
              </form>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200 dark:divide-slate-800">
                {campaigns.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">No campaigns created yet.</div>
                ) : (
                  campaigns.map((c) => (
                    <div key={c.id} className="p-4 flex items-center justify-between text-sm">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{c.name}</span>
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
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-4 gap-3"
              >
                <input
                  value={autoName}
                  onChange={(e) => setAutoName(e.target.value)}
                  placeholder="Rule name"
                  required
                  className="px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <input
                  value={autoKeyword}
                  onChange={(e) => setAutoKeyword(e.target.value)}
                  placeholder="Trigger keyword (e.g. price)"
                  required
                  className="px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <input
                  value={autoReply}
                  onChange={(e) => setAutoReply(e.target.value)}
                  placeholder="Automated WhatsApp reply"
                  required
                  className="px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold cursor-pointer"
                >
                  <Bot className="w-4 h-4" />
                  <span>Save rule</span>
                </button>
              </form>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200 dark:divide-slate-800">
                {automations.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">No automation rules yet.</div>
                ) : (
                  automations.map((a) => (
                    <div key={a.id} className="p-4 flex items-center justify-between gap-4 text-sm">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {a.name} · Keyword: <span className="font-mono-num">{a.trigger_keyword}</span>
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">{a.response_text}</div>
                      </div>
                      <span className="text-xs text-emerald-600 dark:text-emerald-400">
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
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-3 gap-3"
              >
                <input
                  value={dealTitle}
                  onChange={(e) => setDealTitle(e.target.value)}
                  placeholder="Deal title"
                  required
                  className="px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <input
                  type="number"
                  value={dealValue}
                  onChange={(e) => setDealValue(e.target.value)}
                  placeholder="Value (INR)"
                  className="px-3.5 py-2 text-sm font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold cursor-pointer"
                >
                  Add deal
                </button>
              </form>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200 dark:divide-slate-800">
                {deals.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">No CRM deals yet.</div>
                ) : (
                  deals.map((d) => (
                    <div key={d.id} className="p-4 flex items-center justify-between gap-4 text-sm">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{d.title}</div>
                        <div className="text-xs font-mono-num text-slate-500">
                          ₹{Number(d.value_inr).toLocaleString('en-IN')} · Stage: {d.stage}
                        </div>
                      </div>
                      <button
                        onClick={() => advanceDeal(d.id, d.stage)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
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
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-4 gap-3"
                >
                  <input
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    placeholder="SKU"
                    required
                    className="px-3.5 py-2 text-sm font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <input
                    value={prodName}
                    onChange={(e) => setProdName(e.target.value)}
                    placeholder="Product name"
                    required
                    className="px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="number"
                    value={prodPrice}
                    onChange={(e) => setProdPrice(e.target.value)}
                    placeholder="Price (INR)"
                    required
                    className="px-3.5 py-2 text-sm font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold cursor-pointer"
                  >
                    Add item
                  </button>
                </form>
              )}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200 dark:divide-slate-800">
                {moduleId === 'Catalog' ? (
                  catalog.length === 0 ? (
                    <div className="p-8 text-center text-sm text-slate-500">No catalog products yet.</div>
                  ) : (
                    catalog.map((item) => (
                      <div key={item.id} className="p-4 flex items-center justify-between text-sm">
                        <span>
                          <span className="font-mono-num text-xs text-slate-400 mr-2">{item.sku}</span>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">{item.name}</span>
                        </span>
                        <span className="font-mono-num font-semibold">
                          ₹{Number(item.price_inr).toLocaleString('en-IN')}
                        </span>
                      </div>
                    ))
                  )
                ) : orders.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">No WhatsApp orders recorded yet.</div>
                ) : (
                  orders.map((o) => (
                    <div key={o.id} className="p-4 flex items-center justify-between text-sm">
                      <span className="font-mono-num font-semibold">
                        ₹{Number(o.total_inr).toLocaleString('en-IN')}
                      </span>
                      <span className="text-xs text-slate-500">{o.status}</span>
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
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-3 gap-3"
              >
                <input
                  value={plTitle}
                  onChange={(e) => setPlTitle(e.target.value)}
                  placeholder="Invoice / link description"
                  required
                  className="px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <input
                  type="number"
                  min={1}
                  value={plAmount}
                  onChange={(e) => setPlAmount(e.target.value)}
                  placeholder="Amount (INR)"
                  required
                  className="px-3.5 py-2 text-sm font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold cursor-pointer"
                >
                  Create Razorpay Link
                </button>
              </form>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200 dark:divide-slate-800">
                {paymentLinks.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">No payment links generated yet.</div>
                ) : (
                  paymentLinks.map((p) => (
                    <div key={p.id} className="p-4 flex items-center justify-between gap-4 text-sm">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{p.title}</div>
                        <div className="text-xs font-mono-num text-slate-500">
                          ₹{Number(p.amount_inr).toLocaleString('en-IN')} · {p.status}
                        </div>
                      </div>
                      {p.short_url && (
                        <a
                          href={p.short_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 hover:underline"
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
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
              >
                <input
                  value={kbTitle}
                  onChange={(e) => setKbTitle(e.target.value)}
                  placeholder="Article title (English only)"
                  required
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <textarea
                  rows={3}
                  value={kbContent}
                  onChange={(e) => setKbContent(e.target.value)}
                  placeholder="Write product FAQs, shipping rules, or return policy in English..."
                  required
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold cursor-pointer"
                >
                  Save English Knowledge Article
                </button>
              </form>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200 dark:divide-slate-800">
                {articles.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">No training articles yet.</div>
                ) : (
                  articles.map((a) => (
                    <div key={a.id} className="p-4">
                      <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">{a.title}</div>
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
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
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
                    className="px-3.5 py-2 text-sm font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <input
                    value={phoneNumberId}
                    onChange={(e) => setPhoneNumberId(e.target.value)}
                    placeholder="Phone Number ID"
                    required
                    className="px-3.5 py-2 text-sm font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <input
                  type="password"
                  value={waToken}
                  onChange={(e) => setWaToken(e.target.value)}
                  placeholder="System User Permanent Access Token"
                  required
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold cursor-pointer"
                >
                  Verify & Connect Number
                </button>
              </form>
              {waAccounts.map((acc) => (
                <div
                  key={acc.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex items-center justify-between text-sm"
                >
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {acc.business_name || 'WhatsApp Business'} · {acc.display_phone || acc.phone_number_id}
                    </div>
                    <div className="text-xs font-mono-num text-slate-500">
                      WABA {acc.waba_id} · Phone ID {acc.phone_number_id}
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-emerald-600">{acc.verify_status}</span>
                </div>
              ))}
            </div>
          )}

          {moduleId === 'Notifications' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-3">
                <Bell className="w-5 h-5 text-emerald-600" />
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
                <button
                  onClick={handleEnablePush}
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold cursor-pointer"
                >
                  Enable Browser Push Alerts
                </button>
                <button
                  onClick={handleTestPush}
                  disabled={busy}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Send Test FCM Push
                </button>
              </div>
            </div>
          )}

          {moduleId === 'Click-to-WhatsApp' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
                <Link2 className="w-4 h-4 text-emerald-600" />
                <span>Click-to-WhatsApp Link Generator</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  value={waMePhone}
                  onChange={(e) => setWaMePhone(e.target.value)}
                  placeholder="Business WhatsApp number with country code"
                  className="px-3.5 py-2 text-sm font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <input
                  value={waMeText}
                  onChange={(e) => setWaMeText(e.target.value)}
                  placeholder="Pre-filled greeting message"
                  className="px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              {waMePhone.replace(/\D/g, '') && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs break-all">
                  {`https://wa.me/${waMePhone.replace(/\D/g, '')}?text=${encodeURIComponent(waMeText)}`}
                </div>
              )}
            </div>
          )}

          {(['API & Webhooks', 'Integrations', 'Team', 'Security'].includes(moduleId)) && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
                <div className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
                  {moduleId === 'Security' ? (
                    <Shield className="w-4 h-4 text-emerald-600" />
                  ) : moduleId === 'Team' ? (
                    <Users className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <Webhook className="w-4 h-4 text-emerald-600" />
                  )}
                  <span>{moduleId} Endpoints & Readiness</span>
                </div>
                <div className="space-y-2 text-xs font-mono-num text-slate-600 dark:text-slate-400">
                  <div>Meta Webhook Callback: {origin}/api/webhooks/meta</div>
                  <div>Razorpay Webhook Callback: {origin}/api/webhooks/razorpay</div>
                </div>
                {health && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 text-xs">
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
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex gap-3"
                  >
                    <input
                      type="url"
                      value={whUrl}
                      onChange={(e) => setWhUrl(e.target.value)}
                      placeholder="https://your-server.com/wabachat-events"
                      required
                      className="flex-1 px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold cursor-pointer"
                    >
                      Register webhook
                    </button>
                  </form>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200 dark:divide-slate-800">
                    {webhooks.map((w) => (
                      <div key={w.id} className="p-4 flex items-center justify-between text-xs font-mono-num">
                        <span>{w.url}</span>
                        <span className="text-emerald-600">{w.enabled ? 'Enabled' : 'Disabled'}</span>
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
