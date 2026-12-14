import {
  AlertTriangle,
  ArrowRight,
  BookmarkPlus,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileUp,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  TrendingUp,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { FinanceStore } from '../hooks/useFinanceStore';
import type {
  BankCategoryRule,
  BankTransaction,
  BankTransactionCategory,
  SinkingFundItem,
} from '../types/finance';
import {
  ALL_BANK_CATEGORIES,
  averageMonthlySummaries,
  BANK_CATEGORY_META,
  calcMonthlyBudgetSeries,
  type MonthlyBudgetSummary,
} from '../utils/budgetCalc';
import {
  createId,
  formatCompactMoney,
  formatMoney,
  formatShortDate,
  type DisplayCurrency,
} from '../utils/format';
import {
  filterNewBankTransactions,
  findDuplicateBankTransactions,
  parseUkrsibPdf,
  type UkrsibParseResult,
} from '../utils/ukrsibPdfParser';

export interface BudgetPageProps {
  store: FinanceStore;
  displayCurrency: DisplayCurrency;
  onNavigateSimulator?: () => void;
}

type PeriodMode = 'AVG_3M' | 'AVG_12M' | string; // YYYY-MM or AVG_3M / AVG_12M

interface UkrsibImportPreviewModalProps {
  store: FinanceStore;
  onClose: () => void;
}

function UkrsibImportModal({ store, onClose }: UkrsibImportPreviewModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<UkrsibParseResult | null>(null);

  const previewStats = useMemo(() => {
    if (!parsed) {
      return { newTxs: [] as BankTransaction[], duplicateCount: 0, byCat: {} as Record<string, number> };
    }
    const { newTransactions, duplicateCount } = filterNewBankTransactions(
      store.bankTransactions,
      parsed.transactions,
    );
    const byCat: Record<string, number> = {};
    for (const tx of newTransactions) {
      byCat[tx.category] = (byCat[tx.category] ?? 0) + 1;
    }
    return { newTxs: newTransactions, duplicateCount, byCat };
  }, [parsed, store.bankTransactions]);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      return;
    }
    setError(null);
    setFileName(file.name);
    setIsParsing(true);
    try {
      const result = await parseUkrsibPdf(file, {
        fxRates: store.activeRates,
        customRules: store.settings.bankCategoryRules,
      });
      setParsed(result);
    } catch (err) {
      setError(
        err instanceof Error
          ? `Помилка читання PDF: ${err.message}`
          : 'Не вдалося розпізнати виписку Укрсиббанку.',
      );
      setParsed(null);
    } finally {
      setIsParsing(false);
    }
  };

  const handleImport = async () => {
    if (previewStats.newTxs.length === 0) {
      onClose();
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      await store.importBankTransactions(
        previewStats.newTxs,
        'Імпорт PDF (Укрсиб)',
      );
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Помилка збереження операцій.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ukrsib-import-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <FileUp className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="ukrsib-import-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-white"
              >
                Імпорт PDF виписки Укрсиббанку
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                100% локально у браузері · Автоматична дедуплікація та
                категоризація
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
            disabled={isParsing || isSaving}
            onClick={() => fileInputRef.current?.click()}
            className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-4 py-5 text-sm font-medium text-slate-700 transition hover:border-emerald-500 hover:bg-emerald-50/40 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-200 dark:hover:border-emerald-400"
          >
            {isParsing ? (
              <>
                <RefreshCw className="h-4 w-4 animate-spin text-emerald-500" />
                <span>Розпізнавання виписки PDF…</span>
              </>
            ) : (
              <>
                <Upload className="h-4 w-4 text-emerald-500" />
                <span>
                  {fileName
                    ? `Обрано: ${fileName} (натисніть, щоб змінити)`
                    : 'Оберіть файл «Список операцій.pdf» з UKRSIB online'}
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

        {parsed && (
          <div className="mt-4 space-y-3.5">
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  Нових операцій
                </div>
                <div className="mt-0.5 text-lg font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {previewStats.newTxs.length}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/50">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Дублів пропущено
                </div>
                <div className="mt-0.5 text-lg font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                  {previewStats.duplicateCount}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/50">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Відхилено (пропущ.)
                </div>
                <div className="mt-0.5 text-lg font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                  {parsed.skippedDeclined}
                </div>
              </div>
            </div>

            {previewStats.newTxs.length > 0 ? (
              <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Розподіл нових операцій за категоріями
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {ALL_BANK_CATEGORIES.filter(
                    (cat) => (previewStats.byCat[cat] ?? 0) > 0,
                  ).map((cat) => (
                    <span
                      key={cat}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${BANK_CATEGORY_META[cat].badgeClasses}`}
                    >
                      <span>{BANK_CATEGORY_META[cat].label}:</span>
                      <strong className="tabular-nums">
                        {previewStats.byCat[cat]}
                      </strong>
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  Усі операції з цієї виписки вже імпортовані. Дублікатів не
                  буде створено.
                </span>
              </div>
            )}
          </div>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="min-h-[42px] rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Скасувати
          </button>
          <button
            type="button"
            disabled={!parsed || previewStats.newTxs.length === 0 || isSaving}
            onClick={() => void handleImport()}
            className="min-h-[42px] rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
          >
            {isSaving
              ? 'Імпортування…'
              : `Імпортувати (${previewStats.newTxs.length})`}
          </button>
        </div>
      </div>
    </div>
  );
}

function formatMonthLabel(ym: string): string {
  const parts = ym.split('-');
  if (parts.length !== 2) {
    return ym;
  }
  return `${parts[1]}.${parts[0]}`;
}

export function BudgetPage({
  store,
  displayCurrency,
  onNavigateSimulator,
}: BudgetPageProps) {
  const {
    bankTransactions,
    activeRates,
    settings,
    saveBankTransaction,
    bulkSaveBankTransactions,
    deduplicateBankTransactions,
    updateSettings,
  } = store;

  const duplicatePlan = useMemo(
    () => findDuplicateBankTransactions(bankTransactions),
    [bankTransactions],
  );
  const duplicateCount = duplicatePlan.duplicateIds.length;
  const [isCleaningDuplicates, setIsCleaningDuplicates] = useState(false);
  const [dedupNotice, setDedupNotice] = useState<string | null>(null);

  // Sinking funds (annual periodic expenses reserve)
  const sinkingFunds = settings.sinkingFunds ?? [];
  const [sinkingExpanded, setSinkingExpanded] = useState(false);
  const [newFundName, setNewFundName] = useState('');
  const [newFundAmount, setNewFundAmount] = useState('');

  const annualSinkingTotalUah = useMemo(
    () =>
      sinkingFunds.reduce(
        (sum, item) => sum + Math.max(0, item.annualAmountUah),
        0,
      ),
    [sinkingFunds],
  );
  const monthlySinkingReserveUah = annualSinkingTotalUah / 12;

  const monthlySeries = useMemo(
    () => calcMonthlyBudgetSeries(bankTransactions),
    [bankTransactions],
  );

  const availableMonths = useMemo(
    () => [...monthlySeries].reverse().map((m) => m.month),
    [monthlySeries],
  );

  const [selectedPeriod, setSelectedPeriod] = useState<PeriodMode>(
    () => availableMonths[0] ?? 'AVG_3M',
  );
  const [categoryFilter, setCategoryFilter] = useState<
    BankTransactionCategory | 'ALL'
  >('ALL');
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [simAppliedFeedback, setSimAppliedFeedback] = useState(false);
  const [rulePrompt, setRulePrompt] = useState<{
    keyword: string;
    category: BankTransactionCategory;
    direction: 'IN' | 'OUT';
  } | null>(null);

  // Keep selectedPeriod valid if data just loaded or imported
  const effectivePeriod: PeriodMode = useMemo(() => {
    if (selectedPeriod === 'AVG_3M' || selectedPeriod === 'AVG_12M') {
      return selectedPeriod;
    }
    if (availableMonths.includes(selectedPeriod)) {
      return selectedPeriod;
    }
    return availableMonths[0] ?? 'AVG_3M';
  }, [selectedPeriod, availableMonths]);

  const last3MonthsAvg = useMemo(() => {
    const slice = monthlySeries.slice(-3);
    return averageMonthlySummaries(slice, 'Середнє за 3 міс.');
  }, [monthlySeries]);

  const last12MonthsAvg = useMemo(() => {
    const slice = monthlySeries.slice(-12);
    return averageMonthlySummaries(slice, 'Середнє за рік');
  }, [monthlySeries]);

  const activeSummary: MonthlyBudgetSummary = useMemo(() => {
    if (effectivePeriod === 'AVG_3M') {
      return last3MonthsAvg;
    }
    if (effectivePeriod === 'AVG_12M') {
      return last12MonthsAvg;
    }
    return (
      monthlySeries.find((m) => m.month === effectivePeriod) ?? last3MonthsAvg
    );
  }, [effectivePeriod, last3MonthsAvg, last12MonthsAvg, monthlySeries]);

  const visibleTransactions = useMemo(() => {
    let base = bankTransactions;
    if (effectivePeriod === 'AVG_3M') {
      const targetMonths = new Set(monthlySeries.slice(-3).map((m) => m.month));
      base = bankTransactions.filter((t) => targetMonths.has(t.month));
    } else if (effectivePeriod === 'AVG_12M') {
      const targetMonths = new Set(
        monthlySeries.slice(-12).map((m) => m.month),
      );
      base = bankTransactions.filter((t) => targetMonths.has(t.month));
    } else {
      base = bankTransactions.filter((t) => t.month === effectivePeriod);
    }

    if (categoryFilter !== 'ALL') {
      base = base.filter((t) => t.category === categoryFilter);
    }

    return [...base].sort((a, b) => b.date.localeCompare(a.date));
  }, [bankTransactions, effectivePeriod, monthlySeries, categoryFilter]);

  const fmt = (uah: number, showSign = false) => {
    const val =
      displayCurrency === 'USD' && activeRates.usdUah > 0
        ? uah / activeRates.usdUah
        : uah;
    return formatMoney(val, displayCurrency, 0, showSign);
  };

  const chartData = useMemo(() => {
    const rate =
      displayCurrency === 'USD' && activeRates.usdUah > 0
        ? activeRates.usdUah
        : 1;
    return monthlySeries.slice(-12).map((m) => ({
      monthLabel: formatMonthLabel(m.month),
      income: Math.round(m.totalIncomeUah / rate),
      expenses: Math.round((m.totalCreditsUah + m.insuranceUah + m.livingUah) / rate),
      freeCash: Math.round(m.freeCashUah / rate),
      ovdp: Math.round(m.ovdpInvestedUah / rate),
    }));
  }, [monthlySeries, displayCurrency, activeRates.usdUah]);

  // Traffic light status
  const trafficLight = useMemo(() => {
    if (activeSummary.totalIncomeUah <= 0 && activeSummary.txCount === 0) {
      return {
        status: 'empty' as const,
        title: 'Імпортуйте виписку Укрсиббанку',
        subtitle: 'Щоб побачити аналіз «Чи вистачає ЗП?» та вільний ресурс під ОВДП',
        border: 'border-slate-200 dark:border-slate-800',
        bg: 'bg-white dark:bg-slate-900',
        badge: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
        badgeText: 'Немає даних',
      };
    }
    if (activeSummary.freeCashUah >= 15_000) {
      return {
        status: 'green' as const,
        title: 'ЗП вистачає із запасом під ОВДП',
        subtitle: `Вільний ресурс після кредитів, страховок і побуту: ${fmt(activeSummary.freeCashUah)}`,
        border: 'border-emerald-500/40',
        bg: 'bg-emerald-500/8 dark:bg-emerald-500/10',
        badge: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300',
        badgeText: 'Профіцит',
      };
    }
    if (activeSummary.freeCashUah >= 0) {
      return {
        status: 'amber' as const,
        title: 'ЗП покриває витрати, але запас невеликий',
        subtitle: `Вільний ресурс: ${fmt(activeSummary.freeCashUah)} — варто тримати буфер перед купівлею ОВДП`,
        border: 'border-amber-500/40',
        bg: 'bg-amber-500/8 dark:bg-amber-500/10',
        badge: 'bg-amber-500/20 text-amber-700 dark:text-amber-300',
        badgeText: 'Впритул',
      };
    }
    return {
      status: 'red' as const,
      title: 'Витрати перевищують дохід за період',
      subtitle: `Дефіцит: ${fmt(activeSummary.freeCashUah, true)} (можливо, разові великі витрати або страховка)`,
      border: 'border-rose-500/40',
      bg: 'bg-rose-500/8 dark:bg-rose-500/10',
      badge: 'bg-rose-500/20 text-rose-700 dark:text-rose-300',
      badgeText: 'Дефіцит',
    };
  }, [activeSummary, displayCurrency, activeRates.usdUah]);

  const handleApplyToSimulator = async () => {
    const honestAvgFree = last3MonthsAvg.freeCashUah - monthlySinkingReserveUah;
    const avgFree = Math.max(0, Math.round(honestAvgFree / 100) * 100);
    await updateSettings({
      simulatorPrefs: {
        annualDevaluationPct:
          settings.simulatorPrefs?.annualDevaluationPct ?? 5,
        plannedGoal: settings.simulatorPrefs?.plannedGoal,
        monthlyContributionUah: avgFree,
      },
    });
    setSimAppliedFeedback(true);
    setTimeout(() => setSimAppliedFeedback(false), 3500);
  };

  const handleCleanupDuplicates = async () => {
    setIsCleaningDuplicates(true);
    setDedupNotice(null);
    try {
      const removed = await deduplicateBankTransactions();
      if (removed > 0) {
        setDedupNotice(`Видалено дублікатів: ${removed}`);
      }
    } finally {
      setIsCleaningDuplicates(false);
    }
  };

  const handleAddSinkingFund = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = newFundName.trim();
    const parsedAmount = Number(newFundAmount.replace(/\s+/g, '').replace(',', '.'));
    if (!cleanName || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return;
    }
    const nextItem: SinkingFundItem = {
      id: createId('sf'),
      name: cleanName,
      annualAmountUah: Math.round(parsedAmount * 100) / 100,
    };
    await updateSettings({
      sinkingFunds: [...sinkingFunds, nextItem],
    });
    setNewFundName('');
    setNewFundAmount('');
  };

  const handleRemoveSinkingFund = async (id: string) => {
    await updateSettings({
      sinkingFunds: sinkingFunds.filter((item) => item.id !== id),
    });
  };

  const honestFreeCashUah = activeSummary.freeCashUah - monthlySinkingReserveUah;

  const handleChangeTxCategory = async (
    tx: BankTransaction,
    nextCategory: BankTransactionCategory,
  ) => {
    if (tx.category === nextCategory) {
      return;
    }
    await saveBankTransaction({ ...tx, category: nextCategory });

    // Offer to remember a keyword rule from the first meaningful phrase of description
    const candidate = tx.description.trim().slice(0, 32);
    if (candidate.length >= 4) {
      setRulePrompt({
        keyword: candidate,
        category: nextCategory,
        direction: tx.amountUah >= 0 ? 'IN' : 'OUT',
      });
    }
  };

  const handleSaveKeywordRule = async () => {
    if (!rulePrompt) {
      return;
    }
    const existingRules = settings.bankCategoryRules ?? [];
    const nextRule: BankCategoryRule = {
      keyword: rulePrompt.keyword.trim(),
      category: rulePrompt.category,
      direction: rulePrompt.direction,
    };
    const filteredRules = existingRules.filter(
      (r) => r.keyword.toLowerCase() !== nextRule.keyword.toLowerCase(),
    );
    await updateSettings({
      bankCategoryRules: [nextRule, ...filteredRules],
    });

    // Retroactively update matching transactions with same direction
    const kwLower = nextRule.keyword.toLowerCase();
    const toUpdate = bankTransactions
      .filter((t) => {
        const dirMatch =
          nextRule.direction === 'IN' ? t.amountUah >= 0 : t.amountUah < 0;
        return (
          dirMatch &&
          t.category !== nextRule.category &&
          t.description.toLowerCase().includes(kwLower)
        );
      })
      .map((t) => ({ ...t, category: nextRule.category }));

    if (toUpdate.length > 0) {
      await bulkSaveBankTransactions(toUpdate);
    }
    setRulePrompt(null);
  };

  return (
    <div className="min-w-0 max-w-full space-y-5 pb-20 lg:pb-8">
      {/* Top Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Період бюджету"
            value={effectivePeriod}
            onChange={(e) => setSelectedPeriod(e.target.value)}
            className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          >
            <option value="AVG_3M">Середнє за 3 міс.</option>
            <option value="AVG_12M">Середнє за рік</option>
            {availableMonths.length > 0 && (
              <optgroup label="Місяці">
                {availableMonths.map((ym) => (
                  <option key={ym} value={ym}>
                    {ym} ({formatMonthLabel(ym)})
                  </option>
                ))}
              </optgroup>
            )}
          </select>

          {availableMonths.length > 0 && (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {bankTransactions.length} операцій · {availableMonths.length} міс.
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {duplicateCount > 0 && (
            <button
              type="button"
              disabled={isCleaningDuplicates}
              onClick={() => void handleCleanupDuplicates()}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/12 px-3.5 py-2 text-xs font-semibold text-amber-800 shadow-xs transition hover:bg-amber-500/20 disabled:opacity-50 dark:text-amber-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>
                {isCleaningDuplicates
                  ? 'Очищення…'
                  : `Видалити дублікати (${duplicateCount})`}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-500"
          >
            <FileUp className="h-4 w-4" />
            <span>Імпорт PDF (Укрсиб)</span>
          </button>
        </div>
      </div>

      {dedupNotice && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{dedupNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setDedupNotice(null)}
            aria-label="Закрити"
            className="text-emerald-700 hover:opacity-75 dark:text-emerald-300"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Traffic-Light Summary Card: «Чи вистачає ЗП?» */}
      <div
        className={`rounded-2xl border p-5 shadow-xs ${trafficLight.border} ${trafficLight.bg}`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/80 text-slate-800 shadow-xs dark:bg-slate-900/80 dark:text-white">
              {trafficLight.status === 'green' ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              ) : trafficLight.status === 'red' ? (
                <ShieldAlert className="h-5 w-5 text-rose-600 dark:text-rose-400" />
              ) : (
                <Wallet className="h-5 w-5 text-amber-600 dark:text-amber-400" />
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Чи вистачає ЗП? — {trafficLight.title}
                </h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${trafficLight.badge}`}
                >
                  {trafficLight.badgeText}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                {trafficLight.subtitle}
              </p>
            </div>
          </div>

          {monthlySeries.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleApplyToSimulator()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-600/30 bg-white px-3.5 py-1.5 text-xs font-semibold text-emerald-700 shadow-xs transition hover:bg-emerald-50 dark:bg-slate-900 dark:text-emerald-300 dark:hover:bg-slate-800"
              >
                <TrendingUp className="h-3.5 w-3.5" />
                <span>
                  {simAppliedFeedback
                    ? `Підставлено (${formatMoney(Math.max(0, Math.round((last3MonthsAvg.freeCashUah - monthlySinkingReserveUah) / 100) * 100), 'UAH', 0)})`
                    : 'Підставити середній вільний ресурс у Симулятор'}
                </span>
              </button>
              {simAppliedFeedback && onNavigateSimulator && (
                <button
                  type="button"
                  onClick={onNavigateSimulator}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  <span>До Симулятора</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Formula Breakdown Grid */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-xl border border-slate-200/80 bg-white/90 p-3 dark:border-slate-800 dark:bg-slate-900/80">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Дохід (ЗП + інше)
            </div>
            <div className="mt-1 text-base font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {fmt(activeSummary.totalIncomeUah)}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
              ЗП: {fmt(activeSummary.salaryUah)}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-white/90 p-3 dark:border-slate-800 dark:bg-slate-900/80">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              − Кредити
            </div>
            <div className="mt-1 text-base font-bold text-rose-600 dark:text-rose-400 tabular-nums">
              {fmt(activeSummary.totalCreditsUah)}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
              єОселя {fmt(activeSummary.eoseliaUah)} · Suzuki{' '}
              {fmt(activeSummary.suzukiUah)}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-white/90 p-3 dark:border-slate-800 dark:bg-slate-900/80">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              − Страховки
            </div>
            <div className="mt-1 text-base font-bold text-amber-600 dark:text-amber-400 tabular-nums">
              {fmt(activeSummary.insuranceUah)}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
              КАСКО / ОСЦПВ / життя
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-white/90 p-3 dark:border-slate-800 dark:bg-slate-900/80">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              − Побут і сім’я
            </div>
            <div className="mt-1 text-base font-bold text-slate-900 dark:text-white tabular-nums">
              {fmt(activeSummary.livingUah)}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
              З урахуванням повернень
            </div>
          </div>

          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
            <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              = Вільний ресурс
            </div>
            <div
              className={`mt-1 text-base font-bold tabular-nums ${
                activeSummary.freeCashUah >= 0
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {fmt(activeSummary.freeCashUah, true)}
            </div>
            <div className="mt-0.5 text-[10px] text-emerald-700/80 dark:text-emerald-300/80 tabular-nums">
              {monthlySinkingReserveUah > 0
                ? `Чесний: ${fmt(honestFreeCashUah, true)}`
                : 'Потенціал під ОВДП'}
            </div>
          </div>

          <div className="rounded-xl border border-indigo-500/40 bg-indigo-500/10 p-3">
            <div className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
              Факт в ОВДП (ICU)
            </div>
            <div className="mt-1 text-base font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
              {fmt(activeSummary.ovdpInvestedUah)}
            </div>
            <div className="mt-0.5 text-[10px] text-indigo-700/80 dark:text-indigo-300/80 tabular-nums">
              Залишок: {fmt(activeSummary.netBalanceAfterOvdpUah, true)}
            </div>
          </div>
        </div>
      </div>

      {/* Collapsible Sinking Funds Card: «Річні витрати (резерв/міс)» */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => setSinkingExpanded((prev) => !prev)}
          aria-expanded={sinkingExpanded}
          className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <CalendarRange className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Річні витрати (резерв/міс)
                </h3>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300 tabular-nums">
                  {sinkingFunds.length}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                КАСКО, страховка квартири, ТО — згладжування разових витрат у щомісячний резерв
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-right tabular-nums">
              <div className="text-[10px] font-medium text-amber-700 dark:text-amber-300">
                Щомісячний резерв
              </div>
              <div className="text-xs font-bold text-amber-800 dark:text-amber-200">
                {fmt(monthlySinkingReserveUah)}/міс
              </div>
            </div>
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-right tabular-nums">
              <div className="text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                Чесний вільний ресурс
              </div>
              <div
                className={`text-xs font-bold ${
                  honestFreeCashUah >= 0
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {fmt(honestFreeCashUah, true)}
              </div>
            </div>
            <span className="text-slate-400">
              {sinkingExpanded ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </span>
          </div>
        </button>

        {sinkingExpanded && (
          <div className="space-y-3 border-t border-slate-200 p-4 dark:border-slate-800">
            {sinkingFunds.length > 0 ? (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {sinkingFunds.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-slate-900 dark:text-white">
                        {item.name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {fmt(item.annualAmountUah)} / рік →{' '}
                        <strong className="text-amber-700 dark:text-amber-300">
                          {fmt(item.annualAmountUah / 12)} / міс
                        </strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRemoveSinkingFund(item.id)}
                      aria-label={`Видалити ${item.name}`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
                <div className="flex items-center justify-between bg-slate-50/80 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:bg-slate-800/50 dark:text-slate-200 tabular-nums">
                  <span>Разом за рік: {fmt(annualSinkingTotalUah)}</span>
                  <span className="text-amber-700 dark:text-amber-300">
                    Резерв: {fmt(monthlySinkingReserveUah)}/міс
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <span>Швидкий шаблон:</span>
                {[
                  { name: 'КАСКО + ОСЦПВ', amount: '24000' },
                  { name: 'Страховка квартири', amount: '6000' },
                  { name: 'ТО автомобіля', amount: '12000' },
                ].map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => {
                      setNewFundName(preset.name);
                      setNewFundAmount(preset.amount);
                    }}
                    className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-amber-400 hover:bg-amber-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    + {preset.name}
                  </button>
                ))}
              </div>
            )}

            <form
              onSubmit={(e) => void handleAddSinkingFund(e)}
              className="flex flex-col gap-2 sm:flex-row"
            >
              <input
                type="text"
                value={newFundName}
                onChange={(e) => setNewFundName(e.target.value)}
                placeholder="Назва (напр. КАСКО, страховка квартири, ТО)"
                className="min-h-[40px] flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <div className="flex gap-2">
                <input
                  type="number"
                  min="1"
                  step="100"
                  value={newFundAmount}
                  onChange={(e) => setNewFundAmount(e.target.value)}
                  placeholder="Сума за рік (₴)"
                  className="min-h-[40px] w-40 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
                />
                <button
                  type="submit"
                  disabled={!newFundName.trim() || !newFundAmount}
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Додати</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </div>

      {/* Monthly Trend Chart */}
      {chartData.length > 0 && (
        <div className="min-w-0 max-w-full rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Динаміка грошового потоку по місяцях
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Дохід vs Витрати (кредити + побут + страховки) vs Вільний ресурс
                та ОВДП
              </p>
            </div>
          </div>
          <div className="h-64 w-full min-w-0 max-w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={chartData}
                margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="rgba(148, 163, 184, 0.2)"
                />
                <XAxis
                  dataKey="monthLabel"
                  tick={{ fontSize: 11, fill: '#94a3b8' }}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#94a3b8' }}
                  tickFormatter={(v: number) =>
                    formatCompactMoney(v, displayCurrency)
                  }
                  width={68}
                />
                <Tooltip
                  formatter={(value) =>
                    formatMoney(Number(value ?? 0), displayCurrency, 0)
                  }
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
                  dataKey="income"
                  name="Дохід"
                  fill="#10b981"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="expenses"
                  name="Кредити + Побут"
                  fill="#f43f5e"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="ovdp"
                  name="ОВДП (ICU)"
                  fill="#6366f1"
                  radius={[4, 4, 0, 0]}
                />
                <Line
                  type="monotone"
                  dataKey="freeCash"
                  name="Вільний ресурс"
                  stroke="#f59e0b"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Optional Custom Keyword Rule Prompt */}
      {rulePrompt && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3 text-xs">
          <div className="flex items-center gap-2 text-indigo-800 dark:text-indigo-200">
            <BookmarkPlus className="h-4 w-4 shrink-0" />
            <span>
              Запам’ятати правило: опис містить{' '}
              <strong className="font-semibold">«{rulePrompt.keyword}»</strong>{' '}
              → <strong>{BANK_CATEGORY_META[rulePrompt.category].label}</strong>
              ?
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setRulePrompt(null)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              Ні
            </button>
            <button
              type="button"
              onClick={() => void handleSaveKeywordRule()}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-500"
            >
              Запам’ятати та застосувати
            </button>
          </div>
        </div>
      )}

      {/* Compact Transaction Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-4 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Операції ({visibleTransactions.length})
          </h3>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setCategoryFilter('ALL')}
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                categoryFilter === 'ALL'
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              Усі
            </button>
            {ALL_BANK_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                  categoryFilter === cat
                    ? BANK_CATEGORY_META[cat].badgeClasses
                    : 'border-transparent bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {BANK_CATEGORY_META[cat].shortLabel}
              </button>
            ))}
          </div>
        </div>

        {visibleTransactions.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Немає операцій за обраний період або категорію. Натисніть «Імпорт
            PDF (Укрсиб)», щоб завантажити виписку.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                  <th className="px-3.5 py-2.5">Дата</th>
                  <th className="px-3.5 py-2.5">Опис</th>
                  <th className="px-3.5 py-2.5">Категорія</th>
                  <th className="px-3.5 py-2.5 text-right">Сума</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {visibleTransactions.slice(0, 200).map((tx) => (
                  <tr
                    key={tx.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                  >
                    <td className="whitespace-nowrap px-3.5 py-2.5 text-slate-600 dark:text-slate-300 tabular-nums">
                      {formatShortDate(tx.date)}
                    </td>
                    <td className="max-w-xs px-3.5 py-2.5 text-slate-900 dark:text-slate-100">
                      <div className="truncate" title={tx.description}>
                        {tx.description}
                      </div>
                      {tx.originalCurrency !== 'UAH' && (
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                          Оригінал: {tx.originalAmount.toFixed(2)}{' '}
                          {tx.originalCurrency}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5">
                      <select
                        aria-label={`Категорія для ${tx.description}`}
                        value={tx.category}
                        onChange={(e) =>
                          void handleChangeTxCategory(
                            tx,
                            e.target.value as BankTransactionCategory,
                          )
                        }
                        className={`rounded-lg border px-2 py-1 text-[11px] font-semibold focus:outline-none ${BANK_CATEGORY_META[tx.category].badgeClasses}`}
                      >
                        {ALL_BANK_CATEGORIES.map((cat) => (
                          <option
                            key={cat}
                            value={cat}
                            className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white"
                          >
                            {BANK_CATEGORY_META[cat].label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td
                      className={`whitespace-nowrap px-3.5 py-2.5 text-right font-semibold tabular-nums ${
                        tx.amountUah >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {formatMoney(tx.amountUah, 'UAH', 2, true)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {visibleTransactions.length > 200 && (
              <div className="border-t border-slate-200 px-4 py-2.5 text-center text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                Показано останні 200 із {visibleTransactions.length} операцій.
                Використовуйте фільтр категорій або оберіть конкретний місяць.
              </div>
            )}
          </div>
        )}
      </div>

      {importModalOpen && (
        <UkrsibImportModal
          store={store}
          onClose={() => setImportModalOpen(false)}
        />
      )}
    </div>
  );
}
