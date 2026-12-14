import Decimal from 'decimal.js';
import type { Loan, LoanPayment } from '../types/finance';
import { daysBetweenIsoDates } from './portfolioCalc';

const ZERO = new Decimal(0);
const ONE = new Decimal(1);
const HUNDRED = new Decimal(100);
const DAYS_PER_YEAR = new Decimal(365);

export function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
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
  fxSavingsUsd: number;
  fxSavingsUah: number;
}

export interface LoanSummary {
  loan: Loan;
  rows: LoanPaymentAnalysis[];
  paidCount: number;
  unpaidCount: number;
  totalCount: number;
  paidPrincipalUah: number;
  paidInterestUah: number;
  paidCommissionUah: number;
  paidTotalUah: number;
  paidTotalUsd: number;
  remainingPrincipalUah: number;
  remainingInterestUah: number;
  remainingCommissionUah: number;
  remainingTotalUah: number;
  remainingTotalUsd: number;
  realizedFxSavingsUsd: number;
  projectedFxSavingsUsd: number;
  totalFxSavingsUsd: number;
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

  const loanPayments = payments
    .filter((p) => p.loanId === loan.id)
    .slice()
    .sort((a, b) => a.paymentNumber - b.paymentNumber);

  const rows: LoanPaymentAnalysis[] = [];

  let paidCount = 0;
  let unpaidCount = 0;
  let paidPrincipal = ZERO;
  let paidInterest = ZERO;
  let paidCommission = ZERO;
  let paidTotalUah = ZERO;
  let paidTotalUsd = ZERO;

  let remainingInterest = ZERO;
  let remainingCommission = ZERO;
  let remainingTotalUah = ZERO;
  let remainingTotalUsd = ZERO;

  let realizedFxSavingsUsd = ZERO;
  let projectedFxSavingsUsd = ZERO;
  let totalScheduledUah = ZERO;
  let totalScheduledBaseUsd = ZERO;
  let totalScheduledAppliedUsd = ZERO;

  let lastPaidBalance: Decimal | null = null;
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

    const totalUah = new Decimal(payment.totalPaymentUah);
    const baseUsd = baseUsdRate.gt(ZERO) ? totalUah.div(baseUsdRate) : ZERO;
    const appliedUsd = appliedRate.gt(ZERO) ? totalUah.div(appliedRate) : ZERO;
    // FX savings = totalPaymentUah / baseUsdRate - totalPaymentUah / appliedRate
    const fxSavingsUsd = baseUsd.minus(appliedUsd);
    const fxSavingsUah = fxSavingsUsd.mul(appliedRate);

    const row: LoanPaymentAnalysis = {
      payment,
      appliedUsdRate: appliedRate.toNumber(),
      rateSource,
      baseUsdEquivalent: baseUsd.toNumber(),
      appliedUsdEquivalent: appliedUsd.toNumber(),
      fxSavingsUsd: fxSavingsUsd.toNumber(),
      fxSavingsUah: fxSavingsUah.toNumber(),
    };
    rows.push(row);

    totalScheduledUah = totalScheduledUah.plus(totalUah);
    totalScheduledBaseUsd = totalScheduledBaseUsd.plus(baseUsd);
    totalScheduledAppliedUsd = totalScheduledAppliedUsd.plus(appliedUsd);

    if (payment.isPaid) {
      paidCount += 1;
      paidPrincipal = paidPrincipal.plus(payment.principalUah);
      paidInterest = paidInterest.plus(payment.interestUah);
      paidCommission = paidCommission.plus(payment.commissionUah);
      paidTotalUah = paidTotalUah.plus(totalUah);
      paidTotalUsd = paidTotalUsd.plus(appliedUsd);
      realizedFxSavingsUsd = realizedFxSavingsUsd.plus(fxSavingsUsd);
      lastPaidBalance = new Decimal(payment.remainingBalanceUah);
    } else {
      unpaidCount += 1;
      remainingInterest = remainingInterest.plus(payment.interestUah);
      remainingCommission = remainingCommission.plus(payment.commissionUah);
      remainingTotalUah = remainingTotalUah.plus(totalUah);
      remainingTotalUsd = remainingTotalUsd.plus(appliedUsd);
      projectedFxSavingsUsd = projectedFxSavingsUsd.plus(fxSavingsUsd);
      if (nextPayment === null) {
        nextPayment = row;
      }
    }
  }

  const principalDec = new Decimal(loan.principalUah);
  const remainingPrincipal =
    unpaidCount === 0
      ? ZERO
      : lastPaidBalance !== null
        ? lastPaidBalance
        : principalDec;

  const progressPct = principalDec.gt(ZERO)
    ? Decimal.min(
        HUNDRED,
        Decimal.max(ZERO, paidPrincipal.div(principalDec).mul(HUNDRED)),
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
    rows,
    paidCount,
    unpaidCount,
    totalCount: loanPayments.length,
    paidPrincipalUah: paidPrincipal.toNumber(),
    paidInterestUah: paidInterest.toNumber(),
    paidCommissionUah: paidCommission.toNumber(),
    paidTotalUah: paidTotalUah.toNumber(),
    paidTotalUsd: paidTotalUsd.toNumber(),
    remainingPrincipalUah: remainingPrincipal.toNumber(),
    remainingInterestUah: remainingInterest.toNumber(),
    remainingCommissionUah: remainingCommission.toNumber(),
    remainingTotalUah: remainingTotalUah.toNumber(),
    remainingTotalUsd: remainingTotalUsd.toNumber(),
    realizedFxSavingsUsd: realizedFxSavingsUsd.toNumber(),
    projectedFxSavingsUsd: projectedFxSavingsUsd.toNumber(),
    totalFxSavingsUsd: realizedFxSavingsUsd.plus(projectedFxSavingsUsd).toNumber(),
    totalScheduledUah: totalScheduledUah.toNumber(),
    totalScheduledBaseUsd: totalScheduledBaseUsd.toNumber(),
    totalScheduledAppliedUsd: totalScheduledAppliedUsd.toNumber(),
    nextPayment,
    finalPaymentDate,
    averageUnpaidPaymentUah: averageUnpaidPayment.toNumber(),
    progressPct: progressPct.toNumber(),
  };
}
