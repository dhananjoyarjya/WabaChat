import { useEffect, useState, type FormEvent } from 'react';
import { Lock, Sparkles, Loader2, Send } from 'lucide-react';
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
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8">
        <div className="flex items-start gap-4">
          <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 shrink-0">
            <Lock className="w-5 h-5" />
          </div>
          <div className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Multi-Language AI Agent
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Available exclusively on the Grand Master plan (₹1,999/month). Connect Gemini, ChatGPT / OpenAI, or Grok, train your agent in English, and reply automatically in your customer&apos;s language.
            </p>
            <button
              onClick={onUpgradeClick}
              className="mt-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
            >
              Upgrade to Grand Master
            </button>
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

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <form
        onSubmit={handleSave}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            AI Provider Connection
          </h2>
          {configuredProvider && (
            <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
              Active: {configuredProvider}
            </span>
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
            Provider
          </label>
          <select
            value={provider}
            onChange={(e) => setProvider(e.target.value as 'Gemini' | 'ChatGPT / OpenAI' | 'Grok')}
            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          >
            <option value="Gemini">Gemini</option>
            <option value="ChatGPT / OpenAI">ChatGPT / OpenAI</option>
            <option value="Grok">Grok</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
            Provider API key (stored encrypted on server)
          </label>
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={configuredProvider ? 'Enter new key to update' : 'Paste your provider API key'}
            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
            English training prompt
          </label>
          <textarea
            rows={4}
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          />
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Train in English only. Replies go out in your customer&apos;s language.
          </p>
        </div>

        <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={autoReply}
            onChange={(e) => setAutoReply(e.target.checked)}
            className="w-4 h-4 rounded border-slate-300 text-emerald-600"
          />
          <span>Enable automatic replies on inbound WhatsApp messages</span>
        </label>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          <span>Connect AI Agent</span>
        </button>
      </form>

      <form
        onSubmit={handleTest}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 flex flex-col"
      >
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Multi-Language Reply Sandbox
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tests your live connected provider against your English Knowledge Base articles.
          </p>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
            Customer reply language
          </label>
          <select
            value={targetLang}
            onChange={(e) => setTargetLang(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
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
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
            Sample customer inquiry
          </label>
          <textarea
            rows={3}
            value={testPrompt}
            onChange={(e) => setTestPrompt(e.target.value)}
            placeholder="e.g. नमस्ते, क्या यह प्रोडक्ट स्टॉक में है?"
            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          />
        </div>

        <button
          type="submit"
          disabled={testing || !configuredProvider || !testPrompt.trim()}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-semibold disabled:opacity-50 cursor-pointer"
        >
          {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          <span>Generate Live Reply</span>
        </button>

        {testReply && (
          <div className="mt-2 p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
            {testReply}
          </div>
        )}
      </form>
    </div>
  );
}
