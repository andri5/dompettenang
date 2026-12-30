/**
 * In-app dashboard banner for debts due within 7 days or overdue (Pro).
 */

import { Link } from 'react-router-dom';
import { AlertTriangle, CreditCard } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@/stores';
import { useFeatureEnabled } from '@/hooks';
import { hasProAccess } from '@/lib/plan';
import { formatCurrency, cn } from '@/lib/utils';
import { ROUTES } from '@/lib/constants';
import { getDebts } from '@/services/debts.service';

const VISIBLE_LIMIT = 3;

export function DebtDueBanner() {
  const user = useAuthStore((s) => s.user);
  const isPro = hasProAccess(user);
  const showDebts = useFeatureEnabled('debts');

  const { data: debts = [] } = useQuery({
    queryKey: ['debts', 'dueSoon'],
    queryFn: () => getDebts({ dueSoon: true }),
    enabled: Boolean(isPro && showDebts),
    staleTime: 60_000,
  });

  if (!isPro || !showDebts || debts.length === 0) return null;

  const overdue = debts.filter((d) => d.dueUrgency === 'overdue');
  const soon = debts.filter((d) => d.dueUrgency === 'due_soon');
  const visible = debts.slice(0, VISIBLE_LIMIT);
  const hidden = debts.length - visible.length;
  const tone = overdue.length > 0 ? 'coral' : 'amber';

  return (
    <div
      className={cn(
        'mb-5 rounded-2xl border px-4 py-3 sm:mb-6',
        tone === 'coral'
          ? 'border-coral/30 bg-coral/5'
          : 'border-amber-200 bg-amber-50'
      )}
    >
      <div className="flex items-start gap-3">
        <div
          className={cn(
            'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
            tone === 'coral' ? 'bg-coral/15 text-coral' : 'bg-amber-100 text-amber-700'
          )}
        >
          {overdue.length > 0 ? (
            <AlertTriangle className="h-4 w-4" />
          ) : (
            <CreditCard className="h-4 w-4" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink">Cicilan jatuh tempo</p>
          <p className="mt-0.5 text-xs text-muted">
            {overdue.length > 0
              ? `${overdue.length} terlambat`
              : null}
            {overdue.length > 0 && soon.length > 0 ? ' · ' : null}
            {soon.length > 0 ? `${soon.length} dalam 7 hari` : null}
          </p>
          <ul className="mt-2 space-y-1">
            {visible.map((d) => (
              <li key={d.id} className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span className="truncate font-medium text-ink">{d.name}</span>
                <span className="text-xs text-muted">
                  {d.nextDueDate} · {formatCurrency(d.installmentAmount)}
                </span>
              </li>
            ))}
          </ul>
          {hidden > 0 && (
            <p className="mt-1 text-xs text-muted">+{hidden} lainnya</p>
          )}
          <Link
            to={ROUTES.DEBTS}
            className="mt-2 inline-block text-xs font-semibold text-accent hover:underline"
          >
            Kelola utang →
          </Link>
        </div>
      </div>
    </div>
  );
}
