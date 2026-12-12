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
              <h2 className="text-xl font-extrabold tracking-tight">
                Multi-Language AI Agent
              </h2>
              <p className="text-sm text-white/90 leading-relaxed">
                Available exclusively on the Grand Master plan (₹1,999/month). Connect Gemini, ChatGPT / OpenAI, or Grok, train your agent in English, and reply automatically in your customer&apos;s language.
              </p>
              <button
                onClick={onUpgradeClick}
                className="min-h-[44px] px-5 py-2.5 rounded-2xl bg-[#111318] hover:bg-[#1e222e] text-white text-sm font-semibold cursor-pointer shadow-sm"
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
    'w-full px-4 py-2.5 text-sm rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#f6f7fb] dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#6e73e8]';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <form
        onSubmit={handleSave}
        className="wbc-card p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full wbc-tile-lavender flex items-center justify-center text-[#7c3aed]">
              <Bot className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              AI Provider Connection
            </h2>
          </div>
          {configuredProvider && (
            <span className="px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-xs font-bold text-emerald-700 dark:text-emerald-300">
              Active: {configuredProvider}
            </span>
          )}
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
            Provider
          </label>
          <select
            value={provider}
            onChange={(e) => setProvider(e.target.value as 'Gemini' | 'ChatGPT / OpenAI' | 'Grok')}
            className={inputCls}
          >
            <option value="Gemini">Gemini</option>
            <option value="ChatGPT / OpenAI">ChatGPT / OpenAI</option>
            <option value="Grok">Grok</option>
          </select>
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
            rows={4}
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            className={inputCls}
          />
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            Train in English only. Replies go out in your customer&apos;s language.
          </p>
        </div>

        <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={autoReply}
            onChange={(e) => setAutoReply(e.target.checked)}
            className="w-4 h-4 rounded border-slate-300 text-[#6e73e8]"
          />
          <span>Enable automatic replies on inbound WhatsApp messages</span>
        </label>

        <button
          type="submit"
          disabled={saving}
          className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-[#111318] hover:bg-[#1e222e] dark:bg-[#6e73e8] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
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
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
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
            rows={3}
            value={testPrompt}
            onChange={(e) => setTestPrompt(e.target.value)}
            placeholder="e.g. नमस्ते, क्या यह प्रोडक्ट स्टॉक में है?"
            className={inputCls}
          />
        </div>

        <button
          type="submit"
          disabled={testing || !configuredProvider || !testPrompt.trim()}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-2xl bg-[#111318] dark:bg-white text-white dark:text-[#111318] text-sm font-semibold disabled:opacity-50 cursor-pointer"
        >
          {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          <span>Generate Live Reply</span>
        </button>

        {testReply && (
          <div className="mt-2 p-4 rounded-2xl wbc-grad-ocean text-white text-sm whitespace-pre-wrap shadow-sm">
            {testReply}
          </div>
        )}
      </form>
    </div>
  );
}
