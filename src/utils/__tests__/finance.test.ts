import { describe, expect, it } from 'vitest';
import type {
  FxTransaction,
  Loan,
  LoanPayment,
  OvdpIssue,
  OvdpPayoutOverride,
  OvdpPurchase,
  StockTransaction,
} from '../../types/finance';
import { calcLoanSummary, calcScenarioUsdRate } from '../loanCalc';
import { simulateMortgage } from '../mortgageSimulator';
import {
  calcCashSummary,
  calcOvdpPortfolio,
  calcStockHoldings,
} from '../portfolioCalc';

describe('Cash & Stock portfolio calculations', () => {
  it('converts EUR to USD via EURUAH / USDUAH and sums Total Cash in UAH and USD', () => {
    const txs: FxTransaction[] = [
      {
        id: 'fx-1',
        date: '2026-01-10',
        currency: 'USD',
        amount: 1000,
        rateUah: 40,
        comment: 'USD deposit',
      },
      {
        id: 'fx-2',
        date: '2026-01-11',
        currency: 'EUR',
        amount: 500,
        rateUah: 44,
        comment: 'EUR deposit',
      },
      {
        id: 'fx-3',
        date: '2026-01-12',
        currency: 'UAH',
        amount: 40000,
        rateUah: 1,
        comment: 'UAH cash',
      },
    ];

    // USDUAH = 40, EURUAH = 44 => EUR/USD = 1.1
    const summary = calcCashSummary(txs, { usdUah: 40, eurUah: 44 });

    expect(summary.balances).toEqual({ USD: 1000, EUR: 500, UAH: 40000 });
    expect(summary.eurUsdRate).toBeCloseTo(1.1, 8);
    expect(summary.usdEquivalents.EUR).toBeCloseTo(550, 8);
    expect(summary.usdEquivalents.UAH).toBeCloseTo(1000, 8);
    // 1000 USD + 500 * (44/40) USD + 40000 / 40 USD = 2550 USD
    expect(summary.totalCashUsd).toBeCloseTo(2550, 8);
    // 40000 + 40000 + 22000 = 102000 UAH
    expect(summary.totalCashUah).toBeCloseTo(102000, 8);
  });

  it('groups stocks by ticker, separates active vs closed positions, and calculates weighted avg price & P&L', () => {
    const txs: StockTransaction[] = [
      {
        id: 's1',
        date: '2025-01-01',
        ticker: 'AAPL',
        exchange: 'NASDAQ',
        shares: 10,
        priceUsd: 100,
        feeUsd: 2,
        comment: 'buy 1',
      },
      {
        id: 's2',
        date: '2025-02-01',
        ticker: 'aapl',
        exchange: 'NASDAQ',
        shares: 10,
        priceUsd: 120,
        feeUsd: 2,
        comment: 'buy 2',
      },
      {
        id: 's3',
        date: '2025-01-15',
        ticker: 'MSFT',
        exchange: 'NASDAQ',
        shares: 5,
        priceUsd: 300,
        feeUsd: 1,
        comment: 'buy MSFT',
      },
      {
        id: 's4',
        date: '2025-03-15',
        ticker: 'MSFT',
        exchange: 'NASDAQ',
        shares: -5,
        priceUsd: 340,
        feeUsd: 1,
        comment: 'close MSFT',
      },
    ];

    const res = calcStockHoldings(txs, { AAPL: 130, MSFT: 350 });
    expect(res.activeHoldings).toHaveLength(1);
    expect(res.closedHoldings).toHaveLength(1);

    const aapl = res.activeHoldings[0]!;
    expect(aapl.ticker).toBe('AAPL');
    expect(aapl.shares).toBe(20);
    expect(aapl.avgBuyPriceUsd).toBeCloseTo(110, 6);
    expect(aapl.costBasisUsd).toBeCloseTo(2204, 6);
    expect(aapl.marketValueUsd).toBeCloseTo(2600, 6);
    expect(aapl.unrealizedPnlUsd).toBeCloseTo(396, 6);

    const msft = res.closedHoldings[0]!;
    expect(msft.ticker).toBe('MSFT');
    expect(msft.isActive).toBe(false);
    expect(msft.shares).toBe(0);
    // Proceeds = 5*340 - 1 = 1699, Cost = 5*300 + 1 = 1501 => Realized P&L = 198
    expect(msft.realizedPnlUsd).toBeCloseTo(198, 6);
  });
});

