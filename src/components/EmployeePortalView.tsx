import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Loader2, Search, Send, Zap } from 'lucide-react';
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
  const [activeSession, setActiveSession] = useState<SupportSession | null>(null);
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
    await supabase
      .from('support_assistant_sessions')
      .update({ status: 'closed', updated_at: new Date().toISOString() })
      .eq('id', activeSession.id);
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
    <div className="space-y-6">
      {activeTab === 'Messages' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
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
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Close chat
              </button>
            )}
          </div>

          <div ref={listRef} className="h-96 overflow-y-auto p-5 space-y-3 bg-slate-50/50 dark:bg-slate-950/40">
            {!activeSession ? (
              <div className="text-center py-16 text-sm text-slate-500 dark:text-slate-400">
                Waiting for customer requests...
              </div>
            ) : (
              messages.map((m) => {
                const isMe = m.sender_id === profile.id;
                return (
                  <div key={m.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[75%] rounded-2xl px-4 py-2.5 text-sm ${
                        isMe
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {m.body}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <form
            onSubmit={handleSend}
            className="p-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2.5"
          >
            <input
              type="text"
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              placeholder="Reply to customer..."
              className="flex-1 min-w-[200px] px-4 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={() => setReply('Thanks for reaching out. Let me check that for you.')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Quick reply</span>
            </button>
            <button
              type="submit"
              disabled={!activeSession || sending || !reply.trim()}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>Send</span>
            </button>
          </form>
        </div>
      )}

      {activeTab === 'Customer lookup' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
          <form onSubmit={handleLookup} className="flex flex-wrap gap-3">
            <input
              type="email"
              value={lookupEmail}
              onChange={(e) => setLookupEmail(e.target.value)}
              placeholder="Customer email address"
              required
              className="flex-1 min-w-[220px] px-4 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={lookupLoading}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold cursor-pointer"
            >
              {lookupLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              <span>Search</span>
            </button>
          </form>

          {lookupError && <p className="text-sm text-rose-600 dark:text-rose-400">{lookupError}</p>}

          {lookupResult && (
            <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {lookupResult.profile.email}
                </h3>
                <PlanBadge planId={lookupResult.planId} />
              </div>
              <div className="text-sm text-slate-600 dark:text-slate-300 font-mono-num">
                Valid until{' '}
                {lookupResult.expiresAt
                  ? new Date(lookupResult.expiresAt).toLocaleDateString()
                  : '—'}
              </div>
              <div className="text-sm text-slate-600 dark:text-slate-300 font-mono-num">
                Total {lookupResult.totalGb} GB · Used {lookupResult.usedGb} GB · Remaining{' '}
                {Math.max(0, lookupResult.totalGb - lookupResult.usedGb).toFixed(2)} GB
              </div>
              <div className="text-xs text-slate-500">
                Last seen {new Date(lookupResult.profile.last_seen).toLocaleString()}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Incoming Customer Request Modal */}
      {waitingQueue[0] && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="max-w-sm w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              New chat request
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              A customer is waiting in the live support queue.
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => acceptSession(waitingQueue[0])}
                className="flex-1 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
              >
                Accept
              </button>
              <button
                onClick={() => setWaitingQueue((prev) => prev.slice(1))}
                className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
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
