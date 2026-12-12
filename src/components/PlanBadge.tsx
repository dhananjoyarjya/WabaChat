import { PLANS, type PlanId } from '../lib/constants';

export function PlanBadge({ planId }: { planId?: string | null }) {
  const plan = PLANS[(planId as PlanId) || 'trial'] || PLANS.trial;
  return (
    <span
      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold text-white shadow-xs whitespace-nowrap shrink-0"
      style={{ background: `linear-gradient(135deg, ${plan.colorFrom}, ${plan.colorTo})` }}
    >
      <span aria-hidden="true">✦</span>
      <span>{plan.name}</span>
    </span>
  );
}
