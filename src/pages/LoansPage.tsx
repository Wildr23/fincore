import {
  AlertTriangle,
  Calendar,
  Car,
  Check,
  CheckCircle2,
  Edit3,
  Home,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  TrendingDown,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { FinanceStore } from '../hooks/useFinanceStore';
import type {
  Loan,
  LoanCurrency,
  LoanPayment,
  LoanScheduleType,
  LoanType,
} from '../types/finance';
import {
  createId,
  formatMoney,
  formatNumber,
  formatPercent,
  formatRate,
  formatShortDate,
  type DisplayCurrency,
} from '../utils/format';
import {
  addMonthsIso,
  calcLoanSummary,
  generateLoanSchedule,
  getTodayIsoDate,
  type LoanPaymentAnalysis,
} from '../utils/loanCalc';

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

  const isUsdLoan = (loan.currency ?? 'UAH') === 'USD';
  const nativeCurrency: LoanCurrency = isUsdLoan ? 'USD' : 'UAH';
  const parsedRate = Number(usdRate.replace(',', '.'));
  const hasValidRate = Number.isFinite(parsedRate) && parsedRate > 0;
  const appliedUsd = isUsdLoan
    ? payment.totalPaymentUah
    : hasValidRate
      ? payment.totalPaymentUah / parsedRate
      : 0;
  const appliedUah = isUsdLoan
    ? hasValidRate
      ? payment.totalPaymentUah * parsedRate
      : 0
    : payment.totalPaymentUah;
  const baseUsd =
    !isUsdLoan && loan.baseUsdRate > 0
      ? payment.totalPaymentUah / loan.baseUsdRate
      : 0;
  const previewSavingsUsd = !isUsdLoan && hasValidRate ? baseUsd - appliedUsd : 0;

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
              {formatMoney(payment.totalPaymentUah, nativeCurrency, 2)}
            </span>
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            <span>Тіло / Відсотки:</span>
            <span>
              {formatMoney(payment.principalUah, nativeCurrency, 0)} /{' '}
              {formatMoney(payment.interestUah, nativeCurrency, 0)}
              {payment.commissionUah > 0
                ? ` + ком. ${formatMoney(payment.commissionUah, nativeCurrency, 0)}`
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
                  {isUsdLoan ? 'Еквівалент у ₴' : 'Еквівалент у $'}
                </div>
                <div className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                  {isUsdLoan
                    ? formatMoney(appliedUah, 'UAH', 0)
                    : formatMoney(appliedUsd, 'USD', 2)}
                </div>
              </div>
              {isUsdLoan ? (
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Валютний ризик (vs {formatRate(loan.baseUsdRate)})
                  </div>
                  <div className="mt-0.5 text-sm font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                    {formatMoney(
                      payment.totalPaymentUah * (parsedRate - loan.baseUsdRate),
                      'UAH',
                      0,
                      true,
                    )}
                  </div>
                </div>
              ) : (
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
              )}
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

interface CustomScheduleDraftRow {
  dueDate: string;
  principal: string;
  interest: string;
  commission: string;
}

