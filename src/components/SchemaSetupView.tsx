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
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
      <div className="max-w-3xl w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8">
        <div className="flex items-start justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-600 dark:text-amber-400">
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
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Sign out
            </button>
          )}
        </div>

        <p className="text-sm text-slate-700 dark:text-slate-300 mb-4">
          WabaChat is connected directly to <span className="font-mono-num text-xs">{SUPABASE_URL}</span> with zero mock data. The PostgreSQL tables and Row Level Security policies have not been executed on this Supabase project yet.
        </p>

        {schemaError && (
          <div className="mb-4 p-3 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs text-slate-600 dark:text-slate-400 overflow-x-auto">
            {schemaError}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 mb-4">
          <button
            onClick={handleCopy}
            disabled={!sql}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 cursor-pointer"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Migration SQL Copied' : 'Copy 001_wabachat_schema.sql'}</span>
          </button>

          <a
            href={sqlEditorUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <span>Open Supabase SQL Editor</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>

          <button
            onClick={onRetry}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Verify Schema & Continue</span>
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 text-slate-200 p-4 max-h-64 overflow-auto font-mono text-xs leading-relaxed">
          <pre>{sql || 'Loading supabase/migrations/001_wabachat_schema.sql...'}</pre>
        </div>
      </div>
    </div>
  );
}
