import { describe, expect, it } from 'vitest';
import { mergeAppSettings } from '../../db/database';
import {
  DEFAULT_PLANNED_GOAL_PREFS,
  type Loan,
  type LoanPayment,
  type PhysicalAsset,
} from '../../types/finance';
import { calcLoanSummary, generateLoanSchedule } from '../loanCalc';
import { simulateMortgage } from '../mortgageSimulator';
import { calcPhysicalAssetsSummary } from '../portfolioCalc';

function buildMortgageFixture(months = 120): {
  loan: Loan;
  payments: LoanPayment[];
} {
  const loan: Loan = {
    id: 'loan-mortgage',
    name: 'єОселя',
    type: 'MORTGAGE',
    currency: 'UAH',
    contractNumber: 'M-1',
    contractDate: '2026-10-01',
    totalAssetCostUah: 3_000_000,
    downPaymentUah: 600_000,
    principalUah: 2_400_000,
    baseUsdRate: 41.5,
    rateInitialPct: 7,
    rateStepUpPct: 10,
    rateStepUpDate: '2036-10-01',
    areaSqm: 61,
    isActive: true,
  };
  const payments = generateLoanSchedule({
    loanId: loan.id,
    principal: loan.principalUah,
    annualRatePct: loan.rateInitialPct,
    termMonths: months,
    firstPaymentDate: '2027-01-15',
    scheduleType: 'ANNUITY',
  });
  return { loan, payments };
}

