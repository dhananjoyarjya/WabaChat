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
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
      <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 mb-4">
        Terms and Data Retention Policy
      </h2>
      <ul className="space-y-3 text-sm text-slate-700 dark:text-slate-300">
        {rules.map((rule, idx) => (
          <li key={idx} className="flex items-start gap-3 pb-3 border-b last:border-b-0 border-slate-100 dark:border-slate-800">
            <span className="font-mono-num text-xs font-semibold text-slate-400 pt-0.5">
              {String(idx + 1).padStart(2, '0')}.
            </span>
            <span>{rule}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
