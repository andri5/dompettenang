import api from '@/lib/api';
import type { ApiResponse } from '@/types';

export type DebtStatus = 'ACTIVE' | 'PAID_OFF';
export type DebtDueUrgency = 'overdue' | 'due_soon' | 'ok' | null;

export interface DebtPayment {
  id: string;
  amount: number;
  paidAt: string;
  note: string | null;
  expenseId: string | null;
  createdAt: string;
}

export interface Debt {
  id: string;
  name: string;
  creditor: string | null;
  originalAmount: number;
  remainingAmount: number;
  installmentAmount: number;
  dueDay: number;
  nextDueDate: string;
  notes: string | null;
  status: DebtStatus;
  percentPaid: number;
  paidAmount: number;
  dueUrgency: DebtDueUrgency;
  payments: DebtPayment[];
  createdAt: string;
  updatedAt?: string;
}

export async function getDebts(opts?: { dueSoon?: boolean }): Promise<Debt[]> {
  const { data } = await api.get<ApiResponse<Debt[]>>('/debts', {
    params: opts?.dueSoon ? { dueSoon: '1' } : undefined,
  });
  return data.data || [];
}

export async function createDebt(input: {
  name: string;
  creditor?: string | null;
  originalAmount: number;
  remainingAmount?: number;
  installmentAmount: number;
  dueDay: number;
  nextDueDate?: string | null;
  notes?: string | null;
}): Promise<Debt> {
  const { data } = await api.post<ApiResponse<Debt>>('/debts', input);
  return data.data;
}

export async function updateDebt(
  debtId: string,
  input: Partial<{
    name: string;
    creditor: string | null;
    originalAmount: number;
    remainingAmount: number;
    installmentAmount: number;
    dueDay: number;
    nextDueDate: string | null;
    notes: string | null;
    status: DebtStatus;
  }>
): Promise<Debt> {
  const { data } = await api.patch<ApiResponse<Debt>>(`/debts/${debtId}`, input);
  return data.data;
}

export async function addDebtPayment(
  debtId: string,
  input: {
    amount: number;
    paidAt?: string;
    note?: string | null;
    createExpense?: boolean;
  }
): Promise<Debt> {
  const { data } = await api.post<ApiResponse<Debt>>(`/debts/${debtId}/payments`, input);
  return data.data;
}

export async function deleteDebt(debtId: string): Promise<void> {
  await api.delete(`/debts/${debtId}`);
}
