import Decimal from 'decimal.js';
import type {
  Loan,
  LoanCurrency,
  LoanPayment,
  LoanScheduleType,
} from '../types/finance';
import { daysBetweenIsoDates } from './portfolioCalc';

const ZERO = new Decimal(0);
const ONE = new Decimal(1);
const HUNDRED = new Decimal(100);
const DAYS_PER_YEAR = new Decimal(365);

export function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addMonthsIso(isoDate: string, monthsToAdd: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + monthsToAdd, d));
  return dt.toISOString().slice(0, 10);
}

export interface GenerateScheduleParams {
  loanId: string;
  principal: number;
  annualRatePct: number;
  monthlyFeePct?: number;
  termMonths: number;
  firstPaymentDate: string;
  scheduleType: LoanScheduleType;
}

/**
 * Generates payment rows denominated in the loan's native currency
 * (stored in the LoanPayment *Uah fields; interpreted as USD when loan.currency === 'USD').
 */
export function generateLoanSchedule(
  params: GenerateScheduleParams,
): LoanPayment[] {
  const {
    loanId,
    principal,
    annualRatePct,
    monthlyFeePct = 0,
    termMonths,
    firstPaymentDate,
    scheduleType,
  } = params;

  if (principal <= 0 || termMonths < 1) {
    return [];
  }

  const payments: LoanPayment[] = [];
  const effectiveAnnualRate =
    scheduleType === 'FIXED_EQUAL' ? 0 : Math.max(0, annualRatePct);
  const monthlyRate = effectiveAnnualRate / 100 / 12;
  const monthlyFee =
    scheduleType === 'FIXED_EQUAL'
      ? 0
      : Math.max(0, principal * (monthlyFeePct / 100));

  const annuityBase =
    monthlyRate > 0
      ? (principal * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -termMonths))
      : principal / termMonths;
  const classicPrincipal = principal / termMonths;

  let remaining = principal;

  for (let i = 1; i <= termMonths; i += 1) {
    const interest =
      scheduleType === 'FIXED_EQUAL' ? 0 : remaining * monthlyRate;
    const rawPrincipal =
      i === termMonths
        ? remaining
        : scheduleType === 'ANNUITY'
          ? Math.min(remaining, Math.max(0, annuityBase - interest))
          : Math.min(remaining, classicPrincipal);
    const commission = monthlyFee;
    const total = rawPrincipal + interest + commission;
    remaining = Math.max(0, remaining - rawPrincipal);

    payments.push({
      id: `${loanId}-p-${i}`,
      loanId,
      paymentNumber: i,
      dueDate: addMonthsIso(firstPaymentDate, i - 1),
      principalUah: Math.round(rawPrincipal * 100) / 100,
      interestUah: Math.round(interest * 100) / 100,
      commissionUah: Math.round(commission * 100) / 100,
      totalPaymentUah: Math.round(total * 100) / 100,
      remainingBalanceUah: Math.round(remaining * 100) / 100,
      isPaid: false,
    });
  }

  return payments;
}

/**
 * Computes scenario FX rate for a future date:
 * currentRate * (1 + annualDepreciationPct / 100) ^ max(0, yearsFromToday)
 */
export function calcScenarioUsdRate(
  currentUsdRate: number,
  annualDepreciationPct: number,
  asOfDate: string,
  targetDate: string,
): number {
  const base = new Decimal(currentUsdRate);
  if (base.lte(ZERO)) {
    return 0;
  }
  const days = Math.max(0, daysBetweenIsoDates(asOfDate, targetDate));
  if (days === 0 || annualDepreciationPct === 0) {
    return base.toNumber();
  }
  const yearsFromToday = new Decimal(days).div(DAYS_PER_YEAR);
  const growthFactor = ONE.plus(new Decimal(annualDepreciationPct).div(HUNDRED));
  return base.mul(growthFactor.pow(yearsFromToday)).toNumber();
}

export interface LoanCalcOptions {
  currentUsdRate: number;
  annualDepreciationPct?: number;
  asOfDate?: string;
}

export type AppliedRateSource = 'ACTUAL' | 'CURRENT' | 'SCENARIO';

export interface LoanPaymentAnalysis {
  payment: LoanPayment;
  appliedUsdRate: number;
  rateSource: AppliedRateSource;
  baseUsdEquivalent: number;
  appliedUsdEquivalent: number;
  effectiveTotalPaymentUah: number;
  fxSavingsUsd: number;
  fxSavingsUah: number;
}

