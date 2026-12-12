import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Clock,
  Loader2,
  MessageSquare,
  Plus,
  Search,
  Send,
  Smartphone,
  X,
} from 'lucide-react';
import { apiPost } from '../lib/api';
import { supabase } from '../lib/supabase';
import type { Profile } from '../types';

interface ConvoRow {
  id: string;
  contact_id: string;
  last_preview: string | null;
  last_message_at: string;
  status: string;
  contacts?: { name: string; phone: string };
}

interface WaMessageRow {
  id: string;
  direction: string;
  body: string;
  status: string;
  created_at: string;
}

interface ContactRow {
  id: string;
  name: string;
  phone: string;
}

interface TemplateRow {
  id: string;
  name: string;
  language: string;
  body: string;
}

interface CustomerInboxViewProps {
  profile: Profile;
  onToast: (msg: string) => void;
  onOpenConnectNumber: () => void;
}

function getInitials(label: string) {
  const clean = label.trim();
  if (!clean) return 'WA';
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

export function CustomerInboxView({
  profile,
  onToast,
  onOpenConnectNumber,
}: CustomerInboxViewProps) {
  const [loading, setLoading] = useState(true);
  const [conversations, setConversations] = useState<ConvoRow[]>([]);
  const [contacts, setContacts] = useState<ContactRow[]>([]);
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [hasNumber, setHasNumber] = useState(false);
  const [accountStatus, setAccountStatus] = useState<string>('');

  const [filter, setFilter] = useState<'all' | 'open' | 'closed'>('all');
  const [search, setSearch] = useState('');
  const [selectedConvo, setSelectedConvo] = useState<string | null>(null);
  const [messages, setMessages] = useState<WaMessageRow[]>([]);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  // New Chat Modal
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [newName, setNewName] = useState('');
  const [newMessageType, setNewMessageType] = useState<'text' | 'template'>('text');
  const [newBody, setNewBody] = useState('');
  const [newTemplateName, setNewTemplateName] = useState('');

  const loadInbox = useCallback(async () => {
    setLoading(true);
    const [convRes, contactRes, tplRes, waRes] = await Promise.all([
      supabase
        .from('whatsapp_conversations')
        .select('id,contact_id,last_preview,last_message_at,status,contacts(name,phone)')
        .eq('user_id', profile.id)
        .order('last_message_at', { ascending: false }),
      supabase
        .from('contacts')
        .select('id,name,phone')
        .eq('user_id', profile.id)
        .order('created_at', { ascending: false }),
      supabase
        .from('templates')
        .select('id,name,language,body')
        .eq('user_id', profile.id)
        .order('created_at', { ascending: false }),
      supabase
        .from('whatsapp_accounts')
        .select('id, verify_status')
        .eq('user_id', profile.id)
        .order('created_at', { ascending: false })
        .limit(1),
    ]);

    const convList = (convRes.data || []) as unknown as ConvoRow[];
    setConversations(convList);
    setContacts((contactRes.data || []) as ContactRow[]);
    const tplList = (tplRes.data || []) as TemplateRow[];
    setTemplates(tplList);
    if (tplList[0] && !newTemplateName) {
      setNewTemplateName(tplList[0].name);
    }
    const latestWa = (waRes.data || [])[0] as { id: string; verify_status?: string } | undefined;
    setHasNumber(Boolean(latestWa));
    setAccountStatus(latestWa?.verify_status || '');
    if (!selectedConvo && convList[0]) {
      setSelectedConvo(convList[0].id);
    }
    setLoading(false);
  }, [newTemplateName, profile.id, selectedConvo]);

  useEffect(() => {
    loadInbox();
  }, [loadInbox]);

  useEffect(() => {
    const channel = supabase
      .channel(`customer-wa-inbox-${profile.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'whatsapp_conversations',
          filter: `user_id=eq.${profile.id}`,
        },
        () => {
          loadInbox();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'whatsapp_messages',
          filter: `user_id=eq.${profile.id}`,
        },
        (payload) => {
          const msg = payload.new as WaMessageRow & { conversation_id: string };
          if (msg.conversation_id === selectedConvo) {
            setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadInbox, profile.id, selectedConvo]);

  useEffect(() => {
    if (!selectedConvo) {
      setMessages([]);
      return;
    }
    supabase
      .from('whatsapp_messages')
      .select('id,direction,body,status,created_at')
      .eq('conversation_id', selectedConvo)
      .order('created_at', { ascending: true })
      .then(({ data }) => {
        if (data) setMessages(data as WaMessageRow[]);
      });
  }, [selectedConvo]);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages]);

  async function sendReply(e: FormEvent) {
    e.preventDefault();
    if (!replyText.trim() || !selectedConvo || sending) return;
    const convo = conversations.find((c) => c.id === selectedConvo);
    if (!convo?.contacts?.phone) return;
    setSending(true);
    try {
      await apiPost('/api/whatsapp/send', {
        conversation_id: convo.id,
        contact_id: convo.contact_id,
        to_phone: convo.contacts.phone,
        body: replyText.trim(),
      });
      setReplyText('');
      const { data } = await supabase
        .from('whatsapp_messages')
        .select('id,direction,body,status,created_at')
        .eq('conversation_id', selectedConvo)
        .order('created_at', { ascending: true });
      if (data) setMessages(data as WaMessageRow[]);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Message send failed');
    } finally {
      setSending(false);
    }
  }

  async function handleStartNewChat(e: FormEvent) {
    e.preventDefault();
    if (!newPhone.trim() || sending) return;
    if (newMessageType === 'text' && !newBody.trim()) return;
    if (newMessageType === 'template' && !newTemplateName) return;

    setSending(true);
    try {
      const tpl = templates.find((t) => t.name === newTemplateName);
      const res = await apiPost<{ conversation_id?: string }>('/api/whatsapp/send', {
        to_phone: newPhone.trim(),
        contact_name: newName.trim() || undefined,
        body: newMessageType === 'text' ? newBody.trim() : undefined,
        template_name: newMessageType === 'template' ? newTemplateName : undefined,
        template_language: newMessageType === 'template' ? tpl?.language || 'en_US' : undefined,
      });
      setNewChatOpen(false);
      setNewPhone('');
      setNewName('');
      setNewBody('');
      onToast('WhatsApp message sent!');
      await loadInbox();
      if (res.conversation_id) {
        setSelectedConvo(res.conversation_id);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not send message.');
    } finally {
      setSending(false);
    }
  }

  const filteredConversations = conversations.filter((c) => {
    const matchFilter =
      filter === 'all' ? true : filter === 'open' ? c.status !== 'closed' : c.status === 'closed';
    const q = search.trim().toLowerCase();
    const matchSearch =
      !q ||
      (c.contacts?.name || '').toLowerCase().includes(q) ||
      (c.contacts?.phone || '').toLowerCase().includes(q) ||
      (c.last_preview || '').toLowerCase().includes(q);
    return matchFilter && matchSearch;
  });

  const activeThread = conversations.find((c) => c.id === selectedConvo) || null;
  const gradClasses = ['wbc-grad-coral', 'wbc-grad-ocean', 'wbc-grad-violet'];

  return (
    <div className="space-y-4">
      {/* Apple-Inbox White Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#111318] dark:text-white">
            Inbox
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            WhatsApp customer messages &amp; live conversations
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!hasNumber && (
            <button
              type="button"
              onClick={onOpenConnectNumber}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-full wbc-tile-apricot text-[#c84321] text-xs font-bold cursor-pointer"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Connect WhatsApp</span>
            </button>
          )}
          {hasNumber && accountStatus && accountStatus !== 'connected' && (
            <button
              type="button"
              onClick={onOpenConnectNumber}
              className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                accountStatus.toLowerCase().startsWith('rejected')
                  ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/60'
                  : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60'
              }`}
            >
              {accountStatus.toLowerCase().startsWith('rejected') ? (
                <AlertCircle className="w-3.5 h-3.5" />
              ) : (
                <Clock className="w-3.5 h-3.5" />
              )}
              <span>
                {accountStatus.toLowerCase().startsWith('rejected')
                  ? 'Meta Rejected — Review'
                  : accountStatus === 'restricted'
                  ? 'Number Restricted'
                  : 'Meta Verification Pending'}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setNewChatOpen(true)}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#111318] hover:bg-[#1f232e] dark:bg-[#6e73e8] text-white text-xs font-bold cursor-pointer shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>New Chat</span>
          </button>
        </div>
      </div>

      {/* Obsidian Segmented Control + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#f2f3f8] dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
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
            const active = filter === seg.id;
            return (
              <button
                key={seg.id}
                type="button"
                onClick={() => setFilter(seg.id)}
                className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                  active
                    ? 'bg-[#111318] text-white dark:bg-white dark:text-[#111318] shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-[#111318]'
                }`}
              >
                <span>{seg.label}</span>
                <span
                  className={`px-1.5 rounded-full text-[10px] font-mono-num ${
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

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or phone..."
            className="w-full pl-10 pr-4 py-2 text-xs sm:text-sm rounded-full border border-slate-200 dark:border-slate-800 bg-[#f6f7fb] dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6e73e8]"
          />
        </div>
      </div>

      {/* Main Split Inbox */}
      {loading ? (
        <div className="wbc-card p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-[#6e73e8]" />
          <span>Loading WhatsApp Inbox...</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Gradient Cards Feed */}
          <div
            className={`lg:col-span-5 space-y-3.5 max-h-[540px] overflow-y-auto pr-0.5 ${
              selectedConvo ? 'hidden lg:block' : 'block'
            }`}
          >
            {filteredConversations.length === 0 ? (
              <div className="wbc-card p-7 text-center space-y-3">
                <MessageSquare className="w-8 h-8 mx-auto text-slate-300" />
                <div className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  No WhatsApp chats yet
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {hasNumber
                    ? 'Tap "New Chat" to message any WhatsApp user, or wait for incoming customer messages.'
                    : 'Register or connect your WhatsApp Business number first, then message any WhatsApp user.'}
                </p>
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  {!hasNumber && (
                    <button
                      type="button"
                      onClick={onOpenConnectNumber}
                      className="px-4 py-2 rounded-full bg-[#6e73e8] text-white text-xs font-semibold cursor-pointer"
                    >
                      Connect WhatsApp
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setNewChatOpen(true)}
                    className="px-4 py-2 rounded-full bg-[#111318] text-white text-xs font-semibold cursor-pointer"
                  >
                    + New Chat
                  </button>
                </div>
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
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Live Thread Panel */}
          <div
            className={`lg:col-span-7 wbc-card flex flex-col h-[540px] overflow-hidden ${
              selectedConvo ? 'flex' : 'hidden lg:flex'
            }`}
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedConvo(null)}
                  className="lg:hidden w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer"
                  aria-label="Back to chat list"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div className="w-9 h-9 rounded-full bg-[#111318] text-white flex items-center justify-center text-xs font-bold shrink-0">
                  {activeThread
                    ? getInitials(activeThread.contacts?.name || activeThread.contacts?.phone || 'WA')
                    : 'WA'}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {activeThread
                      ? activeThread.contacts?.name || activeThread.contacts?.phone || 'Customer'
                      : 'Select or start a WhatsApp chat'}
                  </div>
                  <div className="text-xs text-slate-500 font-mono-num">
                    {activeThread?.contacts?.phone || 'Meta WhatsApp Cloud API'}
                  </div>
                </div>
              </div>
            </div>

            <div
              ref={listRef}
              className="flex-1 overflow-y-auto p-5 space-y-3 bg-[#f7f8fc] dark:bg-slate-950/50"
            >
              {!activeThread ? (
                <div className="text-center py-20 text-xs text-slate-400">
                  <MessageSquare className="w-7 h-7 mx-auto mb-2 opacity-60" />
                  Select a chat on the left or click &quot;New Chat&quot; to message any WhatsApp user.
                </div>
              ) : messages.length === 0 ? (
                <div className="text-center py-20 text-xs text-slate-400">
                  No messages in this thread yet.
                </div>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${m.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[78%] rounded-[20px] px-4 py-2.5 text-sm shadow-xs ${
                        m.direction === 'outbound'
                          ? 'bg-[#111318] text-white dark:bg-[#6e73e8]'
                          : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-100 dark:border-slate-700'
                      }`}
                    >
                      <div className="whitespace-pre-wrap break-words">{m.body}</div>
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
              onSubmit={sendReply}
              className="p-3.5 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-[#141722] flex gap-2.5"
            >
              <input
                type="text"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Type WhatsApp message..."
                className="flex-1 px-4 py-2.5 text-sm rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#f6f7fb] dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#6e73e8]"
              />
              <button
                type="submit"
                disabled={sending || !selectedConvo || !replyText.trim()}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-5 py-2 rounded-2xl bg-[#111318] dark:bg-[#6e73e8] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>Send</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* New WhatsApp Chat Modal */}
      {newChatOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !sending) setNewChatOpen(false);
          }}
        >
          <div className="w-full max-w-md wbc-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Start New WhatsApp Chat
              </h3>
              <button
                type="button"
                onClick={() => setNewChatOpen(false)}
                className="p-2 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {contacts.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1.5">
                  Quick pick from saved contacts
                </label>
                <select
                  onChange={(e) => {
                    const c = contacts.find((x) => x.id === e.target.value);
                    if (c) {
                      setNewPhone(c.phone);
                      setNewName(c.name);
                    }
                  }}
                  defaultValue=""
                  className="w-full px-3.5 py-2.5 text-sm rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#f6f7fb] dark:bg-slate-900 text-slate-900 dark:text-white"
                >
                  <option value="" disabled>
                    Select saved contact (optional)
                  </option>
                  {contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.phone})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <form onSubmit={handleStartNewChat} className="space-y-3.5">
              <input
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="WhatsApp number with country code (e.g. 919876543210)"
                required
                className="w-full px-4 py-2.5 text-sm font-mono-num rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#f6f7fb] dark:bg-slate-900 text-slate-900 dark:text-white"
              />
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Contact name (optional)"
                className="w-full px-4 py-2.5 text-sm rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#f6f7fb] dark:bg-slate-900 text-slate-900 dark:text-white"
              />

              <div className="inline-flex gap-1 p-1 rounded-full bg-[#f2f3f8] dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setNewMessageType('text')}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                    newMessageType === 'text'
                      ? 'bg-[#111318] text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Text Message
                </button>
                <button
                  type="button"
                  onClick={() => setNewMessageType('template')}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                    newMessageType === 'template'
                      ? 'bg-[#111318] text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Template
                </button>
              </div>

              {newMessageType === 'text' ? (
                <textarea
                  rows={3}
                  value={newBody}
                  onChange={(e) => setNewBody(e.target.value)}
                  placeholder="Write your WhatsApp message..."
                  required
                  className="w-full px-4 py-2.5 text-sm rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#f6f7fb] dark:bg-slate-900 text-slate-900 dark:text-white"
                />
              ) : templates.length === 0 ? (
                <div className="p-3.5 rounded-2xl bg-[#f6f7fb] dark:bg-slate-900 text-xs text-slate-500">
                  No templates saved yet. Create one in Hub → Templates or send a Text Message.
                </div>
              ) : (
                <select
                  value={newTemplateName}
                  onChange={(e) => setNewTemplateName(e.target.value)}
                  className="w-full px-4 py-2.5 text-sm rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#f6f7fb] dark:bg-slate-900 text-slate-900 dark:text-white"
                >
                  {templates.map((t) => (
                    <option key={t.id} value={t.name}>
                      {t.name} ({t.language})
                    </option>
                  ))}
                </select>
              )}

              <button
                type="submit"
                disabled={sending}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-2xl bg-[#111318] dark:bg-[#6e73e8] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span>Send WhatsApp Message</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