describe('Task 7: Physical Assets, Multi-Currency Loans & 4-Strategy What-If Simulator', () => {
  it('calculates PhysicalAsset equity across USD/EUR/UAH and linked debt', () => {
    const assets: PhysicalAsset[] = [
      {
        id: 'asset-apt',
        name: 'Квартира єОселя',
        category: 'REAL_ESTATE',
        valuationCurrency: 'USD',
        estimatedValue: 80_000,
        areaSqm: 61,
        linkedLoanId: 'loan-eoselia',
      },
      {
        id: 'asset-car',
        name: 'Suzuki',
        category: 'VEHICLE',
        valuationCurrency: 'EUR',
        estimatedValue: 20_000,
        annualChangePct: -8,
        linkedLoanId: 'loan-suzuki',
      },
      {
        id: 'asset-garage',
        name: 'Паркомісце',
        category: 'OTHER',
        valuationCurrency: 'UAH',
        estimatedValue: 415_000,
      },
    ];

    const summary = calcPhysicalAssetsSummary(
      assets,
      { usdUah: 41.5, eurUah: 45.65 },
      [
        {
          loanId: 'loan-eoselia',
          loanName: 'єОселя',
          remainingPrincipalUah: 2_075_000, // $50,000
          remainingPrincipalUsd: 50_000,
        },
        {
          loanId: 'loan-suzuki',
          loanName: 'Suzuki',
          remainingPrincipalUah: 415_000, // $10,000
          remainingPrincipalUsd: 10_000,
        },
      ],
    );

    expect(summary.items).toHaveLength(3);
    // Apartment: $80,000 - $50,000 = $30,000 equity
    expect(summary.items[0]!.valueUsd).toBeCloseTo(80_000, 2);
    expect(summary.items[0]!.equityUsd).toBeCloseTo(30_000, 2);
    expect(summary.items[0]!.equityUah).toBeCloseTo(1_245_000, 0);
    // Vehicle: €20,000 * 45.65 = 913,000 UAH ($22,000) - $10,000 = $12,000 equity
    expect(summary.items[1]!.valueUah).toBeCloseTo(913_000, 0);
    expect(summary.items[1]!.equityUsd).toBeCloseTo(12_000, 2);
    // Garage: 415,000 UAH ($10,000), no debt -> 100% equity
    expect(summary.items[2]!.equityUsd).toBeCloseTo(10_000, 2);
    expect(summary.items[2]!.equityPct).toBeCloseTo(100, 2);

    // Totals: $112,000 value - $60,000 debt = $52,000 equity
    expect(summary.totalValueUsd).toBeCloseTo(112_000, 2);
    expect(summary.totalLinkedDebtUsd).toBeCloseTo(60_000, 2);
    expect(summary.totalEquityUsd).toBeCloseTo(52_000, 2);
  });

  it('merges legacy AppSettings with default plannedGoal simulatorPrefs', () => {
    const merged = mergeAppSettings({
      manualUsdRate: 42,
      simulatorPrefs: { annualDevaluationPct: 8 },
    });
    expect(merged.manualUsdRate).toBe(42);
    expect(merged.simulatorPrefs?.annualDevaluationPct).toBe(8);
    expect(merged.simulatorPrefs?.plannedGoal?.name).toBe('Ремонт квартири');
    expect(merged.simulatorPrefs?.plannedGoal?.amount).toBe(15_000);
    expect(merged.simulatorPrefs?.plannedGoal?.currency).toBe('USD');
  });

  it('converts USD loan balances and payments to UAH at live rate and tracks FX risk', () => {
    const usdLoan: Loan = {
      id: 'loan-usd-dev',
      name: 'Розстрочка ЖК 2022',
      type: 'MORTGAGE',
      currency: 'USD',
      contractNumber: 'DEV-2022',
      contractDate: '2022-01-15',
      totalAssetCostUah: 50_000,
      downPaymentUah: 20_000,
      principalUah: 30_000, // USD native
      baseUsdRate: 36.5,
      rateInitialPct: 0,
      isActive: true,
    };

    const schedule = generateLoanSchedule({
      loanId: usdLoan.id,
      principal: 30_000,
      annualRatePct: 0,
      termMonths: 30,
      firstPaymentDate: '2026-11-15',
      scheduleType: 'FIXED_EQUAL',
    });
    // Mark first 10 payments paid ($10,000 paid, $20,000 remaining)
    const payments = schedule.map((p, idx) =>
      idx < 10 ? { ...p, isPaid: true, actualUsdRate: 40 } : p,
    );

    const summary = calcLoanSummary(usdLoan, payments, {
      currentUsdRate: 42,
      annualDepreciationPct: 10,
      asOfDate: '2026-12-14',
    });

    expect(summary.currency).toBe('USD');
    expect(summary.remainingPrincipalUsd).toBeCloseTo(20_000, 2);
    expect(summary.remainingPrincipalUah).toBeCloseTo(20_000 * 42, 0);
    expect(summary.remainingTotalUsd).toBeCloseTo(20_000, 2);
    expect(summary.remainingTotalUah).toBeCloseTo(20_000 * 42, 0);
    expect(summary.totalFxSavingsUsd).toBe(0);
    // FX risk must be positive when rate rises from 36.5 to 42+ (+10%/yr)
    expect(summary.fxRiskUah).toBeGreaterThan(20_000 * (42 - 36.5));
    expect(summary.progressPct).toBeCloseTo(33.33, 1);
  });

  it('compares all 4 What-If goal strategies fairly and switches winner under high devaluation', () => {
    const { loan: mortgageLoan, payments: mortgagePayments } =
      buildMortgageFixture(120);

    const autoLoan: Loan = {
      id: 'loan-auto',
      name: 'Suzuki',
      type: 'AUTO',
      currency: 'UAH',
      contractNumber: 'A-1',
      contractDate: '2025-01-01',
      totalAssetCostUah: 800_000,
      downPaymentUah: 200_000,
      principalUah: 600_000,
      baseUsdRate: 41.5,
      rateInitialPct: 5,
      isActive: true,
    };
    const autoLoanPayments = generateLoanSchedule({
      loanId: autoLoan.id,
      principal: 300_000,
      annualRatePct: 5,
      termMonths: 18,
      firstPaymentDate: '2027-01-15',
      scheduleType: 'CLASSIC',
    });

    const goal = {
      ...DEFAULT_PLANNED_GOAL_PREFS,
      enabled: true,
      name: 'Ремонт квартири',
      amount: 15_000,
      currency: 'USD' as const,
      targetDate: '2028-12', // 24 months from 2027-01
      loanCurrency: 'UAH' as const,
      termMonths: 24,
      annualRatePct: 22,
      monthlyFeePct: 0,
      scheduleType: 'ANNUITY' as const,
    };

    // Scenario A: Low devaluation (4%) + high OVDP yield (15%) -> WITHDRAW_OVDP wins
    const lowDevalSim = simulateMortgage(
      { mortgageLoan, mortgagePayments, autoLoan, autoLoanPayments },
      {
        startPotUah: 500_000,
        monthlyContributionUah: 45_000,
        annualYieldPct: 15,
        taxPct: 0,
        annualDevaluationPct: 4,
        redirectAutoLoan: false,
        currentUsdRate: 41.5,
        asOfDate: '2026-12-14',
        plannedGoal: goal,
      },
    );

    const lowCmp = lowDevalSim.plannedGoalComparison;
    expect(lowCmp).not.toBeNull();
    expect(lowCmp!.orderedStrategies).toHaveLength(4);
    expect(lowCmp!.optimalStrategy).toBe('WITHDRAW_OVDP');
    expect(lowCmp!.strategies.LOAN.loanOverpaymentUah).toBeGreaterThan(0);

    // Verify fair freedom date: LOAN strategy never declares freedom before targetDate
    const loanRes = lowCmp!.strategies.LOAN;
    expect(loanRes.debtFreeDate).not.toBeNull();
    expect(loanRes.debtFreeDate!.slice(0, 7) >= goal.targetDate).toBe(true);
    const freedomPt = loanRes.series.find(
      (pt) => pt.dueDate === loanRes.debtFreeDate,
    )!;
    expect(freedomPt.potUah).toBeGreaterThanOrEqual(
      freedomPt.remainingBalanceUah + freedomPt.plannedLoanRemainingUah,
    );

    // Cash-flow stacked bar data includes mortgage + auto + goal
    const cfSaveUsd = lowCmp!.cashFlowByStrategy.SAVE_USD;
    expect(cfSaveUsd.length).toBe(48);
    expect(cfSaveUsd[0]!.mortgagePaymentUah).toBeGreaterThan(0);
    expect(cfSaveUsd[0]!.autoLoanPaymentUah).toBeGreaterThan(0);
    expect(cfSaveUsd[0]!.goalOutflowUah).toBeGreaterThan(0);

    // Scenario B: High devaluation (20%) + lower OVDP yield (9%) -> SAVE_USD beats WITHDRAW_OVDP
    const highDevalSim = simulateMortgage(
      { mortgageLoan, mortgagePayments, autoLoan, autoLoanPayments },
      {
        startPotUah: 500_000,
        monthlyContributionUah: 45_000,
        annualYieldPct: 9,
        taxPct: 0,
        annualDevaluationPct: 20,
        redirectAutoLoan: false,
        currentUsdRate: 41.5,
        asOfDate: '2026-12-14',
        plannedGoal: goal,
      },
    );

    const highCmp = highDevalSim.plannedGoalComparison;
    expect(highCmp).not.toBeNull();
    expect(highCmp!.optimalStrategy).toBe('SAVE_USD');
    expect(highCmp!.strategies.SAVE_USD.isOptimal).toBe(true);
    expect(highCmp!.strategies.SAVE_USD.monthsToDebtFree!).toBeLessThanOrEqual(
      highCmp!.strategies.WITHDRAW_OVDP.monthsToDebtFree!,
    );
  });
});
