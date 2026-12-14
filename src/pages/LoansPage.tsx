import {
  Calendar,
  Car,
  Check,
  CheckCircle2,
  Edit3,
  Home,
  Plus,
  RefreshCw,
  RotateCcw,
  TrendingDown,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { FinanceStore } from '../hooks/useFinanceStore';
import type { Loan, LoanPayment, LoanType } from '../types/finance';
import {
  createId,
  formatMoney,
  formatNumber,
  formatPercent,
  formatRate,
  formatShortDate,
  type DisplayCurrency,
} from '../utils/format';
import { getTodayIsoDate, type LoanPaymentAnalysis } from '../utils/loanCalc';

export interface LoansPageProps {
  store: FinanceStore;
  displayCurrency: DisplayCurrency;
}

type PaymentFilter = 'upcoming' | 'paid' | 'all';

interface MarkPaidModalProps {
  store: FinanceStore;
  loan: Loan;
  row: LoanPaymentAnalysis;
  onClose: () => void;
}

function MarkPaymentPaidModal({
  store,
  loan,
  row,
  onClose,
}: MarkPaidModalProps) {
  const { payment } = row;
  const [usdRate, setUsdRate] = useState<string>(() =>
    String(payment.actualUsdRate ?? store.activeRates.usdUah),
  );
  const [isFetchingRate, setIsFetchingRate] = useState(false);
  const [rateHint, setRateHint] = useState<string | null>(() =>
    payment.actualUsdRate && payment.actualUsdRate > 0
      ? 'Збережений фактичний курс платежу'
      : null,
  );
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Auto-fill NBU rate for payment date if no actualUsdRate was saved yet
  useEffect(() => {
    if (payment.actualUsdRate && payment.actualUsdRate > 0) {
      return;
    }

    let cancelled = false;
    const loadRate = async () => {
      setIsFetchingRate(true);
      setRateHint(null);
      try {
        const today = getTodayIsoDate();
        const queryDate = payment.dueDate <= today ? payment.dueDate : today;
        const rate = await store.getHistoricalFxRate('USD', queryDate);
        if (!cancelled) {
          setUsdRate(rate.toFixed(4).replace(/\.?0+$/, ''));
          setRateHint(`Курс НБУ за ${formatShortDate(queryDate)}`);
        }
      } catch {
        if (!cancelled) {
          setUsdRate(String(store.activeRates.usdUah));
          setRateHint('Підставлено поточний активний курс USD');
        }
      } finally {
        if (!cancelled) {
          setIsFetchingRate(false);
        }
      }
    };

    void loadRate();
    return () => {
      cancelled = true;
    };
  }, [payment.actualUsdRate, payment.dueDate, store]);

  const parsedRate = Number(usdRate.replace(',', '.'));
  const hasValidRate = Number.isFinite(parsedRate) && parsedRate > 0;
  const appliedUsd = hasValidRate ? payment.totalPaymentUah / parsedRate : 0;
  const baseUsd =
    loan.baseUsdRate > 0 ? payment.totalPaymentUah / loan.baseUsdRate : 0;
  const previewSavingsUsd = hasValidRate ? baseUsd - appliedUsd : 0;

  const handleConfirm = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!hasValidRate) {
      setError('Вкажіть коректний курс USD більше 0.');
      return;
    }

    setIsSaving(true);
    try {
      await store.markLoanPaymentPaid(payment.id, true, parsedRate);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Помилка збереження платежу');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUnmarkPaid = async () => {
    setIsSaving(true);
    try {
      await store.markLoanPaymentPaid(payment.id, false);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mark-paid-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <h2
            id="mark-paid-title"
            className="text-lg font-semibold text-slate-900 dark:text-white"
          >
            {payment.isPaid
              ? `Редагувати платіж #${payment.paymentNumber}`
              : `Підтвердити платіж #${payment.paymentNumber}`}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрити"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-800/50">
          <div className="flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Кредит:</span>
            <span className="font-semibold text-slate-900 dark:text-white">
              {loan.name}
            </span>
          </div>
          <div className="mt-1.5 flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Дата за графіком:</span>
            <span className="font-medium text-slate-800 dark:text-slate-200">
              {formatShortDate(payment.dueDate)}
            </span>
          </div>
          <div className="mt-1.5 flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Сума платежу:</span>
            <span className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
              {formatMoney(payment.totalPaymentUah, 'UAH', 2)}
            </span>
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            <span>Тіло / Відсотки:</span>
            <span>
              {formatMoney(payment.principalUah, 'UAH', 0)} /{' '}
              {formatMoney(payment.interestUah, 'UAH', 0)}
              {payment.commissionUah > 0
                ? ` + ком. ${formatMoney(payment.commissionUah, 'UAH', 0)}`
                : ''}
            </span>
          </div>
        </div>

        <form onSubmit={(e) => void handleConfirm(e)} className="mt-4 space-y-3.5">
          <label className="block">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Фактичний курс USD на дату сплати (₴)
              </span>
              {isFetchingRate && (
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  НБУ…
                </span>
              )}
            </div>
            <input
              type="number"
              step="any"
              min="0"
              value={usdRate}
              onChange={(e) => setUsdRate(e.target.value)}
              required
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
            />
            {rateHint && (
              <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                {rateHint}
              </span>
            )}
          </label>

          {hasValidRate && (
            <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/40">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Еквівалент у $
                </div>
                <div className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                  {formatMoney(appliedUsd, 'USD', 2)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Економія від курсу ({formatRate(loan.baseUsdRate)})
                </div>
                <div
                  className={`mt-0.5 text-sm font-bold tabular-nums ${
                    previewSavingsUsd >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatMoney(previewSavingsUsd, 'USD', 2, true)}
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            {payment.isPaid ? (
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleUnmarkPaid()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rose-500/30 px-3.5 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Скасувати сплату</span>
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Закрити
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="min-h-[44px] rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-60"
              >
                {isSaving
                  ? 'Збереження…'
                  : payment.isPaid
                    ? 'Оновити'
                    : 'Сплачено'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

interface NewLoanModalProps {
  store: FinanceStore;
  onCreated: (loanId: string) => void;
  onClose: () => void;
}

function addMonthsIso(isoDate: string, monthsToAdd: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + monthsToAdd, d));
  return dt.toISOString().slice(0, 10);
}

function generateAnnuitySchedule(
  loanId: string,
  principalUah: number,
  annualRatePct: number,
  termMonths: number,
  firstPaymentDate: string,
): LoanPayment[] {
  const payments: LoanPayment[] = [];
  const monthlyRate = annualRatePct / 100 / 12;
  const annuityPayment =
    monthlyRate > 0
      ? (principalUah * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -termMonths))
      : principalUah / termMonths;

  let remaining = principalUah;

  for (let i = 1; i <= termMonths; i += 1) {
    const interest = remaining * monthlyRate;
    const principal =
      i === termMonths ? remaining : Math.min(remaining, Math.max(0, annuityPayment - interest));
    const total = principal + interest;
    remaining = Math.max(0, remaining - principal);

    payments.push({
      id: `${loanId}-p-${i}`,
      loanId,
      paymentNumber: i,
      dueDate: addMonthsIso(firstPaymentDate, i - 1),
      principalUah: Math.round(principal * 100) / 100,
      interestUah: Math.round(interest * 100) / 100,
      commissionUah: 0,
      totalPaymentUah: Math.round(total * 100) / 100,
      remainingBalanceUah: Math.round(remaining * 100) / 100,
      isPaid: false,
    });
  }

  return payments;
}

function NewLoanModal({ store, onCreated, onClose }: NewLoanModalProps) {
  const [name, setName] = useState('');
  const [type, setType] = useState<LoanType>('MORTGAGE');
  const [contractNumber, setContractNumber] = useState('');
  const [contractDate, setContractDate] = useState(() => getTodayIsoDate());
  const [totalAssetCostUah, setTotalAssetCostUah] = useState('');
  const [downPaymentUah, setDownPaymentUah] = useState('0');
  const [principalUah, setPrincipalUah] = useState('');
  const [baseUsdRate, setBaseUsdRate] = useState(() =>
    String(store.activeRates.usdUah),
  );
  const [rateInitialPct, setRateInitialPct] = useState('7');
  const [termMonths, setTermMonths] = useState('24');
  const [generateSchedule, setGenerateSchedule] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanName = name.trim();
    const parsedPrincipal = Number(principalUah.replace(',', '.'));
    const parsedDown = Number((downPaymentUah || '0').replace(',', '.'));
    const parsedAsset = Number(
      (totalAssetCostUah || String(parsedPrincipal + parsedDown)).replace(',', '.'),
    );
    const parsedBaseRate = Number(baseUsdRate.replace(',', '.'));
    const parsedRatePct = Number(rateInitialPct.replace(',', '.'));
    const parsedTerm = Number(termMonths);

    if (!cleanName) {
      setError('Вкажіть назву кредиту (наприклад, єОселя або Автокредит).');
      return;
    }
    if (!Number.isFinite(parsedPrincipal) || parsedPrincipal <= 0) {
      setError('Вкажіть суму кредиту (тіло) більше 0.');
      return;
    }
    if (!Number.isFinite(parsedBaseRate) || parsedBaseRate <= 0) {
      setError('Вкажіть базовий курс USD більше 0.');
      return;
    }
    if (!Number.isFinite(parsedRatePct) || parsedRatePct < 0) {
      setError('Ставка не може бути від’ємною.');
      return;
    }
    if (
      generateSchedule &&
      (!Number.isInteger(parsedTerm) || parsedTerm < 1 || parsedTerm > 360)
    ) {
      setError('Термін для генерації графіка має бути від 1 до 360 місяців.');
      return;
    }

    setIsSaving(true);
    try {
      const loanId = createId('loan');
      const newLoan: Loan = {
        id: loanId,
        name: cleanName,
        type,
        contractNumber: contractNumber.trim() || '—',
        contractDate,
        totalAssetCostUah: Number.isFinite(parsedAsset) ? parsedAsset : parsedPrincipal,
        downPaymentUah: Number.isFinite(parsedDown) ? parsedDown : 0,
        principalUah: parsedPrincipal,
        baseUsdRate: parsedBaseRate,
        rateInitialPct: parsedRatePct,
        isActive: true,
      };

      await store.saveLoan(newLoan);

      if (generateSchedule) {
        const firstDueDate = addMonthsIso(contractDate, 1);
        const schedule = generateAnnuitySchedule(
          loanId,
          parsedPrincipal,
          parsedRatePct,
          parsedTerm,
          firstDueDate,
        );
        await store.bulkSaveLoanPayments(schedule);
      }

      onCreated(loanId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Помилка створення кредиту');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-loan-title"
    >
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <h2
            id="new-loan-title"
            className="text-lg font-semibold text-slate-900 dark:text-white"
          >
            Новий кредит
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрити"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Назва
              </span>
              <input
                type="text"
                placeholder="єОселя / Suzuki"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Тип
              </span>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as LoanType)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="MORTGAGE">Іпотека</option>
                <option value="AUTO">Автокредит</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Дата договору
              </span>
              <input
                type="date"
                value={contractDate}
                onChange={(e) => setContractDate(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                № договору (опційно)
              </span>
              <input
                type="text"
                placeholder="123456"
                value={contractNumber}
                onChange={(e) => setContractNumber(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Тіло кредиту (₴)
              </span>
              <input
                type="number"
                step="any"
                min="0"
                placeholder="1000000"
                value={principalUah}
                onChange={(e) => setPrincipalUah(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Базовий курс USD (₴)
              </span>
              <input
                type="number"
                step="any"
                min="0"
                value={baseUsdRate}
                onChange={(e) => setBaseUsdRate(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Вартість активу (₴, опційно)
              </span>
              <input
                type="number"
                step="any"
                min="0"
                placeholder="Авто"
                value={totalAssetCostUah}
                onChange={(e) => setTotalAssetCostUah(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Перший внесок (₴)
              </span>
              <input
                type="number"
                step="any"
                min="0"
                value={downPaymentUah}
                onChange={(e) => setDownPaymentUah(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Ставка (% річних)
              </span>
              <input
                type="number"
                step="any"
                min="0"
                value={rateInitialPct}
                onChange={(e) => setRateInitialPct(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Термін (місяців)
              </span>
              <input
                type="number"
                step="1"
                min="1"
                max="360"
                disabled={!generateSchedule}
                value={termMonths}
                onChange={(e) => setTermMonths(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
              />
            </label>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={generateSchedule}
              onChange={(e) => setGenerateSchedule(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            <span>Згенерувати ануїтетний графік платежів автоматично</span>
          </label>

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Скасувати
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="min-h-[44px] rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-60"
            >
              {isSaving ? 'Збереження…' : 'Створити'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function LoansPage({ store, displayCurrency }: LoansPageProps) {
  const { loanSummaries, activeRates } = store;

  // Sort active loans first, prioritizing MORTGAGE (єОселя) then AUTO (Suzuki)
  const orderedLoans = useMemo(() => {
    return [...loanSummaries].sort((a, b) => {
      if (a.loan.isActive !== b.loan.isActive) {
        return a.loan.isActive ? -1 : 1;
      }
      if (a.loan.type !== b.loan.type) {
        return a.loan.type === 'MORTGAGE' ? -1 : 1;
      }
      return a.loan.name.localeCompare(b.loan.name);
    });
  }, [loanSummaries]);

  const [selectedLoanId, setSelectedLoanId] = useState<string>(
    () => orderedLoans[0]?.loan.id ?? '',
  );
  const [filter, setFilter] = useState<PaymentFilter>('upcoming');
  const [modalPaymentRow, setModalPaymentRow] =
    useState<LoanPaymentAnalysis | null>(null);
  const [showNewLoanModal, setShowNewLoanModal] = useState(false);

  const activeSummary = useMemo(() => {
    if (orderedLoans.length === 0) {
      return null;
    }
    return (
      orderedLoans.find((s) => s.loan.id === selectedLoanId) ?? orderedLoans[0]!
    );
  }, [orderedLoans, selectedLoanId]);

  const filteredRows = useMemo(() => {
    if (!activeSummary) {
      return [];
    }
    if (filter === 'upcoming') {
      return activeSummary.rows.filter((r) => !r.payment.isPaid);
    }
    if (filter === 'paid') {
      return activeSummary.rows.filter((r) => r.payment.isPaid).reverse();
    }
    return activeSummary.rows;
  }, [activeSummary, filter]);

  const remainingPrincipalUsd =
    activeSummary && activeRates.usdUah > 0
      ? activeSummary.remainingPrincipalUah / activeRates.usdUah
      : 0;

  return (
    <div className="space-y-5">
      {/* Loan Switcher Bar */}
      <div className="flex flex-wrap items-center gap-2">
        {orderedLoans.map((summary) => {
          const isSelected = activeSummary?.loan.id === summary.loan.id;
          const Icon = summary.loan.type === 'MORTGAGE' ? Home : Car;
          return (
            <button
              key={summary.loan.id}
              type="button"
              onClick={() => setSelectedLoanId(summary.loan.id)}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                isSelected
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{summary.loan.name}</span>
              <span
                className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${
                  isSelected
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {summary.paidCount}/{summary.totalCount}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setShowNewLoanModal(true)}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-white/70 px-3.5 py-2 text-sm font-semibold text-slate-600 transition hover:border-emerald-500 hover:text-emerald-600 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:border-emerald-500 dark:hover:text-emerald-400"
        >
          <Plus className="h-4 w-4" />
          <span>Новий кредит</span>
        </button>
      </div>

      {!activeSummary ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-10 text-center dark:border-slate-700 dark:bg-slate-900/50">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Активних кредитів ще немає. Натисніть «+ Новий кредит», щоб додати перший або імпортуйте дані у налаштуваннях.
          </p>
        </div>
      ) : (
        <>
          {/* Summary Cards */}
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
            {/* Remaining Debt (UAH & USD) */}
            <div className="rounded-2xl border border-rose-500/25 bg-rose-500/6 p-4 shadow-xs dark:bg-rose-500/10">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-rose-700 dark:text-rose-300">
                  Залишок боргу (тіло)
                </span>
                <span className="rounded-md bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                  {formatPercent(activeSummary.loan.rateInitialPct, 2)}
                </span>
              </div>
              <div className="mt-1.5 text-2xl font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                {displayCurrency === 'UAH'
                  ? formatMoney(activeSummary.remainingPrincipalUah, 'UAH', 0)
                  : formatMoney(remainingPrincipalUsd, 'USD', 0)}
              </div>
              <div className="mt-1 flex items-center justify-between text-xs text-rose-700/80 dark:text-rose-300/80 tabular-nums">
                <span>
                  {displayCurrency === 'UAH'
                    ? formatMoney(remainingPrincipalUsd, 'USD', 0)
                    : formatMoney(activeSummary.remainingPrincipalUah, 'UAH', 0)}
                </span>
                <span>
                  З відсотками: {formatMoney(activeSummary.remainingTotalUah, 'UAH', 0)}
                </span>
              </div>
            </div>

            {/* Payment Progress */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Прогрес сплати
                </span>
                <span className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                  {activeSummary.paidCount}/{activeSummary.totalCount}
                </span>
              </div>
              <div className="mt-1.5 flex items-baseline justify-between">
                <span className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {formatPercent(activeSummary.progressPct, 1)}
                </span>
                {activeSummary.nextPayment && (
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Наст.: {formatShortDate(activeSummary.nextPayment.payment.dueDate)}
                  </span>
                )}
              </div>
              <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${activeSummary.progressPct}%` }}
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                <span>
                  Сплачено: {formatMoney(activeSummary.paidTotalUah, 'UAH', 0)}
                </span>
                <span>
                  Залишилось: {activeSummary.unpaidCount} плат.
                </span>
              </div>
            </div>

            {/* FX Devaluation Savings */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Економія від девальвації
                </span>
                <TrendingDown className="h-4 w-4 text-emerald-500" />
              </div>
              <div
                className={`mt-1.5 text-2xl font-bold tabular-nums ${
                  activeSummary.realizedFxSavingsUsd >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatMoney(activeSummary.realizedFxSavingsUsd, 'USD', 2, true)}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Прогноз усього:{' '}
                <strong className="text-slate-700 dark:text-slate-200">
                  {formatMoney(activeSummary.totalFxSavingsUsd, 'USD', 0, true)}
                </strong>
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                Базовий курс: {formatRate(activeSummary.loan.baseUsdRate)} ₴ → поточний{' '}
                {formatRate(activeRates.usdUah)} ₴
              </div>
            </div>
          </div>

          {/* Payment Schedule Section */}
          <section className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-slate-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Графік платежів ({filteredRows.length})
                </h2>
              </div>

              {/* Filter Chips */}
              <div className="flex items-center gap-1.5">
                {(
                  [
                    {
                      id: 'upcoming',
                      label: `Наступні (${activeSummary.unpaidCount})`,
                    },
                    {
                      id: 'paid',
                      label: `Сплачені (${activeSummary.paidCount})`,
                    },
                    {
                      id: 'all',
                      label: `Усі (${activeSummary.totalCount})`,
                    },
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setFilter(chip.id)}
                    className={`min-h-[36px] rounded-full px-3 py-1 text-xs font-semibold transition ${
                      filter === chip.id
                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredRows.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                {filter === 'upcoming'
                  ? 'Усі платежі за цим кредитом уже сплачено!'
                  : 'Платежів за обраним фільтром немає.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredRows.map((row) => {
                  const { payment } = row;
                  const isNext =
                    activeSummary.nextPayment?.payment.id === payment.id;

                  return (
                    <div
                      key={payment.id}
                      className={`flex flex-col gap-3 px-4 py-3.5 transition sm:flex-row sm:items-center sm:justify-between ${
                        isNext
                          ? 'bg-amber-500/6 hover:bg-amber-500/10 dark:bg-amber-500/10'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-bold tabular-nums ${
                            payment.isPaid
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : isNext
                                ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          {payment.isPaid ? (
                            <CheckCircle2 className="h-4 w-4" />
                          ) : (
                            `#${payment.paymentNumber}`
                          )}
                        </div>

                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900 dark:text-white">
                              {formatShortDate(payment.dueDate)}
                            </span>
                            {payment.isPaid && (
                              <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                #{payment.paymentNumber} · Сплачено
                              </span>
                            )}
                            {isNext && (
                              <span className="rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                Наступний платіж
                              </span>
                            )}
                          </div>

                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            <span>
                              Тіло: {formatMoney(payment.principalUah, 'UAH', 0)}
                            </span>
                            <span>
                              Відсотки: {formatMoney(payment.interestUah, 'UAH', 0)}
                            </span>
                            {payment.commissionUah > 0 && (
                              <span>
                                Комісія: {formatMoney(payment.commissionUah, 'UAH', 0)}
                              </span>
                            )}
                            <span>
                              Залишок: {formatMoney(payment.remainingBalanceUah, 'UAH', 0)}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-3 sm:justify-end">
                        <div className="text-left sm:text-right tabular-nums">
                          <div className="text-sm font-bold text-slate-900 dark:text-white">
                            {formatMoney(payment.totalPaymentUah, 'UAH', 2)}
                          </div>
                          <div className="flex items-center gap-1.5 text-xs text-slate-500 sm:justify-end dark:text-slate-400">
                            <span>
                              {formatMoney(row.appliedUsdEquivalent, 'USD', 2)} @{' '}
                              {formatRate(row.appliedUsdRate)}
                            </span>
                            {row.fxSavingsUsd !== 0 && (
                              <span
                                className={`font-semibold ${
                                  row.fxSavingsUsd >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                ({formatNumber(row.fxSavingsUsd, 0, true)}$)
                              </span>
                            )}
                          </div>
                        </div>

                        {payment.isPaid ? (
                          <button
                            type="button"
                            onClick={() => setModalPaymentRow(row)}
                            title="Змінити курс або статус"
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>Курс</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setModalPaymentRow(row)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-500"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>Сплачено</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* Modals */}
      {modalPaymentRow && activeSummary && (
        <MarkPaymentPaidModal
          store={store}
          loan={activeSummary.loan}
          row={modalPaymentRow}
          onClose={() => setModalPaymentRow(null)}
        />
      )}

      {showNewLoanModal && (
        <NewLoanModal
          store={store}
          onCreated={(id) => setSelectedLoanId(id)}
          onClose={() => setShowNewLoanModal(false)}
        />
      )}
    </div>
  );
}