describe('OVDP portfolio engine', () => {
  it('enforces strict purchaseDate < payoutDate rule, calculates breakeven rate and goal progress', () => {
    const issues: OvdpIssue[] = [
      {
        isin: 'UA4000227045',
        nominalUah: 1000,
        couponUah: 80,
        redemptionUah: 1000,
        maturityDate: '2026-05-20',
        schedule: [
          { date: '2025-05-20', type: 'COUPON' },
          { date: '2025-11-20', type: 'COUPON' },
          { date: '2026-05-20', type: 'COUPON' },
          { date: '2026-05-20', type: 'REDEMPTION' },
        ],
      },
    ];

    const purchases: OvdpPurchase[] = [
      {
        id: 'p1',
        purchaseDate: '2025-05-19', // strictly before May 20 -> INCLUDED in May 20 coupon
        isin: 'UA4000227045',
        isReinvestment: false,
        priceUah: 1000,
        quantity: 10,
        usdRateAtPurchase: 40,
      },
      {
        id: 'p2',
        purchaseDate: '2025-05-20', // equal to May 20 -> EXCLUDED from May 20 coupon
        isin: 'UA4000227045',
        isReinvestment: false,
        priceUah: 1000,
        quantity: 5,
        usdRateAtPurchase: 40,
      },
      {
        id: 'p3',
        purchaseDate: '2025-05-21', // after May 20 -> EXCLUDED from May 20 coupon, INCLUDED in Nov 20+
        isin: 'UA4000227045',
        isReinvestment: true,
        priceUah: 1000,
        quantity: 5,
        usdRateAtPurchase: 41,
      },
    ];

    const overrides: OvdpPayoutOverride[] = [
      {
        key: 'UA4000227045_2025-05-20',
        receivedConfirmed: true,
        actualUsdRate: 41,
      },
    ];

    const result = calcOvdpPortfolio(issues, purchases, overrides, {
      currentUsdRate: 42,
      ovdpSpread: 0,
      ovdpGoalUah: 50000,
    });

    const may20 = result.payouts.find((p) => p.date === '2025-05-20');
    const nov20 = result.payouts.find((p) => p.date === '2025-11-20');
    const may26Coupon = result.payouts.find(
      (p) => p.date === '2026-05-20' && p.type === 'COUPON',
    );
    const may26Redemption = result.payouts.find(
      (p) => p.date === '2026-05-20' && p.type === 'REDEMPTION',
    );

    // Only p1 (10 bonds) was bought strictly before 2025-05-20
    expect(may20?.eligibleQty).toBe(10);
    expect(may20?.amountUah).toBe(800);
    expect(may20?.isPaid).toBe(true);

    // All 3 purchases (10 + 5 + 5 = 20 bonds) are before 2025-11-20
    expect(nov20?.eligibleQty).toBe(20);
    expect(nov20?.amountUah).toBe(1600);
    expect(may26Coupon?.eligibleQty).toBe(20);
    expect(may26Coupon?.amountUah).toBe(1600);
    expect(may26Redemption?.eligibleQty).toBe(20);
    expect(may26Redemption?.amountUah).toBe(20000);

    // Costs: own = 15 * 1000 = 15000 UAH (375 USD); reinvested = 5 * 1000 = 5000 UAH
    expect(result.ownInvestedUah).toBe(15000);
    expect(result.ownInvestedUsd).toBeCloseTo(375, 6);
    expect(result.reinvestedUah).toBe(5000);
    expect(result.totalCostUah).toBe(20000);

    // Unpaid future payouts = 1600 + 1600 + 20000 = 23200 UAH
    expect(result.receivedPayoutsUah).toBe(800);
    expect(result.futurePayoutsUah).toBe(23200);
    // Expected profit UAH = (800 + 23200) - 20000 = 4000 UAH
    expect(result.expectedProfitUah).toBe(4000);

    // Breakeven USD rate = futurePayoutsUah / ownInvestedUsd = 23200 / 375
    expect(result.breakevenUsdRate).toBeCloseTo(23200 / 375, 6);

    // Goal progress = 23200 / 50000 = 46.4%
    expect(result.goalProgress.currentValueUah).toBe(23200);
    expect(result.goalProgress.remainingUah).toBe(26800);
    expect(result.goalProgress.progressPct).toBeCloseTo(46.4, 6);
    expect(result.simpleAnnualYieldUah).toBeGreaterThan(0);
  });

  it('respects qtyOverride on a scheduled payout row', () => {
    const issues: OvdpIssue[] = [
      {
        isin: 'UA4000111111',
        nominalUah: 1000,
        couponUah: 100,
        redemptionUah: 1000,
        maturityDate: '2026-12-01',
        schedule: [{ date: '2026-06-01', type: 'COUPON' }],
      },
    ];
    const purchases: OvdpPurchase[] = [
      {
        id: 'p1',
        purchaseDate: '2026-01-01',
        isin: 'UA4000111111',
        isReinvestment: false,
        priceUah: 1000,
        quantity: 10,
        usdRateAtPurchase: 40,
      },
    ];
    const overrides: OvdpPayoutOverride[] = [
      { key: 'UA4000111111_2026-06-01', qtyOverride: 7 },
    ];

    const res = calcOvdpPortfolio(issues, purchases, overrides, {
      currentUsdRate: 42,
    });
    expect(res.payouts[0]?.calculatedQty).toBe(10);
    expect(res.payouts[0]?.eligibleQty).toBe(7);
    expect(res.payouts[0]?.amountUah).toBe(700);
  });

  it('computes currentMarketValueUah (nominal + NKD) separately from futurePayoutsUah', () => {
    const issues: OvdpIssue[] = [
      {
        isin: 'UA4000227045',
        nominalUah: 1000,
        couponUah: 80,
        redemptionUah: 1000,
        maturityDate: '2026-11-20',
        schedule: [
          { date: '2025-11-20', type: 'COUPON' },
          { date: '2026-05-20', type: 'COUPON' },
          { date: '2026-11-20', type: 'COUPON' },
          { date: '2026-11-20', type: 'REDEMPTION' },
        ],
      },
    ];

    const purchases: OvdpPurchase[] = [
      {
        id: 'p1',
        purchaseDate: '2025-11-10',
        isin: 'UA4000227045',
        isReinvestment: false,
        priceUah: 1010,
        quantity: 10,
        usdRateAtPurchase: 41,
      },
    ];

    const overrides: OvdpPayoutOverride[] = [
      {
        key: 'UA4000227045_2025-11-20',
        receivedConfirmed: true,
        actualUsdRate: 41.5,
      },
    ];

    // Halfway between 2025-11-20 and 2026-05-20 (181 days total; 2026-02-19 is 91 days elapsed)
    const result = calcOvdpPortfolio(issues, purchases, overrides, {
      currentUsdRate: 42,
      asOfDate: '2026-02-19',
    });

    const expectedNkd = 10 * 80 * (91 / 181);
    const expectedMarketVal = 10 * 1000 + expectedNkd;

    expect(result.accruedInterestUah).toBeCloseTo(expectedNkd, 4);
    expect(result.currentMarketValueUah).toBeCloseTo(expectedMarketVal, 4);
    expect(result.currentMarketValueUsd).toBeCloseTo(expectedMarketVal / 42, 4);
    expect(result.totalCostUah).toBe(10_100);
    // Future payouts = 2 unpaid coupons (1600) + redemption (10000) = 11600 (strictly > currentMarketValueUah)
    expect(result.futurePayoutsUah).toBe(11_600);
    expect(result.currentMarketValueUah).toBeLessThan(result.futurePayoutsUah);
  });
});

