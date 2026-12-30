import { describe, expect, it } from 'vitest';
import {
  advanceNextDueDate,
  computeInitialNextDueDate,
} from '../../services/debts.service.js';
import {
  createDebtPaymentSchema,
  createDebtSchema,
} from '../../utils/validation.js';

describe('debt due date helpers', () => {
  it('keeps due day in current month when still ahead', () => {
    const from = new Date(Date.UTC(2026, 10, 5)); // 5 Nov 2026
    const next = computeInitialNextDueDate(10, from);
    expect(next.toISOString().slice(0, 10)).toBe('2026-11-10');
  });

  it('rolls to next month when due day already passed', () => {
    const from = new Date(Date.UTC(2026, 10, 15));
    const next = computeInitialNextDueDate(10, from);
    expect(next.toISOString().slice(0, 10)).toBe('2026-12-10');
  });

  it('advances one month and clamps day', () => {
    const current = new Date(Date.UTC(2026, 0, 28)); // 28 Jan
    const next = advanceNextDueDate(current, 28);
    expect(next.toISOString().slice(0, 10)).toBe('2026-02-28');
  });
});

describe('debt validation schemas', () => {
  it('accepts create debt payload', () => {
    const parsed = createDebtSchema.safeParse({
      name: 'Cicilan motor',
      creditor: 'Dealer',
      originalAmount: 15_000_000,
      installmentAmount: 1_500_000,
      dueDay: 10,
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects dueDay above 28', () => {
    const parsed = createDebtSchema.safeParse({
      name: 'Utang',
      originalAmount: 1000,
      installmentAmount: 100,
      dueDay: 31,
    });
    expect(parsed.success).toBe(false);
  });

  it('defaults createExpense to true', () => {
    const parsed = createDebtPaymentSchema.safeParse({ amount: 1000 });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.createExpense).toBe(true);
    }
  });

  it('accepts notes null / empty as optional', () => {
    expect(
      createDebtSchema.safeParse({
        name: 'KPR lokal',
        originalAmount: 10_000_000,
        installmentAmount: 2_500_000,
        dueDay: 12,
        notes: null,
      }).success
    ).toBe(true);
    expect(
      createDebtSchema.safeParse({
        name: 'KPR lokal',
        originalAmount: 10_000_000,
        installmentAmount: 2_500_000,
        dueDay: 12,
        notes: '',
      }).success
    ).toBe(true);
  });
});

