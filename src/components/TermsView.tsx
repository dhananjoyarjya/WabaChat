import { ShieldCheck } from 'lucide-react';

export function TermsView() {
  const rules = [
    'Accounts with no login for 30 consecutive days have stored files and media deleted automatically.',
    'Stored data older than 12 months is purged automatically, with an advance warning issued 24 hours prior.',
    'Extra storage add-ons (+100 GB at ₹3,000 and +200 GB at ₹6,000) remain active for 1 month from purchase.',
    'Delete all permanently removes stored media, message text, and knowledge articles while keeping your login and active subscription.',
    'All outbound messaging must comply with WhatsApp Business Policy, Meta Commerce rules, local data-protection law, and verifiable opt-in consent.',
    'Customer-supplied AI provider keys (Gemini, OpenAI, Grok) and usage quotas remain governed by your respective AI provider account.',
  ];

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      <div className="wbc-hero-wash rounded-[26px] p-6 text-white shadow-md flex items-center gap-3.5">
        <div className="w-11 h-11 rounded-2xl wbc-glass flex items-center justify-center shrink-0">
          <ShieldCheck className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-xl font-extrabold tracking-tight">
            Terms and Data Retention Policy
          </h1>
          <p className="text-xs text-white/85 mt-0.5">
            Storage retention, add-on validity, and Meta Cloud compliance rules
          </p>
        </div>
      </div>

      <div className="wbc-card overflow-hidden divide-y divide-violet-100/70 dark:divide-violet-900/40">
        {rules.map((rule, idx) => (
          <div key={idx} className="px-5 py-4 flex items-start gap-3.5 text-sm text-slate-700 dark:text-slate-300">
            <span className="w-7 h-7 rounded-xl bg-[#f3eefe] dark:bg-violet-950/60 font-mono-num text-xs font-bold text-[#6d28d9] dark:text-violet-300 flex items-center justify-center shrink-0">
              {String(idx + 1).padStart(2, '0')}
            </span>
            <span className="pt-1 leading-relaxed">{rule}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
