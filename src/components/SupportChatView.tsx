import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Send, Loader2 } from 'lucide-react';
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

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Live Support Chat
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {session?.status === 'active'
              ? `Connected to ${session.employee_name || 'Agent'}`
              : session?.status === 'waiting'
              ? 'Waiting for an available agent'
              : 'Send a message to connect with WabaChat support'}
          </p>
        </div>
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
          {session?.status === 'active' ? 'Live' : session?.status === 'waiting' ? 'Queued' : 'Ready'}
        </span>
      </div>

      <div ref={listRef} className="h-96 overflow-y-auto p-5 space-y-3 bg-slate-50/50 dark:bg-slate-950/40">
        {loading ? (
          <div className="flex items-center justify-center h-full text-slate-400 text-sm gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading conversation...</span>
          </div>
        ) : (
          <>
            {messages.length === 0 && (
              <div className="text-center py-12 text-sm text-slate-500 dark:text-slate-400">
                Start a conversation below. An agent will accept your request in real time.
              </div>
            )}

            {messages.map((m) => {
              const isMe = m.sender_id === profile.id;
              return (
                <div key={m.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-sm ${
                      isMe
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    <p className="whitespace-pre-wrap break-words">{m.body}</p>
                    <div
                      className={`mt-1 text-[11px] font-mono-num ${
                        isMe ? 'text-emerald-100' : 'text-slate-400'
                      }`}
                    >
                      {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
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
              <div className="text-center text-xs text-emerald-700 dark:text-emerald-400 py-2">
                You have connected to {session.employee_name || 'an agent'}.
              </div>
            )}
          </>
        )}
      </div>

      <form
        onSubmit={handleSend}
        className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center gap-3 bg-white dark:bg-slate-900"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Type your message..."
          className="flex-1 px-4 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          <span>Send</span>
        </button>
      </form>
    </div>
  );
}
