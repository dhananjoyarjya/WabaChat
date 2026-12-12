import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Calendar,
  Clock,
  HardDrive,
  Headphones,
  Loader2,
  MessageSquare,
  Search,
  Send,
  UserCheck,
  Zap,
} from 'lucide-react';
import { PLANS, type PlanId } from '../lib/constants';
import { supabase } from '../lib/supabase';
import type { Profile, SupportMessage, SupportSession } from '../types';
import { PlanBadge } from './PlanBadge';

interface EmployeePortalViewProps {
  profile: Profile;
  activeTab: 'Messages' | 'Customer lookup';
  onToast: (msg: string) => void;
}

export function EmployeePortalView({ profile, activeTab, onToast }: EmployeePortalViewProps) {
  const [waitingQueue, setWaitingQueue] = useState<SupportSession[]>([]);
  const [closedSessions, setClosedSessions] = useState<SupportSession[]>([]);
  const [activeSession, setActiveSession] = useState<SupportSession | null>(null);
  const [inboxFilter, setInboxFilter] = useState<'ongoing' | 'waiting' | 'closed'>('ongoing');
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const [lookupEmail, setLookupEmail] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [lookupResult, setLookupResult] = useState<{
    profile: Profile;
    planId: PlanId;
    expiresAt: string | null;
    totalGb: number;
    usedGb: number;
  } | null>(null);

  useEffect(() => {
    supabase.from('employee_presence').upsert({
      employee_id: profile.id,
      online: true,
      last_online: new Date().toISOString(),
      current_screen: activeTab,
      updated_at: new Date().toISOString(),
    });
  }, [profile.id, activeTab]);

  useEffect(() => {
    const handleUnload = () => {
      supabase.from('employee_presence').upsert({
        employee_id: profile.id,
        online: false,
        last_offline: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
    };
    window.addEventListener('beforeunload', handleUnload);
    return () => window.removeEventListener('beforeunload', handleUnload);
  }, [profile.id]);

  useEffect(() => {
    supabase
      .from('support_assistant_sessions')
      .select('*')
      .eq('status', 'waiting')
      .order('created_at', { ascending: true })
      .then(({ data }) => {
        if (data) setWaitingQueue(data as SupportSession[]);
      });

    supabase
      .from('support_assistant_sessions')
      .select('*')
      .eq('employee_id', profile.id)
      .eq('status', 'closed')
      .order('updated_at', { ascending: false })
      .limit(10)
      .then(({ data }) => {
        if (data) setClosedSessions(data as SupportSession[]);
      });

    supabase
      .from('support_assistant_sessions')
      .select('*')
      .eq('employee_id', profile.id)
      .eq('status', 'active')
      .order('created_at', { ascending: false })
      .limit(1)
      .then(({ data }) => {
        if (data?.[0]) {
          const ses = data[0] as SupportSession;
          setActiveSession(ses);
          supabase
            .from('messages')
            .select('*')
            .eq('session_id', ses.id)
            .order('created_at', { ascending: true })
            .then(({ data: ms }) => {
              if (ms) setMessages(ms as SupportMessage[]);
            });
        }
      });

    const channel = supabase
      .channel(`employee-queue-${profile.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'support_assistant_sessions' },
        (payload) => {
          const s = payload.new as SupportSession;
          if (s.status === 'waiting') {
            setWaitingQueue((prev) => (prev.some((x) => x.id === s.id) ? prev : [...prev, s]));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'support_assistant_sessions' },
        (payload) => {
          const s = payload.new as SupportSession;
          if (s.status !== 'waiting') {
            setWaitingQueue((prev) => prev.filter((x) => x.id !== s.id));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        (payload) => {
          const msg = payload.new as SupportMessage;
          setActiveSession((cur) => {
            if (cur && msg.session_id === cur.id && msg.sender_id !== profile.id) {
              setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
            }
            return cur;
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [profile.id]);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages]);

  async function acceptSession(session: SupportSession) {
    const agentName = profile.full_name || profile.email.split('@')[0];
    const { data, error } = await supabase
      .from('support_assistant_sessions')
      .update({
        status: 'active',
        employee_id: profile.id,
        employee_name: agentName,
        updated_at: new Date().toISOString(),
      })
      .eq('id', session.id)
      .eq('status', 'waiting')
      .select();

    setWaitingQueue((prev) => prev.filter((x) => x.id !== session.id));

    if (error || !data?.length) {
      onToast('Another agent accepted this chat.');
      return;
    }

    const accepted = data[0] as SupportSession;
    setActiveSession(accepted);
    setInboxFilter('ongoing');
    const { data: ms } = await supabase
      .from('messages')
      .select('*')
      .eq('session_id', accepted.id)
      .order('created_at', { ascending: true });
    setMessages((ms || []) as SupportMessage[]);
  }

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    const text = reply.trim();
    if (!text || !activeSession || sending) return;
    setSending(true);
    setReply('');
    const { data, error } = await supabase
      .from('messages')
      .insert({
        session_id: activeSession.id,
        sender_id: profile.id,
        sender_kind: 'employee',
        body: text,
      })
      .select()
      .single();
    setSending(false);
    if (error) {
      onToast(error.message);
      setReply(text);
      return;
    }
    if (data) setMessages((prev) => [...prev, data as SupportMessage]);
  }

  async function closeActiveSession() {
    if (!activeSession) return;
    const closedOne = { ...activeSession, status: 'closed' as const };
    await supabase
      .from('support_assistant_sessions')
      .update({ status: 'closed', updated_at: new Date().toISOString() })
      .eq('id', activeSession.id);
    setClosedSessions((prev) => [closedOne, ...prev]);
    setActiveSession(null);
    setMessages([]);
    onToast('Support session closed.');
  }

  async function handleLookup(e: FormEvent) {
    e.preventDefault();
    const email = lookupEmail.trim().toLowerCase();
    if (!email) return;
    setLookupLoading(true);
    setLookupError('');
    setLookupResult(null);

    const { data: p } = await supabase.from('profiles').select('*').eq('email', email).maybeSingle();
    if (!p) {
      setLookupLoading(false);
      setLookupError('No customer with that email.');
      return;
    }

    const { data: sub } = await supabase
      .from('subscriptions')
      .select('*')
      .eq('user_id', p.id)
      .eq('status', 'active')
      .order('starts_at', { ascending: false })
      .limit(1);

    const { data: usage } = await supabase
      .from('storage_usage')
      .select('bytes_used')
      .eq('user_id', p.id)
      .maybeSingle();

    const pid = (sub?.[0]?.plan_id || 'trial') as PlanId;
    const totalGb = Number(sub?.[0]?.custom_storage_gb ?? PLANS[pid].storageGb);
    const usedGb = Number(((usage?.bytes_used || 0) / 1073741824).toFixed(2));

    setLookupResult({
      profile: p as Profile,
      planId: pid,
      expiresAt: sub?.[0]?.expires_at || null,
      totalGb,
      usedGb,
    });
    setLookupLoading(false);
  }

  return (
    <div className="space-y-5">
      {activeTab === 'Messages' && (
        <div className="space-y-4">
          {/* Header & Royal-Violet Segmented Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-[#18132a] dark:text-white">
                Agent Inbox
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {activeSession
                  ? `Active session #${activeSession.id.slice(0, 8)}`
                  : 'Online · Incoming support chats stream automatically'}
              </p>
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-[#f3eefe] dark:bg-[#1d1836] border border-violet-200/70 dark:border-violet-800/40 overflow-x-auto">
              {(
                [
                  { id: 'ongoing', label: 'Ongoing', count: activeSession ? 1 : 0 },
                  { id: 'waiting', label: 'Waiting', count: waitingQueue.length },
                  { id: 'closed', label: 'Completed', count: closedSessions.length },
                ] as const
              ).map((seg) => {
                const active = inboxFilter === seg.id;
                return (
                  <button
                    key={seg.id}
                    type="button"
                    onClick={() => setInboxFilter(seg.id)}
                    className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                      active
                        ? 'bg-[#7c3aed] text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#6d28d9]'
                    }`}
                  >
                    <span>{seg.label}</span>
                    <span className="text-[11px] font-mono-num opacity-80">({seg.count})</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left Clean White Queue Cards */}
            <div className="lg:col-span-5 space-y-3.5 max-h-[540px] overflow-y-auto pr-0.5">
              {inboxFilter === 'ongoing' && (
                <>
                  {!activeSession ? (
                    <div className="wbc-card p-7 text-sm text-slate-500 dark:text-slate-400 text-center space-y-2">
                      <Headphones className="w-7 h-7 mx-auto text-[#7c3aed] opacity-60" />
                      <p>No active chat right now. Switch to Waiting or wait for an incoming request.</p>
                    </div>
                  ) : (
                    <div className="wbc-card p-5 space-y-3.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-full bg-[#f3eefe] dark:bg-violet-950/60 text-[#6d28d9] dark:text-violet-300 flex items-center justify-center text-xs font-bold shrink-0">
                            CS
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-[#18132a] dark:text-white truncate">
                              Session #{activeSession.id.slice(0, 8)}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-num truncate">
                              {activeSession.employee_name || profile.email} ·{' '}
                              {new Date(activeSession.created_at).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                          </div>
                        </div>
                        <span className="text-xs font-bold text-[#059669] dark:text-emerald-400 whitespace-nowrap shrink-0">
                          Live
                        </span>
                      </div>
                      <div className="rounded-2xl bg-[#faf8ff] dark:bg-[#1e1a36] border border-violet-100 dark:border-violet-800/40 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-600 dark:text-slate-300 font-mono-num">
                          {messages.length} messages in thread
                        </span>
                        <button
                          type="button"
                          onClick={closeActiveSession}
                          className="px-3.5 py-1.5 rounded-xl border border-rose-200 dark:border-rose-800/50 text-rose-600 dark:text-rose-300 text-xs font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/30 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Close chat
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}

              {inboxFilter === 'waiting' && (
                <>
                  {waitingQueue.length === 0 ? (
                    <div className="wbc-card p-6 text-sm text-slate-500 dark:text-slate-400 text-center">
                      Support queue is clear.
                    </div>
                  ) : (
                    waitingQueue.map((ses) => (
                      <div key={ses.id} className="wbc-card p-5 space-y-3.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-full bg-[#fff1eb] dark:bg-orange-950/40 text-[#e6612d] dark:text-orange-300 flex items-center justify-center text-xs font-bold shrink-0">
                              <Headphones className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-[#18132a] dark:text-white">
                                Ticket #{ses.id.slice(0, 8)}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono-num">
                                Waiting ·{' '}
                                {new Date(ses.created_at).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </div>
                            </div>
                          </div>
                          <span className="text-xs font-bold text-[#7c3aed] dark:text-violet-300 whitespace-nowrap shrink-0">
                            New
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => acceptSession(ses)}
                          className="w-full min-h-[42px] py-2.5 rounded-2xl wbc-btn-primary text-xs font-semibold cursor-pointer"
                        >
                          Accept conversation
                        </button>
                      </div>
                    ))
                  )}
                </>
              )}

              {inboxFilter === 'closed' && (
                <>
                  {closedSessions.length === 0 ? (
                    <div className="wbc-card p-6 text-sm text-slate-500 dark:text-slate-400 text-center">
                      No recently completed sessions.
                    </div>
                  ) : (
                    closedSessions.map((ses) => (
                      <div key={ses.id} className="wbc-card p-4 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-sm font-bold text-[#18132a] dark:text-white">
                            Session #{ses.id.slice(0, 8)}
                          </div>
                          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                            Completed
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                          Closed {new Date(ses.updated_at || ses.created_at).toLocaleString()}
                        </div>
                      </div>
                    ))
                  )}
                </>
              )}
            </div>

            {/* Right Live Conversation Thread */}
            <div className="lg:col-span-7 wbc-card flex flex-col h-[540px] overflow-hidden">
              <div className="px-5 py-4 border-b border-violet-100/70 dark:border-violet-900/40 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#18132a] dark:text-white">
                    Agent Support Console
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {activeSession
                      ? `Active session ${activeSession.id.slice(0, 8)}`
                      : 'No active chat. Incoming requests appear automatically.'}
                  </p>
                </div>
                {activeSession && (
                  <button
                    onClick={closeActiveSession}
                    className="px-3.5 py-1.5 rounded-xl border border-violet-200/80 dark:border-violet-800/50 text-xs font-semibold text-[#6d28d9] dark:text-violet-300 hover:bg-[#f3eefe] dark:hover:bg-violet-950/40 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Close chat
                  </button>
                )}
              </div>

              <div
                ref={listRef}
                className="flex-1 overflow-y-auto p-5 space-y-3 bg-[#faf8ff] dark:bg-[#100d1f]"
              >
                {!activeSession ? (
                  <div className="text-center py-20 text-sm text-slate-400 space-y-2">
                    <MessageSquare className="w-7 h-7 mx-auto opacity-50 text-[#7c3aed]" />
                    <p>Waiting for customer requests...</p>
                  </div>
                ) : (
                  messages.map((m) => {
                    const isMe = m.sender_id === profile.id;
                    return (
                      <div key={m.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-sm shadow-xs ${
                            isMe
                              ? 'bg-[#7c3aed] text-white'
                              : 'bg-white dark:bg-[#1b1733] border border-violet-100 dark:border-violet-800/40 text-[#18132a] dark:text-slate-100'
                          }`}
                        >
                          <p className="whitespace-pre-wrap break-words">{m.body}</p>
                          <div
                            className={`mt-1 text-[10px] font-mono-num ${
                              isMe ? 'text-white/75' : 'text-slate-400'
                            }`}
                          >
                            {new Date(m.created_at).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <form
                onSubmit={handleSend}
                className="p-3.5 sm:p-4 border-t border-violet-100/70 dark:border-violet-900/40 flex flex-wrap items-center gap-2 bg-white dark:bg-[#161329]"
              >
                <input
                  type="text"
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  placeholder="Reply to customer..."
                  className="flex-1 min-w-[180px] px-4 py-2.5 text-sm rounded-2xl border border-violet-100 dark:border-violet-900/50 bg-[#faf8ff] dark:bg-[#1e1a36] text-[#18132a] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#7c3aed]"
                />
                <button
                  type="button"
                  onClick={() => setReply('Thanks for reaching out. Let me check that for you.')}
                  className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl border border-violet-200/80 dark:border-violet-800/50 text-xs font-semibold text-[#6d28d9] dark:text-violet-300 hover:bg-[#f3eefe] dark:hover:bg-violet-950/40 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5 text-[#7c3aed]" />
                  <span>Quick reply</span>
                </button>
                <button
                  type="submit"
                  disabled={!activeSession || sending || !reply.trim()}
                  className="min-h-[42px] inline-flex items-center gap-1.5 px-5 py-2 rounded-2xl wbc-btn-primary text-sm font-semibold disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>Send</span>
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'Customer lookup' && (
        <div className="max-w-3xl mx-auto space-y-5">
          {/* Lavender Hero Search Header */}
          <div className="wbc-hero-wash rounded-[28px] p-6 sm:p-7 text-white shadow-md space-y-4">
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                Customer Lookup
              </h1>
              <p className="text-xs text-white/85 mt-0.5">
                Inspect live customer plan status, validity, and vault quota
              </p>
            </div>

            <form onSubmit={handleLookup} className="flex flex-wrap gap-2.5">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-white/80 absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  value={lookupEmail}
                  onChange={(e) => setLookupEmail(e.target.value)}
                  placeholder="Customer email address"
                  required
                  className="w-full wbc-glass pl-11 pr-4 py-3 text-sm rounded-full text-white placeholder:text-white/75 focus:outline-none focus:ring-2 focus:ring-white/60"
                />
              </div>
              <button
                type="submit"
                disabled={lookupLoading}
                className="min-h-[46px] inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-white hover:bg-violet-50 text-[#6d28d9] text-sm font-bold whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
              >
                {lookupLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                <span>Search</span>
              </button>
            </form>
          </div>

          {lookupError && (
            <div className="wbc-card p-4 text-sm font-medium text-rose-600 dark:text-rose-400">
              {lookupError}
            </div>
          )}

          {lookupResult && (
            <div className="wbc-card overflow-hidden divide-y divide-violet-100/70 dark:divide-violet-900/40">
              <div className="p-5 sm:p-6 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3.5">
                  <div className="w-11 h-11 rounded-full bg-[#f3eefe] dark:bg-violet-950/60 text-[#6d28d9] dark:text-violet-300 flex items-center justify-center text-sm font-bold shrink-0">
                    <UserCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-[#18132a] dark:text-white">
                      {lookupResult.profile.email}
                    </h3>
                    <div className="text-xs text-slate-500 dark:text-slate-400">Customer account</div>
                  </div>
                </div>
                <PlanBadge planId={lookupResult.planId} />
              </div>

              <div className="px-5 sm:px-6 py-4 flex items-center justify-between text-sm">
                <div className="flex items-center gap-3 text-slate-600 dark:text-slate-300">
                  <Calendar className="w-4 h-4 text-[#7c3aed]" />
                  <span>Valid until</span>
                </div>
                <span className="font-mono-num font-bold text-[#18132a] dark:text-white">
                  {lookupResult.expiresAt
                    ? new Date(lookupResult.expiresAt).toLocaleDateString()
                    : '—'}
                </span>
              </div>

              <div className="px-5 sm:px-6 py-4 space-y-2.5">
                <div className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-3 text-slate-600 dark:text-slate-300">
                    <HardDrive className="w-4 h-4 text-[#7c3aed]" />
                    <span>Vault storage</span>
                  </div>
                  <span className="font-mono-num font-bold text-[#18132a] dark:text-white">
                    {lookupResult.usedGb} / {lookupResult.totalGb} GB (Remaining{' '}
                    {Math.max(0, lookupResult.totalGb - lookupResult.usedGb).toFixed(2)} GB)
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-[#f3eefe] dark:bg-[#1e1a36] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#6d28d9] via-[#7c3aed] to-[#10b981]"
                    style={{
                      width: `${
                        lookupResult.totalGb > 0
                          ? Math.min(100, (lookupResult.usedGb / lookupResult.totalGb) * 100)
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>

              <div className="px-5 sm:px-6 py-4 flex items-center justify-between text-sm">
                <div className="flex items-center gap-3 text-slate-600 dark:text-slate-300">
                  <Clock className="w-4 h-4 text-[#7c3aed]" />
                  <span>Last seen</span>
                </div>
                <span className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
                  {new Date(lookupResult.profile.last_seen).toLocaleString()}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Incoming Customer Request Modal */}
      {waitingQueue[0] && (
        <div className="fixed inset-0 z-50 bg-[#0d0b18]/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-sm w-full wbc-card p-6 shadow-2xl space-y-4">
            <div className="wbc-hero-wash rounded-2xl p-4 text-white flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold">New chat request</h3>
                <p className="text-xs text-white/85 mt-0.5 font-mono-num">
                  Ticket #{waitingQueue[0].id.slice(0, 8)}
                </p>
              </div>
              <span className="text-xs font-bold text-white/95">Waiting</span>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              A customer is waiting in the live support queue.
            </p>
            <div className="flex gap-2.5">
              <button
                onClick={() => acceptSession(waitingQueue[0])}
                className="flex-1 min-h-[44px] px-4 py-2.5 rounded-2xl wbc-btn-primary text-sm font-semibold cursor-pointer"
              >
                Accept
              </button>
              <button
                onClick={() => setWaitingQueue((prev) => prev.slice(1))}
                className="min-h-[44px] px-4 py-2.5 rounded-2xl border border-violet-200/80 dark:border-violet-800/50 text-sm font-semibold text-[#6d28d9] dark:text-violet-300 hover:bg-[#f3eefe] dark:hover:bg-violet-950/40 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
