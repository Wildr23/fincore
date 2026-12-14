import {
  AlertTriangle,
  ArrowRightLeft,
  Calculator,
  Car,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Home,
  Landmark,
  Percent,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Trophy,
  Wrench,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { FinanceStore } from '../hooks/useFinanceStore';
import {
  DEFAULT_PLANNED_GOAL_PREFS,
  type LoanCurrency,
  type PlannedGoalPrefs,
  type PlannedGoalStrategy,
} from '../types/finance';
import {
  formatCompactMoney,
  formatMoney,
  formatNumber,
  formatPercent,
  formatRate,
  formatShortDate,
  type DisplayCurrency,
} from '../utils/format';
import type {
  GoalStrategyPoint,
  MortgageSimPoint,
} from '../utils/mortgageSimulator';

export interface SimulatorPageProps {
  store: FinanceStore;
  displayCurrency: DisplayCurrency;
}

function formatMonthYear(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length < 2) {
    return isoDate;
  }
  return `${parts[1]}.${parts[0]}`;
}

function formatDurationUk(totalMonths: number): string {
  const safe = Math.max(0, Math.round(totalMonths));
  const years = Math.floor(safe / 12);
  const months = safe % 12;
  if (years === 0) {
    return `${months} міс.`;
  }
  if (months === 0) {
    return `${years} р.`;
  }
  return `${years} р. ${months} міс.`;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: MortgageSimPoint | GoalStrategyPoint }>;
  chartCurrency: DisplayCurrency;
}

