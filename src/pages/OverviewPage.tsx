import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  CalendarClock,
  Camera,
  Check,
  CreditCard,
  Landmark,
  Repeat,
  Shield,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { FinanceStore } from '../hooks/useFinanceStore';
import type { OvdpPayoutKey } from '../types/finance';
import { calcRunwayMetrics } from '../utils/budgetCalc';
import {
  formatCompactMoney,
  formatMoney,
  formatPercent,
  formatShortDate,
  type DisplayCurrency,
} from '../utils/format';
import { getTodayIsoDate } from '../utils/loanCalc';
import { daysBetweenIsoDates } from '../utils/portfolioCalc';
import { OvdpPurchaseModal, type PurchaseDraft } from './OvdpPage';

export interface OverviewPageProps {
  store: FinanceStore;
  displayCurrency: DisplayCurrency;
}

interface UpcomingEvent {
  id: string;
  date: string;
  daysUntil: number;
  kind: 'OVDP_COUPON' | 'OVDP_REDEMPTION' | 'LOAN_PAYMENT';
  title: string;
  subtitle: string;
  direction: 'inflow' | 'outflow';
  amountUah: number;
  amountUsd: number;
  loanPaymentId?: string;
  ovdpPayoutKey?: OvdpPayoutKey;
  ovdpIsin?: string;
}