function NewLoanModal({ store, onCreated, onClose }: NewLoanModalProps) {
  const [name, setName] = useState('');
  const [type, setType] = useState<LoanType>('MORTGAGE');
  const [currency, setCurrency] = useState<LoanCurrency>('UAH');
  const [contractNumber, setContractNumber] = useState('');
  const [contractDate, setContractDate] = useState(() => getTodayIsoDate());
  const [totalAssetCostUah, setTotalAssetCostUah] = useState('');
  const [downPaymentUah, setDownPaymentUah] = useState('0');
  const [principalUah, setPrincipalUah] = useState('');
  const [baseUsdRate, setBaseUsdRate] = useState(() =>
    String(store.activeRates.usdUah),
  );
  const [rateInitialPct, setRateInitialPct] = useState('7');
  const [monthlyFeePct, setMonthlyFeePct] = useState('0');
  const [termMonths, setTermMonths] = useState('24');
  const [scheduleMode, setScheduleMode] = useState<'auto' | 'custom'>('auto');
  const [scheduleType, setScheduleType] =
    useState<LoanScheduleType>('ANNUITY');
  const [customRows, setCustomRows] = useState<CustomScheduleDraftRow[]>(() => [
    {
      dueDate: addMonthsIso(getTodayIsoDate(), 1),
      principal: '',
      interest: '0',
      commission: '0',
    },
  ]);
  const [linkedAssetId, setLinkedAssetId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const currSym = currency === 'USD' ? '$' : '₴';

  const handleAddCustomRow = () => {
    setCustomRows((prev) => {
      const lastDate =
        prev.length > 0 ? prev[prev.length - 1]!.dueDate : contractDate;
      return [
        ...prev,
        {
          dueDate: addMonthsIso(lastDate, 1),
          principal: prev[prev.length - 1]?.principal ?? '',
          interest: '0',
          commission: '0',
        },
      ];
    });
  };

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
    const parsedRatePct =
      scheduleType === 'FIXED_EQUAL'
        ? 0
        : Number(rateInitialPct.replace(',', '.'));
    const parsedFeePct = Number((monthlyFeePct || '0').replace(',', '.'));
    const parsedTerm = Number(termMonths);

    if (!cleanName) {
      setError('Вкажіть назву кредиту (наприклад, Розстрочка ЖК або Автокредит).');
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
      scheduleMode === 'auto' &&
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
        currency,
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

      if (scheduleMode === 'auto') {
        const firstDueDate = addMonthsIso(contractDate, 1);
        const schedule = generateLoanSchedule({
          loanId,
          principal: parsedPrincipal,
          annualRatePct: parsedRatePct,
          monthlyFeePct: Number.isFinite(parsedFeePct) ? parsedFeePct : 0,
          termMonths: parsedTerm,
          firstPaymentDate: firstDueDate,
          scheduleType,
        });
        await store.bulkSaveLoanPayments(schedule);
      } else {
        const built: LoanPayment[] = [];
        let remaining = parsedPrincipal;
        const validRows = customRows.filter((r) => r.dueDate);
        validRows.forEach((r, idx) => {
          const p = Math.max(0, Number(r.principal.replace(',', '.')) || 0);
          const intr = Math.max(0, Number(r.interest.replace(',', '.')) || 0);
          const comm = Math.max(0, Number(r.commission.replace(',', '.')) || 0);
          remaining = Math.max(0, remaining - p);
          built.push({
            id: `${loanId}-p-${idx + 1}`,
            loanId,
            paymentNumber: idx + 1,
            dueDate: r.dueDate,
            principalUah: Math.round(p * 100) / 100,
            interestUah: Math.round(intr * 100) / 100,
            commissionUah: Math.round(comm * 100) / 100,
            totalPaymentUah: Math.round((p + intr + comm) * 100) / 100,
            remainingBalanceUah: Math.round(remaining * 100) / 100,
            isPaid: false,
          });
        });
        if (built.length > 0) {
          await store.bulkSaveLoanPayments(built);
        }
      }

      if (linkedAssetId) {
        const asset = store.physicalAssets.find((a) => a.id === linkedAssetId);
        if (asset) {
          await store.savePhysicalAsset({ ...asset, linkedLoanId: loanId });
        }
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
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <h2
            id="new-loan-title"
            className="text-lg font-semibold text-slate-900 dark:text-white"
          >
            Новий кредит / розстрочка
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
          {/* Currency Switcher */}
          <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setCurrency('UAH')}
              className={`min-h-[36px] rounded-lg text-xs font-semibold transition ${
                currency === 'UAH'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              ₴ Гривня (UAH)
            </button>
            <button
              type="button"
              onClick={() => setCurrency('USD')}
              className={`min-h-[36px] rounded-lg text-xs font-semibold transition ${
                currency === 'USD'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              $ Долар (USD, розстрочка)
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Назва
              </span>
              <input
                type="text"
                placeholder={currency === 'USD' ? 'Розстрочка ЖК (2022)' : 'єОселя / Suzuki'}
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
                <option value="MORTGAGE">Іпотека / Нерухомість</option>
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
                Тіло кредиту ({currSym})
              </span>
              <input
                type="number"
                step="any"
                min="0"
                placeholder={currency === 'USD' ? '30000' : '1000000'}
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
                Вартість активу ({currSym}, опційно)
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
                Перший внесок ({currSym})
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

          {store.physicalAssets.length > 0 && (
            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Пов’язати з майном (опційно)
              </span>
              <select
                value={linkedAssetId}
                onChange={(e) => setLinkedAssetId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="">Не пов’язувати</option>
                {store.physicalAssets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {/* Schedule Mode Switcher */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Графік платежів
              </span>
              <div className="inline-flex rounded-lg bg-slate-200/80 p-0.5 text-[11px] font-semibold dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setScheduleMode('auto')}
                  className={`rounded-md px-2.5 py-1 transition ${
                    scheduleMode === 'auto'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Автогенерація
                </button>
                <button
                  type="button"
                  onClick={() => setScheduleMode('custom')}
                  className={`rounded-md px-2.5 py-1 transition ${
                    scheduleMode === 'custom'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Власні рядки
                </button>
              </div>
            </div>

            {scheduleMode === 'auto' ? (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <label className="block">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Тип графіка
                    </span>
                    <select
                      value={scheduleType}
                      onChange={(e) => {
                        const next = e.target.value as LoanScheduleType;
                        setScheduleType(next);
                        if (next === 'FIXED_EQUAL') {
                          setRateInitialPct('0');
                          setMonthlyFeePct('0');
                        }
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    >
                      <option value="ANNUITY">Ануїтет</option>
                      <option value="CLASSIC">Класичний</option>
                      <option value="FIXED_EQUAL">Рівні 0%</option>
                    </select>
                  </label>

                  <label className="block">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Ставка (%/рік)
                    </span>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      disabled={scheduleType === 'FIXED_EQUAL'}
                      value={rateInitialPct}
                      onChange={(e) => setRateInitialPct(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-white tabular-nums"
                    />
                  </label>

                  <label className="block">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Термін (міс.)
                    </span>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      max="360"
                      value={termMonths}
                      onChange={(e) => setTermMonths(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white tabular-nums"
                    />
                  </label>
                </div>

                {scheduleType !== 'FIXED_EQUAL' && (
                  <label className="block">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Щомісячна комісія (% від тіла, опційно)
                    </span>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={monthlyFeePct}
                      onChange={(e) => setMonthlyFeePct(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white tabular-nums"
                    />
                  </label>
                )}
              </>
            ) : (
              <div className="space-y-2">
                <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                  {customRows.map((row, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-[1.2fr_1fr_0.8fr_auto] items-center gap-1.5"
                    >
                      <input
                        type="date"
                        value={row.dueDate}
                        onChange={(e) =>
                          setCustomRows((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, dueDate: e.target.value } : r,
                            ),
                          )
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder={`Тіло (${currSym})`}
                        value={row.principal}
                        onChange={(e) =>
                          setCustomRows((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, principal: e.target.value } : r,
                            ),
                          )
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white tabular-nums"
                      />
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder={`% (${currSym})`}
                        value={row.interest}
                        onChange={(e) =>
                          setCustomRows((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, interest: e.target.value } : r,
                            ),
                          )
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setCustomRows((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label="Видалити рядок"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-500/10 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleAddCustomRow}
                  className="inline-flex items-center gap-1 rounded-lg border border-dashed border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-600 hover:border-emerald-500 hover:text-emerald-600 dark:border-slate-700 dark:text-slate-300"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Додати платіж
                </button>
              </div>
            )}
          </div>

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

const FX_SCENARIO_PRESETS = [0, 5, 8, 10] as const;

export function LoansPage({ store, displayCurrency }: LoansPageProps) {
  const { loanSummaries, loanPayments, activeRates, settings } = store;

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
  const [fxDevaluationPct, setFxDevaluationPct] = useState<number>(
    () => settings.simulatorPrefs?.annualDevaluationPct ?? 5,
  );
  const [filter, setFilter] = useState<PaymentFilter>('upcoming');
  const [modalPaymentRow, setModalPaymentRow] =
    useState<LoanPaymentAnalysis | null>(null);
  const [showNewLoanModal, setShowNewLoanModal] = useState(false);

  const selectedBaseSummary = useMemo(() => {
    if (orderedLoans.length === 0) {
      return null;
    }
    return (
      orderedLoans.find((s) => s.loan.id === selectedLoanId) ?? orderedLoans[0]!
    );
  }, [orderedLoans, selectedLoanId]);

  const activeSummary = useMemo(() => {
    if (!selectedBaseSummary) {
      return null;
    }
    return calcLoanSummary(selectedBaseSummary.loan, loanPayments, {
      currentUsdRate: activeRates.usdUah,
      annualDepreciationPct: fxDevaluationPct,
    });
  }, [selectedBaseSummary, loanPayments, activeRates.usdUah, fxDevaluationPct]);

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

  const remainingPrincipalUsd = activeSummary?.remainingPrincipalUsd ?? 0;
  const isActiveUsdLoan = activeSummary?.currency === 'USD';
  const activeNativeCurrency: LoanCurrency = isActiveUsdLoan ? 'USD' : 'UAH';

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
              {summary.currency === 'USD' && (
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                    isSelected
                      ? 'bg-amber-400/25 text-white'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  USD
                </span>
              )}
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
              <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                <span>
                  Сплачено: {formatMoney(activeSummary.paidTotalUah, 'UAH', 0)}
                  {isActiveUsdLoan &&
                    ` (${formatMoney(activeSummary.paidTotalUsd, 'USD', 0)})`}
                </span>
                <span className="shrink-0">
                  Залишилось: {activeSummary.unpaidCount} плат.
                </span>
              </div>
            </div>

            {/* Closed Loan Summary OR FX Risk (USD) OR FX Devaluation Savings (UAH) */}
            {activeSummary.unpaidCount === 0 ? (
              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/8 p-4 shadow-xs dark:bg-emerald-500/12">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                    Підсумок погашення
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-200">
                    <CheckCircle2 className="h-3 w-3" />
                    Погашено
                  </span>
                </div>
                <div className="mt-2 text-2xl font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {formatMoney(activeSummary.paidTotalUah, 'UAH', 0)}
                </div>
                <div className="mt-1 text-xs font-medium text-emerald-800/85 dark:text-emerald-200/85 tabular-nums">
                  Фактично сплачено: {formatMoney(activeSummary.paidTotalUsd, 'USD', 0)}
                </div>
                <div className="mt-1 text-[11px] text-emerald-700/80 dark:text-emerald-300/80 tabular-nums">
                  Сер. курс погашення:{' '}
                  <strong>
                    {formatRate(
                      activeSummary.paidTotalUsd > 0
                        ? activeSummary.paidTotalUah / activeSummary.paidTotalUsd
                        : activeSummary.loan.baseUsdRate,
                    )}{' '}
                    ₴/$
                  </strong>{' '}
                  (база {formatRate(activeSummary.loan.baseUsdRate)})
                </div>
              </div>
            ) : isActiveUsdLoan ? (
              <div className="rounded-2xl border border-amber-500/35 bg-amber-500/8 p-4 shadow-xs dark:bg-amber-500/12">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                    Валютний ризик (USD борг)
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200">
                    <AlertTriangle className="h-3 w-3" />
                    FX ризик
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1">
                  {FX_SCENARIO_PRESETS.map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setFxDevaluationPct(pct)}
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold transition tabular-nums ${
                        fxDevaluationPct === pct
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'bg-white/70 text-slate-600 hover:bg-white dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {pct}%
                    </button>
                  ))}
                  <span className="ml-1 text-[10px] text-amber-700/80 dark:text-amber-300/80">
                    девал./рік
                  </span>
                </div>

                <div className="mt-2 text-2xl font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                  {formatMoney(activeSummary.fxRiskUah, 'UAH', 0, true)}
                </div>
                <div className="mt-1 text-xs text-amber-800/80 dark:text-amber-200/80">
                  Додаткове навантаження у ₴ при девальвації {fxDevaluationPct}%/рік
                </div>
                <div className="mt-0.5 text-[11px] text-amber-700/75 dark:text-amber-300/75 tabular-nums">
                  База {formatRate(activeSummary.loan.baseUsdRate)} → зараз{' '}
                  {formatRate(activeRates.usdUah)} ₴/$
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Економія від девальвації
                  </span>
                  <TrendingDown className="h-4 w-4 text-emerald-500" />
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1">
                  {FX_SCENARIO_PRESETS.map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setFxDevaluationPct(pct)}
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold transition tabular-nums ${
                        fxDevaluationPct === pct
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                      }`}
                    >
                      {pct}%
                    </button>
                  ))}
                  <span className="ml-1 text-[10px] text-slate-400">річних</span>
                </div>

                <div
                  className={`mt-2 text-2xl font-bold tabular-nums ${
                    activeSummary.totalFxSavingsUsd >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatMoney(activeSummary.totalFxSavingsUsd, 'USD', 0, true)}
                </div>
                <div className="mt-1 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  <span>
                    Факт по сплачених:{' '}
                    <strong
                      className={
                        activeSummary.realizedFxSavingsUsd >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      {formatMoney(activeSummary.realizedFxSavingsUsd, 'USD', 2, true)}
                    </strong>
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  Прогноз ({fxDevaluationPct}%/рік) · база{' '}
                  {formatRate(activeSummary.loan.baseUsdRate)} →{' '}
                  {formatRate(activeRates.usdUah)} ₴/$
                </div>
              </div>
            )}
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
                              Тіло: {formatMoney(payment.principalUah, activeNativeCurrency, 0)}
                            </span>
                            <span>
                              Відсотки: {formatMoney(payment.interestUah, activeNativeCurrency, 0)}
                            </span>
                            {payment.commissionUah > 0 && (
                              <span>
                                Комісія: {formatMoney(payment.commissionUah, activeNativeCurrency, 0)}
                              </span>
                            )}
                            <span>
                              Залишок: {formatMoney(payment.remainingBalanceUah, activeNativeCurrency, 0)}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-3 sm:justify-end">
                        <div className="text-left sm:text-right tabular-nums">
                          <div className="text-sm font-bold text-slate-900 dark:text-white">
                            {isActiveUsdLoan
                              ? formatMoney(payment.totalPaymentUah, 'USD', 2)
                              : formatMoney(payment.totalPaymentUah, 'UAH', 2)}
                          </div>
                          <div className="flex items-center gap-1.5 text-xs text-slate-500 sm:justify-end dark:text-slate-400">
                            {isActiveUsdLoan ? (
                              <span>
                                ≈ {formatMoney(row.effectiveTotalPaymentUah, 'UAH', 0)} @{' '}
                                {formatRate(row.appliedUsdRate)}
                              </span>
                            ) : (
                              <>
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
                              </>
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
