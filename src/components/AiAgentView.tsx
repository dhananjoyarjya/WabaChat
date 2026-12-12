import { useEffect, useState, type FormEvent } from 'react';
import { Bot, Loader2, Lock, Send, Sparkles } from 'lucide-react';
import { apiPost } from '../lib/api';
import { supabase } from '../lib/supabase';
import type { Profile, Subscription } from '../types';

interface AiAgentViewProps {
  profile: Profile;
  subscription: Subscription | null;
  onUpgradeClick: () => void;
  onToast: (msg: string) => void;
}

export function AiAgentView({ profile, subscription, onUpgradeClick, onToast }: AiAgentViewProps) {
  const isPro = subscription?.plan_id === 'pro';

  const [provider, setProvider] = useState<'Gemini' | 'ChatGPT / OpenAI' | 'Grok'>('Gemini');
  const [apiKey, setApiKey] = useState('');
  const [systemPrompt, setSystemPrompt] = useState(
    'You are a helpful WabaChat business assistant trained in English.'
  );
  const [autoReply, setAutoReply] = useState(false);
  const [saving, setSaving] = useState(false);
  const [configuredProvider, setConfiguredProvider] = useState<string | null>(null);

  const [testPrompt, setTestPrompt] = useState('');
  const [targetLang, setTargetLang] = useState('auto');
  const [testReply, setTestReply] = useState('');
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    if (!isPro) return;
    supabase
      .from('ai_configurations')
      .select('provider, system_prompt_en, auto_reply')
      .eq('user_id', profile.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          setConfiguredProvider(data.provider);
          setProvider(data.provider as 'Gemini' | 'ChatGPT / OpenAI' | 'Grok');
          if (data.system_prompt_en) setSystemPrompt(data.system_prompt_en);
          setAutoReply(Boolean(data.auto_reply));
        }
      });
  }, [isPro, profile.id]);

  if (!isPro) {
    return (
      <div className="max-w-3xl mx-auto">
        <div className="wbc-hero-wash rounded-[28px] p-6 sm:p-8 text-white shadow-lg">
          <div className="flex flex-col sm:flex-row sm:items-start gap-5">
            <div className="w-12 h-12 rounded-2xl wbc-glass flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5 text-white" />
            </div>
            <div className="space-y-3">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-white/90">
                <span>Grand Master Exclusive · ₹1,999/mo</span>
              </div>
              <h2 className="text-xl font-extrabold tracking-tight">
                AI Assistant
              </h2>
              <p className="text-sm text-white/90 leading-relaxed">
                Available exclusively on the Grand Master plan (₹1,999/month). Connect Gemini, ChatGPT / OpenAI, or Grok, train your agent in English, and reply automatically in your customer&apos;s language.
              </p>
              <button
                onClick={onUpgradeClick}
                className="min-h-[44px] px-5 py-2.5 rounded-2xl bg-white text-[#6d28d9] hover:bg-violet-50 text-sm font-bold cursor-pointer shadow-sm"
              >
                Upgrade to Grand Master
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!apiKey.trim()) {
      onToast('Enter your provider API key to connect.');
      return;
    }
    setSaving(true);
    try {
      await apiPost(
        '/api/ai/connect',
        {
          provider,
          key: apiKey.trim(),
          system_prompt_en: systemPrompt.trim(),
          auto_reply: autoReply,
        },
        'ai-connect'
      );
      setConfiguredProvider(provider);
      setApiKey('');
      onToast(`Connected ${provider} AI Agent.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not save AI configuration.');
    } finally {
      setSaving(false);
    }
  }

  async function handleTest(e: FormEvent) {
    e.preventDefault();
    if (!testPrompt.trim()) return;
    setTesting(true);
    setTestReply('');
    try {
      const res = await apiPost<{ reply: string; provider: string }>('/api/ai/reply', {
        customer_message: testPrompt.trim(),
        target_language: targetLang,
      });
      setTestReply(res.reply);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'AI reply test failed.');
    } finally {
      setTesting(false);
    }
  }

  const inputCls =
    'w-full px-4 py-2.5 text-sm rounded-2xl border border-violet-100 dark:border-violet-900/50 bg-[#faf8ff] dark:bg-[#1e1a36] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#7c3aed]';

  const providers: Array<{ id: 'Gemini' | 'ChatGPT / OpenAI' | 'Grok'; note: string }> = [
    { id: 'Gemini', note: 'Google Gemini models' },
    { id: 'ChatGPT / OpenAI', note: 'OpenAI GPT models' },
    { id: 'Grok', note: 'xAI Grok models' },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <form
        onSubmit={handleSave}
        className="wbc-card p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#f3eefe] dark:bg-violet-950/60 flex items-center justify-center text-[#7c3aed] dark:text-violet-300">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#18132a] dark:text-slate-100">
                Choose AI Model
              </h2>
              {configuredProvider && (
                <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  Active: {configuredProvider}
                </div>
              )}
            </div>
          </div>
          <span className="text-xs font-extrabold uppercase tracking-wider text-[#7c3aed] dark:text-violet-300">
            PRO
          </span>
        </div>

        {/* Clean White Radio-Selectable Cards (Real 3 Providers Only) */}
        <div className="space-y-2">
          {providers.map((p) => {
            const selected = provider === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setProvider(p.id)}
                className={`w-full px-4 py-3 rounded-2xl border flex items-center justify-between gap-3 text-left transition-all cursor-pointer ${
                  selected
                    ? 'border-[#7c3aed] bg-[#f8f5ff] dark:bg-violet-950/40 ring-1 ring-[#7c3aed]'
                    : 'border-violet-100 dark:border-violet-900/50 bg-white dark:bg-[#1b1733] hover:border-violet-300'
                }`}
              >
                <div>
                  <div className="text-sm font-bold text-[#18132a] dark:text-white">{p.id}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">{p.note}</div>
                </div>
                <span
                  className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                    selected ? 'border-[#7c3aed]' : 'border-slate-300 dark:border-slate-600'
                  }`}
                >
                  {selected && <span className="w-2.5 h-2.5 rounded-full bg-[#7c3aed]" />}
                </span>
              </button>
            );
          })}
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
            Provider API key (stored encrypted on server)
          </label>
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={configuredProvider ? 'Enter new key to update' : 'Paste your provider API key'}
            className={inputCls}
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
            English training prompt
          </label>
          <textarea
            rows={3}
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            className={inputCls}
          />
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            Train in English only. Replies go out in your customer&apos;s language.
          </p>
        </div>

        <label className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[#faf8ff] dark:bg-[#1e1a36] border border-violet-100 dark:border-violet-900/50 cursor-pointer">
          <span className="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200">
            Enable automatic replies on inbound WhatsApp messages
          </span>
          <input
            type="checkbox"
            checked={autoReply}
            onChange={(e) => setAutoReply(e.target.checked)}
            className="w-4 h-4 rounded border-violet-300 text-[#7c3aed] focus:ring-[#7c3aed]"
          />
        </label>

        <button
          type="submit"
          disabled={saving}
          className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-2xl wbc-btn-primary text-sm font-semibold cursor-pointer disabled:opacity-60"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          <span>Connect AI Agent</span>
        </button>
      </form>

      <form
        onSubmit={handleTest}
        className="wbc-card p-6 space-y-4 flex flex-col"
      >
        <div>
          <h2 className="text-base font-bold text-[#18132a] dark:text-slate-100">
            Multi-Language Reply Sandbox
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Tests your live connected provider against your English Knowledge Base articles.
          </p>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
            Customer reply language
          </label>
          <select
            value={targetLang}
            onChange={(e) => setTargetLang(e.target.value)}
            className={inputCls}
          >
            <option value="auto">Auto-detect from customer message</option>
            <option value="Hindi">Hindi</option>
            <option value="Tamil">Tamil</option>
            <option value="Spanish">Spanish</option>
            <option value="Arabic">Arabic</option>
            <option value="English">English</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
            Sample customer inquiry
          </label>
          <textarea
            rows={4}
            value={testPrompt}
            onChange={(e) => setTestPrompt(e.target.value)}
            placeholder="e.g. नमस्ते, क्या यह प्रोडक्ट स्टॉक में है?"
            className={inputCls}
          />
        </div>

        <button
          type="submit"
          disabled={testing || !configuredProvider || !testPrompt.trim()}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-2xl wbc-btn-primary text-sm font-semibold disabled:opacity-50 cursor-pointer"
        >
          {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          <span>Generate Live Reply</span>
        </button>

        {testReply && (
          <div className="mt-2 p-4 rounded-2xl bg-[#7c3aed] text-white text-sm whitespace-pre-wrap shadow-sm">
            {testReply}
          </div>
        )}
      </form>
    </div>
  );
}