describe('Loan FX savings & scenario curve', () => {
  it('computes FX savings per installment and depreciation curve for future unpaid rows', () => {
    const rateIn1Year = calcScenarioUsdRate(40, 10, '2026-01-01', '2027-01-01');
    expect(rateIn1Year).toBeCloseTo(44, 6);

    const loan: Loan = {
      id: 'loan-1',
      name: 'Auto',
      type: 'AUTO',
      contractNumber: 'A-1',
      contractDate: '2025-01-01',
      totalAssetCostUah: 800000,
      downPaymentUah: 400000,
      principalUah: 400000,
      baseUsdRate: 40,
      rateInitialPct: 5,
      isActive: true,
    };

    const payments: LoanPayment[] = [
      {
        id: 'lp-1',
        loanId: 'loan-1',
        paymentNumber: 1,
        dueDate: '2026-01-01',
        principalUah: 40000,
        interestUah: 4000,
        commissionUah: 0,
        totalPaymentUah: 44000,
        remainingBalanceUah: 360000,
        isPaid: true,
        actualUsdRate: 44,
      },
      {
        id: 'lp-2',
        loanId: 'loan-1',
        paymentNumber: 2,
        dueDate: '2027-01-01',
        principalUah: 40000,
        interestUah: 4000,
        commissionUah: 0,
        totalPaymentUah: 44000,
        remainingBalanceUah: 320000,
        isPaid: false,
      },
    ];

    const summary = calcLoanSummary(loan, payments, {
      currentUsdRate: 40,
      annualDepreciationPct: 10,
      asOfDate: '2026-01-01',
    });

    // Row 1 paid at 44 vs base 40: 44000/40 - 44000/44 = 1100 - 1000 = 100 USD
    expect(summary.rows[0]?.fxSavingsUsd).toBeCloseTo(100, 6);
    // Row 2 unpaid 1 year out at 10% dep => scenario rate = 44 => 100 USD saved
    expect(summary.rows[1]?.appliedUsdRate).toBeCloseTo(44, 6);
    expect(summary.rows[1]?.fxSavingsUsd).toBeCloseTo(100, 6);
    expect(summary.totalFxSavingsUsd).toBeCloseTo(200, 6);
  });
});

