import { prisma } from '../utils/prisma.js';

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

function todayUtcDate(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function toYmd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Next due on/after `from` matching dueDay (1–28). */
export function computeInitialNextDueDate(dueDay: number, from: Date = todayUtcDate()): Date {
  const y = from.getUTCFullYear();
  const m = from.getUTCMonth();
  const day = Math.min(dueDay, daysInMonth(y, m));
  let candidate = new Date(Date.UTC(y, m, day));
  if (candidate < from) {
    let nm = m + 1;
    let ny = y;
    if (nm > 11) {
      nm = 0;
      ny += 1;
    }
    candidate = new Date(Date.UTC(ny, nm, Math.min(dueDay, daysInMonth(ny, nm))));
  }
  return candidate;
}

export function advanceNextDueDate(current: Date, dueDay: number): Date {
  let m = current.getUTCMonth() + 1;
  let y = current.getUTCFullYear();
  if (m > 11) {
    m = 0;
    y += 1;
  }
  return new Date(Date.UTC(y, m, Math.min(dueDay, daysInMonth(y, m))));
}

function dueUrgency(nextDueDate: Date, status: string): 'overdue' | 'due_soon' | 'ok' | null {
  if (status !== 'ACTIVE') return null;
  const today = todayUtcDate();
  const due = new Date(
    Date.UTC(nextDueDate.getUTCFullYear(), nextDueDate.getUTCMonth(), nextDueDate.getUTCDate())
  );
  const diffDays = Math.round((due.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
  if (diffDays < 0) return 'overdue';
  if (diffDays <= 7) return 'due_soon';
  return 'ok';
}

async function resolveDebtExpenseCategoryId(userId: string): Promise<string> {
  for (const name of ['Tagihan', 'Lainnya'] as const) {
    const cat = await prisma.category.findFirst({
      where: {
        type: 'EXPENSE',
        name,
        OR: [{ userId: null, isDefault: true }, { userId }],
      },
    });
    if (cat) return cat.id;
  }
  throw new Error('Kategori pengeluaran tidak ditemukan');
}

export class DebtsService {
  async list(userId: string) {
    const debts = await prisma.debt.findMany({
      where: { userId },
      orderBy: [{ status: 'asc' }, { nextDueDate: 'asc' }],
      include: {
        payments: {
          orderBy: { paidAt: 'desc' },
          take: 5,
        },
      },
    });
    return debts.map((d) => this.format(d));
  }

  async listDueSoon(userId: string) {
    const today = todayUtcDate();
    const in7 = new Date(today);
    in7.setUTCDate(in7.getUTCDate() + 7);

    const debts = await prisma.debt.findMany({
      where: {
        userId,
        status: 'ACTIVE',
        nextDueDate: { lte: in7 },
      },
      orderBy: { nextDueDate: 'asc' },
    });
    return debts.map((d) => this.format(d));
  }

  async create(
    userId: string,
    data: {
      name: string;
      creditor?: string | null;
      originalAmount: number;
      remainingAmount?: number;
      installmentAmount: number;
      dueDay: number;
      nextDueDate?: string | null;
      notes?: string | null;
    }
  ) {
    const remaining =
      data.remainingAmount !== undefined ? data.remainingAmount : data.originalAmount;
    if (remaining > data.originalAmount) {
      throw new Error('Sisa utang tidak boleh melebihi jumlah awal');
    }
    if (remaining <= 0) {
      throw new Error('Sisa utang harus lebih dari 0');
    }

    const nextDueDate = data.nextDueDate
      ? new Date(`${data.nextDueDate}T00:00:00.000Z`)
      : computeInitialNextDueDate(data.dueDay);

    const debt = await prisma.debt.create({
      data: {
        userId,
        name: data.name,
        creditor: data.creditor || null,
        originalAmount: data.originalAmount,
        remainingAmount: remaining,
        installmentAmount: data.installmentAmount,
        dueDay: data.dueDay,
        nextDueDate,
        notes: data.notes || null,
        status: 'ACTIVE',
      },
      include: { payments: { take: 0 } },
    });
    return this.format(debt);
  }

  async update(
    userId: string,
    debtId: string,
    data: {
      name?: string;
      creditor?: string | null;
      originalAmount?: number;
      remainingAmount?: number;
      installmentAmount?: number;
      dueDay?: number;
      nextDueDate?: string | null;
      notes?: string | null;
      status?: 'ACTIVE' | 'PAID_OFF';
    }
  ) {
    const debt = await prisma.debt.findFirst({ where: { id: debtId, userId } });
    if (!debt) throw new Error('Utang tidak ditemukan');

    const originalAmount =
      data.originalAmount !== undefined ? data.originalAmount : Number(debt.originalAmount);
    const remainingAmount =
      data.remainingAmount !== undefined ? data.remainingAmount : Number(debt.remainingAmount);

    if (remainingAmount > originalAmount) {
      throw new Error('Sisa utang tidak boleh melebihi jumlah awal');
    }

    const dueDay = data.dueDay ?? debt.dueDay;
    let nextDueDate = debt.nextDueDate;
    if (data.nextDueDate !== undefined) {
      nextDueDate = data.nextDueDate
        ? new Date(`${data.nextDueDate}T00:00:00.000Z`)
        : computeInitialNextDueDate(dueDay);
    } else if (data.dueDay !== undefined && data.dueDay !== debt.dueDay) {
      nextDueDate = computeInitialNextDueDate(dueDay);
    }

    let status = data.status ?? debt.status;
    if (remainingAmount <= 0) {
      status = 'PAID_OFF';
    } else if (status === 'PAID_OFF' && remainingAmount > 0) {
      status = 'ACTIVE';
    }

    const updated = await prisma.debt.update({
      where: { id: debtId },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.creditor !== undefined ? { creditor: data.creditor || null } : {}),
        ...(data.originalAmount !== undefined ? { originalAmount: data.originalAmount } : {}),
        ...(data.remainingAmount !== undefined ? { remainingAmount: data.remainingAmount } : {}),
        ...(data.installmentAmount !== undefined
          ? { installmentAmount: data.installmentAmount }
          : {}),
        ...(data.dueDay !== undefined ? { dueDay: data.dueDay } : {}),
        nextDueDate,
        ...(data.notes !== undefined ? { notes: data.notes || null } : {}),
        status,
        remainingAmount: remainingAmount <= 0 ? 0 : remainingAmount,
      },
      include: {
        payments: { orderBy: { paidAt: 'desc' }, take: 5 },
      },
    });
    return this.format(updated);
  }

  async addPayment(
    userId: string,
    debtId: string,
    data: {
      amount: number;
      paidAt?: string;
      note?: string | null;
      createExpense?: boolean;
    }
  ) {
    const debt = await prisma.debt.findFirst({ where: { id: debtId, userId } });
    if (!debt) throw new Error('Utang tidak ditemukan');
    if (debt.status === 'PAID_OFF' || Number(debt.remainingAmount) <= 0) {
      throw new Error('Utang sudah lunas');
    }

    const remaining = Number(debt.remainingAmount);
    const amount = Math.min(data.amount, remaining);
    if (amount <= 0) throw new Error('Jumlah pembayaran harus lebih dari 0');

    const paidAt = data.paidAt
      ? new Date(`${data.paidAt}T00:00:00.000Z`)
      : todayUtcDate();
    const createExpense = data.createExpense !== false;
    const newRemaining = Math.max(0, remaining - amount);
    const paidOff = newRemaining <= 0;

    const result = await prisma.$transaction(async (tx) => {
      let expenseId: string | null = null;

      if (createExpense) {
        const categoryId = await resolveDebtExpenseCategoryId(userId);
        const expense = await tx.expense.create({
          data: {
            userId,
            categoryId,
            type: 'EXPENSE',
            amount,
            note: data.note?.trim()
              ? data.note
              : `Cicilan: ${debt.name}${debt.creditor ? ` (${debt.creditor})` : ''}`,
            date: paidAt,
          },
        });
        expenseId = expense.id;
      }

      await tx.debtPayment.create({
        data: {
          debtId,
          amount,
          paidAt,
          note: data.note || null,
          expenseId,
        },
      });

      return tx.debt.update({
        where: { id: debtId },
        data: {
          remainingAmount: newRemaining,
          status: paidOff ? 'PAID_OFF' : 'ACTIVE',
          ...(paidOff
            ? {}
            : { nextDueDate: advanceNextDueDate(debt.nextDueDate, debt.dueDay) }),
        },
        include: {
          payments: { orderBy: { paidAt: 'desc' }, take: 5 },
        },
      });
    });

    return this.format(result);
  }

  async delete(userId: string, debtId: string) {
    const debt = await prisma.debt.findFirst({ where: { id: debtId, userId } });
    if (!debt) throw new Error('Utang tidak ditemukan');
    await prisma.debt.delete({ where: { id: debtId } });
  }

  private format(debt: {
    id: string;
    name: string;
    creditor: string | null;
    originalAmount: unknown;
    remainingAmount: unknown;
    installmentAmount: unknown;
    dueDay: number;
    nextDueDate: Date;
    notes: string | null;
    status: string;
    createdAt: Date;
    updatedAt?: Date;
    payments?: Array<{
      id: string;
      amount: unknown;
      paidAt: Date;
      note: string | null;
      expenseId: string | null;
      createdAt: Date;
    }>;
  }) {
    const original = Number(debt.originalAmount);
    const remaining = Number(debt.remainingAmount);
    const paid = Math.max(0, original - remaining);
    const percentPaid =
      original > 0 ? Math.min(100, Math.round((paid / original) * 100)) : 0;

    return {
      id: debt.id,
      name: debt.name,
      creditor: debt.creditor,
      originalAmount: original,
      remainingAmount: remaining,
      installmentAmount: Number(debt.installmentAmount),
      dueDay: debt.dueDay,
      nextDueDate: toYmd(debt.nextDueDate),
      notes: debt.notes,
      status: debt.status,
      percentPaid,
      paidAmount: paid,
      dueUrgency: dueUrgency(debt.nextDueDate, debt.status),
      payments: (debt.payments || []).map((p) => ({
        id: p.id,
        amount: Number(p.amount),
        paidAt: toYmd(p.paidAt),
        note: p.note,
        expenseId: p.expenseId,
        createdAt: p.createdAt,
      })),
      createdAt: debt.createdAt,
      updatedAt: debt.updatedAt,
    };
  }
}

export const debtsService = new DebtsService();
