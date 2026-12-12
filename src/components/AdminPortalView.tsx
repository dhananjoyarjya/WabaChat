import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Crown,
  Loader2,
  Search,
  Sliders,
  UserCheck,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { PLANS, type PlanId } from '../lib/constants';
import { supabase } from '../lib/supabase';
import type { EmployeePresence, HealthStatus, Profile } from '../types';
import { PlanBadge } from './PlanBadge';

interface AdminPortalViewProps {
  activeTab: 'Customers' | 'Assign plan' | 'Employees';
  onToast: (msg: string) => void;
  onGoToTab?: (tab: string) => void;
}

export function AdminPortalView({ activeTab, onToast, onGoToTab }: AdminPortalViewProps) {
  const [customers, setCustomers] = useState<Profile[]>([]);
  const [subMap, setSubMap] = useState<Record<string, PlanId>>({});
  const [employees, setEmployees] = useState<Profile[]>([]);
  const [presenceMap, setPresenceMap] = useState<Record<string, EmployeePresence>>({});
  const [loading, setLoading] = useState(true);
  const [customerSearch, setCustomerSearch] = useState('');

  const [newEmpEmail, setNewEmpEmail] = useState('');
  const [creatingEmp, setCreatingEmp] = useState(false);

  const [lookupEmail, setLookupEmail] = useState('');
  const [foundCustomer, setFoundCustomer] = useState<Profile | null>(null);
  const [lookupError, setLookupError] = useState('');
  const [assignPlan, setAssignPlan] = useState<PlanId>('lite');
  const [assignDaysMode, setAssignDaysMode] = useState<'7' | '30' | '365' | 'custom'>('30');
  const [customDays, setCustomDays] = useState('30');
  const [customGb, setCustomGb] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);
  const [metaReady, setMetaReady] = useState<{
    metaApp: boolean;
    metaConfig: boolean;
    graphApiVersion: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    const [custRes, subRes, empRes, presRes] = await Promise.all([
      supabase
        .from('profiles')
        .select('*')
        .eq('role', 'customer')
        .order('created_at', { ascending: false })
        .limit(200),
      supabase.from('subscriptions').select('user_id, plan_id').eq('status', 'active'),
      supabase.from('profiles').select('*').eq('role', 'employee').order('created_at', { ascending: false }),
      supabase.from('employee_presence').select('*'),
    ]);

    setCustomers((custRes.data || []) as Profile[]);
    const sMap: Record<string, PlanId> = {};
    for (const s of subRes.data || []) {
      sMap[s.user_id] = s.plan_id as PlanId;
    }
    setSubMap(sMap);
    setEmployees((empRes.data || []) as Profile[]);
    const pMap: Record<string, EmployeePresence> = {};
    for (const p of presRes.data || []) {
      pMap[p.employee_id] = p as EmployeePresence;
    }
    setPresenceMap(pMap);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
    Promise.all([
      apiGet<HealthStatus>('/api/health').catch(() => null),
      apiGet<{ appId: string; configId: string; graphApiVersion: string }>('/api/whatsapp/meta-config').catch(() => null),
    ]).then(([health, meta]) => {
      if (health || meta) {
        setMetaReady({
          metaApp: Boolean(health?.integrations?.metaApp && meta?.appId),
          metaConfig: Boolean(meta?.configId),
          graphApiVersion: meta?.graphApiVersion || 'v21.0',
        });
      }
    });
  }, [loadData]);

  async function handleLookup(e: FormEvent) {
    e.preventDefault();
    setLookupError('');
    setFoundCustomer(null);
    const email = lookupEmail.trim().toLowerCase();
    if (!email) return;

    const { data } = await supabase.from('profiles').select('*').eq('email', email).maybeSingle();
    if (!data) {
      setLookupError('No customer with that email.');
      return;
    }
    setFoundCustomer(data as Profile);
  }

  async function handleAssignPlan(e: FormEvent) {
    e.preventDefault();
    if (!foundCustomer) {
      onToast('Search and select a customer first.');
      return;
    }
    const days = assignDaysMode === 'custom' ? Number(customDays) : Number(assignDaysMode);
    if (!days || days < 1) {
      onToast('Enter a valid duration in days.');
      return;
    }

    setSavingPlan(true);
    const { error } = await supabase.rpc('admin_assign_plan', {
      p_email: foundCustomer.email,
      p_plan: assignPlan,
      p_days: days,
      p_gb: customGb ? Number(customGb) : null,
    });
    setSavingPlan(false);
    if (error) {
      onToast(error.message);
      return;
    }
    onToast(`Assigned ${PLANS[assignPlan].name} plan for ${days} days.`);
    loadData();
  }

  async function handleCreateEmployee(e: FormEvent) {
    e.preventDefault();
    const email = newEmpEmail.trim().toLowerCase();
    if (!email) return;
    setCreatingEmp(true);
    try {
      await apiPost(
        '/api/admin/create-employee',
        { action: 'create_employee', email },
        'admin-users'
      );
      setNewEmpEmail('');
      onToast('Employee account created.');
      loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create employee.');
    } finally {
      setCreatingEmp(false);
    }
  }

  if (loading) {
    return (
      <div className="wbc-card p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin text-[#7c3aed]" />
        <span>Loading admin console...</span>
      </div>
    );
  }

  const paidCustomersCount = customers.filter((c) => {
    const p = subMap[c.id];
    return p && p !== 'trial';
  }).length;
  const onlineEmployeesCount = employees.filter((e) => presenceMap[e.id]?.online).length;

  const filteredCustomers = customers.filter((c) =>
    !customerSearch.trim() ? true : c.email.toLowerCase().includes(customerSearch.trim().toLowerCase())
  );

  const inputCls =
    'px-4 py-2.5 text-sm rounded-2xl border border-violet-100 dark:border-violet-900/50 bg-[#faf8ff] dark:bg-[#1e1a36] text-[#18132a] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#7c3aed]';

  return (
    <div className="space-y-6">
      {/* Lavender-Violet Admin Hero & Clean Overview Cards */}
      <section className="wbc-hero-wash rounded-[28px] p-5 sm:p-7 shadow-[0_18px_40px_-20px_rgba(109,40,217,0.4)] space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
              Admin Console
            </h1>
            <p className="text-xs text-white/85 mt-0.5">
              Live customer directory, subscription overrides &amp; team presence
            </p>
          </div>
          {activeTab === 'Customers' && (
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-white/80 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder="Search customer email..."
                className="w-full wbc-glass pl-10 pr-4 py-2 rounded-full text-xs sm:text-sm text-white placeholder:text-white/75 focus:outline-none focus:ring-2 focus:ring-white/60"
              />
            </div>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
          <button
            type="button"
            onClick={() => onGoToTab?.('Customers')}
            className={`bg-white/95 dark:bg-[#161329]/95 rounded-[22px] p-3.5 sm:p-5 text-left min-h-[100px] flex flex-col justify-between shadow-sm cursor-pointer transition-transform hover:scale-[1.01] ${
              activeTab === 'Customers' ? 'ring-2 ring-white' : ''
            }`}
          >
            <div>
              <div className="text-xs sm:text-sm font-bold text-[#18132a] dark:text-white">
                Customers
              </div>
              <div className="text-sm sm:text-lg font-extrabold font-mono-num text-[#6d28d9] dark:text-violet-300 mt-0.5">
                {customers.length}
              </div>
            </div>
            <div className="self-end w-8 h-8 rounded-full bg-[#fff1eb] dark:bg-orange-950/50 text-[#e6612d] dark:text-orange-300 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => onGoToTab?.('Assign plan')}
            className={`bg-white/95 dark:bg-[#161329]/95 rounded-[22px] p-3.5 sm:p-5 text-left min-h-[100px] flex flex-col justify-between shadow-sm cursor-pointer transition-transform hover:scale-[1.01] ${
              activeTab === 'Assign plan' ? 'ring-2 ring-white' : ''
            }`}
          >
            <div>
              <div className="text-xs sm:text-sm font-bold text-[#18132a] dark:text-white">
                Paid Plans
              </div>
              <div className="text-sm sm:text-lg font-extrabold font-mono-num text-[#059669] dark:text-emerald-300 mt-0.5">
                {paidCustomersCount}
              </div>
            </div>
            <div className="self-end w-8 h-8 rounded-full bg-[#e6f9ef] dark:bg-emerald-950/50 text-[#059669] dark:text-emerald-300 flex items-center justify-center">
              <Crown className="w-4 h-4" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => onGoToTab?.('Employees')}
            className={`bg-white/95 dark:bg-[#161329]/95 rounded-[22px] p-3.5 sm:p-5 text-left min-h-[100px] flex flex-col justify-between shadow-sm cursor-pointer transition-transform hover:scale-[1.01] ${
              activeTab === 'Employees' ? 'ring-2 ring-white' : ''
            }`}
          >
            <div>
              <div className="text-xs sm:text-sm font-bold text-[#18132a] dark:text-white">
                Agents
              </div>
              <div className="text-sm sm:text-lg font-extrabold font-mono-num text-[#7c3aed] dark:text-violet-300 mt-0.5">
                {onlineEmployeesCount}/{employees.length}
              </div>
            </div>
            <div className="self-end w-8 h-8 rounded-full bg-[#f3eefe] dark:bg-violet-950/60 text-[#7c3aed] dark:text-violet-300 flex items-center justify-center">
              <UserCheck className="w-4 h-4" />
            </div>
          </button>
        </div>
      </section>

      {metaReady && (
        <div className="wbc-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="space-y-1">
            <div className="font-bold text-[#18132a] dark:text-white">
              WhatsApp Embedded Signup Server Readiness ({metaReady.graphApiVersion})
            </div>
            <div className="text-slate-500 dark:text-slate-400">
              Domain to allow in Meta App Dashboard:{' '}
              <span className="font-mono-num text-[#18132a] dark:text-slate-200">
                {typeof window !== 'undefined' ? window.location.origin : ''}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200">
              {metaReady.metaApp ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : (
                <XCircle className="w-4 h-4 text-rose-500" />
              )}
              META_APP_ID / SECRET
            </span>
            <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200">
              {metaReady.metaConfig ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : (
                <XCircle className="w-4 h-4 text-rose-500" />
              )}
              META_CONFIG_ID
            </span>
          </div>
        </div>
      )}

      {activeTab === 'Customers' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-bold text-slate-600 dark:text-slate-300 font-mono-num">
              Registered Customers · {filteredCustomers.length}
            </h2>
          </div>
          <div className="wbc-card overflow-hidden">
            {filteredCustomers.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No registered customers match your filter.
              </div>
            ) : (
              <div className="divide-y divide-violet-100/70 dark:divide-violet-900/40">
                {filteredCustomers.map((c, idx) => {
                  const tones = [
                    'bg-[#ffe3dc] text-[#c84321]',
                    'bg-[#e8f0fe] text-[#4338ca]',
                    'bg-[#e6f9ef] text-[#059669]',
                    'bg-[#f3eefe] text-[#6d28d9]',
                  ];
                  return (
                    <div
                      key={c.id}
                      className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-violet-50/40 dark:hover:bg-violet-950/20 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                            tones[idx % tones.length]
                          }`}
                        >
                          {c.email.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-[#18132a] dark:text-white truncate">
                            {c.email}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                            Last seen {new Date(c.last_seen).toLocaleString()}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <PlanBadge planId={subMap[c.id] || 'trial'} />
                        {onGoToTab && (
                          <button
                            type="button"
                            onClick={() => {
                              setLookupEmail(c.email);
                              setFoundCustomer(c);
                              setLookupError('');
                              onGoToTab('Assign plan');
                            }}
                            aria-label={`Assign plan for ${c.email}`}
                            className="w-8 h-8 rounded-full bg-[#f3eefe] dark:bg-violet-950/60 flex items-center justify-center text-[#6d28d9] dark:text-violet-300 hover:bg-[#7c3aed] hover:text-white transition-colors cursor-pointer"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'Assign plan' && (
        <div className="max-w-3xl mx-auto space-y-5">
          <div className="wbc-card p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-[#f3eefe] dark:bg-violet-950/60 text-[#6d28d9] dark:text-violet-300 flex items-center justify-center">
                <Search className="w-4 h-4" />
              </div>
              <h2 className="text-base font-bold text-[#18132a] dark:text-white">
                Find Customer
              </h2>
            </div>

            <form onSubmit={handleLookup} className="flex flex-wrap gap-2.5">
              <input
                type="email"
                value={lookupEmail}
                onChange={(e) => setLookupEmail(e.target.value)}
                placeholder="Customer email"
                required
                className={`flex-1 min-w-[220px] ${inputCls}`}
              />
              <button
                type="submit"
                className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl wbc-btn-primary text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Search className="w-4 h-4" />
                <span>Search</span>
              </button>
            </form>

            {lookupError && <p className="text-sm text-rose-600">{lookupError}</p>}

            {foundCustomer && (
              <div className="p-4 rounded-2xl bg-[#faf8ff] dark:bg-[#1e1a36] border border-violet-200/70 dark:border-violet-800/40 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-[#7c3aed] text-white flex items-center justify-center text-xs font-bold shrink-0">
                    {foundCustomer.email.slice(0, 2).toUpperCase()}
                  </div>
                  <span className="text-sm font-bold text-[#18132a] dark:text-white truncate">
                    {foundCustomer.email}
                  </span>
                </div>
                <PlanBadge planId={subMap[foundCustomer.id] || 'trial'} />
              </div>
            )}
          </div>

          <form
            onSubmit={handleAssignPlan}
            className="wbc-card p-6 space-y-4"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-[#e6f9ef] dark:bg-emerald-950/50 text-[#059669] dark:text-emerald-300 flex items-center justify-center">
                <Sliders className="w-4 h-4" />
              </div>
              <h3 className="text-base font-bold text-[#18132a] dark:text-white">
                Assign Plan &amp; Custom Storage Override
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={assignPlan}
                onChange={(e) => setAssignPlan(e.target.value as PlanId)}
                className={inputCls}
              >
                {Object.values(PLANS).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · ₹{p.priceInr} · {p.storageGb} GB
                  </option>
                ))}
              </select>

              <select
                value={assignDaysMode}
                onChange={(e) => setAssignDaysMode(e.target.value as '7' | '30' | '365' | 'custom')}
                className={inputCls}
              >
                <option value="7">1 week (7 days)</option>
                <option value="30">1 month (30 days)</option>
                <option value="365">1 year (365 days)</option>
                <option value="custom">Custom days</option>
              </select>

              {assignDaysMode === 'custom' && (
                <input
                  type="number"
                  min={1}
                  value={customDays}
                  onChange={(e) => setCustomDays(e.target.value)}
                  placeholder="Custom days"
                  className={`${inputCls} font-mono-num`}
                />
              )}

              <input
                type="number"
                min={1}
                value={customGb}
                onChange={(e) => setCustomGb(e.target.value)}
                placeholder="Custom storage GB (optional)"
                className={`${inputCls} font-mono-num`}
              />
            </div>

            <button
              type="submit"
              disabled={savingPlan || !foundCustomer}
              className="min-h-[44px] px-6 py-2.5 rounded-2xl wbc-btn-primary text-sm font-semibold disabled:opacity-50 cursor-pointer"
            >
              {savingPlan ? 'Saving...' : 'Save plan'}
            </button>
          </form>
        </div>
      )}

      {activeTab === 'Employees' && (
        <div className="max-w-4xl mx-auto space-y-5">
          <form
            onSubmit={handleCreateEmployee}
            className="wbc-card p-5 sm:p-6 flex flex-wrap gap-3"
          >
            <input
              type="email"
              value={newEmpEmail}
              onChange={(e) => setNewEmpEmail(e.target.value)}
              placeholder="Employee email"
              required
              className={`flex-1 min-w-[220px] ${inputCls}`}
            />
            <button
              type="submit"
              disabled={creatingEmp}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl wbc-btn-primary text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>{creatingEmp ? 'Creating...' : 'Create employee'}</span>
            </button>
          </form>

          <div className="space-y-2.5">
            <h2 className="text-xs font-bold text-slate-600 dark:text-slate-300 px-1 font-mono-num">
              Team Presence · {employees.length}
            </h2>
            <div className="wbc-card divide-y divide-violet-100/70 dark:divide-violet-900/40 overflow-hidden">
              {employees.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  No employees yet.
                </div>
              ) : (
                employees.map((emp) => {
                  const pres = presenceMap[emp.id];
                  const isOnline = Boolean(pres?.online);
                  return (
                    <div
                      key={emp.id}
                      className="p-5 flex flex-wrap items-center justify-between gap-4 hover:bg-violet-50/40 dark:hover:bg-violet-950/20"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="relative">
                          <div className="w-10 h-10 rounded-full bg-[#f3eefe] dark:bg-violet-950/60 text-[#6d28d9] dark:text-violet-300 flex items-center justify-center text-xs font-bold">
                            {emp.email.slice(0, 2).toUpperCase()}
                          </div>
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white dark:border-[#161329] ${
                              isOnline ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                            }`}
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-[#18132a] dark:text-white truncate">
                            {emp.email}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono-num">
                            Screen: {pres?.current_screen || '—'} · Last offline:{' '}
                            {pres?.last_offline ? new Date(pres.last_offline).toLocaleString() : '—'}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`text-xs font-bold whitespace-nowrap shrink-0 ${
                          isOnline
                            ? 'text-[#059669] dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {isOnline ? 'Online' : 'Offline'}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