function SimulatorChartTooltip({
  active,
  payload,
  chartCurrency,
}: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }
  const point = payload[0]?.payload;
  if (!point) {
    return null;
  }

  const goalPoint = 'totalDebtUah' in point ? point : null;
  const balPrimary = goalPoint
    ? chartCurrency === 'UAH'
      ? goalPoint.totalDebtUah
      : goalPoint.totalDebtUsd
    : chartCurrency === 'UAH'
      ? point.remainingBalanceUah
      : point.remainingBalanceUsd;
  const potPrimary = chartCurrency === 'UAH' ? point.potUah : point.potUsd;
  const diff = potPrimary - balPrimary;

  return (
    <div className="rounded-xl border border-slate-200 bg-white/95 p-3 text-xs shadow-lg backdrop-blur dark:border-slate-700 dark:bg-slate-900/95">
      <div className="mb-2 flex items-center justify-between gap-4 border-b border-slate-100 pb-1.5 dark:border-slate-800">
        <span className="font-semibold text-slate-900 dark:text-white">
          {formatShortDate(point.dueDate)}
        </span>
        <span className="text-slate-500 dark:text-slate-400">
          Платіж #{point.paymentNumber}
        </span>
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            {goalPoint && goalPoint.plannedLoanRemainingUah > 0
              ? 'Усі борги (іпотека + ціль)'
              : 'Залишок іпотеки'}
          </span>
          <span className="font-semibold tabular-nums text-rose-600 dark:text-rose-400">
            {formatMoney(balPrimary, chartCurrency, 0)}
          </span>
        </div>
        {goalPoint && goalPoint.plannedLoanRemainingUah > 0 && (
          <div className="flex items-center justify-between gap-4 text-[11px] text-amber-600 dark:text-amber-400">
            <span>У т.ч. кредит на ціль</span>
            <span className="tabular-nums">
              {formatMoney(
                chartCurrency === 'UAH'
                  ? goalPoint.plannedLoanRemainingUah
                  : goalPoint.plannedLoanRemainingUsd,
                chartCurrency,
                0,
              )}
            </span>
          </div>
        )}
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Портфель ОВДП
          </span>
          <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatMoney(potPrimary, chartCurrency, 0)}
          </span>
        </div>
        {!goalPoint && (
          <div className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span className="h-2 w-2 rounded-full bg-sky-500" />
              Дострокове в тіло
            </span>
            <span className="font-semibold tabular-nums text-sky-600 dark:text-sky-400">
              {formatMoney(
                chartCurrency === 'UAH'
                  ? point.directPrepayBalanceUah
                  : point.directPrepayBalanceUsd,
                chartCurrency,
                0,
              )}
            </span>
          </div>
        )}
        <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-1.5 dark:border-slate-800">
          <span className="text-slate-500 dark:text-slate-400">Різниця</span>
          <span
            className={`font-medium tabular-nums ${
              diff >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {formatMoney(diff, chartCurrency, 0, true)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 text-[11px] text-slate-500 dark:text-slate-400">
          <span>Внесок / дохід ОВДП</span>
          <span className="tabular-nums">
            +{formatMoney(point.totalContributionUah, 'UAH', 0)} / +
            {formatMoney(point.incomeUah, 'UAH', 0)}
          </span>
        </div>
        {goalPoint && goalPoint.goalOutflowUah > 0 && (
          <div className="flex items-center justify-between gap-4 text-[11px] text-indigo-600 dark:text-indigo-400">
            <span>На ціль у цьому міс.</span>
            <span className="tabular-nums">
              {formatMoney(goalPoint.goalOutflowUah, 'UAH', 0)}
            </span>
          </div>
        )}
        {goalPoint && goalPoint.goalWithdrawalUah > 0 && (
          <div className="flex items-center justify-between gap-4 text-[11px] text-rose-600 dark:text-rose-400">
            <span>Зняття з ОВДП на ціль</span>
            <span className="tabular-nums">
              −{formatMoney(goalPoint.goalWithdrawalUah, 'UAH', 0)}
            </span>
          </div>
        )}
        {point.autoRedirectUah > 0 && (
          <div className="flex items-center justify-between gap-4 text-[11px] text-indigo-600 dark:text-indigo-400">
            <span>У т.ч. автокредит</span>
            <span className="tabular-nums">
              +{formatMoney(point.autoRedirectUah, 'UAH', 0)}
            </span>
          </div>
        )}
        <div className="flex items-center justify-between gap-4 text-[11px] text-slate-500 dark:text-slate-400">
          <span>Прогноз курсу USD</span>
          <span className="tabular-nums">{formatRate(point.usdRate)} ₴/$</span>
        </div>
      </div>
    </div>
  );
}

export function SimulatorPage({ store, displayCurrency }: SimulatorPageProps) {
  const {
    ovdpSummary,
    mortgageLoanSummary,
    autoLoanSummary,
    activeRates,
    settings,
    saveLoan,
    updateSettings,
    runMortgageSimulation,
  } = store;

  const syncedOvdpPotUah = Math.round(ovdpSummary.currentMarketValueUah);

  const [potMode, setPotMode] = useState<'auto' | 'manual'>('auto');
  const [manualPotUah, setManualPotUah] = useState<number>(syncedOvdpPotUah);
  const [monthlyContributionUah, setMonthlyContributionUah] = useState<number>(
    () => settings.simulatorPrefs?.monthlyContributionUah ?? 30_000,
  );
  const [annualYieldPct, setAnnualYieldPct] = useState<number>(12.35);
  const [annualDevaluationPct, setAnnualDevaluationPct] = useState<number>(
    () => settings.simulatorPrefs?.annualDevaluationPct ?? 5,
  );
  const [taxPct, setTaxPct] = useState<number>(0);
  const [redirectAutoLoan, setRedirectAutoLoan] = useState<boolean>(false);
  const [areaSqmInput, setAreaSqmInput] = useState<string>(() =>
    String(mortgageLoanSummary?.loan.areaSqm ?? 61),
  );
  const [plannedGoal, setPlannedGoal] = useState<PlannedGoalPrefs>(() => ({
    ...DEFAULT_PLANNED_GOAL_PREFS,
    ...(settings.simulatorPrefs?.plannedGoal ?? {}),
  }));

  const updatePlannedGoal = (patch: Partial<PlannedGoalPrefs>) => {
    setPlannedGoal((prev) => {
      const next: PlannedGoalPrefs = { ...prev, ...patch };
      void updateSettings({
        simulatorPrefs: {
          ...settings.simulatorPrefs,
          annualDevaluationPct,
          plannedGoal: next,
        },
      });
      return next;
    });
  };

  const [chartCurrency, setChartCurrency] = useState<DisplayCurrency>(displayCurrency);
  const [showYieldMatrix, setShowYieldMatrix] = useState<boolean>(false);
  const [showFxMatrix, setShowFxMatrix] = useState<boolean>(false);

  const effectiveStartPotUah =
    potMode === 'auto' ? syncedOvdpPotUah : Math.max(0, manualPotUah);

  const parsedAreaSqm = Number(areaSqmInput.replace(',', '.'));
  const effectiveAreaSqm =
    Number.isFinite(parsedAreaSqm) && parsedAreaSqm > 0
      ? parsedAreaSqm
      : (mortgageLoanSummary?.loan.areaSqm ?? 61);

  const hasActiveAutoLoan = Boolean(autoLoanSummary?.loan.isActive);

  const simNoRedirect = useMemo(
    () =>
      runMortgageSimulation({
        startPotUah: effectiveStartPotUah,
        monthlyContributionUah,
        annualYieldPct,
        taxPct,
        annualDevaluationPct,
        redirectAutoLoan: false,
        areaSqm: effectiveAreaSqm,
        plannedGoal,
      }),
    [
      runMortgageSimulation,
      effectiveStartPotUah,
      monthlyContributionUah,
      annualYieldPct,
      taxPct,
      annualDevaluationPct,
      effectiveAreaSqm,
      plannedGoal,
    ],
  );

  const simWithRedirect = useMemo(() => {
    if (!hasActiveAutoLoan) {
      return simNoRedirect;
    }
    return runMortgageSimulation({
      startPotUah: effectiveStartPotUah,
      monthlyContributionUah,
      annualYieldPct,
      taxPct,
      annualDevaluationPct,
      redirectAutoLoan: true,
      areaSqm: effectiveAreaSqm,
      plannedGoal,
    });
  }, [
    hasActiveAutoLoan,
    simNoRedirect,
    runMortgageSimulation,
    effectiveStartPotUah,
    monthlyContributionUah,
    annualYieldPct,
    taxPct,
    annualDevaluationPct,
    effectiveAreaSqm,
    plannedGoal,
  ]);

  const sim = redirectAutoLoan && hasActiveAutoLoan ? simWithRedirect : simNoRedirect;

  const redirectImpact = useMemo(() => {
    if (!simNoRedirect || !simWithRedirect || !hasActiveAutoLoan) {
      return null;
    }
    const baseMonths =
      simNoRedirect.crossingPoint?.monthsToCrossing ?? simNoRedirect.series.length;
    const redirMonths =
      simWithRedirect.crossingPoint?.monthsToCrossing ?? simWithRedirect.series.length;
    const monthsSaved = Math.max(0, baseMonths - redirMonths);
    const interestSavedDeltaUah = Math.max(
      0,
      simWithRedirect.savedInterestUah - simNoRedirect.savedInterestUah,
    );
    const interestSavedDeltaUsd = Math.max(
      0,
      simWithRedirect.savedInterestUsd - simNoRedirect.savedInterestUsd,
    );
    return {
      monthsSaved,
      interestSavedDeltaUah,
      interestSavedDeltaUsd,
      monthlyUah: simWithRedirect.autoRedirectMonthlyUah,
      startAfterDate: simWithRedirect.autoRedirectStartAfterDate,
    };
  }, [simNoRedirect, simWithRedirect, hasActiveAutoLoan]);

  const mortgageLoan = mortgageLoanSummary?.loan ?? null;
  const stepUpDateIso = mortgageLoan?.rateStepUpDate ?? '2036-10-01';
  const stepUpLabel = formatMonthYear(stepUpDateIso);
  const stepUpRatePct = mortgageLoan?.rateStepUpPct ?? 10;

  const stepUpReferenceX = useMemo(() => {
    if (!sim || sim.series.length === 0) {
      return null;
    }
    const targetYm = stepUpDateIso.slice(0, 7);
    const exact = sim.series.find((p) => p.dueDate.slice(0, 7) === targetYm);
    if (exact) {
      return exact.dueDate;
    }
    const firstAfter = sim.series.find((p) => p.dueDate >= stepUpDateIso);
    return firstAfter?.dueDate ?? null;
  }, [sim, stepUpDateIso]);

  if (!mortgageLoanSummary || !sim) {
    return (
      <div className="flex min-h-[320px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/70 p-8 text-center dark:border-slate-700 dark:bg-slate-900/50">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
          <Calculator className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-lg font-semibold text-slate-900 dark:text-white">
          Немає іпотечного кредиту для симуляції
        </h2>
        <p className="mt-1.5 max-w-md text-sm text-slate-500 dark:text-slate-400">
          Додайте іпотеку у вкладці «Кредити» або імпортуйте резервну копію в
          налаштуваннях, щоб змоделювати дострокове погашення через ОВДП.
        </p>
      </div>
    );
  }

  const crossing = sim.crossingPoint;
  const crossingBalanceUah = crossing?.remainingBalanceUah ?? 0;
  const crossingBalanceUsd =
    crossing && crossing.usdRate > 0
      ? crossing.remainingBalanceUah / crossing.usdRate
      : 0;

  const interestCoverageCapped = Math.min(100, Math.max(0, sim.interestCoverage12mPct));
  const totalPaymentCoverageCapped = Math.min(
    100,
    Math.max(0, sim.totalPaymentCoverage12mPct),
  );

  const goalComparison = sim.plannedGoalComparison;
  const activeGoalStrategy =
    goalComparison?.strategies[plannedGoal.selectedStrategy] ?? null;
  const activeCashFlowData =
    goalComparison?.cashFlowByStrategy[plannedGoal.selectedStrategy] ?? [];
  const peakCashFlowPoint = useMemo(() => {
    if (activeCashFlowData.length === 0) {
      return null;
    }
    return activeCashFlowData.reduce((best, cur) =>
      cur.totalOutflowUah > best.totalOutflowUah ? cur : best,
    );
  }, [activeCashFlowData]);

  const chartSeries = activeGoalStrategy ? activeGoalStrategy.series : sim.series;
  const chartDebtKey = activeGoalStrategy
    ? chartCurrency === 'UAH'
      ? 'totalDebtUah'
      : 'totalDebtUsd'
    : chartCurrency === 'UAH'
      ? 'remainingBalanceUah'
      : 'remainingBalanceUsd';
  const chartCrossingDate = activeGoalStrategy
    ? activeGoalStrategy.debtFreeDate
    : crossing?.date ?? null;

  const handlePersistAreaSqm = () => {
    if (!mortgageLoan) {
      return;
    }
    const parsed = Number(areaSqmInput.replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 0 && parsed !== mortgageLoan.areaSqm) {
      void saveLoan({ ...mortgageLoan, areaSqm: parsed });
    }
  };

  const handleSwitchPotMode = (mode: 'auto' | 'manual') => {
    if (mode === 'manual' && potMode === 'auto') {
      setManualPotUah(syncedOvdpPotUah);
    }
    setPotMode(mode);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
            Симулятор погашення іпотеки
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            {mortgageLoan?.name ?? 'Іпотека'} • накопичення в ОВДП до перетину із
            залишком боргу
          </p>
        </div>

        {/* Step-up deadline badge */}
        <div
          className={`inline-flex items-center gap-2 self-start rounded-xl border px-3.5 py-2 text-xs font-semibold sm:self-auto ${
            sim.beforeStepUp
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300'
              : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300'
          }`}
        >
          {sim.beforeStepUp ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
          )}
          <span>
            {sim.beforeStepUp ? 'До' : 'Після'} підвищення ставки {stepUpRatePct}% (
            {stepUpLabel})
          </span>
        </div>
      </div>

      {/* Controls Panel */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <div className="grid gap-5 md:grid-cols-2">
          {/* Start Pot (auto-synced with OVDP + manual option) */}
          <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Стартовий портфель ОВДП
              </label>
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs dark:border-slate-700 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => handleSwitchPotMode('auto')}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    potMode === 'auto'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  Авто (ОВДП)
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchPotMode('manual')}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    potMode === 'manual'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  Вручну
                </button>
              </div>
            </div>

            {potMode === 'auto' ? (
              <div className="flex items-baseline justify-between pt-1">
                <span className="text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                  {formatMoney(syncedOvdpPotUah, 'UAH', 0)}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  ≈{' '}
                  {formatMoney(
                    activeRates.usdUah > 0 ? syncedOvdpPotUah / activeRates.usdUah : 0,
                    'USD',
                    0,
                  )}{' '}
                  • синхронізовано з ОВДП
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2 pt-1">
                <div className="relative flex-1">
                  <input
                    type="number"
                    min={0}
                    step={10_000}
                    value={manualPotUah}
                    onChange={(e) =>
                      setManualPotUah(Math.max(0, Number(e.target.value) || 0))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 pr-8 text-sm font-semibold tabular-nums text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                  <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-slate-400">
                    ₴
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setManualPotUah(syncedOvdpPotUah)}
                  title="Підтягнути з портфеля ОВДП"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  ОВДП
                </button>
              </div>
            )}
          </div>

          {/* Tax (0% default for OVDP) */}
          <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Податок на дохід
              </label>
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                ОВДП: 0%
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTaxPct(0)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    taxPct === 0
                      ? 'bg-emerald-600 text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  0% (ОВДП)
                </button>
                <button
                  type="button"
                  onClick={() => setTaxPct(23)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    taxPct === 23
                      ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  23% (Депозит)
                </button>
              </div>
              <span className="text-sm font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                Чиста: {formatPercent(sim.netAnnualYieldPct, 2)}
              </span>
            </div>
          </div>

          {/* Monthly Contribution Slider */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="sim-contrib"
                className="text-sm font-medium text-slate-700 dark:text-slate-200"
              >
                Щомісячне поповнення
              </label>
              <span className="text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                {formatMoney(monthlyContributionUah, 'UAH', 0)}/міс
              </span>
            </div>
            <input
              id="sim-contrib"
              type="range"
              min={0}
              max={100_000}
              step={1_000}
              value={monthlyContributionUah}
              onChange={(e) => setMonthlyContributionUah(Number(e.target.value))}
              className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-emerald-600 dark:bg-slate-700"
            />
            <div className="flex justify-between text-[11px] tabular-nums text-slate-400">
              <span>0 ₴</span>
              <span>25 000 ₴</span>
              <span>50 000 ₴</span>
              <span>75 000 ₴</span>
              <span>100 000 ₴</span>
            </div>
          </div>

          {/* OVDP Annual Yield Slider */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="sim-yield"
                className="text-sm font-medium text-slate-700 dark:text-slate-200"
              >
                Дохідність ОВДП (річних)
              </label>
              <span className="text-sm font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
                {formatPercent(annualYieldPct, 2)}
              </span>
            </div>
            <input
              id="sim-yield"
              type="range"
              min={6}
              max={20}
              step={0.25}
              value={annualYieldPct}
              onChange={(e) => setAnnualYieldPct(Number(e.target.value))}
              className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-indigo-600 dark:bg-slate-700"
            />
            <div className="flex justify-between text-[11px] tabular-nums text-slate-400">
              <span>6%</span>
              <span>10%</span>
              <span>14%</span>
              <span>17%</span>
              <span>20%</span>
            </div>
          </div>

          {/* UAH Devaluation Slider */}
          <div className="space-y-2 md:col-span-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="sim-deval"
                className="text-sm font-medium text-slate-700 dark:text-slate-200"
              >
                Девальвація гривні (прогноз/рік)
              </label>
              <span className="text-sm font-bold tabular-nums text-amber-600 dark:text-amber-400">
                {formatPercent(annualDevaluationPct, 1)} • курс зараз{' '}
                {formatRate(activeRates.usdUah)} ₴/$
              </span>
            </div>
            <input
              id="sim-deval"
              type="range"
              min={0}
              max={20}
              step={0.5}
              value={annualDevaluationPct}
              onChange={(e) => setAnnualDevaluationPct(Number(e.target.value))}
              className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-amber-500 dark:bg-slate-700"
            />
            <div className="flex justify-between text-[11px] tabular-nums text-slate-400">
              <span>0%</span>
              <span>5%</span>
              <span>10%</span>
              <span>15%</span>
              <span>20%</span>
            </div>
          </div>
        </div>

        {/* Prominent Auto-Loan Redirect Toggle */}
        <div
          className={`mt-5 rounded-xl border p-4 transition ${
            redirectAutoLoan && hasActiveAutoLoan
              ? 'border-indigo-300 bg-indigo-50/80 dark:border-indigo-700/70 dark:bg-indigo-950/35'
              : 'border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-950/50'
          }`}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div
                className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  redirectAutoLoan && hasActiveAutoLoan
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                <Car className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">
                    Перенаправити платіж автокредиту після закриття
                  </span>
                  {redirectAutoLoan && hasActiveAutoLoan && redirectImpact && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-semibold text-white shadow-xs">
                      <Sparkles className="h-3 w-3" />−{redirectImpact.monthsSaved} міс.
                      • +{formatMoney(redirectImpact.interestSavedDeltaUah, 'UAH', 0)}{' '}
                      відсотків
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {hasActiveAutoLoan && redirectImpact
                    ? `Після ${
                        redirectImpact.startAfterDate
                          ? formatShortDate(redirectImpact.startAfterDate)
                          : 'закриття автокредиту'
                      } додавати +${formatMoney(
                        redirectImpact.monthlyUah,
                        'UAH',
                        0,
                      )}/міс у портфель ОВДП.`
                    : 'Активний автокредит не знайдено — додайте його у вкладці «Кредити».'}
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={redirectAutoLoan && hasActiveAutoLoan}
              disabled={!hasActiveAutoLoan}
              onClick={() => setRedirectAutoLoan((prev) => !prev)}
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition focus:outline-none disabled:cursor-not-allowed disabled:opacity-40 ${
                redirectAutoLoan && hasActiveAutoLoan
                  ? 'bg-indigo-600'
                  : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                  redirectAutoLoan && hasActiveAutoLoan
                    ? 'translate-x-6'
                    : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>
      </section>

      {/* 4-Strategy "What-If" Major Goal / Renovation Planner */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div
              className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                plannedGoal.enabled
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <Wrench className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Планована ціль / Ремонт (What-If)
                </h2>
                {plannedGoal.enabled && goalComparison && (
                  <span className="rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                    ≈ {formatMoney(goalComparison.goalUahAtTargetDate, 'UAH', 0)} у{' '}
                    {formatMonthYear(goalComparison.targetMonthDueDate)} (@{' '}
                    {formatRate(goalComparison.fxRateAtTargetDate)} ₴/$)
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Порівняння 4 стратегій фінансування без змін у реальному портфелі та кредитах
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={plannedGoal.enabled}
            onClick={() => updatePlannedGoal({ enabled: !plannedGoal.enabled })}
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition focus:outline-none ${
              plannedGoal.enabled
                ? 'bg-emerald-600'
                : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                plannedGoal.enabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {plannedGoal.enabled && (
          <div className="mt-4 space-y-4 border-t border-slate-100 pt-4 dark:border-slate-800">
            {/* Goal Inputs */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="block">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Назва цілі
                </span>
                <input
                  type="text"
                  value={plannedGoal.name}
                  onChange={(e) => updatePlannedGoal({ name: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Сума цілі
                </span>
                <div className="mt-1 flex gap-1.5">
                  <input
                    type="number"
                    min={100}
                    step={500}
                    value={plannedGoal.amount}
                    onChange={(e) =>
                      updatePlannedGoal({
                        amount: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold tabular-nums text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  <select
                    value={plannedGoal.currency}
                    onChange={(e) =>
                      updatePlannedGoal({
                        currency: e.target.value as 'USD' | 'UAH',
                      })
                    }
                    className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="USD">$</option>
                    <option value="UAH">₴</option>
                  </select>
                </div>
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Цільова дата (місяць)
                </span>
                <input
                  type="month"
                  value={plannedGoal.targetDate}
                  onChange={(e) =>
                    updatePlannedGoal({ targetDate: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Активна стратегія на графіку
                </span>
                <select
                  value={plannedGoal.selectedStrategy}
                  onChange={(e) =>
                    updatePlannedGoal({
                      selectedStrategy: e.target.value as PlannedGoalStrategy,
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="WITHDRAW_OVDP">Зняти з ОВДП у дату X</option>
                  <option value="SAVE_USD">Збирати окремо в $</option>
                  <option value="SAVE_UAH">Збирати в ₴ під 0%</option>
                  <option value="LOAN">Кредит у дату X</option>
                </select>
              </label>
            </div>

            {/* Loan Strategy Parameters */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Параметри стратегії «Кредит у дату X»
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                <label className="block">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Валюта кредиту
                  </span>
                  <select
                    value={plannedGoal.loanCurrency}
                    onChange={(e) =>
                      updatePlannedGoal({
                        loanCurrency: e.target.value as LoanCurrency,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  >
                    <option value="UAH">UAH (₴)</option>
                    <option value="USD">USD ($)</option>
                  </select>
                </label>

                <label className="block">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Термін (міс.)
                  </span>
                  <input
                    type="number"
                    min={3}
                    max={120}
                    value={plannedGoal.termMonths}
                    onChange={(e) =>
                      updatePlannedGoal({
                        termMonths: Math.max(1, Number(e.target.value) || 24),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </label>

                <label className="block">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Ставка (%/рік)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={0.5}
                    value={plannedGoal.annualRatePct}
                    onChange={(e) =>
                      updatePlannedGoal({
                        annualRatePct: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </label>

                <label className="block">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Комісія (%/міс)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    step={0.1}
                    value={plannedGoal.monthlyFeePct}
                    onChange={(e) =>
                      updatePlannedGoal({
                        monthlyFeePct: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </label>

                <label className="block">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Графік
                  </span>
                  <select
                    value={plannedGoal.scheduleType}
                    onChange={(e) =>
                      updatePlannedGoal({
                        scheduleType: e.target.value as 'ANNUITY' | 'CLASSIC',
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  >
                    <option value="ANNUITY">Ануїтет</option>
                    <option value="CLASSIC">Класичний</option>
                  </select>
                </label>
              </div>
            </div>

            {/* 4-Row Strategy Comparison Table */}
            {goalComparison && (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full min-w-[560px] border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold">Стратегія</th>
                      <th className="px-3.5 py-2.5 font-semibold">
                        Свобода від УСІХ боргів
                      </th>
                      <th className="px-3.5 py-2.5 font-semibold">
                        Переплата / Дефіцит
                      </th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">
                        Вердикт
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {goalComparison.orderedStrategies.map((row) => {
                      const isSelected =
                        plannedGoal.selectedStrategy === row.strategy;
                      return (
                        <tr
                          key={row.strategy}
                          onClick={() =>
                            updatePlannedGoal({ selectedStrategy: row.strategy })
                          }
                          className={`cursor-pointer transition ${
                            isSelected
                              ? 'bg-emerald-500/8 dark:bg-emerald-500/12'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="px-3.5 py-3">
                            <div className="flex items-center gap-2">
                              <span
                                className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                                  isSelected
                                    ? 'bg-emerald-600 ring-2 ring-emerald-500/30'
                                    : 'bg-slate-300 dark:bg-slate-600'
                                }`}
                              />
                              <span className="font-semibold text-slate-900 dark:text-white">
                                {row.label}
                              </span>
                            </div>
                            {row.monthlyGoalBurdenUah > 0 && (
                              <div className="mt-0.5 pl-4.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                ~{formatMoney(row.monthlyGoalBurdenUah, 'UAH', 0)}/міс
                              </div>
                            )}
                          </td>

                          <td className="px-3.5 py-3 tabular-nums">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {row.debtFreeDate
                                ? formatShortDate(row.debtFreeDate)
                                : 'Не перекривається'}
                            </div>
                            {row.deltaMonthsVsBaseline !== null && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {row.deltaMonthsVsBaseline >= 0
                                  ? `+${row.deltaMonthsVsBaseline}`
                                  : row.deltaMonthsVsBaseline}{' '}
                                міс. vs базовий
                              </div>
                            )}
                          </td>

                          <td className="px-3.5 py-3 tabular-nums">
                            {row.loanOverpaymentUah > 0 && (
                              <div className="font-medium text-rose-600 dark:text-rose-400">
                                Переплата:{' '}
                                {formatMoney(row.loanOverpaymentUah, 'UAH', 0)}
                              </div>
                            )}
                            {row.extraBudgetShortfallUah > 0 && (
                              <div className="font-medium text-amber-600 dark:text-amber-400">
                                Дефіцит бюджету:{' '}
                                {formatMoney(row.extraBudgetShortfallUah, 'UAH', 0)}
                              </div>
                            )}
                            {row.loanOverpaymentUah === 0 &&
                              row.extraBudgetShortfallUah === 0 && (
                                <span className="text-slate-500 dark:text-slate-400">
                                  Без переплат і дефіциту
                                </span>
                              )}
                          </td>

                          <td className="px-3.5 py-3 text-right">
                            {row.isOptimal ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-xs">
                                <Trophy className="h-3 w-3" />
                                Найвигідніше за поточним курсом/ставкою
                              </span>
                            ) : (
                              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                                Залишок:{' '}
                                {formatMoney(row.netSurplusAtFreedomUah, 'UAH', 0, true)}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* KPI Strip */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {/* 1. Payoff Date */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Дата закриття іпотеки</span>
            <Landmark className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {crossing ? formatShortDate(crossing.date) : 'Не перекривається'}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {crossing
              ? `Через ${formatDurationUk(crossing.monthsToCrossing)} (${crossing.monthsToCrossing} міс.)`
              : 'Збільште поповнення або дохідність ОВДП'}
          </div>
        </div>

        {/* 2. Remaining balance at crossing */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Залишок на закриття</span>
            <ArrowRightLeft className="h-4 w-4 text-rose-500" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {crossing ? formatMoney(crossingBalanceUah, 'UAH', 0) : '—'}
          </div>
          <div className="mt-1 text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {crossing
              ? `${formatMoney(crossingBalanceUsd, 'USD', 0)} за курсом ${formatRate(crossing.usdRate)} ₴/$`
              : 'Немає точки перетину'}
          </div>
        </div>

        {/* 3. Saved Interest */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Зекономлені відсотки</span>
            <TrendingDown className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatMoney(sim.savedInterestUah, 'UAH', 0)}
          </div>
          <div className="mt-1 text-xs tabular-nums text-slate-500 dark:text-slate-400">
            ≈ {formatMoney(sim.savedInterestUsd, 'USD', 0)} зекономлено до кінця строку
          </div>
        </div>

        {/* 4. Rate Step-Up Status */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Дедлайн пільгової ставки</span>
            <ShieldCheck
              className={`h-4 w-4 ${
                sim.beforeStepUp ? 'text-emerald-500' : 'text-amber-500'
              }`}
            />
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span
              className={`inline-flex items-center rounded-lg px-2.5 py-1 text-xs font-bold ${
                sim.beforeStepUp
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
              }`}
            >
              {sim.beforeStepUp ? 'Встигаєте' : 'Не встигаєте'}
            </span>
            <span className="text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
              {stepUpRatePct}% ({stepUpLabel})
            </span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            {sim.beforeStepUp
              ? 'Закриття до підвищення ставки до 10%'
              : 'Перетин після підвищення ставки або відсутній'}
          </div>
        </div>

        {/* 5. 0% Mortgage Milestone (Interest Coverage) */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>0% іпотека (покриття відсотків)</span>
            <Percent className="h-4 w-4 text-indigo-500" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {formatMoney(sim.fullCoverageCapitalUah, 'UAH', 0)}
            </span>
            <span className="text-xs font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
              {formatPercent(sim.interestCoverage12mPct, 1)}
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-indigo-500 transition-all"
              style={{ width: `${interestCoverageCapped}%` }}
            />
          </div>
          <div className="mt-1.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {sim.remainingForInterestCoverageUah > 0
              ? `Ще потрібно ${formatMoney(sim.remainingForInterestCoverageUah, 'UAH', 0)} (≈ ${formatMoney(sim.remainingForInterestCoverageUsd, 'USD', 0)})`
              : 'Відсотки іпотеки повністю перекриті доходом ОВДП'}
          </div>
        </div>

        {/* 6. Self-Paying Mortgage Milestone (100% of Payment: Principal + Interest) */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Самоокупна іпотека (100% платежу)</span>
            <TrendingUp className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {formatMoney(sim.selfPayingCapitalUah, 'UAH', 0)}
            </span>
            <span className="text-xs font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
              {formatPercent(sim.totalPaymentCoverage12mPct, 1)}
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${totalPaymentCoverageCapped}%` }}
            />
          </div>
          <div className="mt-1.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {sim.remainingForSelfPayingUah > 0
              ? `Ще потрібно ${formatMoney(sim.remainingForSelfPayingUah, 'UAH', 0)} (≈ ${formatMoney(sim.remainingForSelfPayingUsd, 'USD', 0)})`
              : 'Дохід ОВДП повністю покриває тіло + відсотки'}
          </div>
        </div>
      </section>

      {/* Arbitrage KPI Badge: ОВДП vs Дострокове в тіло єОселі */}
      <section
        className={`rounded-2xl border p-4 shadow-sm ${
          sim.arbitrage.ovdpWins
            ? 'border-emerald-500/35 bg-emerald-500/8 dark:bg-emerald-500/10'
            : 'border-sky-500/35 bg-sky-500/8 dark:bg-sky-500/10'
        }`}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <div
              className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                sim.arbitrage.ovdpWins
                  ? 'bg-emerald-600 text-white'
                  : 'bg-sky-600 text-white'
              }`}
            >
              <ArrowRightLeft className="h-4 w-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Арбітраж (ОВДП vs Дострокове)
                </h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    sim.arbitrage.ovdpWins
                      ? 'bg-emerald-600/15 text-emerald-800 dark:text-emerald-300'
                      : 'bg-sky-600/15 text-sky-800 dark:text-sky-300'
                  }`}
                >
                  {sim.arbitrage.ovdpWins
                    ? `ОВДП вигідніше (${formatPercent(sim.netAnnualYieldPct, 1)} vs ${formatPercent(sim.arbitrage.effectiveMortgageRatePct, 1)})`
                    : `Дострокове вигідніше (${formatPercent(sim.arbitrage.effectiveMortgageRatePct, 1)} vs ${formatPercent(sim.netAnnualYieldPct, 1)})`}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                Закриття ОВДП:{' '}
                <strong>
                  {sim.arbitrage.ovdpPayoffDate
                    ? formatShortDate(sim.arbitrage.ovdpPayoffDate)
                    : '—'}
                </strong>{' '}
                vs Дострокове в тіло:{' '}
                <strong>
                  {sim.arbitrage.directPayoffDate
                    ? formatShortDate(sim.arbitrage.directPayoffDate)
                    : '—'}
                </strong>
                {sim.arbitrage.monthsAdvantage !== 0 && (
                  <span className="ml-1.5 font-semibold">
                    (
                    {sim.arbitrage.monthsAdvantage > 0
                      ? `ОВДП швидше на ${sim.arbitrage.monthsAdvantage} міс.`
                      : `Дострокове швидше на ${Math.abs(sim.arbitrage.monthsAdvantage)} міс.`}
                    )
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-baseline gap-2 self-start rounded-xl bg-white/85 px-3.5 py-2 shadow-xs dark:bg-slate-900/80 sm:self-auto">
            <div className="text-right tabular-nums">
              <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Чиста вигода ОВДП
              </div>
              <div
                className={`text-lg font-bold ${
                  sim.arbitrage.netAdvantageUah >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-sky-600 dark:text-sky-400'
                }`}
              >
                {formatMoney(sim.arbitrage.netAdvantageUah, 'UAH', 0, true)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                ≈ {formatMoney(sim.arbitrage.netAdvantageUsd, 'USD', 0, true)}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Mortgage USD Breakeven & Effective $/m² Block */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <Home className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Доларова беззбитковість іпотеки ($/м²)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Ціна купівлі:{' '}
                <strong className="text-slate-700 dark:text-slate-200">
                  {formatMoney(sim.usdBreakeven.purchasePricePerSqmUsd, 'USD', 0)}/м²
                </strong>{' '}
                (внесок {formatMoney(sim.usdBreakeven.downPaymentUsd, 'USD', 0)} + тіло{' '}
                {formatMoney(sim.usdBreakeven.principalUsdAtPurchase, 'USD', 0)})
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 self-start rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-1.5 text-xs font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300 sm:self-auto">
            <span>Площа:</span>
            <input
              type="number"
              step="0.1"
              min="1"
              value={areaSqmInput}
              onChange={(e) => setAreaSqmInput(e.target.value)}
              onBlur={handlePersistAreaSqm}
              className="w-16 rounded-md border border-slate-300 bg-white px-2 py-0.5 text-right text-xs font-semibold tabular-nums text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-600 dark:bg-slate-900 dark:text-white"
            />
            <span>м²</span>
          </label>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {(
            [
              {
                key: 'fullTerm',
                title: 'Повний строк (20 років)',
                badge: `${annualDevaluationPct}%/рік девальвація`,
                data: sim.usdBreakeven.fullTerm,
              },
              {
                key: 'earlyPayoff',
                title: 'Раннє закриття з ОВДП',
                badge: crossing
                  ? `Закриття ${formatShortDate(crossing.date)}`
                  : 'Без перетину (як повний строк)',
                data: sim.usdBreakeven.earlyPayoff,
              },
            ] as const
          ).map(({ key, title, badge, data }) => {
            const isCheaperOrEqual = data.deltaPricePerSqmUsd <= 0;
            return (
              <div
                key={key}
                className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">
                    {title}
                  </span>
                  <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {badge}
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2.5">
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Ефективна $/м²
                    </div>
                    <div className="mt-0.5 text-base font-bold tabular-nums text-slate-900 dark:text-white">
                      {formatMoney(data.effectivePricePerSqmUsd, 'USD', 0)}
                    </div>
                    <div
                      className={`text-[11px] font-semibold tabular-nums ${
                        isCheaperOrEqual
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {formatMoney(data.deltaPricePerSqmUsd, 'USD', 0, true)}/м²
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Курс беззбитк.
                    </div>
                    <div className="mt-0.5 text-base font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
                      {formatRate(data.avgBreakevenUsdRate)}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      ₴/$ середній
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Беззбитк. девал.
                    </div>
                    <div className="mt-0.5 text-base font-bold tabular-nums text-amber-600 dark:text-amber-400">
                      {formatPercent(data.breakevenAnnualDevaluationPct, 2)}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      %/рік
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Dual-Line Chart */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {activeGoalStrategy
                ? `Усі борги vs ОВДП (${activeGoalStrategy.label})`
                : 'Залишок іпотеки vs Портфель ОВДП'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {activeGoalStrategy
                ? `Активна стратегія для цілі «${goalComparison?.goalName}» — клікніть будь-який рядок таблиці вище, щоб змінити криву`
                : 'Перетин ліній показує момент, коли капітал ОВДП повністю закриває борг'}
            </p>
          </div>

          <div className="inline-flex self-start rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800 sm:self-auto">
            <button
              type="button"
              onClick={() => setChartCurrency('UAH')}
              className={`rounded-lg px-3 py-1.5 transition ${
                chartCurrency === 'UAH'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              ₴ Гривня
            </button>
            <button
              type="button"
              onClick={() => setChartCurrency('USD')}
              className={`rounded-lg px-3 py-1.5 transition ${
                chartCurrency === 'USD'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              $ Долар
            </button>
          </div>
        </div>

        <div className="h-[320px] w-full min-w-0 max-w-full sm:h-[360px]">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={chartSeries}
              margin={{ top: 18, right: 16, left: 4, bottom: 8 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800"
              />
              <XAxis
                dataKey="dueDate"
                tickFormatter={(val: string) => val.slice(0, 4)}
                minTickGap={32}
                tick={{ fontSize: 11, fill: '#94a3b8' }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tickFormatter={(val: number) => formatCompactMoney(val, chartCurrency)}
                width={76}
                tick={{ fontSize: 11, fill: '#94a3b8' }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                content={<SimulatorChartTooltip chartCurrency={chartCurrency} />}
              />

              {goalComparison && (
                <ReferenceLine
                  x={goalComparison.targetMonthDueDate}
                  stroke="#6366f1"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  label={{
                    value: `Ціль ${formatMonthYear(goalComparison.targetMonthDueDate)}`,
                    position: 'insideBottomRight',
                    fill: '#6366f1',
                    fontSize: 11,
                    fontWeight: 600,
                  }}
                />
              )}

              {chartCrossingDate && (
                <ReferenceLine
                  x={chartCrossingDate}
                  stroke="#10b981"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  label={{
                    value: `Свобода ${formatMonthYear(chartCrossingDate)}`,
                    position: 'insideTopLeft',
                    fill: '#10b981',
                    fontSize: 11,
                    fontWeight: 600,
                  }}
                />
              )}

              {stepUpReferenceX && (
                <ReferenceLine
                  x={stepUpReferenceX}
                  stroke="#f59e0b"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  label={{
                    value: `Ставка ${stepUpRatePct}% (${stepUpLabel})`,
                    position: 'insideTopRight',
                    fill: '#f59e0b',
                    fontSize: 11,
                    fontWeight: 600,
                  }}
                />
              )}

              <Line
                type="monotone"
                dataKey={chartDebtKey}
                name={activeGoalStrategy ? 'Усі борги' : 'Залишок іпотеки'}
                stroke="#f43f5e"
                strokeWidth={2.5}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey={chartCurrency === 'UAH' ? 'potUah' : 'potUsd'}
                name="Портфель ОВДП"
                stroke="#10b981"
                strokeWidth={2.5}
                dot={false}
                isAnimationActive={false}
              />
              {!activeGoalStrategy && (
                <Line
                  type="monotone"
                  dataKey={
                    chartCurrency === 'UAH'
                      ? 'directPrepayBalanceUah'
                      : 'directPrepayBalanceUsd'
                  }
                  name="Дострокове в тіло єОселі"
                  stroke="#0ea5e9"
                  strokeWidth={2}
                  strokeDasharray="6 3"
                  dot={false}
                  isAnimationActive={false}
                />
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>

        {/* Chart Legend */}
        <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
            {activeGoalStrategy ? 'Усі борги (іпотека + ціль)' : 'Залишок іпотеки'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
            Портфель ОВДП
          </span>
          {!activeGoalStrategy && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 border-t-2 border-dashed border-sky-500" />
              Дострокове в тіло єОселі
            </span>
          )}
          {goalComparison && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 border-t-2 border-dashed border-indigo-500" />
              Дата цілі ({formatMonthYear(goalComparison.targetMonthDueDate)})
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 border-t-2 border-dashed border-amber-500" />
            Підвищення ставки ({stepUpLabel})
          </span>
        </div>
      </section>

      {/* Monthly Cash-Flow Load Stacked Bar Chart (36-48 months) */}
      {plannedGoal.enabled && activeGoalStrategy && activeCashFlowData.length > 0 && (
        <section className="min-w-0 max-w-full rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Щомісячне навантаження на бюджет ({activeCashFlowData.length} міс.)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                єОселя + Автокредит + Відкладання / Кредит на ціль ({activeGoalStrategy.label})
              </p>
            </div>
            {peakCashFlowPoint && (
              <span className="inline-flex items-center gap-1.5 self-start rounded-xl bg-amber-500/12 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 tabular-nums sm:self-auto">
                Пік: {formatMoney(peakCashFlowPoint.totalOutflowUah, 'UAH', 0)}/міс (
                {peakCashFlowPoint.monthLabel})
              </span>
            )}
          </div>

          <div className="h-[280px] w-full min-w-0 max-w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={activeCashFlowData}
                margin={{ top: 10, right: 12, left: 4, bottom: 4 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="currentColor"
                  className="text-slate-200 dark:text-slate-800"
                />
                <XAxis
                  dataKey="monthLabel"
                  minTickGap={24}
                  tick={{ fontSize: 11, fill: '#94a3b8' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v: number) => formatCompactMoney(v, 'UAH')}
                  width={72}
                  tick={{ fontSize: 11, fill: '#94a3b8' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value, name) => [
                    formatMoney(Number(value ?? 0), 'UAH', 0),
                    String(name),
                  ]}
                  contentStyle={{
                    backgroundColor: 'rgba(15, 23, 42, 0.94)',
                    border: '1px solid rgba(51, 65, 85, 0.8)',
                    borderRadius: '12px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar
                  dataKey="mortgagePaymentUah"
                  stackId="cf"
                  name="єОселя"
                  fill="#f43f5e"
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="autoLoanPaymentUah"
                  stackId="cf"
                  name={autoLoanSummary?.loan.name ?? 'Автокредит'}
                  fill="#f59e0b"
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="goalOutflowUah"
                  stackId="cf"
                  name="Ціль (відкладання / кредит)"
                  fill="#6366f1"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Collapsible Sensitivity Matrices */}
      <div className="space-y-4">
        {/* Matrix 1: Yield x Contribution */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setShowYieldMatrix((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-3.5 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/50 sm:px-5"
          >
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Матриця чутливості: Дохідність × Поповнення
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Дати повного закриття іпотеки залежно від ставки ОВДП та щомісячного
                внеску
              </p>
            </div>
            {showYieldMatrix ? (
              <ChevronUp className="h-5 w-5 shrink-0 text-slate-400" />
            ) : (
              <ChevronDown className="h-5 w-5 shrink-0 text-slate-400" />
            )}
          </button>

          {showYieldMatrix && (
            <div className="border-t border-slate-200 p-4 dark:border-slate-800 sm:p-5">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800">
                      <th className="px-2.5 py-2 text-left font-semibold text-slate-500 dark:text-slate-400">
                        Дохідність \ Внесок
                      </th>
                      {sim.sensitivityMatrix.contributions.map((contrib) => (
                        <th
                          key={contrib}
                          className={`px-2.5 py-2 text-center font-semibold tabular-nums ${
                            Math.abs(contrib - monthlyContributionUah) < 1
                              ? 'text-indigo-600 dark:text-indigo-400'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {formatNumber(contrib, 0)} ₴
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {sim.sensitivityMatrix.rows.map((row, rIdx) => {
                      const yPct = sim.sensitivityMatrix.yields[rIdx] ?? 0;
                      const isCurrentYield = Math.abs(yPct - annualYieldPct) < 0.01;
                      return (
                        <tr key={yPct}>
                          <td
                            className={`px-2.5 py-2.5 font-semibold tabular-nums ${
                              isCurrentYield
                                ? 'text-indigo-600 dark:text-indigo-400'
                                : 'text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {formatPercent(yPct, 1)}
                          </td>
                          {row.map((cell) => {
                            const isCurrent =
                              isCurrentYield &&
                              Math.abs(
                                cell.monthlyContributionUah - monthlyContributionUah,
                              ) < 1;
                            const badgeTone = !cell.crossingDate
                              ? 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                              : cell.beforeStepUp
                                ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-500/15 text-amber-800 dark:text-amber-300';
                            return (
                              <td
                                key={`${cell.annualYieldPct}-${cell.monthlyContributionUah}`}
                                className="px-1.5 py-1.5 text-center"
                              >
                                <div
                                  className={`rounded-lg px-2 py-1.5 tabular-nums ${badgeTone} ${
                                    isCurrent
                                      ? 'ring-2 ring-indigo-500 dark:ring-indigo-400'
                                      : ''
                                  }`}
                                >
                                  <div className="font-semibold">
                                    {cell.crossingDate
                                      ? formatMonthYear(cell.crossingDate)
                                      : '—'}
                                  </div>
                                  <div className="text-[10px] opacity-80">
                                    {cell.monthsToCrossing
                                      ? `${cell.monthsToCrossing} міс.`
                                      : 'не перекрито'}
                                  </div>
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded bg-emerald-500/30" />
                  До підвищення ставки ({stepUpLabel})
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded bg-amber-500/30" />
                  Після підвищення ставки
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded ring-2 ring-indigo-500" />
                  Поточний сценарій
                </span>
              </div>
            </div>
          )}
        </section>

        {/* Matrix 2: Devaluation -> Mortgage cost in USD */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setShowFxMatrix((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-3.5 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/50 sm:px-5"
          >
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Девальвація → Вартість іпотеки в $
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Як щорічне знецінення гривні зменшує реальну вартість залишку іпотеки в
                доларах
              </p>
            </div>
            {showFxMatrix ? (
              <ChevronUp className="h-5 w-5 shrink-0 text-slate-400" />
            ) : (
              <ChevronDown className="h-5 w-5 shrink-0 text-slate-400" />
            )}
          </button>

          {showFxMatrix && (
            <div className="border-t border-slate-200 p-4 dark:border-slate-800 sm:p-5">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <th className="px-2.5 py-2 text-left font-semibold">
                        Девальвація/рік
                      </th>
                      <th className="px-2.5 py-2 text-right font-semibold">
                        Курс на закриття
                      </th>
                      <th className="px-2.5 py-2 text-center font-semibold">
                        Дата закриття
                      </th>
                      <th className="px-2.5 py-2 text-right font-semibold">
                        Усі залишкові платежі ($)
                      </th>
                      <th className="px-2.5 py-2 text-right font-semibold">
                        Портфель на закриття ($)
                      </th>
                      <th className="px-2.5 py-2 text-right font-semibold">
                        Економія відсотків ($)
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {sim.fxSensitivityTable.map((row) => {
                      const isCurrent =
                        Math.abs(row.annualDevaluationPct - annualDevaluationPct) <
                        0.01;
                      return (
                        <tr
                          key={row.annualDevaluationPct}
                          className={
                            isCurrent
                              ? 'bg-indigo-50/70 font-semibold dark:bg-indigo-950/30'
                              : ''
                          }
                        >
                          <td className="px-2.5 py-2.5 tabular-nums text-slate-900 dark:text-white">
                            {formatPercent(row.annualDevaluationPct, 0)}
                            {isCurrent && (
                              <span className="ml-1.5 rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] text-white">
                                зараз
                              </span>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-300">
                            {formatRate(row.projectedUsdRateAtCrossing)} ₴/$
                          </td>
                          <td className="px-2.5 py-2.5 text-center tabular-nums text-slate-700 dark:text-slate-300">
                            {row.crossingDate ? formatMonthYear(row.crossingDate) : '—'}
                          </td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums text-rose-600 dark:text-rose-400">
                            {formatMoney(row.remainingMortgageTotalUsd, 'USD', 0)}
                          </td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums text-slate-900 dark:text-white">
                            {formatMoney(row.potAtCrossingUsd, 'USD', 0)}
                          </td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums text-emerald-600 dark:text-emerald-400">
                            {formatMoney(row.savedInterestUsd, 'USD', 0)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
