/**
 * Dompet Tenang - Debts & Installments (Pro)
 */

import { useMemo, useState } from 'react';
import {
  CreditCard,
  Plus,
  Trash2,
  Pencil,
  Banknote,
  Check,
  AlertTriangle,
  Clock,
} from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { MainLayout, PageHeader, PageTransition } from '@/components/layout';
import { Button, Input, Card, EmptyState, Modal, ModalFooter } from '@/components/ui';
import { cn } from '@/lib/utils';
import { formatAmountInput, parseAmountInput } from '@/lib/amountInput';
import { useToast } from '@/hooks/useToast';
import {
  getDebts,
  createDebt,
  updateDebt,
  addDebtPayment,
  deleteDebt,
  type Debt,
} from '@/services/debts.service';
import { debtPaymentSchema, debtSchema, firstZodMessage } from '@/lib/validations';

function formatNominal(n: number) {
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(n);
}

function todayYmd() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function urgencyLabel(debt: Debt) {
  if (debt.status === 'PAID_OFF') return null;
  if (debt.dueUrgency === 'overdue') return { text: 'Terlambat', tone: 'text-coral bg-coral/10' };
  if (debt.dueUrgency === 'due_soon') return { text: 'Jatuh tempo ≤7 hari', tone: 'text-amber-700 bg-amber-100' };
  return null;
}

