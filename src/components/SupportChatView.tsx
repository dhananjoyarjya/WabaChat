import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Headphones, Loader2, MessageCircle, Send } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { Profile, SupportMessage, SupportSession } from '../types';

interface SupportChatViewProps {
  profile: Profile;
  onToast: (msg: string) => void;
}

export function SupportChatView({ profile, onToast }: SupportChatViewProps) {
  const [session, setSession] = useState<SupportSession | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      const { data: existing } = await supabase
        .from('support_assistant_sessions')
        .select('*')
        .eq('customer_id', profile.id)
        .neq('status', 'closed')
        .order('created_at', { ascending: false })
        .limit(1);

      const cur = (existing?.[0] as SupportSession | undefined) || null;
      if (!active) return;
      setSession(cur);

      if (cur) {
        const { data: msgs } = await supabase
          .from('messages')
          .select('*')
          .eq('session_id', cur.id)
          .order('created_at', { ascending: true });
        if (active && msgs) {
          setMessages(msgs as SupportMessage[]);
        }
      }
      setLoading(false);
    }

    load();

    const channel = supabase
      .channel(`support-customer-${profile.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'support_assistant_sessions',
          filter: `customer_id=eq.${profile.id}`,
        },
        (payload) => {
          const updated = payload.new as SupportSession;
          setSession(updated);
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
        },
        (payload) => {
          const msg = payload.new as SupportMessage;
          setSession((curSession) => {
            if (curSession && msg.session_id === curSession.id && msg.sender_id !== profile.id) {
              setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
            }
            return curSession;
          });
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [profile.id]);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, session?.status]);

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending) return;

    setSending(true);
    setInput('');

    try {
      let curSession = session;
      if (!curSession) {
        const { data: created, error: createErr } = await supabase
          .from('support_assistant_sessions')
          .insert({ customer_id: profile.id, status: 'waiting' })
          .select()
          .single();
        if (createErr || !created) {
          throw new Error(createErr?.message || 'Could not start support session.');
        }
        curSession = created as SupportSession;
        setSession(curSession);
      }

      const { data: inserted, error: msgErr } = await supabase
        .from('messages')
        .insert({
          session_id: curSession.id,
          sender_id: profile.id,
          sender_kind: 'customer',
          body: text,
        })
        .select()
        .single();

      if (msgErr) throw new Error(msgErr.message);
      if (inserted) {
        setMessages((prev) => [...prev, inserted as SupportMessage]);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Message failed');
      setInput(text);
    } finally {
      setSending(false);
    }
  }

  const statusKey = session?.status === 'active' ? 'Live' : session?.status === 'waiting' ? 'Queued' : 'Ready';
  const cardGradient =
    session?.status === 'active'
      ? 'wbc-grad-ocean'
      : session?.status === 'waiting'
      ? 'wbc-grad-coral'
      : 'wbc-grad-violet';

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      {/* Apple Inbox White Header & Obsidian Status Segmented Control */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#111318] dark:text-white">
            Support Inbox
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Real-time direct connection to WabaChat specialists
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#f2f3f8] dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
          {(['Live', 'Queued', 'Ready'] as const).map((label) => {
            const active = statusKey === label;
            return (
              <span
                key={label}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#111318] text-white dark:bg-white dark:text-[#111318] shadow-xs'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {label}
              </span>
            );
          })}
        </div>
      </div>

      {/* Signature Gradient Support Card (Matching Reference Center Screen) */}
      <div className={`${cardGradient} rounded-[24px] p-5 text-white shadow-md`}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-full bg-white/25 backdrop-blur-sm flex items-center justify-center shrink-0">
              <Headphones className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="text-base font-bold">
                {session?.status === 'active'
                  ? session.employee_name || 'Support Specialist'
                  : session?.status === 'waiting'
                  ? 'Connecting to an agent'
                  : 'Start a live support conversation'}
              </div>
              <div className="text-xs text-white/85 mt-0.5">
                {session?.status === 'active'
                  ? `Session #${session.id.slice(0, 8)} · Connected`
                  : session?.status === 'waiting'
                  ? 'Kindly wait while the next available specialist accepts'
                  : 'Send a message below to open a live ticket'}
              </div>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full bg-white text-[#111318] text-[11px] font-bold shrink-0">
            {statusKey}
          </span>
        </div>
      </div>

      {/* Crisp Thread & Composer */}
      <div className="wbc-card overflow-hidden">
        <div
          ref={listRef}
          className="h-[390px] sm:h-[430px] overflow-y-auto p-5 space-y-3 bg-[#f7f8fc] dark:bg-slate-950/40"
        >
          {loading ? (
            <div className="flex items-center justify-center h-full text-slate-400 text-sm gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#6e73e8]" />
              <span>Loading conversation...</span>
            </div>
          ) : (
            <>
              {messages.length === 0 && (
                <div className="text-center py-16 text-sm text-slate-500 dark:text-slate-400 space-y-2">
                  <MessageCircle className="w-7 h-7 mx-auto opacity-45" />
                  <p>Start a conversation below. An agent will accept your request in real time.</p>
                </div>
              )}

              {messages.map((m) => {
                const isMe = m.sender_id === profile.id;
                return (
                  <div key={m.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[78%] rounded-[20px] px-4 py-2.5 text-sm shadow-xs ${
                        isMe
                          ? 'bg-[#111318] text-white dark:bg-[#6e73e8]'
                          : 'bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      <p className="whitespace-pre-wrap break-words leading-relaxed">{m.body}</p>
                      <div
                        className={`mt-1 text-[10px] font-mono-num ${
                          isMe ? 'text-white/65' : 'text-slate-400'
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
              })}

              {session?.status === 'waiting' && (
                <div className="text-center text-xs text-slate-500 dark:text-slate-400 py-2">
                  Kindly wait, we are connecting you to an available agent.
                </div>
              )}

              {session?.status === 'active' && (
                <div className="text-center text-xs font-semibold text-emerald-700 dark:text-emerald-400 py-2">
                  You have connected to {session.employee_name || 'an agent'}.
                </div>
              )}
            </>
          )}
        </div>

        <form
          onSubmit={handleSend}
          className="p-3.5 sm:p-4 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2.5 bg-white dark:bg-[#141722]"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Type your message..."
            className="flex-1 px-4 py-3 text-sm rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#f6f7fb] dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#6e73e8]"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-[#111318] hover:bg-[#1f232e] dark:bg-[#6e73e8] text-white text-sm font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            <span>Send</span>
          </button>
        </form>
      </div>
    </div>
  );
}
