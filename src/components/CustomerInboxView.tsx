import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Clock,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  MessageSquareText,
  Music,
  Plus,
  Search,
  Send,
  Smartphone,
  X,
  Zap,
} from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { supabase } from '../lib/supabase';
import { formatFileSize, renderWhatsAppFormattedText } from '../lib/whatsappFormat';
import type { Profile, QuickReply, QuickReplyMessageType } from '../types';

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
  media_url?: string | null;
  media_type?: string | null;
  media_bytes?: number | null;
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

interface AttachedQuickMedia {
  message_type: Exclude<QuickReplyMessageType, 'text'>;
  media_object_key: string;
  media_url: string | null;
  media_filename: string | null;
  media_mime_type: string | null;
  media_size: number | null;
}

interface CustomerInboxViewProps {
  profile: Profile;
  onToast: (msg: string) => void;
  onOpenConnectNumber: () => void;
  onOpenQuickReplies?: () => void;
  pendingQuickReply?: QuickReply | null;
  onClearPendingQuickReply?: () => void;
}

function getInitials(label: string) {
  const clean = label.trim();
  if (!clean) return 'WA';
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function MediaTypeBadgeIcon({ type }: { type: QuickReplyMessageType }) {
  switch (type) {
    case 'image':
      return <ImageIcon className="w-3.5 h-3.5" />;
    case 'video':
      return <Film className="w-3.5 h-3.5" />;
    case 'document':
      return <FileText className="w-3.5 h-3.5" />;
    case 'audio':
      return <Music className="w-3.5 h-3.5" />;
    default:
      return <MessageSquareText className="w-3.5 h-3.5" />;
  }
}

export function CustomerInboxView({
  profile,
  onToast,
  onOpenConnectNumber,
  onOpenQuickReplies,
  pendingQuickReply,
  onClearPendingQuickReply,
}: CustomerInboxViewProps) {
  const [loading, setLoading] = useState(true);
  const [conversations, setConversations] = useState<ConvoRow[]>([]);
  const [contacts, setContacts] = useState<ContactRow[]>([]);
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [quickReplies, setQuickReplies] = useState<QuickReply[]>([]);
  const [hasNumber, setHasNumber] = useState(false);
  const [accountStatus, setAccountStatus] = useState<string>('');

  const [filter, setFilter] = useState<'all' | 'open' | 'closed'>('all');
  const [search, setSearch] = useState('');
  const [selectedConvo, setSelectedConvo] = useState<string | null>(null);
  const [messages, setMessages] = useState<WaMessageRow[]>([]);
  const [replyText, setReplyText] = useState('');
  const [attachedMedia, setAttachedMedia] = useState<AttachedQuickMedia | null>(null);
  const [sending, setSending] = useState(false);

  // Quick Reply Picker & Slash Popup State
  const [qrPickerOpen, setQrPickerOpen] = useState(false);
  const [qrPickerSearch, setQrPickerSearch] = useState('');
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [slashHighlightIdx, setSlashHighlightIdx] = useState(0);

  const listRef = useRef<HTMLDivElement>(null);
  const composerInputRef = useRef<HTMLTextAreaElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  // New Chat Modal
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [newName, setNewName] = useState('');
  const [newMessageType, setNewMessageType] = useState<'text' | 'template'>('text');
  const [newBody, setNewBody] = useState('');
  const [newTemplateName, setNewTemplateName] = useState('');

  const loadQuickReplies = useCallback(async () => {
    try {
      const res = await apiGet<{ items: QuickReply[] }>('/api/quick-replies');
      setQuickReplies(res.items || []);
    } catch {
      // Migration may not be run yet; inbox still functions cleanly
      setQuickReplies([]);
    }
  }, []);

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
    loadQuickReplies();
  }, [loadInbox, loadQuickReplies]);

  const loadMessagesForConvo = useCallback(async (convoId: string) => {
    try {
      const res = await apiGet<{ messages: WaMessageRow[] }>(`/api/whatsapp/messages/${convoId}`);
      setMessages(res.messages || []);
    } catch {
      const { data } = await supabase
        .from('whatsapp_messages')
        .select('id,direction,body,media_url,media_type,media_bytes,status,created_at')
        .eq('conversation_id', convoId)
        .order('created_at', { ascending: true });
      if (data) setMessages(data as WaMessageRow[]);
    }
  }, []);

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
          event: '*',
          schema: 'public',
          table: 'whatsapp_messages',
          filter: `user_id=eq.${profile.id}`,
        },
        async (payload) => {
          const msg = payload.new as WaMessageRow & { conversation_id: string };
          if (msg && msg.conversation_id === selectedConvo) {
            let hydratedUrl = msg.media_url;
            if (hydratedUrl && hydratedUrl.startsWith('storage://wabachat-media/')) {
              try {
                const res = await apiGet<{ signed_url: string }>(
                  `/api/quick-replies/media/sign?key=${encodeURIComponent(hydratedUrl)}`
                );
                hydratedUrl = res.signed_url;
              } catch {
                // Keep raw reference
              }
            }
            const nextMsg: WaMessageRow = { ...msg, media_url: hydratedUrl };
            setMessages((prev) => {
              const exists = prev.some((m) => m.id === nextMsg.id);
              if (exists) return prev.map((m) => (m.id === nextMsg.id ? nextMsg : m));
              return [...prev, nextMsg];
            });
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
    loadMessagesForConvo(selectedConvo);
  }, [loadMessagesForConvo, selectedConvo]);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages]);

  // Close Quick Reply picker on outside click
  useEffect(() => {
    if (!qrPickerOpen) return;
    function onDocClick(e: MouseEvent) {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setQrPickerOpen(false);
      }
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [qrPickerOpen]);

  const applyQuickReplyToComposer = useCallback((qr: QuickReply) => {
    const nextText =
      qr.message_type === 'audio'
        ? ''
        : qr.caption || qr.message_content || '';
    setReplyText(nextText);

    if (qr.message_type !== 'text' && qr.media_object_key) {
      setAttachedMedia({
        message_type: qr.message_type,
        media_object_key: qr.media_object_key,
        media_url: qr.media_url,
        media_filename: qr.media_filename,
        media_mime_type: qr.media_mime_type,
        media_size: qr.media_size,
      });
    } else {
      setAttachedMedia(null);
    }

    setQrPickerOpen(false);
    setQrPickerSearch('');
    setSlashDismissed(true);
    requestAnimationFrame(() => composerInputRef.current?.focus());
  }, []);

  // Handle Quick Reply chosen via "Use" button from Quick Replies management page
  useEffect(() => {
    if (!pendingQuickReply) return;
    applyQuickReplyToComposer(pendingQuickReply);
    onToast(`Loaded "${pendingQuickReply.title}" into composer. Review and click Send.`);
    onClearPendingQuickReply?.();
  }, [pendingQuickReply, applyQuickReplyToComposer, onClearPendingQuickReply, onToast]);

  // Slash detection: opens suggestion popup when typing /...
  const slashQueryMatch = useMemo(() => {
    if (slashDismissed) return null;
    const m = replyText.match(/^\/([a-z0-9_-]*)$/i);
    return m ? m[0].toLowerCase() : null;
  }, [replyText, slashDismissed]);

  const slashSuggestions = useMemo(() => {
    if (slashQueryMatch === null) return [];
    const term = slashQueryMatch.slice(1);
    return quickReplies
      .filter((qr) => {
        if (!term) return true;
        return (
          qr.shortcut.toLowerCase().includes(slashQueryMatch) ||
          qr.title.toLowerCase().includes(term) ||
          qr.message_content.toLowerCase().includes(term)
        );
      })
      .slice(0, 8);
  }, [quickReplies, slashQueryMatch]);

  const slashOpen = slashQueryMatch !== null && slashSuggestions.length > 0;

  useEffect(() => {
    setSlashHighlightIdx(0);
  }, [slashQueryMatch]);

  const pickerFilteredReplies = useMemo(() => {
    const q = qrPickerSearch.trim().toLowerCase();
    if (!q) return quickReplies;
    return quickReplies.filter(
      (qr) =>
        qr.title.toLowerCase().includes(q) ||
        qr.shortcut.toLowerCase().includes(q) ||
        qr.message_content.toLowerCase().includes(q) ||
        (qr.media_filename || '').toLowerCase().includes(q)
    );
  }, [quickReplies, qrPickerSearch]);

  async function sendReply(e?: FormEvent) {
    e?.preventDefault();
    if ((!replyText.trim() && !attachedMedia) || !selectedConvo || sending) return;
    const convo = conversations.find((c) => c.id === selectedConvo);
    if (!convo?.contacts?.phone) return;
    setSending(true);
    try {
      if (attachedMedia) {
        await apiPost('/api/whatsapp/send-quick-reply', {
          conversation_id: convo.id,
          contact_id: convo.contact_id,
          to_phone: convo.contacts.phone,
          message_type: attachedMedia.message_type,
          text: replyText.trim(),
          caption: replyText.trim(),
          media_object_key: attachedMedia.media_object_key,
          media_filename: attachedMedia.media_filename,
          media_mime_type: attachedMedia.media_mime_type,
          media_size: attachedMedia.media_size,
        });
      } else {
        await apiPost('/api/whatsapp/send', {
          conversation_id: convo.id,
          contact_id: convo.contact_id,
          to_phone: convo.contacts.phone,
          body: replyText.trim(),
        });
      }
      setReplyText('');
      setAttachedMedia(null);
      setSlashDismissed(false);
      await loadMessagesForConvo(selectedConvo);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Message send failed');
    } finally {
      setSending(false);
    }
  }

  function handleComposerKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (slashOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashHighlightIdx((i) => (i + 1) % slashSuggestions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashHighlightIdx((i) => (i - 1 + slashSuggestions.length) % slashSuggestions.length);
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const chosen = slashSuggestions[slashHighlightIdx];
        if (chosen) applyQuickReplyToComposer(chosen);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setSlashDismissed(true);
        return;
      }
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendReply();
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

  return (
    <div className="space-y-4">
      {/* Lavender-Violet Inbox Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#18132a] dark:text-white">
            Chats
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            WhatsApp customer messages &amp; live conversations
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!hasNumber && (
            <button
              type="button"
              onClick={onOpenConnectNumber}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 text-xs font-bold cursor-pointer"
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
            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl wbc-btn-primary text-xs font-bold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Chat</span>
          </button>
        </div>
      </div>

      {/* Royal-Violet Segmented Control + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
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
            const active = filter === seg.id;
            return (
              <button
                key={seg.id}
                type="button"
                onClick={() => setFilter(seg.id)}
                className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  active
                    ? 'bg-[#7c3aed] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#6d28d9]'
                }`}
              >
                <span>{seg.label}</span>
                <span className="text-[11px] font-mono-num opacity-85">
                  ({seg.count})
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
            className="w-full pl-10 pr-4 py-2 text-xs sm:text-sm rounded-2xl border border-violet-100 dark:border-violet-900/50 bg-white/90 dark:bg-[#161329] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#7c3aed]"
          />
        </div>
      </div>

      {/* Main Split Inbox */}
      {loading ? (
        <div className="wbc-card p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-[#7c3aed]" />
          <span>Loading WhatsApp Inbox...</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Clean White Conversation Rows */}
          <div
            className={`lg:col-span-5 wbc-card overflow-hidden divide-y divide-violet-100/70 dark:divide-violet-900/40 max-h-[580px] overflow-y-auto ${
              selectedConvo ? 'hidden lg:block' : 'block'
            }`}
          >
            {filteredConversations.length === 0 ? (
              <div className="p-7 text-center space-y-3">
                <MessageSquare className="w-8 h-8 mx-auto text-violet-300" />
                <div className="text-sm font-bold text-[#18132a] dark:text-slate-100">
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
                      className="px-4 py-2 rounded-xl border border-violet-200 dark:border-violet-800 text-[#7c3aed] dark:text-violet-300 text-xs font-semibold cursor-pointer"
                    >
                      Connect WhatsApp
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setNewChatOpen(true)}
                    className="px-4 py-2 rounded-xl wbc-btn-primary text-xs font-semibold cursor-pointer"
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
                        className={`w-11 h-11 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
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
                      <div className="text-[11px] font-mono-num text-slate-400">
                        {timeStr}
                      </div>
                      <div className="text-[10px] font-bold text-[#7c3aed] dark:text-violet-300 mt-0.5">
                        {c.status === 'closed' ? 'Closed' : 'Open'}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Live Thread Panel */}
          <div
            className={`lg:col-span-7 wbc-card flex flex-col h-[580px] overflow-hidden ${
              selectedConvo ? 'flex' : 'hidden lg:flex'
            }`}
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-violet-100 dark:border-violet-900/40 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedConvo(null)}
                  className="lg:hidden w-8 h-8 rounded-full bg-[#f3eefe] dark:bg-violet-950/60 flex items-center justify-center text-[#7c3aed] dark:text-violet-300 cursor-pointer"
                  aria-label="Back to chat list"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#6d28d9] to-[#8b5cf6] text-white flex items-center justify-center text-xs font-bold shrink-0">
                  {activeThread
                    ? getInitials(activeThread.contacts?.name || activeThread.contacts?.phone || 'WA')
                    : 'WA'}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#18132a] dark:text-white truncate">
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
              className="flex-1 overflow-y-auto p-5 space-y-3 bg-[#faf8ff] dark:bg-[#100d1f]"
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
                      className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm shadow-xs space-y-2 ${
                        m.direction === 'outbound'
                          ? 'bg-[#7c3aed] text-white'
                          : 'bg-white dark:bg-[#1b1733] text-slate-900 dark:text-slate-100 border border-violet-100 dark:border-violet-800/40'
                      }`}
                    >
                      {m.media_type === 'image' && m.media_url && (
                        <img
                          src={m.media_url}
                          alt={m.body || 'WhatsApp image'}
                          referrerPolicy="no-referrer"
                          className="max-h-56 w-full object-cover rounded-xl"
                        />
                      )}
                      {m.media_type === 'video' && m.media_url && (
                        <video
                          src={m.media_url}
                          controls
                          className="max-h-56 w-full rounded-xl bg-black"
                        />
                      )}
                      {m.media_type === 'audio' && m.media_url && (
                        <audio src={m.media_url} controls className="w-full min-w-[220px]" />
                      )}
                      {m.media_type === 'document' && m.media_url && (
                        <a
                          href={m.media_url}
                          target="_blank"
                          rel="noreferrer"
                          className={`flex items-center gap-2 p-2.5 rounded-xl text-xs font-semibold ${
                            m.direction === 'outbound'
                              ? 'bg-white/15 text-white hover:bg-white/20'
                              : 'bg-[#f3eefe] dark:bg-violet-950/60 text-[#6d28d9] dark:text-violet-300'
                          }`}
                        >
                          <FileText className="w-4 h-4 shrink-0" />
                          <span className="truncate">Open attached document</span>
                        </a>
                      )}
                      {m.body && (
                        <div className="whitespace-pre-wrap break-words leading-relaxed">
                          {renderWhatsAppFormattedText(m.body)}
                        </div>
                      )}
                      <div
                        className={`text-[10px] font-mono-num flex items-center justify-end gap-1.5 ${
                          m.direction === 'outbound' ? 'text-white/75' : 'text-slate-400'
                        }`}
                      >
                        <span>
                          {new Date(m.created_at).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        {m.direction === 'outbound' && (
                          <span className="capitalize">{m.status}</span>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Composer Area + Floating Popups + Media Preview */}
            <div className="relative border-t border-violet-100 dark:border-violet-900/40 bg-white dark:bg-[#161329]" ref={pickerRef}>
              {/* WhatsApp-style / Shortcut Suggestion Popup */}
              {slashOpen && (
                <div
                  role="listbox"
                  aria-label="Quick Reply shortcut suggestions"
                  className="absolute bottom-full left-3 right-3 mb-2 rounded-2xl bg-white dark:bg-[#191532] border border-violet-200 dark:border-violet-800 shadow-2xl overflow-hidden z-30"
                >
                  <div className="px-4 py-2 border-b border-violet-100 dark:border-violet-900/50 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#6d28d9] dark:text-violet-300">
                    <span>Quick Reply Shortcuts</span>
                    <span className="text-slate-400 font-normal normal-case">
                      Tap or press Enter to insert
                    </span>
                  </div>
                  <div className="max-h-56 overflow-y-auto divide-y divide-violet-50 dark:divide-violet-900/30">
                    {slashSuggestions.map((qr, idx) => (
                      <button
                        key={qr.id}
                        type="button"
                        role="option"
                        aria-selected={idx === slashHighlightIdx}
                        onClick={() => applyQuickReplyToComposer(qr)}
                        className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                          idx === slashHighlightIdx
                            ? 'bg-[#f3eefe] dark:bg-violet-950/60'
                            : 'hover:bg-violet-50/70 dark:hover:bg-violet-950/30'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-[#7c3aed] dark:text-violet-300">
                              {qr.shortcut}
                            </span>
                            <span className="text-xs font-bold text-[#18132a] dark:text-white truncate">
                              {qr.title}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {qr.caption || qr.message_content || qr.media_filename || 'Media reply'}
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                          <MediaTypeBadgeIcon type={qr.message_type} />
                          <span className="capitalize">{qr.message_type}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Quick Reply Selection Popup (Opened via Composer Icon) */}
              {qrPickerOpen && (
                <div className="absolute bottom-full left-3 right-3 mb-2 rounded-2xl bg-white dark:bg-[#191532] border border-violet-200 dark:border-violet-800 shadow-2xl overflow-hidden z-30">
                  <div className="p-3 border-b border-violet-100 dark:border-violet-900/50 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-[#18132a] dark:text-white">
                        Insert Quick Reply
                      </span>
                      <div className="flex items-center gap-2">
                        {onOpenQuickReplies && (
                          <button
                            type="button"
                            onClick={() => {
                              setQrPickerOpen(false);
                              onOpenQuickReplies();
                            }}
                            className="text-[11px] font-semibold text-[#7c3aed] hover:underline cursor-pointer"
                          >
                            Manage
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setQrPickerOpen(false)}
                          aria-label="Close Quick Replies picker"
                          className="p-1 rounded-full text-slate-400 hover:bg-violet-50 dark:hover:bg-violet-950/50 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="search"
                        value={qrPickerSearch}
                        onChange={(e) => setQrPickerSearch(e.target.value)}
                        placeholder="Search quick replies, /shortcut, or media..."
                        className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-violet-100 dark:border-violet-900/50 bg-[#faf8ff] dark:bg-[#1e1a36] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#7c3aed]"
                      />
                    </div>
                  </div>

                  <div className="max-h-60 overflow-y-auto divide-y divide-violet-50 dark:divide-violet-900/30">
                    {pickerFilteredReplies.length === 0 ? (
                      <div className="p-5 text-center space-y-2">
                        <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                          {quickReplies.length === 0
                            ? 'No Quick Replies saved yet.'
                            : 'No matching Quick Replies.'}
                        </div>
                        {onOpenQuickReplies && (
                          <button
                            type="button"
                            onClick={() => {
                              setQrPickerOpen(false);
                              onOpenQuickReplies();
                            }}
                            className="px-3.5 py-1.5 rounded-xl wbc-btn-primary text-xs font-semibold cursor-pointer"
                          >
                            Open Quick Replies
                          </button>
                        )}
                      </div>
                    ) : (
                      pickerFilteredReplies.map((qr) => (
                        <button
                          key={qr.id}
                          type="button"
                          onClick={() => applyQuickReplyToComposer(qr)}
                          className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#f3eefe]/70 dark:hover:bg-violet-950/40 transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-bold text-[#7c3aed] dark:text-violet-300">
                                {qr.shortcut}
                              </span>
                              <span className="text-xs font-bold text-[#18132a] dark:text-white truncate">
                                {qr.title}
                              </span>
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {qr.caption || qr.message_content || qr.media_filename || 'Media reply'}
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                            <MediaTypeBadgeIcon type={qr.message_type} />
                            <span className="capitalize">{qr.message_type}</span>
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* Attached Media Preview Strip Before Manual Send */}
              {attachedMedia && (
                <div className="px-3.5 pt-3">
                  <div className="p-2.5 rounded-2xl border border-violet-200 dark:border-violet-800/60 bg-[#faf8ff] dark:bg-[#1e1a36] flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {attachedMedia.message_type === 'image' && attachedMedia.media_url ? (
                        <img
                          src={attachedMedia.media_url}
                          alt={attachedMedia.media_filename || 'Attached image'}
                          referrerPolicy="no-referrer"
                          className="w-12 h-12 rounded-xl object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-xl bg-[#f3eefe] dark:bg-violet-950/60 text-[#7c3aed] dark:text-violet-300 flex items-center justify-center shrink-0">
                          <MediaTypeBadgeIcon type={attachedMedia.message_type} />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#18132a] dark:text-white truncate">
                          {attachedMedia.media_filename || `${attachedMedia.message_type} attachment`}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                          <span className="capitalize">{attachedMedia.message_type}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-num">{formatFileSize(attachedMedia.media_size)}</span>
                        </div>
                        {attachedMedia.message_type === 'video' && attachedMedia.media_url && (
                          <video src={attachedMedia.media_url} controls className="mt-1.5 max-h-24 rounded-lg" />
                        )}
                        {attachedMedia.message_type === 'audio' && attachedMedia.media_url && (
                          <audio src={attachedMedia.media_url} controls className="mt-1.5 h-8 max-w-full" />
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAttachedMedia(null)}
                      aria-label="Remove attached media"
                      className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 shrink-0 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              <form onSubmit={sendReply} className="p-3.5 flex items-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    loadQuickReplies();
                    setQrPickerOpen((v) => !v);
                  }}
                  aria-label="Quick Replies"
                  title="Insert Quick Reply (or type /)"
                  disabled={!selectedConvo}
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-40 ${
                    qrPickerOpen
                      ? 'bg-[#7c3aed] text-white'
                      : 'bg-[#f3eefe] dark:bg-[#1e1a36] text-[#6d28d9] dark:text-violet-300 hover:bg-violet-200/70 dark:hover:bg-violet-950/60'
                  }`}
                >
                  <Zap className="w-4 h-4" />
                </button>

                <textarea
                  ref={composerInputRef}
                  rows={1}
                  value={replyText}
                  onChange={(e) => {
                    setReplyText(e.target.value);
                    setSlashDismissed(false);
                  }}
                  onKeyDown={handleComposerKeyDown}
                  placeholder={
                    attachedMedia?.message_type === 'audio'
                      ? 'Audio ready to send (click Send)...'
                      : 'Type a message or / for Quick Replies...'
                  }
                  disabled={!selectedConvo || attachedMedia?.message_type === 'audio'}
                  className="flex-1 min-h-[42px] max-h-28 px-4 py-2.5 text-sm rounded-2xl border border-violet-100 dark:border-violet-900/50 bg-[#faf8ff] dark:bg-[#1e1a36] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#7c3aed] resize-none disabled:opacity-60"
                />

                <button
                  type="submit"
                  disabled={sending || !selectedConvo || (!replyText.trim() && !attachedMedia)}
                  className="min-h-[42px] inline-flex items-center gap-1.5 px-5 py-2 rounded-2xl wbc-btn-primary text-xs font-semibold disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  <span>Send</span>
                </button>
              </form>
            </div>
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
              <h3 className="text-lg font-bold text-[#18132a] dark:text-white">
                Start New WhatsApp Chat
              </h3>
              <button
                type="button"
                onClick={() => setNewChatOpen(false)}
                className="p-2 rounded-full text-slate-400 hover:bg-violet-50 dark:hover:bg-violet-950/40 cursor-pointer"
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
                  className="w-full px-3.5 py-2.5 text-sm rounded-2xl border border-violet-100 dark:border-violet-900/50 bg-[#faf8ff] dark:bg-[#1e1a36] text-slate-900 dark:text-white"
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
                className="w-full px-4 py-2.5 text-sm font-mono-num rounded-2xl border border-violet-100 dark:border-violet-900/50 bg-[#faf8ff] dark:bg-[#1e1a36] text-slate-900 dark:text-white"
              />
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Contact name (optional)"
                className="w-full px-4 py-2.5 text-sm rounded-2xl border border-violet-100 dark:border-violet-900/50 bg-[#faf8ff] dark:bg-[#1e1a36] text-slate-900 dark:text-white"
              />

              <div className="inline-flex gap-1 p-1 rounded-2xl bg-[#f3eefe] dark:bg-[#1d1836]">
                <button
                  type="button"
                  onClick={() => setNewMessageType('text')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                    newMessageType === 'text'
                      ? 'bg-[#7c3aed] text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Text Message
                </button>
                <button
                  type="button"
                  onClick={() => setNewMessageType('template')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                    newMessageType === 'template'
                      ? 'bg-[#7c3aed] text-white'
                      : 'text-slate-600 dark:text-slate-300'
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
                  className="w-full px-4 py-2.5 text-sm rounded-2xl border border-violet-100 dark:border-violet-900/50 bg-[#faf8ff] dark:bg-[#1e1a36] text-slate-900 dark:text-white"
                />
              ) : templates.length === 0 ? (
                <div className="p-3.5 rounded-2xl bg-[#faf8ff] dark:bg-[#1e1a36] text-xs text-slate-500">
                  No templates saved yet. Create one in ⋮ Menu → Templates or send a Text Message.
                </div>
              ) : (
                <select
                  value={newTemplateName}
                  onChange={(e) => setNewTemplateName(e.target.value)}
                  className="w-full px-4 py-2.5 text-sm rounded-2xl border border-violet-100 dark:border-violet-900/50 bg-[#faf8ff] dark:bg-[#1e1a36] text-slate-900 dark:text-white"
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
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-2xl wbc-btn-primary text-sm font-semibold cursor-pointer disabled:opacity-50"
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
