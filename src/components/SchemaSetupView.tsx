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
    <div className="min-h-screen wbc-hero-wash flex items-center justify-center p-4 sm:p-6">
      <div className="max-w-3xl w-full wbc-card p-6 sm:p-8 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl wbc-tile-apricot flex items-center justify-center text-[#d95b26] shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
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
              className="px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
            >
              Sign out
            </button>
          )}
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          WabaChat is connected directly to <span className="font-mono-num text-xs">{SUPABASE_URL}</span> with zero mock data. The PostgreSQL tables and Row Level Security policies have not been executed on this Supabase project yet.
        </p>

        {schemaError && (
          <div className="p-3.5 rounded-2xl bg-[#f6f7fb] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs text-slate-600 dark:text-slate-400 overflow-x-auto">
            {schemaError}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={handleCopy}
            disabled={!sql}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[#111318] dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 cursor-pointer"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Migration SQL Copied' : 'Copy 001_wabachat_schema.sql'}</span>
          </button>

          <a
            href={sqlEditorUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <span>Open Supabase SQL Editor</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>

          <button
            onClick={onRetry}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[#6e73e8] hover:bg-[#5c62d8] text-white text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Verify Schema & Continue</span>
          </button>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#111318] text-slate-200 p-4 max-h-64 overflow-auto font-mono text-xs leading-relaxed">
          <pre>{sql || 'Loading supabase/migrations/001_wabachat_schema.sql...'}</pre>
        </div>
      </div>
    </div>
  );
}