export function OverviewPage({ store, displayCurrency }: OverviewPageProps) {
  const {
    isLoading,
    activeRates,
    netWorthSummary,
    cashSummary,
    stockSummary,
    ovdpSummary,
    ovdpIssues,
    ovdpPayoutOverrides,
    physicalAssetsSummary,
    loanSummaries,
    bankTransactions,
    netWorthSnapshots,
    recordTodayNetWorthSnapshot,
    markLoanPaymentPaid,
    saveOvdpPayoutOverride,
  } = store;

  const [isSnapshotting, setIsSnapshotting] = useState(false);
  const [snapshotNotice, setSnapshotNotice] = useState<string | null>(null);
  const [busyEventId, setBusyEventId] = useState<string | null>(null);
  const [eventNotice, setEventNotice] = useState<string | null>(null);
  const [reinvestDraft, setReinvestDraft] = useState<PurchaseDraft | null>(null);
  const autoSnapshotCheckedRef = useRef(false);

  const today = useMemo(() => getTodayIsoDate(), []);

  // Auto-snapshot on the 1st of the month if not yet captured today and data exists
  useEffect(() => {
    if (isLoading || autoSnapshotCheckedRef.current) {
      return;
    }
    autoSnapshotCheckedRef.current = true;

    if (!today.endsWith('-01')) {
      return;
    }
    const hasTodaySnapshot = netWorthSnapshots.some((s) => s.date === today);
    const hasAnyData =
      netWorthSummary.totalAssetsUah > 0 || netWorthSummary.totalDebtUah > 0;

    if (!hasTodaySnapshot && hasAnyData) {
      void recordTodayNetWorthSnapshot();
    }
  }, [
    isLoading,
    today,
    netWorthSnapshots,
    netWorthSummary.totalAssetsUah,
    netWorthSummary.totalDebtUah,
    recordTodayNetWorthSnapshot,
  ]);

  const handleManualSnapshot = async () => {
    setIsSnapshotting(true);
    setSnapshotNotice(null);
    try {
      await recordTodayNetWorthSnapshot();
      setSnapshotNotice(`Знімок за ${formatShortDate(today)} збережено`);
    } finally {
      setIsSnapshotting(false);
    }
  };

  const pickVal = (uah: number, usd: number) =>
    displayCurrency === 'UAH' ? uah : usd;

  const secondaryCurrency: DisplayCurrency =
    displayCurrency === 'UAH' ? 'USD' : 'UAH';

  const heroPrimary = pickVal(
    netWorthSummary.netWorthUah,
    netWorthSummary.netWorthUsd,
  );
  const heroSecondary =
    displayCurrency === 'UAH'
      ? netWorthSummary.netWorthUsd
      : netWorthSummary.netWorthUah;

  const liquidPrimary = pickVal(
    netWorthSummary.liquidAssetsUah,
    netWorthSummary.liquidAssetsUsd,
  );
  const liquidSecondary =
    displayCurrency === 'UAH'
      ? netWorthSummary.liquidAssetsUsd
      : netWorthSummary.liquidAssetsUah;

  const totalCombined =
    netWorthSummary.totalAssetsUah + netWorthSummary.totalDebtUah;
  const assetsSharePct =
    totalCombined > 0
      ? (netWorthSummary.totalAssetsUah / totalCombined) * 100
      : 100;
  const debtSharePct = totalCombined > 0 ? 100 - assetsSharePct : 0;

  // Overall loan progress across active loans
  const loanProgress = useMemo(() => {
    const activeLoans = loanSummaries.filter((s) => s.loan.isActive);
    const totalPrincipal = activeLoans.reduce(
      (sum, s) => sum + s.principalUahConverted,
      0,
    );
    const paidPrincipal = activeLoans.reduce(
      (sum, s) => sum + s.paidPrincipalUah,
      0,
    );
    const remainingPrincipal = activeLoans.reduce(
      (sum, s) => sum + s.remainingPrincipalUah,
      0,
    );
    const pct = totalPrincipal > 0 ? (paidPrincipal / totalPrincipal) * 100 : 0;
    return {
      activeCount: activeLoans.length,
      totalPrincipal,
      paidPrincipal,
      remainingPrincipal,
      remainingUsd:
        activeRates.usdUah > 0 ? remainingPrincipal / activeRates.usdUah : 0,
      pct,
    };
  }, [loanSummaries, activeRates.usdUah]);

  // Emergency Runway (months of expenses covered by Cash & Cash + OVDP)
  const runway = useMemo(() => {
    const activeLoanMonthlyUah = loanSummaries
      .filter((s) => s.loan.isActive)
      .reduce((sum, s) => {
        const nextUnpaid = s.rows.find((r) => !r.payment.isPaid);
        return sum + (nextUnpaid?.effectiveTotalPaymentUah ?? 0);
      }, 0);

    return calcRunwayMetrics({
      bankTransactions,
      cashUah: netWorthSummary.cashUah,
      ovdpUah: netWorthSummary.ovdpUah,
      activeLoanMonthlyUah,
      asOfDate: today,
    });
  }, [
    bankTransactions,
    netWorthSummary.cashUah,
    netWorthSummary.ovdpUah,
    loanSummaries,
    today,
  ]);

  const handleQuickPayLoan = async (ev: UpcomingEvent) => {
    if (!ev.loanPaymentId) {
      return;
    }
    setBusyEventId(ev.id);
    setEventNotice(null);
    try {
      await markLoanPaymentPaid(ev.loanPaymentId, true, activeRates.usdUah);
      setEventNotice(`Позначено як сплачений: ${ev.title} (${ev.subtitle})`);
    } finally {
      setBusyEventId(null);
    }
  };

  const handleQuickConfirmOvdp = async (ev: UpcomingEvent) => {
    if (!ev.ovdpPayoutKey) {
      return;
    }
    setBusyEventId(ev.id);
    setEventNotice(null);
    try {
      const existing = ovdpPayoutOverrides.find(
        (ov) => ov.key === ev.ovdpPayoutKey,
      );
      await saveOvdpPayoutOverride({
        key: ev.ovdpPayoutKey,
        qtyOverride: existing?.qtyOverride,
        actualUsdRate: existing?.actualUsdRate ?? activeRates.usdUah,
        receivedConfirmed: true,
        ...(existing?.withdrawnUah !== undefined
          ? { withdrawnUah: existing.withdrawnUah }
          : {}),
      });
      setEventNotice(`Виплату підтверджено: ${ev.title}`);

      const futureIssues = ovdpIssues.filter((i) => i.maturityDate > today);
      const sameIssue = ev.ovdpIsin
        ? futureIssues.find((i) => i.isin === ev.ovdpIsin)
        : undefined;
      const targetIsin =
        sameIssue?.isin ??
        futureIssues[futureIssues.length - 1]?.isin ??
        ovdpIssues[0]?.isin ??
        '';
      const targetIssue = ovdpIssues.find((i) => i.isin === targetIsin);
      const defaultPrice = targetIssue?.nominalUah ?? 1000;
      const suggestedQty = Math.max(1, Math.floor(ev.amountUah / defaultPrice));

      setReinvestDraft({
        purchaseDate: today,
        isin: targetIsin,
        fundingMode: 'REINVEST',
        priceUah: String(defaultPrice),
        quantity: String(suggestedQty),
        usdRateAtPurchase: String(activeRates.usdUah),
        reinvestSourceAmountUah: ev.amountUah,
      });
    } finally {
      setBusyEventId(null);
    }
  };

  // Merged 60-day upcoming events (loan payments + OVDP coupons/redemptions)
  const upcoming = useMemo(() => {
    const events: UpcomingEvent[] = [];

    for (const payout of ovdpSummary.payouts) {
      if (payout.isPaid || payout.amountUah <= 0) {
        continue;
      }
      const daysUntil = daysBetweenIsoDates(today, payout.date);
      if (daysUntil < 0 || daysUntil > 60) {
        continue;
      }
      events.push({
        id: `ovdp-${payout.key}`,
        date: payout.date,
        daysUntil,
        kind: payout.type === 'REDEMPTION' ? 'OVDP_REDEMPTION' : 'OVDP_COUPON',
        title:
          payout.type === 'REDEMPTION'
            ? `Погашення ОВДП ${payout.isin}`
            : `Купон ОВДП ${payout.isin}`,
        subtitle: `${payout.eligibleQty} шт.`,
        direction: 'inflow',
        amountUah: payout.amountUah,
        amountUsd: payout.amountUsd,
        ovdpPayoutKey: payout.key,
        ovdpIsin: payout.isin,
      });
    }

    for (const summary of loanSummaries) {
      if (!summary.loan.isActive) {
        continue;
      }
      for (const row of summary.rows) {
        if (row.payment.isPaid) {
          continue;
        }
        const daysUntil = daysBetweenIsoDates(today, row.payment.dueDate);
        if (daysUntil < 0 || daysUntil > 60) {
          continue;
        }
        events.push({
          id: `loan-${row.payment.id}`,
          date: row.payment.dueDate,
          daysUntil,
          kind: 'LOAN_PAYMENT',
          title: summary.loan.name,
          subtitle: `Платіж №${row.payment.paymentNumber}`,
          direction: 'outflow',
          amountUah: row.effectiveTotalPaymentUah,
          amountUsd: row.appliedUsdEquivalent,
          loanPaymentId: row.payment.id,
        });
      }
    }

    events.sort(
      (a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title),
    );

    const inflowUah = events
      .filter((e) => e.direction === 'inflow')
      .reduce((sum, e) => sum + e.amountUah, 0);
    const inflowUsd = events
      .filter((e) => e.direction === 'inflow')
      .reduce((sum, e) => sum + e.amountUsd, 0);
    const outflowUah = events
      .filter((e) => e.direction === 'outflow')
      .reduce((sum, e) => sum + e.amountUah, 0);
    const outflowUsd = events
      .filter((e) => e.direction === 'outflow')
      .reduce((sum, e) => sum + e.amountUsd, 0);

    return {
      events,
      inflowUah,
      inflowUsd,
      outflowUah,
      outflowUsd,
      netUah: inflowUah - outflowUah,
      netUsd: inflowUsd - outflowUsd,
    };
  }, [ovdpSummary.payouts, loanSummaries, today]);

  // Chart data from Net Worth snapshots
  const chartData = useMemo(() => {
    return netWorthSnapshots.map((s) => ({
      date: s.date,
      label: formatShortDate(s.date),
      netWorth: displayCurrency === 'UAH' ? s.netWorthUah : s.netWorthUsd,
      assets:
        displayCurrency === 'UAH'
          ? s.cashUah + s.ovdpUah + s.stocksUsd * s.usdRate
          : s.cashUsd + s.stocksUsd + (s.usdRate > 0 ? s.ovdpUah / s.usdRate : 0),
      debt:
        displayCurrency === 'UAH'
          ? s.debtUah
          : s.usdRate > 0
            ? s.debtUah / s.usdRate
            : 0,
    }));
  }, [netWorthSnapshots, displayCurrency]);

  const netFlowValue = pickVal(upcoming.netUah, upcoming.netUsd);
  const hasActiveStocks = stockSummary.activeHoldings.length > 0;

  return (
    <div className="space-y-5">
      {/* Hero Net Worth Card (Total Net Worth + Liquid Cushion) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Загальний чистий капітал
              </div>
              <div
                className={`mt-1.5 text-3xl font-bold tracking-tight sm:text-4xl tabular-nums ${
                  heroPrimary >= 0
                    ? 'text-slate-900 dark:text-white'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatMoney(heroPrimary, displayCurrency)}
              </div>
              <div className="mt-1 text-sm font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                ≈ {formatMoney(heroSecondary, secondaryCurrency)} · (ліквідні + майно − борги)
              </div>
            </div>

            <div className="border-t border-slate-100 pt-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-6 dark:border-slate-800">
              <div className="text-xs font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                Ліквідний капітал (подушка)
              </div>
              <div className="mt-1.5 text-2xl font-bold tracking-tight text-emerald-700 sm:text-3xl dark:text-emerald-300 tabular-nums">
                {formatMoney(liquidPrimary, displayCurrency)}
              </div>
              <div className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                ≈ {formatMoney(liquidSecondary, secondaryCurrency)} · готівка + ОВДП + акції
              </div>
              {runway.monthlyBurnUah > 0 && (
                <div
                  className="mt-2 flex flex-wrap items-center gap-1.5"
                  title={`Середні витрати: ${formatMoney(runway.monthlyBurnUah, 'UAH', 0)}/міс (${
                    runway.source === 'BANK_3M'
                      ? `останні ${runway.monthsUsed} повн. міс. виписки`
                      : 'платежі по активних кредитах'
                  })`}
                >
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                    <Shield className="h-3 w-3 shrink-0" />
                    Готівка:{' '}
                    {runway.cashRunwayMonths !== null
                      ? `${runway.cashRunwayMonths.toFixed(1)} міс.`
                      : '—'}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums">
                    Готівка + ОВДП:{' '}
                    {runway.cashPlusOvdpRunwayMonths !== null
                      ? `${runway.cashPlusOvdpRunwayMonths.toFixed(1)} міс.`
                      : '—'}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:min-w-[280px]">
            <div className="rounded-xl bg-emerald-500/10 px-3.5 py-2.5 dark:bg-emerald-500/15">
              <div className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                Усі активи
              </div>
              <div className="mt-0.5 text-base font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                {formatMoney(
                  pickVal(
                    netWorthSummary.totalAssetsUah,
                    netWorthSummary.totalAssetsUsd,
                  ),
                  displayCurrency,
                )}
              </div>
            </div>
            <div className="rounded-xl bg-rose-500/10 px-3.5 py-2.5 dark:bg-rose-500/15">
              <div className="text-xs font-medium text-rose-700 dark:text-rose-300">
                Зобов’язання
              </div>
              <div className="mt-0.5 text-base font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                {formatMoney(
                  pickVal(
                    netWorthSummary.totalDebtUah,
                    netWorthSummary.totalDebtUsd,
                  ),
                  displayCurrency,
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Assets vs Liabilities Stacked Bar */}
        <div className="mt-5">
          <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-400 tabular-nums">
            <span>Активи: {formatPercent(assetsSharePct, 1)}</span>
            <span>Борги: {formatPercent(debtSharePct, 1)}</span>
          </div>
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(0, assetsSharePct))}%` }}
            />
            <div
              className="h-full bg-rose-500 transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(0, debtSharePct))}%` }}
            />
          </div>
        </div>
      </section>

      {/* Mini-Cards: Готівка, ОВДП, Майно, (Акції якщо активні), Кредити */}
      <section
        className={`grid grid-cols-1 gap-3.5 sm:grid-cols-2 ${
          hasActiveStocks ? 'lg:grid-cols-5' : 'lg:grid-cols-4'
        }`}
      >
        {/* Готівка */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Готівка
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <Wallet className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatMoney(
              pickVal(netWorthSummary.cashUah, netWorthSummary.cashUsd),
              displayCurrency,
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>{formatMoney(cashSummary.balances.USD, 'USD', 0)}</span>
            <span>{formatMoney(cashSummary.balances.EUR, 'EUR', 0)}</span>
            {cashSummary.balances.UAH !== 0 && (
              <span>{formatMoney(cashSummary.balances.UAH, 'UAH', 0)}</span>
            )}
          </div>
        </div>

        {/* ОВДП */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              ОВДП
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <Landmark className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatMoney(
              pickVal(netWorthSummary.ovdpUah, netWorthSummary.ovdpUsd),
              displayCurrency,
            )}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <div>
              Майбутні виплати:{' '}
              <strong className="text-slate-700 dark:text-slate-200">
                {formatMoney(
                  pickVal(ovdpSummary.futurePayoutsUah, ovdpSummary.futurePayoutsUsd),
                  displayCurrency,
                  0,
                )}
              </strong>
            </div>
            {ovdpSummary.goalProgress.goalUah > 0 && (
              <div className="mt-0.5">
                Ціль:{' '}
                <strong className="text-emerald-600 dark:text-emerald-400">
                  {formatPercent(ovdpSummary.goalProgress.progressPct, 1)}
                </strong>
              </div>
            )}
          </div>
        </div>

        {/* Майно */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Майно ({physicalAssetsSummary.items.length})
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/12 text-indigo-600 dark:text-indigo-400">
              <Building2 className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatMoney(
              pickVal(
                netWorthSummary.physicalAssetsUah,
                netWorthSummary.physicalAssetsUsd,
              ),
              displayCurrency,
              0,
            )}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Власний капітал:{' '}
            <strong
              className={
                netWorthSummary.physicalEquityUah >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }
            >
              {formatMoney(
                pickVal(
                  netWorthSummary.physicalEquityUah,
                  netWorthSummary.physicalEquityUsd,
                ),
                displayCurrency,
                0,
              )}
            </strong>
          </div>
        </div>

        {/* Акції / ETF (hidden when 0 active holdings) */}
        {hasActiveStocks && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Акції / ETF
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                <TrendingUp className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-2 text-xl font-bold text-slate-900 dark:text-white tabular-nums">
              {formatMoney(
                pickVal(netWorthSummary.stocksUah, netWorthSummary.stocksUsd),
                displayCurrency,
              )}
            </div>
            <div className="mt-1.5 text-xs tabular-nums">
              <span
                className={
                  stockSummary.totalUnrealizedPnlUsd >= 0
                    ? 'font-medium text-emerald-600 dark:text-emerald-400'
                    : 'font-medium text-rose-600 dark:text-rose-400'
                }
              >
                {formatMoney(stockSummary.totalUnrealizedPnlUsd, 'USD', 2, true)} (
                {formatPercent(stockSummary.totalPnlPct, 1, true)})
              </span>
            </div>
          </div>
        )}

        {/* Прогрес по кредитах */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Кредити ({loanProgress.activeCount})
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/12 text-rose-600 dark:text-rose-400">
              <CreditCard className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
            {formatMoney(
              pickVal(loanProgress.remainingPrincipal, loanProgress.remainingUsd),
              displayCurrency,
            )}
          </div>
          <div className="mt-2">
            <div className="mb-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              <span>Погашено тіла</span>
              <span>{formatPercent(loanProgress.pct, 1)}</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${Math.min(100, Math.max(0, loanProgress.pct))}%` }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Two-column section: 60-day Upcoming Events & Net Worth History */}
      <div className="grid min-w-0 max-w-full grid-cols-1 gap-5 lg:grid-cols-12">
        {/* 60-day Upcoming Events */}
        <section className="min-w-0 max-w-full rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarClock className="h-5 w-5 text-amber-500" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Найближчі події (60 днів)
              </h2>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300 tabular-nums">
              {upcoming.events.length}
            </span>
          </div>

          {/* Net Cash Flow Summary Bar */}
          <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Надходження
              </div>
              <div className="mt-0.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {formatMoney(
                  pickVal(upcoming.inflowUah, upcoming.inflowUsd),
                  displayCurrency,
                  0,
                  true,
                )}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Витрати
              </div>
              <div className="mt-0.5 text-xs font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
                {formatMoney(
                  -pickVal(upcoming.outflowUah, upcoming.outflowUsd),
                  displayCurrency,
                  0,
                )}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Чистий потік
              </div>
              <div
                className={`mt-0.5 text-xs font-bold tabular-nums ${
                  netFlowValue >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatMoney(netFlowValue, displayCurrency, 0, true)}
              </div>
            </div>
          </div>

          {/* Events List */}
          {eventNotice && (
            <div className="mt-3 rounded-lg bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              {eventNotice}
            </div>
          )}

          {upcoming.events.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
              Запланованих платежів або виплат ОВДП у найближчі 60 днів немає.
            </div>
          ) : (
            <ul className="mt-4 max-h-[340px] divide-y divide-slate-100 overflow-y-auto pr-1 dark:divide-slate-800">
              {upcoming.events.map((ev) => {
                const isInflow = ev.direction === 'inflow';
                const val = pickVal(ev.amountUah, ev.amountUsd);
                const isBusy = busyEventId === ev.id;
                return (
                  <li
                    key={ev.id}
                    className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                          isInflow
                            ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                            : 'bg-rose-500/12 text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {isInflow ? (
                          <ArrowDownLeft className="h-4 w-4" />
                        ) : (
                          <ArrowUpRight className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                          {ev.title}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {formatShortDate(ev.date)} ·{' '}
                          {ev.daysUntil === 0
                            ? 'сьогодні'
                            : `через ${ev.daysUntil} дн.`}{' '}
                          · {ev.subtitle}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center justify-between gap-2 pl-10 sm:justify-end sm:pl-0">
                      <div
                        className={`text-sm font-semibold tabular-nums ${
                          isInflow
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatMoney(
                          isInflow ? val : -val,
                          displayCurrency,
                          0,
                          isInflow,
                        )}
                      </div>
                      {ev.kind === 'LOAN_PAYMENT' ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleQuickPayLoan(ev)}
                          className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-500/20 disabled:opacity-50 dark:text-emerald-300"
                        >
                          <Check className="h-3 w-3" />
                          <span>Сплачено</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleQuickConfirmOvdp(ev)}
                          className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-indigo-500/35 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-500/20 disabled:opacity-50 dark:text-indigo-300"
                        >
                          <Repeat className="h-3 w-3" />
                          <span>Отримано / Реінвестувати</span>
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Net Worth Snapshots Chart */}
        <section className="min-w-0 max-w-full rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Динаміка чистого капіталу
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Автоматичний знімок 1-го числа кожного місяця
              </p>
            </div>
            <button
              type="button"
              disabled={isSnapshotting}
              onClick={() => void handleManualSnapshot()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-60"
            >
              <Camera className="h-4 w-4" />
              <span>{isSnapshotting ? 'Збереження…' : 'Зробити знімок'}</span>
            </button>
          </div>

          {snapshotNotice && (
            <div className="mt-3 rounded-lg bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              {snapshotNotice}
            </div>
          )}

          {chartData.length === 0 ? (
            <div className="mt-6 flex h-[280px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 p-6 text-center dark:border-slate-800">
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                Історія знімків ще порожня
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Натисніть «Зробити знімок», щоб зафіксувати поточний капітал на графіку.
              </p>
            </div>
          ) : (
            <>
              <div className="mt-4 h-[290px] w-full min-w-0 max-w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={chartData}
                    margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="nwGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="rgba(148,163,184,0.2)"
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#94a3b8' }}
                      tickLine={false}
                      axisLine={false}
                      padding={
                        chartData.length === 1 ? { left: 24, right: 24 } : undefined
                      }
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#94a3b8' }}
                      tickLine={false}
                      axisLine={false}
                      width={76}
                      tickFormatter={(v: number) =>
                        formatCompactMoney(v, displayCurrency)
                      }
                    />
                    <Tooltip
                      formatter={(value) => [
                        formatMoney(Number(value ?? 0), displayCurrency),
                        'Чистий капітал',
                      ]}
                      contentStyle={{
                        backgroundColor: 'rgba(15, 23, 42, 0.94)',
                        border: '1px solid rgba(51, 65, 85, 0.8)',
                        borderRadius: '12px',
                        color: '#f8fafc',
                        fontSize: '12px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="netWorth"
                      stroke="#10b981"
                      strokeWidth={2.5}
                      fill="url(#nwGradient)"
                      dot={
                        chartData.length === 1
                          ? { r: 6, fill: '#10b981', stroke: '#ffffff', strokeWidth: 2 }
                          : { r: 3, fill: '#10b981' }
                      }
                      activeDot={{ r: 6 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              {chartData.length === 1 && (
                <p className="mt-2 text-center text-xs text-slate-500 dark:text-slate-400">
                  Зафіксовано 1 знімок ({chartData[0]!.label}). Для побудови лінії тренду потрібно щонайменше 2 знімки.
                </p>
              )}
            </>
          )}
        </section>
      </div>

      {reinvestDraft && (
        <OvdpPurchaseModal
          store={store}
          draft={reinvestDraft}
          onClose={() => setReinvestDraft(null)}
        />
      )}
    </div>
  );
}
