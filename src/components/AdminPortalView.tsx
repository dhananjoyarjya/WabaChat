import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Loader2, Search, UserPlus } from 'lucide-react';
import { apiPost } from '../lib/api';
import { PLANS, type PlanId } from '../lib/constants';
import { supabase } from '../lib/supabase';
import type { EmployeePresence, Profile } from '../types';
import { PlanBadge } from './PlanBadge';

interface AdminPortalViewProps {
  activeTab: 'Customers' | 'Assign plan' | 'Employees';
  onToast: (msg: string) => void;
}

export function AdminPortalView({ activeTab, onToast }: AdminPortalViewProps) {
  const [customers, setCustomers] = useState<Profile[]>([]);
  const [subMap, setSubMap] = useState<Record<string, PlanId>>({});
  const [employees, setEmployees] = useState<Profile[]>([]);
  const [presenceMap, setPresenceMap] = useState<Record<string, EmployeePresence>>({});
  const [loading, setLoading] = useState(true);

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
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading admin console...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {activeTab === 'Customers' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {customers.length} Customers
            </h2>
          </div>
          {customers.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No registered customers yet.</div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {customers.map((c) => (
                <div key={c.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{c.email}</div>
                    <div className="text-xs text-slate-500 font-mono-num">
                      Last seen {new Date(c.last_seen).toLocaleString()}
                    </div>
                  </div>
                  <PlanBadge planId={subMap[c.id] || 'trial'} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'Assign plan' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Find Customer
            </h2>
            <form onSubmit={handleLookup} className="flex flex-wrap gap-3">
              <input
                type="email"
                value={lookupEmail}
                onChange={(e) => setLookupEmail(e.target.value)}
                placeholder="Customer email"
                required
                className="flex-1 min-w-[220px] px-4 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-semibold cursor-pointer"
              >
                <Search className="w-4 h-4" />
                <span>Search</span>
              </button>
            </form>
            {lookupError && <p className="text-sm text-rose-600">{lookupError}</p>}
            {foundCustomer && (
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {foundCustomer.email}
                </span>
                <PlanBadge planId={subMap[foundCustomer.id] || 'trial'} />
              </div>
            )}
          </div>

          <form
            onSubmit={handleAssignPlan}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Assign Plan & Custom Storage Override
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={assignPlan}
                onChange={(e) => setAssignPlan(e.target.value as PlanId)}
                className="px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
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
                className="px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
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
                  className="px-3.5 py-2.5 text-sm font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              )}

              <input
                type="number"
                min={1}
                value={customGb}
                onChange={(e) => setCustomGb(e.target.value)}
                placeholder="Custom storage GB (optional)"
                className="px-3.5 py-2.5 text-sm font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <button
              type="submit"
              disabled={savingPlan || !foundCustomer}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
            >
              {savingPlan ? 'Saving...' : 'Save plan'}
            </button>
          </form>
        </div>
      )}

      {activeTab === 'Employees' && (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateEmployee}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-wrap gap-3"
          >
            <input
              type="email"
              value={newEmpEmail}
              onChange={(e) => setNewEmpEmail(e.target.value)}
              placeholder="Employee email"
              required
              className="flex-1 min-w-[220px] px-4 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={creatingEmp}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>{creatingEmp ? 'Creating...' : 'Create employee'}</span>
            </button>
          </form>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200 dark:divide-slate-800">
            {employees.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No employees yet.</div>
            ) : (
              employees.map((emp) => {
                const pres = presenceMap[emp.id];
                return (
                  <div key={emp.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {emp.email}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Screen: {pres?.current_screen || '—'} · Last offline:{' '}
                        {pres?.last_offline ? new Date(pres.last_offline).toLocaleString() : '—'}
                      </div>
                    </div>
                    <span
                      className={`text-xs font-semibold ${
                        pres?.online ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'
                      }`}
                    >
                      {pres?.online ? 'Online' : 'Offline'}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