describe('Mortgage simulator', () => {
  function buildMortgageFixture(): {
    mortgageLoan: Loan;
    mortgagePayments: LoanPayment[];
    autoLoan: Loan;
    autoLoanPayments: LoanPayment[];
  } {
    const mortgageLoan: Loan = {
      id: 'm-1',
      name: 'Є-Оселя',
      type: 'MORTGAGE',
      contractNumber: 'M-100',
      contractDate: '2025-01-01',
      totalAssetCostUah: 2000000,
      downPaymentUah: 400000,
      principalUah: 1000000,
      baseUsdRate: 40,
      rateInitialPct: 7,
      rateStepUpPct: 10,
      rateStepUpDate: '2028-01-15',
      isActive: true,
    };

    // 36 unpaid monthly payments starting 2026-01-15 through 2028-12-15
    const mortgagePayments: LoanPayment[] = [];
    let balance = 1_000_000;
    const principalStep = 10_000;
    for (let i = 0; i < 36; i++) {
      const year = 2026 + Math.floor(i / 12);
      const month = (i % 12) + 1;
      const dueDate = `${year}-${String(month).padStart(2, '0')}-15`;
      const interest = 5000;
      balance -= principalStep;
      mortgagePayments.push({
        id: `mp-${i + 1}`,
        loanId: 'm-1',
        paymentNumber: i + 1,
        dueDate,
        principalUah: principalStep,
        interestUah: interest,
        commissionUah: 0,
        totalPaymentUah: principalStep + interest,
        remainingBalanceUah: balance,
        isPaid: false,
      });
    }

    const autoLoan: Loan = {
      id: 'a-1',
      name: 'Suzuki',
      type: 'AUTO',
      contractNumber: 'A-200',
      contractDate: '2024-01-10',
      totalAssetCostUah: 900000,
      downPaymentUah: 300000,
      principalUah: 600000,
      baseUsdRate: 38,
      rateInitialPct: 0.01,
      isActive: true,
    };

    // Auto loan finishes in 2026-06-10 with monthly payment 25,000 UAH
    const autoLoanPayments: LoanPayment[] = [
      {
        id: 'ap-1',
        loanId: 'a-1',
        paymentNumber: 1,
        dueDate: '2026-05-10',
        principalUah: 24900,
        interestUah: 100,
        commissionUah: 0,
        totalPaymentUah: 25000,
        remainingBalanceUah: 25000,
        isPaid: false,
      },
      {
        id: 'ap-2',
        loanId: 'a-1',
        paymentNumber: 2,
        dueDate: '2026-06-10',
        principalUah: 24900,
        interestUah: 100,
        commissionUah: 0,
        totalPaymentUah: 25000,
        remainingBalanceUah: 0,
        isPaid: false,
      },
    ];

    return { mortgageLoan, mortgagePayments, autoLoan, autoLoanPayments };
  }

  it('computes recurrence, crossing point, saved interest, 12m coverage, and sensitivity tables', () => {
    const ctx = buildMortgageFixture();
    const res = simulateMortgage(ctx, {
      startPotUah: 200_000,
      monthlyContributionUah: 25_000,
      annualYieldPct: 16,
      taxPct: 0,
      annualDevaluationPct: 8,
      redirectAutoLoan: false,
      currentUsdRate: 42,
      asOfDate: '2026-01-01',
    });

    // Exact mrate = (1 + 0.16)^(1/12) - 1
    const expectedMrate = Math.pow(1.16, 1 / 12) - 1;
    expect(res.monthlyRate).toBeCloseTo(expectedMrate, 10);

    // income[0] = 0, pot[0] = startPot + contrib[0] = 225,000
    expect(res.series[0]?.incomeUah).toBe(0);
    expect(res.series[0]?.potUah).toBeCloseTo(225_000, 6);

    // income[1] = pot[0] * mrate, pot[1] = pot[0] + income[1] + contrib[1]
    const expectedIncome1 = 225_000 * expectedMrate;
    expect(res.series[1]?.incomeUah).toBeCloseTo(expectedIncome1, 6);
    expect(res.series[1]?.potUah).toBeCloseTo(225_000 + expectedIncome1 + 25_000, 6);

    // Crossing point must exist and satisfy pot >= remainingBalance
    expect(res.crossingPoint).not.toBeNull();
    const cp = res.crossingPoint!;
    expect(cp.potUah).toBeGreaterThanOrEqual(cp.remainingBalanceUah);
    if (cp.monthIndex > 0) {
      const prev = res.series[cp.monthIndex - 1]!;
      expect(prev.potUah).toBeLessThan(prev.remainingBalanceUah);
    }

    // Saved interest = remaining months after crossing * 5000 UAH
    const skippedMonths = res.series.length - 1 - cp.monthIndex;
    expect(res.savedInterestUah).toBeCloseTo(skippedMonths * 5000, 6);
    expect(res.savedInterestUsd).toBeGreaterThan(0);

    // 12-month interest = 12 * 5000 = 60,000; 12-month total payments = 12 * 15,000 = 180,000
    // startPot income = 200,000 * 0.16 = 32,000
    expect(res.next12mInterestUah).toBe(60_000);
    expect(res.next12mTotalPaymentsUah).toBe(180_000);
    expect(res.interestCoverage12mPct).toBeCloseTo((32_000 / 60_000) * 100, 6);
    expect(res.totalPaymentCoverage12mPct).toBeCloseTo((32_000 / 180_000) * 100, 6);
    // 0% mortgage capital = 60,000 / 0.16 = 375,000 UAH; remaining = 175,000 UAH (not 375,000)
    expect(res.fullCoverageCapitalUah).toBeCloseTo(375_000, 6);
    expect(res.remainingForInterestCoverageUah).toBeCloseTo(175_000, 6);
    expect(res.remainingForInterestCoverageUsd).toBeCloseTo(175_000 / 42, 6);
    // Self-paying mortgage capital = 180,000 / 0.16 = 1,125,000 UAH; remaining = 925,000 UAH
    expect(res.selfPayingCapitalUah).toBeCloseTo(1_125_000, 6);
    expect(res.remainingForSelfPayingUah).toBeCloseTo(925_000, 6);
    expect(res.remainingForSelfPayingUsd).toBeCloseTo(925_000 / 42, 6);

    // Sensitivity matrix is 5x5 and FX table has 5 scenarios
    expect(res.sensitivityMatrix.yields).toHaveLength(5);
    expect(res.sensitivityMatrix.contributions).toHaveLength(5);
    expect(res.sensitivityMatrix.rows).toHaveLength(5);
    expect(res.sensitivityMatrix.rows[0]).toHaveLength(5);
    expect(res.fxSensitivityTable).toHaveLength(5);
  });

  it('accelerates crossing point when redirectAutoLoan is enabled starting the month after final auto payment', () => {
    const ctx = buildMortgageFixture();
    const baseInput = {
      startPotUah: 100_000,
      monthlyContributionUah: 15_000,
      annualYieldPct: 16,
      taxPct: 0,
      annualDevaluationPct: 8,
      currentUsdRate: 42,
      asOfDate: '2026-01-01',
    };

    const withoutRedirect = simulateMortgage(ctx, {
      ...baseInput,
      redirectAutoLoan: false,
    });
    const withRedirect = simulateMortgage(ctx, {
      ...baseInput,
      redirectAutoLoan: true,
    });

    // Auto loan ends 2026-06-10 -> June 2026 (index 5) must NOT have redirect; July 2026 (index 6) MUST add 25,000
    expect(withRedirect.series[5]?.dueDate).toBe('2026-06-15');
    expect(withRedirect.series[5]?.autoRedirectUah).toBe(0);
    expect(withRedirect.series[6]?.dueDate).toBe('2026-07-15');
    expect(withRedirect.series[6]?.autoRedirectUah).toBe(25_000);
    expect(withRedirect.series[6]?.totalContributionUah).toBe(40_000);

    // Redirecting auto loan strictly accelerates crossing and increases saved interest
    expect(withRedirect.crossingPoint).not.toBeNull();
    expect(withoutRedirect.crossingPoint).not.toBeNull();
    expect(withRedirect.crossingPoint!.monthsToCrossing).toBeLessThan(
      withoutRedirect.crossingPoint!.monthsToCrossing,
    );
    expect(withRedirect.savedInterestUah).toBeGreaterThan(
      withoutRedirect.savedInterestUah,
    );
    // With redirect it crosses before 2028-01-15 step-up, without redirect it crosses after
    expect(withRedirect.beforeStepUp).toBe(true);
    expect(withoutRedirect.beforeStepUp).toBe(false);
  });

  it('computes mortgage USD breakeven rate (~79.87 UAH/USD) and annual devaluation (~7.67%/yr) for full 20y term and early payoff', () => {
    // 20-year (240 months) eOselia mortgage: 7% for years 1-10, 10% for years 11-20, classic/declining principal
    const principal = 2_490_000;
    const baseUsdRate = 41.5; // 60,000 USD principal
    const downPaymentUah = 622_500; // 15,000 USD down payment -> total 75,000 USD / 61 m2 = 1229.51 $/m2
    const mortgageLoan: Loan = {
      id: 'm-20y',
      name: 'єОселя 20р',
      type: 'MORTGAGE',
      contractNumber: 'EO-20',
      contractDate: '2026-01-01',
      totalAssetCostUah: principal + downPaymentUah,
      downPaymentUah,
      principalUah: principal,
      baseUsdRate,
      rateInitialPct: 7,
      rateStepUpPct: 10,
      rateStepUpDate: '2036-01-15',
      areaSqm: 61,
      isActive: true,
    };

    // Build 240-month annuity schedule with 7% first 10y, then 10% for remaining 10y
    const mortgagePayments: LoanPayment[] = [];
    let balance = principal;
    const r1 = 0.07 / 12;
    const pmt1 = (principal * r1) / (1 - Math.pow(1 + r1, -240));
    let pmt2 = 0;

    for (let i = 0; i < 240; i += 1) {
      const year = 2026 + Math.floor(i / 12);
      const month = (i % 12) + 1;
      const dueDate = `${year}-${String(month).padStart(2, '0')}-15`;

      const isStepUp = i >= 120;
      const r = isStepUp ? 0.1 / 12 : r1;
      if (i === 120) {
        pmt2 = (balance * r) / (1 - Math.pow(1 + r, -120));
      }
      const pmt = isStepUp ? pmt2 : pmt1;
      const interest = balance * r;
      const prin = i === 239 ? balance : pmt - interest;
      balance = Math.max(0, balance - prin);

      mortgagePayments.push({
        id: `m20-${i + 1}`,
        loanId: 'm-20y',
        paymentNumber: i + 1,
        dueDate,
        principalUah: prin,
        interestUah: interest,
        commissionUah: 0,
        totalPaymentUah: prin + interest,
        remainingBalanceUah: balance,
        isPaid: false,
      });
    }

    const res = simulateMortgage(
      { mortgageLoan, mortgagePayments },
      {
        startPotUah: 300_000,
        monthlyContributionUah: 30_000,
        annualYieldPct: 14,
        taxPct: 0,
        annualDevaluationPct: 5,
        redirectAutoLoan: false,
        currentUsdRate: baseUsdRate,
        asOfDate: '2026-01-01',
      },
    );

    const { fullTerm, earlyPayoff, purchasePricePerSqmUsd } = res.usdBreakeven;

    // Purchase price = (15,000 + 60,000) / 61 = 1229.51 $/m²
    expect(purchasePricePerSqmUsd).toBeCloseTo(75_000 / 61, 2);

    // Full 20y term breakeven rate ~79.87 ₴/$ and breakeven annual devaluation ~7.67%/yr
    expect(fullTerm.avgBreakevenUsdRate).toBeGreaterThan(78);
    expect(fullTerm.avgBreakevenUsdRate).toBeLessThan(83);
    expect(fullTerm.breakevenAnnualDevaluationPct).toBeGreaterThan(7);
    expect(fullTerm.breakevenAnnualDevaluationPct).toBeLessThan(8.5);

    // Verify exact bisection identity: at breakevenAnnualDevaluationPct, effective $/m² == purchase $/m²
    const atBreakeven = simulateMortgage(
      { mortgageLoan, mortgagePayments },
      {
        startPotUah: 300_000,
        monthlyContributionUah: 30_000,
        annualYieldPct: 14,
        taxPct: 0,
        annualDevaluationPct: fullTerm.breakevenAnnualDevaluationPct,
        redirectAutoLoan: false,
        currentUsdRate: baseUsdRate,
        asOfDate: '2026-01-01',
      },
    );
    expect(atBreakeven.usdBreakeven.fullTerm.effectivePricePerSqmUsd).toBeCloseTo(
      purchasePricePerSqmUsd,
      4,
    );
    expect(atBreakeven.usdBreakeven.fullTerm.deltaPricePerSqmUsd).toBeCloseTo(0, 4);

    // Early payoff has strictly lower total UAH to pay and lower breakeven USD rate than full 20y term
    expect(res.crossingPoint).not.toBeNull();
    expect(earlyPayoff.avgBreakevenUsdRate).toBeLessThan(fullTerm.avgBreakevenUsdRate);
    expect(earlyPayoff.effectivePricePerSqmUsd).toBeLessThan(
      fullTerm.effectivePricePerSqmUsd,
    );
  });
});