export interface LoanSummary {
  loan: Loan;
  currency: LoanCurrency;
  rows: LoanPaymentAnalysis[];
  paidCount: number;
  unpaidCount: number;
  totalCount: number;
  principalUahConverted: number;
  paidPrincipalUah: number;
  paidInterestUah: number;
  paidCommissionUah: number;
  paidTotalUah: number;
  paidTotalUsd: number;
  remainingPrincipalUah: number;
  remainingPrincipalUsd: number;
  remainingInterestUah: number;
  remainingCommissionUah: number;
  remainingTotalUah: number;
  remainingTotalUsd: number;
  realizedFxSavingsUsd: number;
  projectedFxSavingsUsd: number;
  totalFxSavingsUsd: number;
  /** For USD loans: projected extra UAH burden due to FX change vs baseUsdRate (positive = cost increase). */
  fxRiskUah: number;
  totalScheduledUah: number;
  totalScheduledBaseUsd: number;
  totalScheduledAppliedUsd: number;
  nextPayment: LoanPaymentAnalysis | null;
  finalPaymentDate: string | null;
  averageUnpaidPaymentUah: number;
  progressPct: number;
}

export function calcLoanSummary(
  loan: Loan,
  payments: LoanPayment[],
  options: LoanCalcOptions,
): LoanSummary {
  const asOfDate = options.asOfDate ?? getTodayIsoDate();
  const annualDepreciationPct = options.annualDepreciationPct ?? 0;
  const currentRate = new Decimal(options.currentUsdRate);
  const baseUsdRate = new Decimal(loan.baseUsdRate);
  const currency: LoanCurrency = loan.currency ?? 'UAH';
  const isUsdLoan = currency === 'USD';

  const loanPayments = payments
    .filter((p) => p.loanId === loan.id)
    .slice()
    .sort((a, b) => a.paymentNumber - b.paymentNumber);

  const rows: LoanPaymentAnalysis[] = [];

  let paidCount = 0;
  let unpaidCount = 0;
  let paidPrincipalNative = ZERO;
  let paidPrincipalUah = ZERO;
  let paidInterestUah = ZERO;
  let paidCommissionUah = ZERO;
  let paidTotalUah = ZERO;
  let paidTotalUsd = ZERO;

  let remainingInterestUah = ZERO;
  let remainingCommissionUah = ZERO;
  let remainingTotalUah = ZERO;
  let remainingTotalUsd = ZERO;

  let realizedFxSavingsUsd = ZERO;
  let projectedFxSavingsUsd = ZERO;
  let fxRiskUah = ZERO;
  let totalScheduledUah = ZERO;
  let totalScheduledBaseUsd = ZERO;
  let totalScheduledAppliedUsd = ZERO;

  let lastPaidBalanceNative: Decimal | null = null;
  let nextPayment: LoanPaymentAnalysis | null = null;

  for (const payment of loanPayments) {
    let appliedRate: Decimal;
    let rateSource: AppliedRateSource;

    if (payment.actualUsdRate !== undefined && payment.actualUsdRate > 0) {
      appliedRate = new Decimal(payment.actualUsdRate);
      rateSource = 'ACTUAL';
    } else if (payment.isPaid) {
      appliedRate = currentRate;
      rateSource = 'CURRENT';
    } else {
      appliedRate = new Decimal(
        calcScenarioUsdRate(
          options.currentUsdRate,
          annualDepreciationPct,
          asOfDate,
          payment.dueDate,
        ),
      );
      rateSource = 'SCENARIO';
    }

    const nativePrincipal = new Decimal(payment.principalUah);
    const nativeInterest = new Decimal(payment.interestUah);
    const nativeCommission = new Decimal(payment.commissionUah);
    const nativeTotal = new Decimal(payment.totalPaymentUah);

    let effectiveUah: Decimal;
    let baseUsd: Decimal;
    let appliedUsd: Decimal;
    let fxSavingsUsd: Decimal;
    let fxSavingsUah: Decimal;

    if (isUsdLoan) {
      // Stored amounts are in USD; convert to UAH using live/actual/scenario rate
      baseUsd = nativeTotal;
      appliedUsd = nativeTotal;
      effectiveUah = nativeTotal.mul(payment.isPaid ? appliedRate : currentRate);
      const scenarioUah = nativeTotal.mul(appliedRate);
      const baseUah = nativeTotal.mul(baseUsdRate);
      fxSavingsUsd = ZERO;
      fxSavingsUah = baseUah.minus(scenarioUah);
      if (!payment.isPaid) {
        fxRiskUah = fxRiskUah.plus(scenarioUah.minus(baseUah));
      }
    } else {
      effectiveUah = nativeTotal;
      baseUsd = baseUsdRate.gt(ZERO) ? nativeTotal.div(baseUsdRate) : ZERO;
      appliedUsd = appliedRate.gt(ZERO) ? nativeTotal.div(appliedRate) : ZERO;
      // FX savings = totalPaymentUah / baseUsdRate - totalPaymentUah / appliedRate
      fxSavingsUsd = baseUsd.minus(appliedUsd);
      fxSavingsUah = fxSavingsUsd.mul(appliedRate);
    }

    const row: LoanPaymentAnalysis = {
      payment,
      appliedUsdRate: appliedRate.toNumber(),
      rateSource,
      baseUsdEquivalent: baseUsd.toNumber(),
      appliedUsdEquivalent: appliedUsd.toNumber(),
      effectiveTotalPaymentUah: effectiveUah.toNumber(),
      fxSavingsUsd: fxSavingsUsd.toNumber(),
      fxSavingsUah: fxSavingsUah.toNumber(),
    };
    rows.push(row);

    totalScheduledUah = totalScheduledUah.plus(effectiveUah);
    totalScheduledBaseUsd = totalScheduledBaseUsd.plus(baseUsd);
    totalScheduledAppliedUsd = totalScheduledAppliedUsd.plus(appliedUsd);

    const convFactor = isUsdLoan ? (payment.isPaid ? appliedRate : currentRate) : ONE;

    if (payment.isPaid) {
      paidCount += 1;
      paidPrincipalNative = paidPrincipalNative.plus(nativePrincipal);
      paidPrincipalUah = paidPrincipalUah.plus(nativePrincipal.mul(convFactor));
      paidInterestUah = paidInterestUah.plus(nativeInterest.mul(convFactor));
      paidCommissionUah = paidCommissionUah.plus(nativeCommission.mul(convFactor));
      paidTotalUah = paidTotalUah.plus(effectiveUah);
      paidTotalUsd = paidTotalUsd.plus(appliedUsd);
      realizedFxSavingsUsd = realizedFxSavingsUsd.plus(fxSavingsUsd);
      lastPaidBalanceNative = new Decimal(payment.remainingBalanceUah);
    } else {
      unpaidCount += 1;
      remainingInterestUah = remainingInterestUah.plus(nativeInterest.mul(convFactor));
      remainingCommissionUah = remainingCommissionUah.plus(
        nativeCommission.mul(convFactor),
      );
      remainingTotalUah = remainingTotalUah.plus(effectiveUah);
      remainingTotalUsd = remainingTotalUsd.plus(appliedUsd);
      projectedFxSavingsUsd = projectedFxSavingsUsd.plus(fxSavingsUsd);
      if (nextPayment === null) {
        nextPayment = row;
      }
    }
  }

  const principalNative = new Decimal(loan.principalUah);
  const remainingPrincipalNative =
    unpaidCount === 0
      ? ZERO
      : lastPaidBalanceNative !== null
        ? lastPaidBalanceNative
        : principalNative;

  const remainingPrincipalUah = isUsdLoan
    ? remainingPrincipalNative.mul(currentRate)
    : remainingPrincipalNative;
  const remainingPrincipalUsd = isUsdLoan
    ? remainingPrincipalNative
    : currentRate.gt(ZERO)
      ? remainingPrincipalNative.div(currentRate)
      : ZERO;

  const principalUahConverted = isUsdLoan
    ? principalNative.mul(currentRate)
    : principalNative;

  const progressPct = principalNative.gt(ZERO)
    ? Decimal.min(
        HUNDRED,
        Decimal.max(ZERO, paidPrincipalNative.div(principalNative).mul(HUNDRED)),
      )
    : ZERO;

  const averageUnpaidPayment =
    unpaidCount > 0 ? remainingTotalUah.div(unpaidCount) : ZERO;

  const finalPaymentDate =
    loanPayments.length > 0
      ? loanPayments[loanPayments.length - 1]!.dueDate
      : null;

  return {
    loan,
    currency,
    rows,
    paidCount,
    unpaidCount,
    totalCount: loanPayments.length,
    principalUahConverted: principalUahConverted.toNumber(),
    paidPrincipalUah: paidPrincipalUah.toNumber(),
    paidInterestUah: paidInterestUah.toNumber(),
    paidCommissionUah: paidCommissionUah.toNumber(),
    paidTotalUah: paidTotalUah.toNumber(),
    paidTotalUsd: paidTotalUsd.toNumber(),
    remainingPrincipalUah: remainingPrincipalUah.toNumber(),
    remainingPrincipalUsd: remainingPrincipalUsd.toNumber(),
    remainingInterestUah: remainingInterestUah.toNumber(),
    remainingCommissionUah: remainingCommissionUah.toNumber(),
    remainingTotalUah: remainingTotalUah.toNumber(),
    remainingTotalUsd: remainingTotalUsd.toNumber(),
    realizedFxSavingsUsd: realizedFxSavingsUsd.toNumber(),
    projectedFxSavingsUsd: projectedFxSavingsUsd.toNumber(),
    totalFxSavingsUsd: realizedFxSavingsUsd.plus(projectedFxSavingsUsd).toNumber(),
    fxRiskUah: fxRiskUah.toNumber(),
    totalScheduledUah: totalScheduledUah.toNumber(),
    totalScheduledBaseUsd: totalScheduledBaseUsd.toNumber(),
    totalScheduledAppliedUsd: totalScheduledAppliedUsd.toNumber(),
    nextPayment,
    finalPaymentDate,
    averageUnpaidPaymentUah: averageUnpaidPayment.toNumber(),
    progressPct: progressPct.toNumber(),
  };
}
