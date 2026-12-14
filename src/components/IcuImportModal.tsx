import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import type { FinanceStore } from '../hooks/useFinanceStore';
import type { OvdpPayoutOverride, OvdpPurchase } from '../types/finance';
import { createId, formatMoney, formatShortDate } from '../utils/format';
import {
  parseIcuReportPdf,
  reconcileIcuReport,
  type IcuReconciliationResult,
} from '../utils/icuPdfParser';

export interface IcuImportModalProps {
  store: FinanceStore;
  onClose: () => void;
}

export function IcuImportModal({ store, onClose }: IcuImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reconciliation, setReconciliation] =
    useState<IcuReconciliationResult | null>(null);

  // Per-new-trade reinvested amount overrides in UAH (keyed by orderNumber)
  const [reinvestAmountOverrides, setReinvestAmountOverrides] = useState<
    Record<string, string>
  >({});
  // Optional mode: reconcile legacy Excel prices with official ICU report prices
  const [reconcilePrices, setReconcilePrices] = useState(false);
  // Optional mode: reconcile historical own/reinvest splits & coupon withdrawals from Section 4
  const [reconcileFunding, setReconcileFunding] = useState(false);
  const [confirmCoupons, setConfirmCoupons] = useState(true);
  const [importProgress, setImportProgress] = useState<string | null>(null);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      return;
    }
    setError(null);
    setFileName(file.name);
    setIsParsing(true);
    try {
      const parsed = await parseIcuReportPdf(file);
      const rec = reconcileIcuReport(
        parsed,
        store.ovdpPurchases,
        store.ovdpIssues,
        store.ovdpPayoutOverrides,
      );
      setReconciliation(rec);
      const initReinvest: Record<string, string> = {};
      for (const item of rec.trades) {
        if (item.status === 'NEW') {
          initReinvest[item.trade.orderNumber] =
            item.suggestedReinvestedAmountUah.toFixed(2);
        }
      }
      setReinvestAmountOverrides(initReinvest);
    } catch (err) {
      setError(
        err instanceof Error
          ? `Помилка читання PDF: ${err.message}`
          : 'Не вдалося розпізнати PDF-звіт ICU.',
      );
      setReconciliation(null);
    } finally {
      setIsParsing(false);
    }
  };

  const stats = useMemo(() => {
    if (!reconciliation) {
      return {
        newTrades: [],
        duplicates: [],
        priceDrifts: [],
        fundingDrifts: [],
        unconfirmedCoupons: [],
        withdrawalUpdates: [],
      };
    }
    return {
      newTrades: reconciliation.trades.filter((t) => t.status === 'NEW'),
      duplicates: reconciliation.trades.filter((t) => t.status === 'DUPLICATE'),
      priceDrifts: reconciliation.trades.filter(
        (t) => t.status === 'PRICE_DRIFT',
      ),
      fundingDrifts: reconciliation.trades.filter(
        (t) => t.status !== 'NEW' && t.fundingDrift && t.existingPurchase,
      ),
      unconfirmedCoupons: reconciliation.coupons.filter(
        (c) => c.matchedKey && !c.alreadyConfirmed,
      ),
      withdrawalUpdates: reconciliation.coupons.filter(
        (c) => c.matchedKey && c.needsWithdrawalUpdate,
      ),
    };
  }, [reconciliation]);

  const handleConfirmImport = async () => {
    if (!reconciliation) {
      return;
    }
    setIsImporting(true);
    setError(null);

    const buildFundingFields = (totalUah: number, reinvestedUah: number) => {
      const clamped = Math.round(Math.min(totalUah, Math.max(0, reinvestedUah)) * 100) / 100;
      if (clamped <= 0.005) {
        return { isReinvestment: false, reinvestedAmountUah: undefined as number | undefined };
      }
      if (totalUah - clamped <= 0.005) {
        return { isReinvestment: true, reinvestedAmountUah: undefined as number | undefined };
      }
      return { isReinvestment: false, reinvestedAmountUah: clamped };
    };

    try {
      const purchasesById = new Map<string, OvdpPurchase>();

      // 1. Brand-new trades: auto-fetch historical NBU USD rate for execDate
      const rateCache = new Map<string, number>();
      for (let idx = 0; idx < stats.newTrades.length; idx++) {
        const item = stats.newTrades[idx]!;
        const execDate = item.trade.execDate;
        setImportProgress(
          `Завантаження курсу НБУ (${idx + 1}/${stats.newTrades.length})…`,
        );

        let usdRate = rateCache.get(execDate);
        if (usdRate === undefined) {
          try {
            usdRate = await store.getHistoricalFxRate('USD', execDate);
          } catch {
            usdRate = store.activeRates.usdUah;
          }
          rateCache.set(execDate, usdRate);
        }

        const rawOverride = reinvestAmountOverrides[item.trade.orderNumber];
        const parsedOverride =
          rawOverride !== undefined ? Number(rawOverride.replace(',', '.')) : NaN;
        const chosenReinv = Number.isFinite(parsedOverride)
          ? parsedOverride
          : item.suggestedReinvestedAmountUah;
        const funding = buildFundingFields(item.trade.totalUah, chosenReinv);

        const newId = createId('ovdp');
        purchasesById.set(newId, {
          id: newId,
          purchaseDate: execDate,
          isin: item.trade.isin,
          isReinvestment: funding.isReinvestment,
          ...(funding.reinvestedAmountUah !== undefined
            ? { reinvestedAmountUah: funding.reinvestedAmountUah }
            : {}),
          priceUah: item.trade.priceUah,
          quantity: item.trade.quantity,
          usdRateAtPurchase: usdRate,
        });
      }

      // 2. Optional price reconciliation for PRICE_DRIFT trades
      if (reconcilePrices) {
        for (const item of stats.priceDrifts) {
          if (!item.existingPurchase) {
            continue;
          }
          const current =
            purchasesById.get(item.existingPurchase.id) ?? item.existingPurchase;
          purchasesById.set(current.id, {
            ...current,
            priceUah: item.trade.priceUah,
          });
        }
      }

      // 3. Optional historical own/reinvest split reconciliation from Section 4
      if (reconcileFunding) {
        for (const item of stats.fundingDrifts) {
          if (!item.existingPurchase) {
            continue;
          }
          const current =
            purchasesById.get(item.existingPurchase.id) ?? item.existingPurchase;
          const baseTotal = current.priceUah * current.quantity;
          const funding = buildFundingFields(
            baseTotal,
            item.suggestedReinvestedAmountUah,
          );
          const updated: OvdpPurchase = {
            ...current,
            isReinvestment: funding.isReinvestment,
          };
          if (funding.reinvestedAmountUah !== undefined) {
            updated.reinvestedAmountUah = funding.reinvestedAmountUah;
          } else {
            delete updated.reinvestedAmountUah;
          }
          purchasesById.set(current.id, updated);
        }
      }

      const purchasesToSave = Array.from(purchasesById.values());
      const shouldUpdateOverrides =
        (confirmCoupons && stats.unconfirmedCoupons.length > 0) ||
        (reconcileFunding && stats.withdrawalUpdates.length > 0);
      const hasLimitUpdate = reconciliation.remainingLimitUah !== undefined;

      if (purchasesToSave.length > 0 || shouldUpdateOverrides || hasLimitUpdate) {
        await store.saveUndoSnapshot('Імпорт PDF (ICU)');
      }

      if (purchasesToSave.length > 0) {
        setImportProgress('Збереження купівель ОВДП…');
        await store.bulkSaveOvdpPurchases(purchasesToSave);
      }

      // 4. Auto-confirm matched Section 4 coupons & persist withdrawals
      if (shouldUpdateOverrides) {
        setImportProgress('Оновлення купонних виплат…');
        const existingMap = new Map(
          store.ovdpPayoutOverrides.map((ov) => [ov.key, ov]),
        );
        const overridesByKey = new Map<string, OvdpPayoutOverride>();

        for (const c of reconciliation.coupons) {
          if (!c.matchedKey) {
            continue;
          }
          const needsConfirm = confirmCoupons && !c.alreadyConfirmed;
          const needsWithdrawal =
            (confirmCoupons || reconcileFunding) && c.needsWithdrawalUpdate;
          if (!needsConfirm && !needsWithdrawal) {
            continue;
          }
          const existing = existingMap.get(c.matchedKey);
          const nextWithdrawn =
            c.suggestedWithdrawnUah !== undefined
              ? c.suggestedWithdrawnUah
              : existing?.withdrawnUah;
          overridesByKey.set(c.matchedKey, {
            key: c.matchedKey,
            qtyOverride: existing?.qtyOverride,
            actualUsdRate: existing?.actualUsdRate,
            receivedConfirmed: needsConfirm
              ? true
              : existing?.receivedConfirmed,
            ...(nextWithdrawn !== undefined ? { withdrawnUah: nextWithdrawn } : {}),
          });
        }

        const overridesToSave = Array.from(overridesByKey.values());
        if (overridesToSave.length > 0) {
          await store.bulkSaveOvdpPayoutOverrides(overridesToSave);
        }
      }

      // 5. Persist Section 6 ICU investment limit
      if (reconciliation.remainingLimitUah !== undefined) {
        await store.updateSettings({
          icuInvestmentLimitUah: reconciliation.remainingLimitUah,
          icuLimitUpdatedAt:
            reconciliation.reportDate ?? new Date().toISOString().slice(0, 10),
        });
      }

      if (purchasesToSave.length > 0 || shouldUpdateOverrides || hasLimitUpdate) {
        const parts: string[] = [];
        if (stats.newTrades.length > 0) {
          parts.push(`+${stats.newTrades.length} угод`);
        }
        if (confirmCoupons && stats.unconfirmedCoupons.length > 0) {
          parts.push(`${stats.unconfirmedCoupons.length} купонів`);
        }
        if (hasLimitUpdate) {
          parts.push('ліміт ICU');
        }
        store.notifyImportCompleted(
          'Імпорт PDF (ICU)',
          parts.length > 0 ? `Оновлено: ${parts.join(', ')}` : 'Звіт ICU імпортовано',
        );
      }

      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Помилка імпорту звіту ICU.',
      );
    } finally {
      setIsImporting(false);
      setImportProgress(null);
    }
  };

  const hasActionableChanges =
    reconciliation !== null &&
    (stats.newTrades.length > 0 ||
      (reconcilePrices && stats.priceDrifts.length > 0) ||
      (reconcileFunding &&
        (stats.fundingDrifts.length > 0 || stats.withdrawalUpdates.length > 0)) ||
      (confirmCoupons && stats.unconfirmedCoupons.length > 0) ||
      reconciliation.remainingLimitUah !== undefined);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="icu-import-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="icu-import-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-white"
              >
                Імпорт PDF-звіту ICU Trade
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                100% локально у браузері · Розділ 2 (угоди), Розділ 4 (купони),
                Розділ 6 (ліміт)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрити"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* File Picker */}
        <div className="mt-4">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />
          <button
            type="button"
            disabled={isParsing || isImporting}
            onClick={() => fileInputRef.current?.click()}
            className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-4 py-5 text-sm font-medium text-slate-700 transition hover:border-indigo-500 hover:bg-indigo-50/40 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-200 dark:hover:border-indigo-400"
          >
            {isParsing ? (
              <>
                <RefreshCw className="h-4 w-4 animate-spin text-indigo-500" />
                <span>Аналіз PDF-звіту…</span>
              </>
            ) : (
              <>
                <Upload className="h-4 w-4 text-indigo-500" />
                <span>
                  {fileName
                    ? `Обрано: ${fileName} (натисніть, щоб змінити)`
                    : 'Оберіть файл «ЗВІТ ТОРГОВЦЯ.pdf» від ICU'}
                </span>
              </>
            )}
          </button>
        </div>

        {error && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Dry-Run Preview */}
        {reconciliation && (
          <div className="mt-4 space-y-4">
            {/* KPI Summary Row */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  Нових купівель
                </div>
                <div className="mt-0.5 text-lg font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {stats.newTrades.length}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/50">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Дублікатів пропущено
                </div>
                <div className="mt-0.5 text-lg font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                  {stats.duplicates.length}
                </div>
              </div>
              <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3">
                <div className="text-[11px] font-medium text-sky-700 dark:text-sky-300">
                  Купонів до підтв.
                </div>
                <div className="mt-0.5 text-lg font-bold text-sky-700 dark:text-sky-300 tabular-nums">
                  {stats.unconfirmedCoupons.length}
                </div>
              </div>
              <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3">
                <div className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                  Ліміт ICU (Розд. 6)
                </div>
                <div className="mt-0.5 text-sm font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
                  {reconciliation.remainingLimitUah !== undefined
                    ? formatMoney(reconciliation.remainingLimitUah, 'UAH', 0)
                    : '—'}
                </div>
              </div>
            </div>

            {/* New Trades Table */}
            {stats.newTrades.length > 0 && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="border-b border-slate-200 bg-slate-50/80 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-200">
                  Нові угоди купівлі ОВДП (перевірте суму реінвестування)
                </div>
                <div className="max-h-60 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
                  {stats.newTrades.map((item) => {
                    const rawVal =
                      reinvestAmountOverrides[item.trade.orderNumber] ??
                      item.suggestedReinvestedAmountUah.toFixed(2);
                    const parsedVal = Number(rawVal.replace(',', '.'));
                    const safeReinv = Number.isFinite(parsedVal)
                      ? Math.min(item.trade.totalUah, Math.max(0, parsedVal))
                      : 0;
                    const ownRemainder = Math.max(
                      0,
                      item.trade.totalUah - safeReinv,
                    );
                    return (
                      <div
                        key={item.trade.orderNumber}
                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {item.trade.isin} · {item.trade.quantity} шт ×{' '}
                            {formatMoney(item.trade.priceUah, 'UAH', 2)}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {formatShortDate(item.trade.execDate)} · Разом:{' '}
                            <span className="font-medium text-slate-700 dark:text-slate-200">
                              {formatMoney(item.trade.totalUah, 'UAH', 2)}
                            </span>
                            {' · '}Власні:{' '}
                            <span className="font-medium text-slate-700 dark:text-slate-200">
                              {formatMoney(ownRemainder, 'UAH', 2)}
                            </span>
                            {item.reinvestmentHint && (
                              <span className="ml-1.5 text-emerald-600 dark:text-emerald-400">
                                ({item.reinvestmentHint})
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                            <span>Реінв. ₴:</span>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              max={item.trade.totalUah}
                              value={rawVal}
                              onChange={(e) =>
                                setReinvestAmountOverrides((prev) => ({
                                  ...prev,
                                  [item.trade.orderNumber]: e.target.value,
                                }))
                              }
                              className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              setReinvestAmountOverrides((prev) => ({
                                ...prev,
                                [item.trade.orderNumber]:
                                  safeReinv >= item.trade.totalUah - 0.01
                                    ? '0.00'
                                    : item.trade.totalUah.toFixed(2),
                              }))
                            }
                            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          >
                            {safeReinv >= item.trade.totalUah - 0.01 ? '0%' : '100%'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Historical Funding Split Reconciliation Option */}
            {(stats.fundingDrifts.length > 0 ||
              stats.withdrawalUpdates.length > 0) && (
              <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3.5">
                <label className="flex cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={reconcileFunding}
                    onChange={(e) => setReconcileFunding(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded accent-indigo-600"
                  />
                  <div className="text-xs">
                    <div className="font-semibold text-indigo-900 dark:text-indigo-200">
                      Узгодити розподіл власні/реінвест для наявних купівель за
                      Розділом 4 ICU ({stats.fundingDrifts.length} угод
                      {stats.withdrawalUpdates.length > 0
                        ? ` + ${stats.withdrawalUpdates.length} виведень`
                        : ''}
                      )
                    </div>
                    <p className="mt-0.5 text-[11px] text-indigo-800/85 dark:text-indigo-300/85">
                      Перераховує часткове реінвестування купонних залишків та
                      списання ГК на банк хронологічно за Розділом 4 звіту.
                    </p>
                  </div>
                </label>
                {reconcileFunding && stats.fundingDrifts.length > 0 && (
                  <div className="mt-2.5 max-h-32 space-y-1 overflow-y-auto border-t border-indigo-500/20 pt-2 text-[11px] text-indigo-950 dark:text-indigo-200 tabular-nums">
                    {stats.fundingDrifts.map((item) => (
                      <div
                        key={item.trade.orderNumber}
                        className="flex items-center justify-between gap-2"
                      >
                        <span>
                          {formatShortDate(item.trade.execDate)} ·{' '}
                          {item.trade.isin} ({item.trade.quantity} шт)
                        </span>
                        <span>
                          Реінв.:{' '}
                          <strong>
                            {formatMoney(
                              item.suggestedReinvestedAmountUah,
                              'UAH',
                              2,
                            )}
                          </strong>{' '}
                          / Власні:{' '}
                          {formatMoney(item.suggestedOwnAmountUah, 'UAH', 2)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Price Drift Reconciliation Option */}
            {stats.priceDrifts.length > 0 && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5">
                <label className="flex cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={reconcilePrices}
                    onChange={(e) => setReconcilePrices(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded accent-amber-600"
                  />
                  <div className="text-xs">
                    <div className="font-semibold text-amber-800 dark:text-amber-300">
                      Звірити / Оновити ціни за офіційним звітом ICU (
                      {stats.priceDrifts.length} угод)
                    </div>
                    <p className="mt-0.5 text-[11px] text-amber-700/90 dark:text-amber-300/80">
                      Знайдено існуючі купівлі з тією ж датою, ISIN і кількістю,
                      але відмінною ціною (відхилення старого Excel-імпорту).
                    </p>
                  </div>
                </label>
                {reconcilePrices && (
                  <div className="mt-2.5 max-h-32 space-y-1 overflow-y-auto border-t border-amber-500/20 pt-2 text-[11px] text-amber-900 dark:text-amber-200 tabular-nums">
                    {stats.priceDrifts.map((item) => (
                      <div
                        key={item.trade.orderNumber}
                        className="flex items-center justify-between"
                      >
                        <span>
                          {formatShortDate(item.trade.execDate)} ·{' '}
                          {item.trade.isin} ({item.trade.quantity} шт)
                        </span>
                        <span>
                          {formatMoney(
                            item.existingPurchase?.priceUah ?? 0,
                            'UAH',
                            2,
                          )}{' '}
                          →{' '}
                          <strong>
                            {formatMoney(item.trade.priceUah, 'UAH', 2)}
                          </strong>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Section 4 Coupons Toggle */}
            {stats.unconfirmedCoupons.length > 0 && (
              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/50">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  Автоматично позначити {stats.unconfirmedCoupons.length} купон.
                  виплат як отримані (Розділ 4)
                </span>
                <input
                  type="checkbox"
                  checked={confirmCoupons}
                  onChange={(e) => setConfirmCoupons(e.target.checked)}
                  className="h-4 w-4 rounded accent-emerald-600"
                />
              </label>
            )}

            {stats.newTrades.length === 0 &&
              stats.priceDrifts.length === 0 &&
              stats.fundingDrifts.length === 0 &&
              stats.withdrawalUpdates.length === 0 &&
              stats.unconfirmedCoupons.length === 0 && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    Усі угоди та купони зі звіту вже є у портфелі. Можна
                    оновити лише ліміт інвестування ICU.
                  </span>
                </div>
              )}
          </div>
        )}

        {importProgress && (
          <div className="mt-3 text-xs font-medium text-indigo-600 dark:text-indigo-400">
            {importProgress}
          </div>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isImporting}
            className="min-h-[42px] rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Скасувати
          </button>
          <button
            type="button"
            disabled={!hasActionableChanges || isImporting || isParsing}
            onClick={() => void handleConfirmImport()}
            className="min-h-[42px] rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
          >
            {isImporting ? 'Імпортування…' : 'Імпортувати'}
          </button>
        </div>
      </div>
    </div>
  );
}