export function DebtsPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const { data: debts = [], isLoading } = useQuery({
    queryKey: ['debts'],
    queryFn: () => getDebts(),
  });

  const [showCreate, setShowCreate] = useState(false);
  const [editDebt, setEditDebt] = useState<Debt | null>(null);
  const [payModal, setPayModal] = useState<Debt | null>(null);
  const [deleteModal, setDeleteModal] = useState<Debt | null>(null);

  const [name, setName] = useState('');
  const [creditor, setCreditor] = useState('');
  const [original, setOriginal] = useState('');
  const [remaining, setRemaining] = useState('');
  const [installment, setInstallment] = useState('');
  const [dueDay, setDueDay] = useState('1');
  const [nextDueDate, setNextDueDate] = useState('');
  const [notes, setNotes] = useState('');

  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(todayYmd());
  const [payNote, setPayNote] = useState('');
  const [createExpense, setCreateExpense] = useState(true);

  const resetForm = () => {
    setName('');
    setCreditor('');
    setOriginal('');
    setRemaining('');
    setInstallment('');
    setDueDay('1');
    setNextDueDate('');
    setNotes('');
  };

  const openEdit = (debt: Debt) => {
    setEditDebt(debt);
    setName(debt.name);
    setCreditor(debt.creditor || '');
    setOriginal(formatAmountInput(String(Math.round(debt.originalAmount))));
    setRemaining(formatAmountInput(String(Math.round(debt.remainingAmount))));
    setInstallment(formatAmountInput(String(Math.round(debt.installmentAmount))));
    setDueDay(String(debt.dueDay));
    setNextDueDate(debt.nextDueDate);
    setNotes(debt.notes || '');
  };

  const closeEdit = () => {
    setEditDebt(null);
    resetForm();
  };

  const openPay = (debt: Debt) => {
    setPayModal(debt);
    setPayAmount(formatAmountInput(String(Math.round(debt.installmentAmount))));
    setPayDate(todayYmd());
    setPayNote('');
    setCreateExpense(true);
  };

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['debts'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
    qc.invalidateQueries({ queryKey: ['expenses'] });
  };

  const createMut = useMutation({
    mutationFn: createDebt,
    onSuccess: () => {
      invalidate();
      toast.success('Utang ditambahkan');
      setShowCreate(false);
      resetForm();
    },
    onError: () => toast.error('Gagal menambah utang'),
  });

  const updateMut = useMutation({
    mutationFn: ({
      id,
      data,
    }: {
      id: string;
      data: {
        name: string;
        creditor: string | null;
        originalAmount: number;
        remainingAmount: number;
        installmentAmount: number;
        dueDay: number;
        nextDueDate: string | null;
        notes: string | null;
      };
    }) => updateDebt(id, data),
    onSuccess: () => {
      invalidate();
      toast.success('Utang diperbarui');
      closeEdit();
    },
    onError: () => toast.error('Gagal memperbarui utang'),
  });

  const payMut = useMutation({
    mutationFn: ({
      id,
      data,
    }: {
      id: string;
      data: {
        amount: number;
        paidAt?: string;
        note?: string | null;
        createExpense?: boolean;
      };
    }) => addDebtPayment(id, data),
    onSuccess: (updated) => {
      invalidate();
      if (updated.status === 'PAID_OFF') {
        toast.success(`"${updated.name}" sudah lunas!`);
      } else {
        toast.success('Pembayaran dicatat');
      }
      setPayModal(null);
    },
    onError: () => toast.error('Gagal mencatat pembayaran'),
  });

  const deleteMut = useMutation({
    mutationFn: deleteDebt,
    onSuccess: () => {
      invalidate();
      toast.success('Utang dihapus');
      setDeleteModal(null);
    },
    onError: () => toast.error('Gagal menghapus utang'),
  });

  const handleCreate = () => {
    const orig = parseAmountInput(original);
    const rem = remaining ? parseAmountInput(remaining) : orig;
    const inst = parseAmountInput(installment);
    const day = Number(dueDay);
    const checked = debtSchema.safeParse({
      name,
      creditor: creditor || undefined,
      originalAmount: orig ?? 0,
      remainingAmount: rem ?? undefined,
      installmentAmount: inst ?? 0,
      dueDay: day,
      nextDueDate: nextDueDate || undefined,
      notes: notes || undefined,
    });
    if (!checked.success) {
      toast.error(firstZodMessage(checked.error));
      return;
    }
    createMut.mutate({
      name: checked.data.name,
      creditor: checked.data.creditor || undefined,
      originalAmount: checked.data.originalAmount,
      remainingAmount: checked.data.remainingAmount,
      installmentAmount: checked.data.installmentAmount,
      dueDay: checked.data.dueDay,
      nextDueDate: checked.data.nextDueDate || undefined,
      notes: checked.data.notes || undefined,
    });
  };

  const handleUpdate = () => {
    if (!editDebt) return;
    const orig = parseAmountInput(original);
    const rem = parseAmountInput(remaining);
    const inst = parseAmountInput(installment);
    const day = Number(dueDay);
    const checked = debtSchema.safeParse({
      name,
      creditor: creditor || undefined,
      originalAmount: orig ?? 0,
      remainingAmount: rem ?? 0,
      installmentAmount: inst ?? 0,
      dueDay: day,
      nextDueDate: nextDueDate || undefined,
      notes: notes || undefined,
    });
    if (!checked.success) {
      toast.error(firstZodMessage(checked.error));
      return;
    }
    updateMut.mutate({
      id: editDebt.id,
      data: {
        name: checked.data.name,
        creditor: checked.data.creditor || null,
        originalAmount: checked.data.originalAmount,
        remainingAmount: checked.data.remainingAmount ?? 0,
        installmentAmount: checked.data.installmentAmount,
        dueDay: checked.data.dueDay,
        nextDueDate: checked.data.nextDueDate || null,
        notes: checked.data.notes ? checked.data.notes : null,
      },
    });
  };

  const handlePay = () => {
    if (!payModal) return;
    const amount = parseAmountInput(payAmount);
    const checked = debtPaymentSchema.safeParse({
      amount: amount ?? 0,
      paidAt: payDate || undefined,
      note: payNote || undefined,
      createExpense,
    });
    if (!checked.success) {
      toast.error(firstZodMessage(checked.error));
      return;
    }
    payMut.mutate({
      id: payModal.id,
      data: {
        amount: checked.data.amount,
        paidAt: checked.data.paidAt || undefined,
        note: checked.data.note || undefined,
        createExpense: checked.data.createExpense,
      },
    });
  };

  const active = useMemo(() => debts.filter((d) => d.status === 'ACTIVE'), [debts]);
  const paidOff = useMemo(() => debts.filter((d) => d.status === 'PAID_OFF'), [debts]);
  const totalRemaining = active.reduce((s, d) => s + d.remainingAmount, 0);
  const totalInstallment = active.reduce((s, d) => s + d.installmentAmount, 0);

  const formFields = (
    <>
      <Input
        label="Nama utang"
        placeholder="Contoh: KPR, Kartu kredit, Cicilan HP"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Input
        label="Kreditur (opsional)"
        placeholder="Contoh: Bank, toko, teman"
        value={creditor}
        onChange={(e) => setCreditor(e.target.value)}
      />
      <Input
        label="Jumlah awal"
        placeholder="Contoh: 10.000.000"
        inputMode="numeric"
        value={original}
        onChange={(e) => setOriginal(formatAmountInput(e.target.value))}
      />
      <Input
        label={editDebt ? 'Sisa utang' : 'Sisa utang (opsional)'}
        placeholder="Kosongkan = sama dengan jumlah awal"
        inputMode="numeric"
        value={remaining}
        onChange={(e) => setRemaining(formatAmountInput(e.target.value))}
      />
      <Input
        label="Cicilan rutin"
        placeholder="Contoh: 1.000.000"
        inputMode="numeric"
        value={installment}
        onChange={(e) => setInstallment(formatAmountInput(e.target.value))}
      />
      <Input
        label="Tanggal jatuh tempo (1–28)"
        type="number"
        min={1}
        max={28}
        value={dueDay}
        onChange={(e) => setDueDay(e.target.value)}
      />
      <Input
        label="Jatuh tempo berikutnya (opsional)"
        type="date"
        value={nextDueDate}
        onChange={(e) => setNextDueDate(e.target.value)}
      />
      <Input
        label="Catatan (opsional)"
        placeholder="Keterangan singkat"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
      />
    </>
  );

  return (
    <PageTransition>
      <MainLayout>
        <PageHeader
          eyebrow="Pro"
          title="Utang & Cicilan"
          description="Pantau sisa utang, cicilan bulanan, dan jatuh tempo."
          action={
            <Button
              variant="gradient"
              size="lg"
              leftIcon={<Plus className="h-5 w-5" />}
              onClick={() => {
                resetForm();
                setShowCreate(true);
              }}
            >
              Tambah Utang
            </Button>
          }
        />

        {debts.length > 0 && (
          <Card padding="md" className="mb-5">
            <div className="flex flex-wrap gap-6">
              <div>
                <p className="text-xs font-semibold text-muted">Sisa aktif</p>
                <p className="text-lg font-bold text-ink">{formatNominal(totalRemaining)}</p>
              </div>
              <div>
                <p className="text-xs font-semibold text-muted">Total cicilan / bln</p>
                <p className="text-lg font-bold text-ink">{formatNominal(totalInstallment)}</p>
              </div>
              <div>
                <p className="text-xs font-semibold text-muted">Aktif</p>
                <p className="text-lg font-bold text-ink">{active.length}</p>
              </div>
              <div>
                <p className="text-xs font-semibold text-muted">Lunas</p>
                <p className="text-lg font-bold text-lime-600">{paidOff.length}</p>
              </div>
            </div>
          </Card>
        )}

        {isLoading ? (
          <Card padding="lg">
            <p className="text-center text-muted">Memuat...</p>
          </Card>
        ) : debts.length === 0 ? (
          <Card padding="lg">
            <EmptyState
              icon={<CreditCard className="h-7 w-7" />}
              title="Belum ada utang"
              description="Catat cicilan atau utang supaya jatuh tempo tidak terlewat"
              action={
                <Button
                  leftIcon={<Plus className="h-4 w-4" />}
                  onClick={() => {
                    resetForm();
                    setShowCreate(true);
                  }}
                >
                  Tambah Utang
                </Button>
              }
            />
          </Card>
        ) : (
          <div className="space-y-3">
            {active.length > 0 && (
              <>
                <p className="text-sm font-semibold text-muted">Aktif</p>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {active.map((debt) => (
                    <DebtCard
                      key={debt.id}
                      debt={debt}
                      onPay={openPay}
                      onEdit={openEdit}
                      onDelete={setDeleteModal}
                    />
                  ))}
                </div>
              </>
            )}
            {paidOff.length > 0 && (
              <>
                <p className="mt-6 text-sm font-semibold text-muted">Lunas</p>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {paidOff.map((debt) => (
                    <DebtCard
                      key={debt.id}
                      debt={debt}
                      onPay={openPay}
                      onEdit={openEdit}
                      onDelete={setDeleteModal}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        <Modal
          isOpen={showCreate}
          onClose={() => setShowCreate(false)}
          title="Tambah Utang"
          size="sm"
        >
          <div className="space-y-4">{formFields}</div>
          <ModalFooter>
            <Button variant="ghost" onClick={() => setShowCreate(false)}>
              Batal
            </Button>
            <Button variant="gradient" isLoading={createMut.isPending} onClick={handleCreate}>
              Simpan
            </Button>
          </ModalFooter>
        </Modal>

        <Modal isOpen={!!editDebt} onClose={closeEdit} title="Edit Utang" size="sm">
          <div className="space-y-4">{formFields}</div>
          <ModalFooter>
            <Button variant="ghost" onClick={closeEdit}>
              Batal
            </Button>
            <Button variant="gradient" isLoading={updateMut.isPending} onClick={handleUpdate}>
              Simpan perubahan
            </Button>
          </ModalFooter>
        </Modal>

        <Modal
          isOpen={!!payModal}
          onClose={() => setPayModal(null)}
          title="Catat Pembayaran"
          size="sm"
        >
          <p className="mb-3 text-sm text-muted">
            Bayar &quot;{payModal?.name}&quot;. Sisa{' '}
            <strong className="text-ink">{formatNominal(payModal?.remainingAmount || 0)}</strong>
          </p>
          <div className="space-y-4">
            <Input
              label="Jumlah bayar"
              placeholder="Contoh: 1.000.000"
              inputMode="numeric"
              value={payAmount}
              onChange={(e) => setPayAmount(formatAmountInput(e.target.value))}
            />
            <Input
              label="Tanggal bayar"
              type="date"
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
            />
            <Input
              label="Catatan (opsional)"
              value={payNote}
              onChange={(e) => setPayNote(e.target.value)}
            />
            <label className="flex items-start gap-2 text-sm text-ink">
              <input
                type="checkbox"
                className="mt-1"
                checked={createExpense}
                onChange={(e) => setCreateExpense(e.target.checked)}
              />
              <span>
                Buat pengeluaran terkait
                <span className="block text-xs text-muted">
                  Saldo dashboard ikut berkurang (kategori Tagihan)
                </span>
              </span>
            </label>
          </div>
          <ModalFooter>
            <Button variant="ghost" onClick={() => setPayModal(null)}>
              Batal
            </Button>
            <Button variant="gradient" isLoading={payMut.isPending} onClick={handlePay}>
              Catat bayar
            </Button>
          </ModalFooter>
        </Modal>

        <Modal
          isOpen={!!deleteModal}
          onClose={() => setDeleteModal(null)}
          title="Hapus Utang"
          size="sm"
        >
          <p className="text-muted">
            Hapus utang &quot;<strong className="text-ink">{deleteModal?.name}</strong>&quot;?
            Riwayat pembayaran ikut terhapus. Pengeluaran yang sudah dibuat tetap ada.
          </p>
          <ModalFooter>
            <Button variant="ghost" onClick={() => setDeleteModal(null)}>
              Batal
            </Button>
            <Button
              variant="danger"
              isLoading={deleteMut.isPending}
              onClick={() => deleteModal && deleteMut.mutate(deleteModal.id)}
            >
              Hapus
            </Button>
          </ModalFooter>
        </Modal>
      </MainLayout>
    </PageTransition>
  );
}

function DebtCard({
  debt,
  onPay,
  onEdit,
  onDelete,
}: {
  debt: Debt;
  onPay: (d: Debt) => void;
  onEdit: (d: Debt) => void;
  onDelete: (d: Debt) => void;
}) {
  const pct = debt.percentPaid;
  const badge = urgencyLabel(debt);
  const isPaid = debt.status === 'PAID_OFF';

  return (
    <Card padding="md" className={cn('relative', isPaid && 'opacity-80')}>
      {isPaid && (
        <div className="absolute right-3 top-3 flex h-6 w-6 items-center justify-center rounded-full bg-lime-500 text-white">
          <Check className="h-3.5 w-3.5" />
        </div>
      )}
      <div className="mb-3 flex items-center gap-2">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-soft text-accent">
          <CreditCard className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-ink">{debt.name}</p>
          {debt.creditor && <p className="truncate text-[11px] text-muted">{debt.creditor}</p>}
        </div>
      </div>

      {badge && (
        <span
          className={cn(
            'mb-2 inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold',
            badge.tone
          )}
        >
          {debt.dueUrgency === 'overdue' ? (
            <AlertTriangle className="h-3 w-3" />
          ) : (
            <Clock className="h-3 w-3" />
          )}
          {badge.text}
        </span>
      )}

      <div className="mb-2 flex items-end justify-between">
        <span className="text-xs text-muted">Sisa {formatNominal(debt.remainingAmount)}</span>
        <span className="text-xs font-bold text-ink">{pct}%</span>
      </div>
      <div className="mb-2 h-2.5 overflow-hidden rounded-full bg-mist">
        <motion.div
          className={cn('h-full rounded-full', isPaid ? 'bg-lime-500' : 'bg-accent')}
          initial={{ width: 0 }}
          animate={{ width: `${Math.min(100, pct)}%` }}
          transition={{ duration: 0.6 }}
        />
      </div>
      <p className="mb-3 text-xs text-muted">
        Cicilan {formatNominal(debt.installmentAmount)}
        {!isPaid && <> · Jatuh tempo {debt.nextDueDate}</>}
      </p>

      <div className="flex gap-2">
        {!isPaid && (
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Banknote className="h-3 w-3" />}
            onClick={() => onPay(debt)}
            className="flex-1"
          >
            Bayar
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => onEdit(debt)}
          className="text-muted hover:text-accent"
          aria-label="Edit utang"
        >
          <Pencil className="h-3 w-3" />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => onDelete(debt)}
          className="text-muted hover:text-coral"
          aria-label="Hapus utang"
        >
          <Trash2 className="h-3 w-3" />
        </Button>
      </div>
    </Card>
  );
}
