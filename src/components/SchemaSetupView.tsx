import { useEffect, useState } from 'react';
import { Check, Copy, Database, ExternalLink, RefreshCw } from 'lucide-react';
import { SUPABASE_URL } from '../lib/constants';

interface SchemaSetupViewProps {
  schemaError: string | null;
  onRetry: () => void;
  onSignOut?: () => void;
}

export function SchemaSetupView({ schemaError, onRetry, onSignOut }: SchemaSetupViewProps) {
  const [sql, setSql] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch('/api/setup/migration.sql')
      .then((r) => r.text())
      .then(setSql)
      .catch(() => {});
  }, []);

  const projectRef = SUPABASE_URL.replace('https://', '').split('.')[0];
  const sqlEditorUrl = `https://supabase.com/dashboard/project/${projectRef}/sql/new`;

  async function handleCopy() {
    if (!sql) return;
    await navigator.clipboard.writeText(sql);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  return (
    <div className="min-h-screen wbc-page-wash flex items-center justify-center p-4 sm:p-6">
      <div className="max-w-3xl w-full wbc-card p-6 sm:p-8 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-[#f3eefe] dark:bg-violet-950/60 flex items-center justify-center text-[#7c3aed] dark:text-violet-300 shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-[#18132a] dark:text-slate-100">
                Supabase Schema Provisioning Required
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Project {projectRef} · Live database check
              </p>
            </div>
          </div>
          {onSignOut && (
            <button
              onClick={onSignOut}
              className="px-3.5 py-2 text-xs font-semibold rounded-xl border border-violet-200 dark:border-violet-800 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
            >
              Sign out
            </button>
          )}
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          WabaChat is connected directly to <span className="font-mono-num text-xs">{SUPABASE_URL}</span> with zero mock data. The PostgreSQL tables and Row Level Security policies have not been executed on this Supabase project yet.
        </p>

        {schemaError && (
          <div className="p-3.5 rounded-2xl bg-[#faf8ff] dark:bg-[#1e1a36] border border-violet-100 dark:border-violet-900/50 font-mono text-xs text-slate-600 dark:text-slate-400 overflow-x-auto">
            {schemaError}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={handleCopy}
            disabled={!sql}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl border border-violet-200 dark:border-violet-800 bg-white dark:bg-[#1b1733] text-[#18132a] dark:text-white text-xs font-semibold hover:bg-violet-50 cursor-pointer"
          >
            {copied ? <Check className="w-4 h-4 text-[#7c3aed]" /> : <Copy className="w-4 h-4 text-[#7c3aed]" />}
            <span>{copied ? 'Migration SQL Copied' : 'Copy 001_wabachat_schema.sql'}</span>
          </button>

          <a
            href={sqlEditorUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl border border-violet-200 dark:border-violet-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-violet-50 dark:hover:bg-violet-950/40"
          >
            <span>Open Supabase SQL Editor</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>

          <button
            onClick={onRetry}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl wbc-btn-primary text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Verify Schema &amp; Continue</span>
          </button>
        </div>

        <div className="rounded-2xl border border-violet-900/30 bg-[#18132a] text-violet-100 p-4 max-h-64 overflow-auto font-mono text-xs leading-relaxed">
          <pre>{sql || 'Loading supabase/migrations/001_wabachat_schema.sql...'}</pre>
        </div>
      </div>
    </div>
  );
}
