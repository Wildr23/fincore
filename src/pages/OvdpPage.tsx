import {
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  Coins,
  Edit3,
  FileUp,
  Plus,
  RefreshCw,
  Repeat,
  ShieldCheck,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { IcuImportModal } from '../components/IcuImportModal';
import type { FinanceStore } from '../hooks/useFinanceStore';
import type {
  OvdpIssue,
  OvdpPayoutType,
  OvdpPurchase,
  OvdpScheduleItem,
} from '../types/finance';
import {
  createId,
  formatCompactMoney,
  formatMoney,
  formatNumber,
  formatPercent,
  formatRate,
  formatShortDate,
  type DisplayCurrency,
} from '../utils/format';
import { getTodayIsoDate } from '../utils/loanCalc';
import {
  buildOvdpBondLadder,
  splitOvdpPurchaseFunding,
  type OvdpFundingMode,
  type OvdpPayoutRow,
} from '../utils/portfolioCalc';

export interface OvdpPageProps {
  store: FinanceStore;
  displayCurrency: DisplayCurrency;
}

type OvdpTab = 'payouts' | 'purchases' | 'issues';
type PayoutFilter = 'all' | 'upcoming' | 'paid';

export interface PurchaseDraft {
  existingId?: string;
  purchaseDate: string;
  isin: string;
  fundingMode: OvdpFundingMode;
  reinvestedAmountUah?: number;
  originalReinvestedUah?: number;
  priceUah: string;
  quantity: string;
  usdRateAtPurchase: string;
  reinvestSourceAmountUah?: number;
}

export interface PurchaseModalProps {
  store: FinanceStore;
  draft: PurchaseDraft;
  onClose: () => void;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

export function OvdpPurchaseModal({ store, draft, onClose }: PurchaseModalProps) {
  const [purchaseDate, setPurchaseDate] = useState(draft.purchaseDate);
  const [isin, setIsin] = useState(draft.isin);
  const [fundingMode, setFundingMode] = useState<OvdpFundingMode>(
    draft.fundingMode,
  );
  const [priceUah, setPriceUah] = useState(draft.priceUah);
  const [quantity, setQuantity] = useState(draft.quantity);
  const [usdRateAtPurchase, setUsdRateAtPurchase] = useState(
    draft.usdRateAtPurchase,
  );

  const initialTotal = useMemo(() => {
    const p = Number(draft.priceUah.replace(',', '.'));
    const q = Number(draft.quantity.replace(',', '.'));
    return Number.isFinite(p) && Number.isFinite(q) && p > 0 && q > 0
      ? round2(p * q)
      : 0;
  }, [draft.priceUah, draft.quantity]);

  const [reinvestedInput, setReinvestedInput] = useState<string>(() => {
    if (draft.reinvestedAmountUah !== undefined) {
      return draft.reinvestedAmountUah.toFixed(2);
    }
    if (draft.fundingMode === 'REINVEST' && initialTotal > 0) {
      return initialTotal.toFixed(2);
    }
    return '0.00';
  });
  const [ownInput, setOwnInput] = useState<string>(() => {
    const reinv =
      draft.reinvestedAmountUah !== undefined
        ? draft.reinvestedAmountUah
        : draft.fundingMode === 'REINVEST'
          ? initialTotal
          : 0;
    return Math.max(0, round2(initialTotal - reinv)).toFixed(2);
  });

  const [isFetchingRate, setIsFetchingRate] = useState(false);
  const [rateHint, setRateHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const selectedIssue = useMemo(
    () => store.ovdpIssues.find((item) => item.isin === isin) ?? null,
    [store.ovdpIssues, isin],
  );

  const totalCostUah = useMemo(() => {
    const p = Number(priceUah.replace(',', '.'));
    const q = Number(quantity.replace(',', '.'));
    return Number.isFinite(p) && Number.isFinite(q) && p > 0 && q > 0
      ? round2(p * q)
      : 0;
  }, [priceUah, quantity]);

  const totalCostUsd = useMemo(() => {
    const r = Number(usdRateAtPurchase.replace(',', '.'));
    return totalCostUah > 0 && Number.isFinite(r) && r > 0
      ? totalCostUah / r
      : 0;
  }, [totalCostUah, usdRateAtPurchase]);

  // Add back the edited purchase's own reinvested amount when editing
  const effectiveAvailablePoolUah = useMemo(
    () =>
      round2(
        Math.max(
          0,
          store.ovdpSummary.availableReinvestPoolUah +
            (draft.originalReinvestedUah ?? 0),
        ),
      ),
    [store.ovdpSummary.availableReinvestPoolUah, draft.originalReinvestedUah],
  );

  const syncLinkedSplitForNewTotal = (nextTotal: number) => {
    const parsedReinv = Number(reinvestedInput.replace(',', '.'));
    const safeReinv = Number.isFinite(parsedReinv)
      ? round2(Math.min(nextTotal, Math.max(0, parsedReinv)))
      : 0;
    setReinvestedInput(safeReinv.toFixed(2));
    setOwnInput(Math.max(0, round2(nextTotal - safeReinv)).toFixed(2));
  };

  const handlePriceChange = (val: string) => {
    setPriceUah(val);
    const p = Number(val.replace(',', '.'));
    const q = Number(quantity.replace(',', '.'));
    if (Number.isFinite(p) && Number.isFinite(q) && p > 0 && q > 0) {
      syncLinkedSplitForNewTotal(round2(p * q));
    }
  };

  const handleQuantityChange = (val: string) => {
    setQuantity(val);
    const p = Number(priceUah.replace(',', '.'));
    const q = Number(val.replace(',', '.'));
    if (Number.isFinite(p) && Number.isFinite(q) && p > 0 && q > 0) {
      syncLinkedSplitForNewTotal(round2(p * q));
    }
  };

  const handleReinvestedInputChange = (val: string) => {
    setReinvestedInput(val);
    const parsed = Number(val.replace(',', '.'));
    if (Number.isFinite(parsed) && totalCostUah > 0) {
      const clamped = round2(Math.min(totalCostUah, Math.max(0, parsed)));
      setOwnInput(Math.max(0, round2(totalCostUah - clamped)).toFixed(2));
    }
  };

  const handleOwnInputChange = (val: string) => {
    setOwnInput(val);
    const parsed = Number(val.replace(',', '.'));
    if (Number.isFinite(parsed) && totalCostUah > 0) {
      const clamped = round2(Math.min(totalCostUah, Math.max(0, parsed)));
      setReinvestedInput(Math.max(0, round2(totalCostUah - clamped)).toFixed(2));
    }
  };

  const handleModeChange = (nextMode: OvdpFundingMode) => {
    setFundingMode(nextMode);
    if (nextMode === 'OWN') {
      setReinvestedInput('0.00');
      setOwnInput(totalCostUah.toFixed(2));
    } else if (nextMode === 'REINVEST') {
      setReinvestedInput(totalCostUah.toFixed(2));
      setOwnInput('0.00');
    } else {
      const existingReinv = Number(reinvestedInput.replace(',', '.'));
      const suggested =
        Number.isFinite(existingReinv) &&
        existingReinv > 0 &&
        existingReinv < totalCostUah
          ? existingReinv
          : Math.min(totalCostUah, effectiveAvailablePoolUah);
      const clamped = round2(Math.max(0, suggested));
      setReinvestedInput(clamped.toFixed(2));
      setOwnInput(Math.max(0, round2(totalCostUah - clamped)).toFixed(2));
    }
  };

  const handleUseAvailablePool = () => {
    if (effectiveAvailablePoolUah <= 0.005) {
      return;
    }
    if (totalCostUah > 0 && effectiveAvailablePoolUah >= totalCostUah - 0.005) {
      setFundingMode('REINVEST');
      setReinvestedInput(totalCostUah.toFixed(2));
      setOwnInput('0.00');
    } else {
      const reinv =
        totalCostUah > 0
          ? round2(Math.min(totalCostUah, effectiveAvailablePoolUah))
          : effectiveAvailablePoolUah;
      setFundingMode('MIXED');
      setReinvestedInput(reinv.toFixed(2));
      setOwnInput(
        totalCostUah > 0
          ? Math.max(0, round2(totalCostUah - reinv)).toFixed(2)
          : '0.00',
      );
    }
  };

  const handleFetchNbuRate = async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate)) {
      return;
    }
    setIsFetchingRate(true);
    setRateHint(null);
    try {
      const rate = await store.getHistoricalFxRate('USD', purchaseDate);
      setUsdRateAtPurchase(rate.toFixed(4).replace(/\.?0+$/, ''));
      setRateHint(`Курс НБУ за ${formatShortDate(purchaseDate)}`);
    } catch {
      setUsdRateAtPurchase(String(store.activeRates.usdUah));
      setRateHint('Не вдалося завантажити курс НБУ — підставлено поточний');
    } finally {
      setIsFetchingRate(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanIsin = isin.trim().toUpperCase();
    const parsedPrice = Number(priceUah.replace(',', '.'));
    const parsedQty = Number(quantity.replace(',', '.'));
    const parsedRate = Number(usdRateAtPurchase.replace(',', '.'));

    if (!purchaseDate) {
      setError('Вкажіть дату купівлі.');
      return;
    }
    if (!cleanIsin) {
      setError('Оберіть або вкажіть ISIN випуску.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setError('Вкажіть коректну ціну облігації (₴) більше 0.');
      return;
    }
    if (!Number.isFinite(parsedQty) || parsedQty <= 0 || !Number.isInteger(parsedQty)) {
      setError('Вкажіть цілу кількість облігацій більше 0.');
      return;
    }
    if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
      setError('Вкажіть коректний курс USD більше 0.');
      return;
    }

    const exactTotal = round2(parsedPrice * parsedQty);
    let finalIsReinvestment = fundingMode === 'REINVEST';
    let finalReinvestedAmountUah: number | undefined;

    if (fundingMode === 'MIXED') {
      const parsedReinv = Number(reinvestedInput.replace(',', '.'));
      if (
        !Number.isFinite(parsedReinv) ||
        parsedReinv < 0 ||
        parsedReinv > exactTotal + 0.01
      ) {
        setError(
          `Сума з реінвестування має бути в межах від 0 до ${formatMoney(exactTotal, 'UAH', 2)}.`,
        );
        return;
      }
      const clampedReinv = round2(Math.min(exactTotal, Math.max(0, parsedReinv)));
      if (clampedReinv <= 0.005) {
        finalIsReinvestment = false;
        finalReinvestedAmountUah = undefined;
      } else if (exactTotal - clampedReinv <= 0.005) {
        finalIsReinvestment = true;
        finalReinvestedAmountUah = undefined;
      } else {
        finalIsReinvestment = false;
        finalReinvestedAmountUah = clampedReinv;
      }
    }

    setIsSaving(true);
    try {
      await store.saveOvdpPurchase({
        id: draft.existingId ?? createId('ovdp'),
        purchaseDate,
        isin: cleanIsin,
        isReinvestment: finalIsReinvestment,
        ...(finalReinvestedAmountUah !== undefined
          ? { reinvestedAmountUah: finalReinvestedAmountUah }
          : {}),
        priceUah: parsedPrice,
        quantity: parsedQty,
        usdRateAtPurchase: parsedRate,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Помилка збереження купівлі');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ovdp-purchase-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <h2
            id="ovdp-purchase-modal-title"
            className="text-lg font-semibold text-slate-900 dark:text-white"
          >
            {draft.existingId
              ? 'Редагування купівлі ОВДП'
              : draft.fundingMode === 'REINVEST'
                ? 'Реінвестування в ОВДП'
                : 'Нова купівля ОВДП'}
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

        {draft.reinvestSourceAmountUah !== undefined && (
          <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">
            Сума виплати для реінвестування:{' '}
            <span className="font-semibold tabular-nums">
              {formatMoney(draft.reinvestSourceAmountUah, 'UAH', 2)}
            </span>
          </div>
        )}

        {/* Live Available Uninvested Payout Pool Pill */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/90 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-800/50">
          <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 tabular-nums">
            <Coins className="h-3.5 w-3.5 text-amber-500" />
            <span>Залишок виплат:</span>
            <strong className="text-slate-900 dark:text-white">
              {formatMoney(effectiveAvailablePoolUah, 'UAH', 2)}
            </strong>
          </div>
          {effectiveAvailablePoolUah > 0.01 && (
            <button
              type="button"
              onClick={handleUseAvailablePool}
              className="rounded-lg bg-emerald-600/12 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-600/20 dark:text-emerald-300"
            >
              Використати залишок
            </button>
          )}
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3.5">
          {/* 3-Way Source Switcher: Own | Mixed | Reinvestment */}
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => handleModeChange('OWN')}
              className={`min-h-[38px] rounded-lg px-2 text-xs font-semibold transition ${
                fundingMode === 'OWN'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Власні кошти
            </button>
            <button
              type="button"
              onClick={() => handleModeChange('MIXED')}
              className={`min-h-[38px] rounded-lg px-2 text-xs font-semibold transition ${
                fundingMode === 'MIXED'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Частково (мікс)
            </button>
            <button
              type="button"
              onClick={() => handleModeChange('REINVEST')}
              className={`min-h-[38px] rounded-lg px-2 text-xs font-semibold transition ${
                fundingMode === 'REINVEST'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Реінвестування
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Дата купівлі
              </span>
              <input
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Випуск (ISIN)
              </span>
              {store.ovdpIssues.length > 0 ? (
                <select
                  value={isin}
                  onChange={(e) => {
                    const nextIsin = e.target.value;
                    setIsin(nextIsin);
                    const nextIssue = store.ovdpIssues.find(
                      (item) => item.isin === nextIsin,
                    );
                    if (nextIssue && draft.reinvestSourceAmountUah) {
                      const nominal = nextIssue.nominalUah || 1000;
                      const nextQty = Math.max(
                        1,
                        Math.floor(draft.reinvestSourceAmountUah / nominal),
                      );
                      setPriceUah(String(nominal));
                      setQuantity(String(nextQty));
                      syncLinkedSplitForNewTotal(round2(nominal * nextQty));
                    }
                  }}
                  required
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="" disabled>
                    Оберіть ISIN…
                  </option>
                  {store.ovdpIssues.map((issue) => (
                    <option key={issue.isin} value={issue.isin}>
                      {issue.isin} (до {formatShortDate(issue.maturityDate)})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  placeholder="UA4000..."
                  value={isin}
                  onChange={(e) => setIsin(e.target.value.toUpperCase())}
                  required
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm uppercase text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              )}
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Ціна 1 шт (₴)
              </span>
              <input
                type="number"
                step="any"
                min="0"
                placeholder="1000.00"
                value={priceUah}
                onChange={(e) => handlePriceChange(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Кількість (шт)
              </span>
              <input
                type="number"
                step="1"
                min="1"
                placeholder="10"
                value={quantity}
                onChange={(e) => handleQuantityChange(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
              />
            </label>
          </div>

          {/* Linked Mixed Funding Inputs */}
          {fundingMode === 'MIXED' && (
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-indigo-500/30 bg-indigo-500/8 p-3 dark:bg-indigo-500/12">
              <label className="block">
                <span className="text-xs font-medium text-indigo-800 dark:text-indigo-200">
                  З реінвестування (₴)
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max={totalCostUah > 0 ? totalCostUah : undefined}
                  value={reinvestedInput}
                  onChange={(e) => handleReinvestedInputChange(e.target.value)}
                  required
                  className="mt-1 w-full rounded-xl border border-indigo-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-indigo-700 dark:bg-slate-900 dark:text-white tabular-nums"
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-indigo-800 dark:text-indigo-200">
                  Власні кошти (₴)
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max={totalCostUah > 0 ? totalCostUah : undefined}
                  value={ownInput}
                  onChange={(e) => handleOwnInputChange(e.target.value)}
                  required
                  className="mt-1 w-full rounded-xl border border-indigo-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-indigo-700 dark:bg-slate-900 dark:text-white tabular-nums"
                />
              </label>
            </div>
          )}

          <label className="block">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Курс USD на дату купівлі (₴)
              </span>
              <button
                type="button"
                disabled={isFetchingRate}
                onClick={() => void handleFetchNbuRate()}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 hover:text-emerald-500 disabled:opacity-60 dark:text-emerald-400"
              >
                <RefreshCw
                  className={`h-3 w-3 ${isFetchingRate ? 'animate-spin' : ''}`}
                />
                <span>Курс НБУ за дату</span>
              </button>
            </div>
            <input
              type="number"
              step="any"
              min="0"
              value={usdRateAtPurchase}
              onChange={(e) => setUsdRateAtPurchase(e.target.value)}
              required
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
            />
            {rateHint && (
              <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                {rateHint}
              </span>
            )}
          </label>

          {/* Summary Preview */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/50">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">
                Сума інвестиції:
              </span>
              <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                {formatMoney(totalCostUah, 'UAH', 2)} (
                {formatMoney(totalCostUsd, 'USD', 2)})
              </span>
            </div>
            {selectedIssue && (
              <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>Погашення випуску:</span>
                <span>
                  {formatShortDate(selectedIssue.maturityDate)} · купон{' '}
                  {formatMoney(selectedIssue.couponUah, 'UAH', 2)}
                </span>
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
              {isSaving ? 'Збереження…' : 'Зберегти'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface IssueModalProps {
  store: FinanceStore;
  existingIssue: OvdpIssue | null;
  onClose: () => void;
}

function OvdpIssueModal({ store, existingIssue, onClose }: IssueModalProps) {
  const [isin, setIsin] = useState(existingIssue?.isin ?? '');
  const [nominalUah, setNominalUah] = useState(
    String(existingIssue?.nominalUah ?? 1000),
  );
  const [couponUah, setCouponUah] = useState(
    existingIssue ? String(existingIssue.couponUah) : '',
  );
  const [redemptionUah, setRedemptionUah] = useState(
    existingIssue ? String(existingIssue.redemptionUah) : '',
  );
  const [maturityDate, setMaturityDate] = useState(
    existingIssue?.maturityDate ?? '',
  );
  const [schedule, setSchedule] = useState<OvdpScheduleItem[]>(
    existingIssue?.schedule ?? [],
  );
  const [newRowDate, setNewRowDate] = useState('');
  const [newRowType, setNewRowType] = useState<OvdpPayoutType>('COUPON');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const handleAddScheduleRow = () => {
    if (!newRowDate) {
      return;
    }
    setSchedule((prev) =>
      [...prev, { date: newRowDate, type: newRowType }].sort((a, b) =>
        a.date.localeCompare(b.date),
      ),
    );
    setNewRowDate('');
  };

  const handleRemoveScheduleRow = (idx: number) => {
    setSchedule((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanIsin = isin.trim().toUpperCase();
    const parsedNominal = Number(nominalUah.replace(',', '.'));
    const parsedCoupon = Number(couponUah.replace(',', '.'));
    const parsedRedemption = Number(
      (redemptionUah || String(parsedNominal + (Number.isFinite(parsedCoupon) ? parsedCoupon : 0))).replace(
        ',',
        '.',
      ),
    );

    if (!cleanIsin) {
      setError('Вкажіть код ISIN (наприклад, UA4000227193).');
      return;
    }
    if (!Number.isFinite(parsedNominal) || parsedNominal <= 0) {
      setError('Номінал має бути більше 0.');
      return;
    }
    if (!Number.isFinite(parsedCoupon) || parsedCoupon < 0) {
      setError('Купон не може бути від’ємним.');
      return;
    }
    if (!Number.isFinite(parsedRedemption) || parsedRedemption <= 0) {
      setError('Сума погашення має бути більше 0.');
      return;
    }
    if (!maturityDate) {
      setError('Вкажіть дату погашення.');
      return;
    }

    const finalSchedule =
      schedule.length > 0
        ? [...schedule].sort((a, b) => a.date.localeCompare(b.date))
        : [{ date: maturityDate, type: 'REDEMPTION' as const }];

    setIsSaving(true);
    try {
      await store.saveOvdpIssue({
        isin: cleanIsin,
        nominalUah: parsedNominal,
        couponUah: parsedCoupon,
        redemptionUah: parsedRedemption,
        maturityDate,
        schedule: finalSchedule,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Помилка збереження випуску');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ovdp-issue-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <h2
            id="ovdp-issue-modal-title"
            className="text-lg font-semibold text-slate-900 dark:text-white"
          >
            {existingIssue ? `Випуск ${existingIssue.isin}` : 'Новий випуск ОВДП (ISIN)'}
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
                ISIN
              </span>
              <input
                type="text"
                placeholder="UA4000227193"
                disabled={existingIssue !== null}
                value={isin}
                onChange={(e) => setIsin(e.target.value.toUpperCase())}
                required
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm uppercase text-slate-900 focus:border-emerald-500 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Дата погашення
              </span>
              <input
                type="date"
                value={maturityDate}
                onChange={(e) => setMaturityDate(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Номінал (₴)
              </span>
              <input
                type="number"
                step="any"
                min="0"
                value={nominalUah}
                onChange={(e) => setNominalUah(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Купон (₴)
              </span>
              <input
                type="number"
                step="any"
                min="0"
                placeholder="85.00"
                value={couponUah}
                onChange={(e) => setCouponUah(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Погашення (₴)
              </span>
              <input
                type="number"
                step="any"
                min="0"
                placeholder="1085.00"
                value={redemptionUah}
                onChange={(e) => setRedemptionUah(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
              />
            </label>
          </div>

          {/* Schedule Editor */}
          <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Графік купонів та погашення ({schedule.length})
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={newRowDate}
                onChange={(e) => setNewRowDate(e.target.value)}
                className="flex-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <select
                value={newRowType}
                onChange={(e) => setNewRowType(e.target.value as OvdpPayoutType)}
                className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="COUPON">Купон</option>
                <option value="REDEMPTION">Погашення</option>
              </select>
              <button
                type="button"
                onClick={handleAddScheduleRow}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Додати</span>
              </button>
            </div>

            {schedule.length === 0 ? (
              <div className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">
                Якщо графік порожній, автоматично додасться дата погашення.
              </div>
            ) : (
              <div className="mt-2.5 max-h-40 space-y-1.5 overflow-y-auto">
                {schedule.map((item, idx) => (
                  <div
                    key={`${item.date}-${item.type}-${idx}`}
                    className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs dark:bg-slate-800/60"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                        {formatShortDate(item.date)}
                      </span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                          item.type === 'REDEMPTION'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                        }`}
                      >
                        {item.type === 'REDEMPTION' ? 'Погашення' : 'Купон'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveScheduleRow(idx)}
                      aria-label="Видалити дату"
                      className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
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
              {isSaving ? 'Збереження…' : 'Зберегти випуск'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface PayoutConfirmModalProps {
  store: FinanceStore;
  row: OvdpPayoutRow;
  existingActualRate?: number;
  existingQtyOverride?: number;
  onClose: () => void;
}

function OvdpPayoutConfirmModal({
  store,
  row,
  existingActualRate,
  existingQtyOverride,
  onClose,
}: PayoutConfirmModalProps) {
  const [usdRate, setUsdRate] = useState<string>(() =>
    (existingActualRate ?? row.appliedUsdRate).toFixed(4).replace(/\.?0+$/, ''),
  );
  const [withdrawnUah, setWithdrawnUah] = useState<string>(() =>
    row.withdrawnUah > 0 ? row.withdrawnUah.toFixed(2) : '',
  );
  const [isFetchingRate, setIsFetchingRate] = useState(false);
  const [rateHint, setRateHint] = useState<string | null>(() =>
    existingActualRate !== undefined
      ? 'Збережений фактичний курс виплати'
      : null,
  );
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (existingActualRate !== undefined) {
      return;
    }
    let cancelled = false;
    const loadRate = async () => {
      setIsFetchingRate(true);
      try {
        const rate = await store.getHistoricalFxRate('USD', row.date);
        if (!cancelled) {
          setUsdRate(rate.toFixed(4).replace(/\.?0+$/, ''));
          setRateHint(`Курс НБУ за ${formatShortDate(row.date)}`);
        }
      } catch {
        if (!cancelled) {
          setRateHint('Підставлено поточний курс USD');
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
  }, [existingActualRate, row.date, store]);

  const handleFetchRate = async () => {
    setIsFetchingRate(true);
    try {
      const rate = await store.getHistoricalFxRate('USD', row.date);
      setUsdRate(rate.toFixed(4).replace(/\.?0+$/, ''));
      setRateHint(`Курс НБУ за ${formatShortDate(row.date)}`);
    } catch {
      setRateHint('Не вдалося завантажити курс НБУ');
    } finally {
      setIsFetchingRate(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsedRate = Number(usdRate.replace(',', '.'));
    const parsedWithdrawn = withdrawnUah.trim()
      ? Number(withdrawnUah.replace(',', '.'))
      : 0;

    if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
      setError('Вкажіть коректний курс USD більше 0.');
      return;
    }
    if (
      !Number.isFinite(parsedWithdrawn) ||
      parsedWithdrawn < 0 ||
      parsedWithdrawn > row.amountUah + 0.01
    ) {
      setError(
        `Сума виведення на банк має бути від 0 до ${formatMoney(row.amountUah, 'UAH', 2)}.`,
      );
      return;
    }

    setIsSaving(true);
    try {
      const cleanWithdrawn = round2(parsedWithdrawn);
      await store.saveOvdpPayoutOverride({
        key: row.key,
        qtyOverride: existingQtyOverride,
        receivedConfirmed: true,
        actualUsdRate: parsedRate,
        ...(cleanWithdrawn > 0 ? { withdrawnUah: cleanWithdrawn } : {}),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Помилка збереження виплати');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUnconfirm = async () => {
    setIsSaving(true);
    try {
      await store.saveOvdpPayoutOverride({
        key: row.key,
        qtyOverride: existingQtyOverride,
        receivedConfirmed: false,
        actualUsdRate: existingActualRate,
      });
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
      aria-labelledby="ovdp-payout-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <h2
            id="ovdp-payout-modal-title"
            className="text-lg font-semibold text-slate-900 dark:text-white"
          >
            {row.isPaid ? 'Деталі отриманої виплати' : 'Підтвердження виплати ОВДП'}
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

        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/50">
          <div className="flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">
              {row.type === 'REDEMPTION' ? 'Погашення' : 'Купон'} · {row.isin}
            </span>
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {formatShortDate(row.date)}
            </span>
          </div>
          <div className="mt-1.5 flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Сума виплати:</span>
            <span className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
              {formatMoney(row.amountUah, 'UAH', 2)}
            </span>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3.5">
          <label className="block">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Фактичний курс USD (₴)
              </span>
              <button
                type="button"
                disabled={isFetchingRate}
                onClick={() => void handleFetchRate()}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 hover:text-emerald-500 disabled:opacity-60 dark:text-emerald-400"
              >
                <RefreshCw
                  className={`h-3 w-3 ${isFetchingRate ? 'animate-spin' : ''}`}
                />
                <span>Курс НБУ</span>
              </button>
            </div>
            <input
              type="number"
              step="any"
              min="0"
              value={usdRate}
              onChange={(e) => setUsdRate(e.target.value)}
              required
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
            />
            {rateHint && (
              <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                {rateHint}
              </span>
            )}
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Виведено на банк (₴) (опційно)
            </span>
            <input
              type="number"
              step="0.01"
              min="0"
              max={row.amountUah}
              placeholder="0.00"
              value={withdrawnUah}
              onChange={(e) => setWithdrawnUah(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
            />
            <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
              Якщо частину або всю виплату виведено з брокерського рахунку на банківську картку.
            </span>
          </label>

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            {row.isPaid ? (
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleUnconfirm()}
                className="min-h-[42px] rounded-xl border border-rose-500/30 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
              >
                Скасувати
              </button>
            ) : (
              <div />
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Закрити
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="min-h-[42px] rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-60"
              >
                {isSaving ? 'Збереження…' : row.isPaid ? 'Зберегти' : 'Підтвердити'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export function OvdpPage({ store, displayCurrency }: OvdpPageProps) {
  const {
    ovdpSummary,
    ovdpIssues,
    ovdpPurchases,
    ovdpPayoutOverrides,
    activeRates,
    settings,
    updateSettings,
    saveOvdpPayoutOverride,
    deleteOvdpPurchase,
    deleteOvdpIssue,
    getHistoricalFxRate,
  } = store;

  const [activeTab, setActiveTab] = useState<OvdpTab>('payouts');
  const [payoutFilter, setPayoutFilter] = useState<PayoutFilter>('all');
  const [purchaseDraft, setPurchaseDraft] = useState<PurchaseDraft | null>(null);
  const [editingIssue, setEditingIssue] = useState<OvdpIssue | null | undefined>(
    undefined,
  );
  const [icuImportOpen, setIcuImportOpen] = useState(false);
  const [confirmingPayout, setConfirmingPayout] = useState<OvdpPayoutRow | null>(
    null,
  );

  // Editable goal target state
  const [isEditingGoal, setIsEditingGoal] = useState(false);
  const [goalInput, setGoalInput] = useState('');

  // Inline actual USD rate editor for payouts
  const [editingRateKey, setEditingRateKey] = useState<string | null>(null);
  const [inlineRateValue, setInlineRateValue] = useState('');
  const [isFetchingInlineRate, setIsFetchingInlineRate] = useState(false);

  const effectiveUsdRate = activeRates.usdUah + (settings.ovdpSpread ?? 0);
  const hasBreakeven = ovdpSummary.breakevenUsdRate > 0;
  const isBreakevenOk =
    hasBreakeven && ovdpSummary.breakevenUsdRate >= effectiveUsdRate;
  const breakevenMargin = ovdpSummary.breakevenUsdRate - effectiveUsdRate;

  const displayGoalUah =
    settings.ovdpGoalUah > 0 ? settings.ovdpGoalUah : 1_000_000;
  const effectiveGoalPct =
    displayGoalUah > 0
      ? Math.min(100, Math.max(0, (ovdpSummary.futurePayoutsUah / displayGoalUah) * 100))
      : 0;
  const effectiveRemainingGoalUah = Math.max(
    0,
    displayGoalUah - ovdpSummary.futurePayoutsUah,
  );

  const overrideMap = useMemo(() => {
    const map = new Map(ovdpPayoutOverrides.map((ov) => [ov.key, ov]));
    return map;
  }, [ovdpPayoutOverrides]);

  const perIsinMap = useMemo(() => {
    const map = new Map(ovdpSummary.perIsin.map((s) => [s.isin, s]));
    return map;
  }, [ovdpSummary.perIsin]);

  const filteredPayouts = useMemo(() => {
    return ovdpSummary.payouts.filter((row) => {
      if (row.eligibleQty <= 0 && !row.isPaid) {
        return false;
      }
      if (payoutFilter === 'upcoming') {
        return !row.isPaid;
      }
      if (payoutFilter === 'paid') {
        return row.isPaid;
      }
      return true;
    });
  }, [ovdpSummary.payouts, payoutFilter]);

  const sortedPurchases = useMemo(
    () =>
      [...ovdpPurchases].sort((a, b) =>
        b.purchaseDate.localeCompare(a.purchaseDate),
      ),
    [ovdpPurchases],
  );

  const bondLadderData = useMemo(
    () => buildOvdpBondLadder(ovdpSummary.payouts),
    [ovdpSummary.payouts],
  );

  const pickVal = (uah: number, usd: number) =>
    displayCurrency === 'UAH' ? uah : usd;

  const getDefaultActiveIsin = (): string => {
    const today = getTodayIsoDate();
    const futureIssues = ovdpIssues.filter((i) => i.maturityDate > today);
    if (futureIssues.length > 0) {
      return futureIssues[futureIssues.length - 1]!.isin;
    }
    return ovdpIssues[0]?.isin ?? '';
  };

  const openNewPurchaseModal = () => {
    const defaultIsin = getDefaultActiveIsin();
    const issue = ovdpIssues.find((i) => i.isin === defaultIsin);
    setPurchaseDraft({
      purchaseDate: getTodayIsoDate(),
      isin: defaultIsin,
      fundingMode: 'OWN',
      priceUah: String(issue?.nominalUah ?? 1000),
      quantity: '',
      usdRateAtPurchase: String(activeRates.usdUah),
    });
  };

  const openReinvestModal = (payout: OvdpPayoutRow) => {
    const today = getTodayIsoDate();
    const sameIssue = ovdpIssues.find(
      (i) => i.isin === payout.isin && i.maturityDate > today,
    );
    const targetIsin = sameIssue?.isin ?? getDefaultActiveIsin();
    const targetIssue = ovdpIssues.find((i) => i.isin === targetIsin);
    const defaultPrice = targetIssue?.nominalUah ?? 1000;
    const suggestedQty = Math.max(1, Math.floor(payout.amountUah / defaultPrice));

    setPurchaseDraft({
      purchaseDate: today,
      isin: targetIsin,
      fundingMode: 'REINVEST',
      priceUah: String(defaultPrice),
      quantity: String(suggestedQty),
      usdRateAtPurchase: String(activeRates.usdUah),
      reinvestSourceAmountUah: payout.amountUah,
    });
  };

  const openEditPurchaseModal = (purchase: OvdpPurchase) => {
    const split = splitOvdpPurchaseFunding(purchase);
    setPurchaseDraft({
      existingId: purchase.id,
      purchaseDate: purchase.purchaseDate,
      isin: purchase.isin,
      fundingMode: split.mode,
      reinvestedAmountUah: split.reinvestedUah,
      originalReinvestedUah: split.reinvestedUah,
      priceUah: String(purchase.priceUah),
      quantity: String(purchase.quantity),
      usdRateAtPurchase: String(purchase.usdRateAtPurchase),
    });
  };

  const handleSaveGoal = async () => {
    const parsed = Number(goalInput.replace(/\s+/g, '').replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 0) {
      await updateSettings({ ovdpGoalUah: parsed });
    }
    setIsEditingGoal(false);
  };

  const startInlineRateEdit = (row: OvdpPayoutRow) => {
    setEditingRateKey(row.key);
    setInlineRateValue(row.appliedUsdRate.toFixed(2));
  };

  const handleSaveInlineRate = async (row: OvdpPayoutRow) => {
    const parsed = Number(inlineRateValue.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setEditingRateKey(null);
      return;
    }
    const existing = overrideMap.get(row.key);
    await saveOvdpPayoutOverride({
      key: row.key,
      qtyOverride: existing?.qtyOverride,
      receivedConfirmed: existing?.receivedConfirmed ?? row.isPaid,
      actualUsdRate: parsed,
      ...(existing?.withdrawnUah !== undefined
        ? { withdrawnUah: existing.withdrawnUah }
        : {}),
    });
    setEditingRateKey(null);
  };

  const handleFetchInlineNbuRate = async (row: OvdpPayoutRow) => {
    setIsFetchingInlineRate(true);
    try {
      const rate = await getHistoricalFxRate('USD', row.date);
      setInlineRateValue(rate.toFixed(2));
    } catch {
      setInlineRateValue(activeRates.usdUah.toFixed(2));
    } finally {
      setIsFetchingInlineRate(false);
    }
  };

  return (
    <div className="min-w-0 max-w-full space-y-5 pb-20 lg:pb-8">
      {/* Header Bar: ICU Limit Badge + PDF Import */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {settings.icuInvestmentLimitUah !== undefined && (
            <div
              title={
                settings.icuLimitUpdatedAt
                  ? `Оновлено зі звіту ICU від ${formatShortDate(settings.icuLimitUpdatedAt)}`
                  : 'Залишок ліміту для інвестування без підтвердження доходів (Розділ 6)'
              }
              className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums"
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>
                Ліміт ICU: {formatMoney(settings.icuInvestmentLimitUah, 'UAH', 0)}
              </span>
              {settings.icuLimitUpdatedAt && (
                <span className="text-[10px] font-normal opacity-80">
                  ({formatShortDate(settings.icuLimitUpdatedAt)})
                </span>
              )}
            </div>
          )}
          {ovdpSummary.availableReinvestPoolUah > 1 && (
            <div
              title="Отримані купони/погашення, ще не реінвестовані й не виведені на банк"
              className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 tabular-nums"
            >
              <Coins className="h-3.5 w-3.5 shrink-0" />
              <span>
                Залишок виплат:{' '}
                {formatMoney(ovdpSummary.availableReinvestPoolUah, 'UAH', 2)}
              </span>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => setIcuImportOpen(true)}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-500 sm:text-sm"
        >
          <FileUp className="h-4 w-4" />
          <span>Імпорт PDF-звіту ICU</span>
        </button>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {/* Own Invested */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Вкладено власних
          </div>
          <div className="mt-1.5 text-lg font-bold text-slate-900 sm:text-xl dark:text-white tabular-nums">
            {formatMoney(
              pickVal(ovdpSummary.ownInvestedUah, ovdpSummary.ownInvestedUsd),
              displayCurrency,
            )}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {displayCurrency === 'UAH'
              ? formatMoney(ovdpSummary.ownInvestedUsd, 'USD', 0)
              : formatMoney(ovdpSummary.ownInvestedUah, 'UAH', 0)}
          </div>
        </div>

        {/* Reinvested */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Реінвестовано
          </div>
          <div className="mt-1.5 text-lg font-bold text-slate-900 sm:text-xl dark:text-white tabular-nums">
            {formatMoney(
              pickVal(ovdpSummary.reinvestedUah, ovdpSummary.reinvestedUsd),
              displayCurrency,
            )}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {displayCurrency === 'UAH'
              ? formatMoney(ovdpSummary.reinvestedUsd, 'USD', 0)
              : formatMoney(ovdpSummary.reinvestedUah, 'UAH', 0)}
          </div>
        </div>

        {/* Future Payouts */}
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/8 p-4 shadow-xs dark:bg-emerald-500/12">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
            Майбутні виплати
          </div>
          <div className="mt-1.5 text-lg font-bold text-emerald-700 sm:text-xl dark:text-emerald-300 tabular-nums">
            {formatMoney(
              pickVal(ovdpSummary.futurePayoutsUah, ovdpSummary.futurePayoutsUsd),
              displayCurrency,
            )}
          </div>
          <div className="mt-1 text-[11px] text-emerald-700/80 dark:text-emerald-300/80 tabular-nums">
            {displayCurrency === 'UAH'
              ? formatMoney(ovdpSummary.futurePayoutsUsd, 'USD', 0)
              : formatMoney(ovdpSummary.futurePayoutsUah, 'UAH', 0)}
          </div>
        </div>

        {/* Simple Annual Yield */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Річна дохідність
          </div>
          <div className="mt-1.5 text-lg font-bold text-emerald-600 sm:text-xl dark:text-emerald-400 tabular-nums">
            {formatPercent(ovdpSummary.simpleAnnualYieldUah, 2)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            Прибуток: {formatMoney(ovdpSummary.expectedProfitUah, 'UAH', 0, true)}
          </div>
        </div>

        {/* Breakeven USD Rate */}
        <div className="col-span-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:col-span-2 lg:col-span-1 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Курс беззбитковості
            </span>
            {hasBreakeven && (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  isBreakevenOk
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                }`}
              >
                {isBreakevenOk ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : (
                  <AlertTriangle className="h-3 w-3" />
                )}
                {isBreakevenOk ? 'OK' : 'УВАГА'}
              </span>
            )}
          </div>
          <div className="mt-1.5 text-lg font-bold text-slate-900 sm:text-xl dark:text-white tabular-nums">
            {hasBreakeven ? `${formatRate(ovdpSummary.breakevenUsdRate)} ₴` : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {hasBreakeven
              ? `Запас: ${formatNumber(breakevenMargin, 2, true)} ₴ до ${formatRate(effectiveUsdRate)}`
              : 'Немає власних покупок'}
          </div>
        </div>
      </div>

      {/* Goal Progress Bar */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <Target className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Ціль {formatMoney(displayGoalUah, 'UAH', 0)}
                </h2>
                {!isEditingGoal && (
                  <button
                    type="button"
                    onClick={() => {
                      setGoalInput(String(displayGoalUah));
                      setIsEditingGoal(true);
                    }}
                    aria-label="Змінити ціль"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Майбутні виплати: {formatMoney(ovdpSummary.futurePayoutsUah, 'UAH', 0)}{' '}
                · Залишилось: {formatMoney(effectiveRemainingGoalUah, 'UAH', 0)}
              </p>
            </div>
          </div>

          {isEditingGoal ? (
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min="1000"
                step="10000"
                value={goalInput}
                onChange={(e) => setGoalInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    void handleSaveGoal();
                  } else if (e.key === 'Escape') {
                    setIsEditingGoal(false);
                  }
                }}
                className="w-36 rounded-xl border border-emerald-500 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-900 focus:outline-none dark:bg-slate-800 dark:text-white tabular-nums"
              />
              <button
                type="button"
                onClick={() => void handleSaveGoal()}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white hover:bg-emerald-500"
                aria-label="Зберегти ціль"
              >
                <Check className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setIsEditingGoal(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-300 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                aria-label="Скасувати"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="text-right">
              <span className="text-base font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {formatPercent(effectiveGoalPct, 1)}
              </span>
            </div>
          )}
        </div>

        <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-300"
            style={{ width: `${effectiveGoalPct}%` }}
          />
        </div>
      </section>

      {/* OVDP Bond Ladder (Half-Year Stacked Bar Chart) */}
      {bondLadderData.length > 0 && (
        <section className="min-w-0 max-w-full rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
                <BarChart3 className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Драбина ОВДП (майбутні виплати по півріччях)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Купони та погашення номіналу за всіма майбутніми виплатами
                </p>
              </div>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300 tabular-nums">
              {bondLadderData.length} півріч
            </span>
          </div>

          <div className="h-56 w-full min-w-0 max-w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={bondLadderData}
                margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="rgba(148, 163, 184, 0.2)"
                />
                <XAxis
                  dataKey="period"
                  tick={{ fontSize: 11, fill: '#94a3b8' }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#94a3b8' }}
                  tickLine={false}
                  axisLine={false}
                  width={72}
                  tickFormatter={(v: number) =>
                    formatCompactMoney(v, displayCurrency)
                  }
                />
                <Tooltip
                  formatter={(value, name) => [
                    formatMoney(Number(value ?? 0), displayCurrency, 0),
                    String(name),
                  ]}
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid rgba(148, 163, 184, 0.25)',
                    backgroundColor: 'rgba(15, 23, 42, 0.94)',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar
                  dataKey={
                    displayCurrency === 'UAH' ? 'couponsUah' : 'couponsUsd'
                  }
                  stackId="ladder"
                  name="Купони"
                  fill="#10b981"
                  radius={[0, 0, 0, 0]}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey={
                    displayCurrency === 'UAH'
                      ? 'redemptionsUah'
                      : 'redemptionsUsd'
                  }
                  stackId="ladder"
                  name="Погашення номіналу"
                  fill="#6366f1"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Segmented Tabs + Contextual Action */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-xs dark:border-slate-800 dark:bg-slate-900"
          role="tablist"
        >
          {(
            [
              { id: 'payouts', label: 'Виплати' },
              { id: 'purchases', label: 'Покупки' },
              { id: 'issues', label: 'Випуски (ISIN)' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[40px] rounded-lg px-3.5 py-1.5 text-sm font-semibold transition ${
                activeTab === tab.id
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab === 'payouts' && (
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'Усі' },
                { id: 'upcoming', label: 'Майбутні' },
                { id: 'paid', label: 'Отримані' },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setPayoutFilter(chip.id)}
                className={`min-h-[36px] rounded-full px-3 py-1 text-xs font-semibold transition ${
                  payoutFilter === chip.id
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}

        {activeTab === 'issues' && (
          <button
            type="button"
            onClick={() => setEditingIssue(null)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
          >
            <Plus className="h-4 w-4" />
            <span>Додати ISIN</span>
          </button>
        )}
      </div>

      {/* Tab 1: Payouts */}
      {activeTab === 'payouts' && (
        <section className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Календар купонів і погашень ({filteredPayouts.length})
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Отримано: {formatMoney(ovdpSummary.receivedPayoutsUah, 'UAH', 0)}
            </span>
          </div>

          {filteredPayouts.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Виплат за обраним фільтром немає.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredPayouts.map((row) => {
                const isEditingRate = editingRateKey === row.key;
                return (
                  <div
                    key={row.key}
                    className="flex flex-col gap-3 px-4 py-3.5 transition hover:bg-slate-50/70 sm:flex-row sm:items-center sm:justify-between dark:hover:bg-slate-800/30"
                  >
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => setConfirmingPayout(row)}
                        title={
                          row.isPaid
                            ? 'Редагувати підтвердження / виведення'
                            : 'Підтвердити отримання виплати'
                        }
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition ${
                          row.isPaid
                            ? 'border-emerald-500 bg-emerald-500 text-white'
                            : 'border-slate-300 bg-white text-slate-400 hover:border-emerald-500 hover:text-emerald-600 dark:border-slate-700 dark:bg-slate-800'
                        }`}
                      >
                        <Check className="h-4 w-4" />
                      </button>

                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-white">
                            {formatShortDate(row.date)}
                          </span>
                          <span
                            className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                              row.type === 'REDEMPTION'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                            }`}
                          >
                            {row.type === 'REDEMPTION' ? 'Погашення' : 'Купон'}
                          </span>
                          <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                            {row.isin}
                          </span>
                          {row.withdrawnUah > 0 && (
                            <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300 tabular-nums">
                              Виведено: {formatMoney(row.withdrawnUah, 'UAH', 2)}
                            </span>
                          )}
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          <span>
                            {formatNumber(row.eligibleQty, 0)} шт ×{' '}
                            {formatMoney(row.unitPayoutUah, 'UAH', 2)}
                          </span>

                          {/* Inline actual USD rate editor for received payouts */}
                          {isEditingRate ? (
                            <span className="inline-flex items-center gap-1">
                              <span>Курс $:</span>
                              <input
                                type="number"
                                step="any"
                                min="0"
                                value={inlineRateValue}
                                onChange={(e) => setInlineRateValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    void handleSaveInlineRate(row);
                                  } else if (e.key === 'Escape') {
                                    setEditingRateKey(null);
                                  }
                                }}
                                className="w-20 rounded-lg border border-emerald-500 bg-white px-1.5 py-0.5 text-xs font-semibold text-slate-900 focus:outline-none dark:bg-slate-800 dark:text-white tabular-nums"
                              />
                              <button
                                type="button"
                                disabled={isFetchingInlineRate}
                                onClick={() => void handleFetchInlineNbuRate(row)}
                                title="Підставити курс НБУ"
                                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <RefreshCw
                                  className={`h-3 w-3 ${
                                    isFetchingInlineRate ? 'animate-spin' : ''
                                  }`}
                                />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSaveInlineRate(row)}
                                className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-emerald-600 text-white hover:bg-emerald-500"
                                aria-label="Зберегти курс"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingRateKey(null)}
                                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                                aria-label="Скасувати"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1">
                              <span>Курс: {formatRate(row.appliedUsdRate)} ₴</span>
                              {row.isPaid && (
                                <button
                                  type="button"
                                  onClick={() => startInlineRateEdit(row)}
                                  title="Змінити фактичний курс USD"
                                  className="inline-flex items-center gap-0.5 rounded-md px-1 py-0.5 text-[11px] font-medium text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400"
                                >
                                  <Edit3 className="h-3 w-3" />
                                </button>
                              )}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 sm:justify-end">
                      <div className="text-left sm:text-right">
                        <div className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                          {formatMoney(row.amountUah, 'UAH', 2)}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatMoney(row.amountUsd, 'USD', 2)}
                        </div>
                      </div>

                      {row.amountUah > 0 && (
                        <button
                          type="button"
                          onClick={() => openReinvestModal(row)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-500/20 dark:text-emerald-300"
                        >
                          <Repeat className="h-3.5 w-3.5" />
                          <span>Реінвестувати</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Tab 2: Purchases */}
      {activeTab === 'purchases' && (
        <section className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Журнал покупок ОВДП ({sortedPurchases.length})
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Всього: {formatMoney(ovdpSummary.totalCostUah, 'UAH', 0)}
            </span>
          </div>

          {sortedPurchases.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Покупок ОВДП ще немає. Натисніть «+ Купівля ОВДП», щоб додати першу.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Дата</th>
                    <th className="px-4 py-3 font-semibold">ISIN</th>
                    <th className="px-4 py-3 font-semibold">Джерело</th>
                    <th className="px-4 py-3 font-semibold">К-сть × Ціна</th>
                    <th className="px-4 py-3 font-semibold">Сума</th>
                    <th className="px-4 py-3 font-semibold">Курс $</th>
                    <th className="px-4 py-3 text-right font-semibold">Дії</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {sortedPurchases.map((p) => {
                    const split = splitOvdpPurchaseFunding(p);
                    const sumUah = split.totalUah;
                    const sumUsd =
                      p.usdRateAtPurchase > 0 ? sumUah / p.usdRateAtPurchase : 0;
                    return (
                      <tr
                        key={p.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                      >
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                          {formatShortDate(p.purchaseDate)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-slate-900 dark:text-white">
                          {p.isin}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          {split.mode === 'MIXED' ? (
                            <div>
                              <span className="inline-block rounded-md bg-indigo-500/15 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums">
                                Мікс · {formatMoney(split.reinvestedUah, 'UAH', 0)} реінв.
                              </span>
                              <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                                Власні: {formatMoney(split.ownUah, 'UAH', 2)} · Реінв.:{' '}
                                {formatMoney(split.reinvestedUah, 'UAH', 2)}
                              </div>
                            </div>
                          ) : (
                            <span
                              className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                                split.mode === 'REINVEST'
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {split.mode === 'REINVEST' ? 'Реінвест' : 'Власні'}
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                          {formatNumber(p.quantity, 0)} шт ×{' '}
                          {formatMoney(p.priceUah, 'UAH', 2)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {formatMoney(sumUah, 'UAH', 0)}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {formatMoney(sumUsd, 'USD', 2)}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                          {formatRate(p.usdRateAtPurchase)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditPurchaseModal(p)}
                              aria-label="Редагувати покупку"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void deleteOvdpPurchase(p.id)}
                              aria-label="Видалити покупку"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Tab 3: Issues (ISIN) */}
      {activeTab === 'issues' && (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {ovdpIssues.length === 0 ? (
            <div className="col-span-full rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              Довідник випусків порожній. Додайте перший ISIN, щоб відстежувати купони та погашення.
            </div>
          ) : (
            ovdpIssues.map((issue) => {
              const stats = perIsinMap.get(issue.isin);
              const today = getTodayIsoDate();
              const isMatured = issue.maturityDate < today;
              return (
                <div
                  key={issue.isin}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                        <Coins className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                            {issue.isin}
                          </span>
                          {isMatured && (
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                              Погашено
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          Погашення: {formatShortDate(issue.maturityDate)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setEditingIssue(issue)}
                        aria-label="Редагувати випуск"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteOvdpIssue(issue.isin)}
                        aria-label="Видалити випуск"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-2.5 text-xs dark:bg-slate-800/50">
                    <div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        Купон
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-white tabular-nums">
                        {formatMoney(issue.couponUah, 'UAH', 2)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        Погашення
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-white tabular-nums">
                        {formatMoney(issue.redemptionUah, 'UAH', 2)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        У портфелі
                      </div>
                      <div className="font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {formatNumber(stats?.totalQuantity ?? 0, 0)} шт
                      </div>
                    </div>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>Дат у графіку: {issue.schedule.length}</span>
                    <span>
                      Майбутні виплати:{' '}
                      <strong className="text-slate-800 dark:text-slate-200">
                        {formatMoney(stats?.futurePayoutsUah ?? 0, 'UAH', 0)}
                      </strong>
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Floating Action Button: + Купівля ОВДП */}
      <button
        type="button"
        onClick={openNewPurchaseModal}
        className="fixed right-4 bottom-20 z-30 inline-flex min-h-[48px] items-center gap-2 rounded-full bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-emerald-600/30 transition hover:bg-emerald-500 active:scale-[0.98] lg:right-8 lg:bottom-8"
      >
        <Plus className="h-5 w-5" />
        <span>Купівля ОВДП</span>
      </button>

      {/* Modals */}
      {purchaseDraft && (
        <OvdpPurchaseModal
          store={store}
          draft={purchaseDraft}
          onClose={() => setPurchaseDraft(null)}
        />
      )}

      {editingIssue !== undefined && (
        <OvdpIssueModal
          store={store}
          existingIssue={editingIssue}
          onClose={() => setEditingIssue(undefined)}
        />
      )}

      {icuImportOpen && (
        <IcuImportModal
          store={store}
          onClose={() => setIcuImportOpen(false)}
        />
      )}

      {confirmingPayout && (
        <OvdpPayoutConfirmModal
          store={store}
          row={confirmingPayout}
          existingActualRate={overrideMap.get(confirmingPayout.key)?.actualUsdRate}
          existingQtyOverride={overrideMap.get(confirmingPayout.key)?.qtyOverride}
          onClose={() => setConfirmingPayout(null)}
        />
      )}
    </div>
  );
}
