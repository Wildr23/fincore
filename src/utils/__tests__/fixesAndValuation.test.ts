import { describe, expect, it } from 'vitest';
import { sanitizeUsdLoanPayments } from '../../db/database';
import type {
  Loan,
  LoanPayment,
  OvdpIssue,
  OvdpPayoutOverride,
  OvdpPurchase,
} from '../../types/finance';
import {
  buildAutoRiaUrl,
  buildLunStatUrl,
  calcIndicativeDepreciatedValue,
  calcPricePerSqmUsd,
  calcRealEstateValueFromSqm,
  findLunCityBenchmark,
} from '../assetValuation';
import { parseIcuReportText, reconcileIcuReport } from '../icuPdfParser';
import { calcLoanSummary } from '../loanCalc';
import {
  calcOvdpPortfolio,
  splitOvdpPurchaseFunding,
} from '../portfolioCalc';

describe('USD loan UAH-payment sanitizer', () => {
  const usdLoan: Loan = {
    id: 'loan-apt-2019',
    name: 'Квартира 2019 (Виплачена)',
    type: 'MORTGAGE',
    currency: 'USD',
    contractNumber: '2019-07-17',
    contractDate: '2019-07-17',
    totalAssetCostUah: 1_105_562,
    downPaymentUah: 391_500,
    principalUah: 25_900,
    baseUsdRate: 26.1,
    rateInitialPct: 0,
    isActive: false,
  };

  const uahCorruptedPayments: LoanPayment[] = [
    {
      id: 'p1',
      loanId: 'loan-apt-2019',
      paymentNumber: 1,
      dueDate: '2019-08-20',
      principalUah: 254_000, // 10 000 USD * 25.4
      interestUah: 0,
      commissionUah: 0,
      totalPaymentUah: 254_000,
      remainingBalanceUah: 0,
      isPaid: true,
      actualUsdRate: 25.4,
    },
    {
      id: 'p2',
      loanId: 'loan-apt-2019',
      paymentNumber: 2,
      dueDate: '2020-04-28',
      principalUah: 460_062, // 15 900 USD * 28.9347...
      interestUah: 0,
      commissionUah: 0,
      totalPaymentUah: 460_062,
      remainingBalanceUah: 0,
      isPaid: true,
      actualUsdRate: 28.934717,
    },
  ];

  it('converts UAH-scaled USD loan payments to native USD and is idempotent', () => {
    const first = sanitizeUsdLoanPayments([usdLoan], uahCorruptedPayments);
    expect(first.changed).toBe(true);
    expect(first.changedIds).toEqual(['p1', 'p2']);
    expect(first.payments[0]!.principalUah).toBe(10_000);
    expect(first.payments[1]!.principalUah).toBe(15_900);

    const summary = calcLoanSummary(usdLoan, first.payments, {
      currentUsdRate: 42,
    });
    expect(summary.paidTotalUsd).toBeCloseTo(25_900, 1);
    expect(summary.paidTotalUah).toBeCloseTo(714_062, 0);

    // Running sanitizer a second time must be a no-op
    const second = sanitizeUsdLoanPayments([usdLoan], first.payments);
    expect(second.changed).toBe(false);
    expect(second.changedIds).toEqual([]);
  });

  it('does not touch UAH loans or already-USD loans', () => {
    const uahLoan: Loan = { ...usdLoan, id: 'uah-1', currency: 'UAH' };
    const uahRows = uahCorruptedPayments.map((p) => ({ ...p, loanId: 'uah-1' }));
    const res = sanitizeUsdLoanPayments([uahLoan], uahRows);
    expect(res.changed).toBe(false);
  });
});

describe('OVDP partial reinvestment & available payout pool', () => {
  const issue: OvdpIssue = {
    isin: 'UA4000239081',
    nominalUah: 1000,
    couponUah: 82.2,
    redemptionUah: 1082.2,
    maturityDate: '2027-08-25',
    schedule: [
      { date: '2026-08-26', type: 'COUPON' },
      { date: '2027-08-25', type: 'REDEMPTION' },
    ],
  };

  it('splits OWN, MIXED, REINVEST, clamps bounds, and falls back to legacy isReinvestment', () => {
    const ownSplit = splitOvdpPurchaseFunding({
      id: '1',
      purchaseDate: '2026-08-10',
      isin: issue.isin,
      isReinvestment: false,
      priceUah: 1000,
      quantity: 10,
      usdRateAtPurchase: 42,
    });
    expect(ownSplit).toEqual({
      totalUah: 10_000,
      reinvestedUah: 0,
      ownUah: 10_000,
      mode: 'OWN',
    });

    const mixedSplit = splitOvdpPurchaseFunding({
      id: '2',
      purchaseDate: '2026-12-08',
      isin: issue.isin,
      isReinvestment: false,
      reinvestedAmountUah: 562.94,
      priceUah: 1041.71,
      quantity: 19,
      usdRateAtPurchase: 45.39,
    });
    expect(mixedSplit.mode).toBe('MIXED');
    expect(mixedSplit.totalUah).toBeCloseTo(19_792.49, 2);
    expect(mixedSplit.reinvestedUah).toBeCloseTo(562.94, 2);
    expect(mixedSplit.ownUah).toBeCloseTo(19_229.55, 2);

    const clampedSplit = splitOvdpPurchaseFunding({
      id: '3',
      purchaseDate: '2026-08-26',
      isin: issue.isin,
      isReinvestment: false,
      reinvestedAmountUah: 99_999,
      priceUah: 1000,
      quantity: 5,
      usdRateAtPurchase: 44,
    });
    expect(clampedSplit.mode).toBe('REINVEST');
    expect(clampedSplit.reinvestedUah).toBe(5000);
    expect(clampedSplit.ownUah).toBe(0);
  });

  it('computes ownInvested, reinvested, withdrawnPayoutsUah, and availableReinvestPoolUah', () => {
    const purchases: OvdpPurchase[] = [
      {
        id: 'p1',
        purchaseDate: '2026-08-10',
        isin: issue.isin,
        isReinvestment: false,
        priceUah: 1000,
        quantity: 100, // eligible for 8 220 UAH coupon on 2026-08-26
        usdRateAtPurchase: 44,
      },
      {
        id: 'p2',
        purchaseDate: '2026-08-26',
        isin: issue.isin,
        isReinvestment: true,
        priceUah: 1000,
        quantity: 7, // 7 000 reinvested
        usdRateAtPurchase: 44,
      },
      {
        id: 'p3',
        purchaseDate: '2026-09-01',
        isin: issue.isin,
        isReinvestment: false,
        reinvestedAmountUah: 573.7,
        priceUah: 1000,
        quantity: 10, // 573.70 reinvested + 9 426.30 own
        usdRateAtPurchase: 44,
      },
    ];
    const overrides: OvdpPayoutOverride[] = [
      {
        key: 'UA4000239081_2026-08-26',
        receivedConfirmed: true,
        actualUsdRate: 44.5,
        withdrawnUah: 646.3,
      },
    ];

    const summary = calcOvdpPortfolio([issue], purchases, overrides, {
      currentUsdRate: 44.5,
      asOfDate: '2026-09-02',
    });

    expect(summary.receivedPayoutsUah).toBeCloseTo(8220, 2);
    expect(summary.reinvestedUah).toBeCloseTo(7573.7, 2);
    expect(summary.ownInvestedUah).toBeCloseTo(109_426.3, 2);
    expect(summary.withdrawnPayoutsUah).toBeCloseTo(646.3, 2);
    expect(summary.availableReinvestPoolUah).toBeCloseTo(0, 2);
  });
});

describe('ICU Section 4 2-bucket cash ledger reconciliation', () => {
  const ICU_MIXED_TEXT = `
ЗВІТ ТОРГОВЦЯ вiд 14.12.2026 року
за період: 01.01.2026 р. - 13.12.2026 р.

РОЗДІЛ 2 - РЕЄСТР ЗАМОВЛЕНЬ ТА ДОГОВОРІВ
ЗМФ-260430-1743 30.04.2026 AON Купівля БВ-1 30.04.2026 ПрАТ "ФБ "Перспектива" UA4000236475 3 1 053,45 3 160,35 UAH - - - 30.04.2026 30.04.2026
ЗМФ-260504-3533 04.05.2026 AON Купівля БВ-2 04.05.2026 ПрАТ "ФБ "Перспектива" UA4000236475 5 1 055,20 5 276,00 UAH - - - 04.05.2026 04.05.2026
ЗМФ-260826-2325 26.08.2026 AON Купівля БВ-3 26.08.2026 ПрАТ "ФБ "Перспектива" UA4000239081 10 1 003,97 10 039,70 UAH - - - 26.08.2026 26.08.2026

РОЗДІЛ 4 - НЕТОРГОВІ ОПЕРАЦІЇ З ГК
29.04.2026 Зарахування купонного доходу за ФІ 3 555,20 UAH
04.05.2026 Зарахування ГК 4 881,15 UAH
26.08.2026 Зарахування купонного доходу за ФІ 10 686,00 UAH
27.08.2026 Списання ГК -646,30 UAH

РОЗДІЛ 6 - Ліміт інвестування
UAH 59 453,41 59 453,41
`;

  it('parses deposits, coupons, and withdrawals and computes exact mixed reinvestment & coupon withdrawals', () => {
    const parsed = parseIcuReportText(ICU_MIXED_TEXT);
    expect(parsed.cashOperations).toHaveLength(4);
    expect(parsed.cashOperations.map((o) => o.type)).toEqual([
      'COUPON',
      'DEPOSIT',
      'COUPON',
      'WITHDRAWAL',
    ]);
    expect(parsed.cashOperations[3]!.amountUah).toBe(-646.3);

    const issues: OvdpIssue[] = [
      {
        isin: 'UA4000239081',
        nominalUah: 1000,
        couponUah: 82.2,
        redemptionUah: 1082.2,
        maturityDate: '2027-08-25',
        schedule: [{ date: '2026-08-26', type: 'COUPON' }],
      },
    ];

    const existingPurchases: OvdpPurchase[] = [
      {
        id: 'legacy-mixed',
        purchaseDate: '2026-05-04',
        isin: 'UA4000236475',
        isReinvestment: false, // previously marked 100% own
        priceUah: 1055.2,
        quantity: 5,
        usdRateAtPurchase: 44.2,
      },
    ];

    const rec = reconcileIcuReport(parsed, existingPurchases, issues, []);
    const tFullReinv = rec.trades.find(
      (t) => t.trade.orderNumber === 'ЗМФ-260430-1743',
    );
    const tMixed = rec.trades.find(
      (t) => t.trade.orderNumber === 'ЗМФ-260504-3533',
    );
    const tAugReinv = rec.trades.find(
      (t) => t.trade.orderNumber === 'ЗМФ-260826-2325',
    );

    expect(tFullReinv?.suggestedReinvestment).toBe(true);
    expect(tFullReinv?.suggestedReinvestedAmountUah).toBe(3160.35);

    // 3555.20 - 3160.35 = 394.85 leftover coupon carried into 2026-05-04 purchase!
    expect(tMixed?.status).toBe('DUPLICATE');
    expect(tMixed?.fundingDrift).toBe(true);
    expect(tMixed?.suggestedReinvestment).toBe(false);
    expect(tMixed?.suggestedReinvestedAmountUah).toBe(394.85);
    expect(tMixed?.suggestedOwnAmountUah).toBe(4881.15);

    expect(tAugReinv?.suggestedReinvestment).toBe(true);
    expect(tAugReinv?.suggestedReinvestedAmountUah).toBe(10_039.7);

    // 10 686.00 - 10 039.70 = 646.30 withdrawn on 27.08 -> attributed to 26.08 coupon
    const augCoupon = rec.coupons.find(
      (c) => c.matchedKey === 'UA4000239081_2026-08-26',
    );
    expect(augCoupon?.suggestedWithdrawnUah).toBe(646.3);
    expect(augCoupon?.needsWithdrawalUpdate).toBe(true);
  });
});

describe('Market valuation helpers (LUN & AUTO.RIA)', () => {
  it('calculates real estate value from area * pricePerSqmUsd and derives $/m²', () => {
    expect(calcRealEstateValueFromSqm(61.5, 1500)).toBe(92_250);
    expect(calcRealEstateValueFromSqm(0, 1500)).toBe(0);
    expect(calcPricePerSqmUsd(92_250, 61.5)).toBe(1500);
    expect(calcPricePerSqmUsd(50_000, undefined)).toBeNull();
  });

  it('finds Ukrainian city benchmarks and builds LUN Statistics URLs', () => {
    const lviv = findLunCityBenchmark('Львів');
    expect(lviv?.lunSlug).toBe('lviv');
    expect(lviv?.secondaryUsdPerSqm).toBeGreaterThan(0);

    expect(buildLunStatUrl('Львів')).toBe('https://lun.ua/stat/lviv');
    expect(buildLunStatUrl('kyiv')).toBe('https://lun.ua/stat/kyiv');
    expect(buildLunStatUrl('Невідоме місто')).toBe('https://lun.ua/stat');
  });

  it('builds AUTO.RIA URLs with make, model, and year filters', () => {
    expect(
      buildAutoRiaUrl({
        carMake: 'Suzuki',
        carModel: 'SX4 S-Cross',
        carYear: 2023,
      }),
    ).toBe(
      'https://auto.ria.com/uk/car/suzuki/sx4-s-cross/?year[0].gte=2023&year[0].lte=2023',
    );
    expect(buildAutoRiaUrl({ carMake: 'Toyota' })).toBe(
      'https://auto.ria.com/uk/car/toyota/',
    );
    expect(buildAutoRiaUrl({})).toBe('https://auto.ria.com/uk/car/used/');
  });

  it('computes indicative depreciated value from historicalPrice and annualChangePct', () => {
    const val = calcIndicativeDepreciatedValue(
      25_000,
      -10,
      '2024-01-01',
      '2026-01-01',
    );
    expect(val).toBeCloseTo(25_000 * Math.pow(0.9, 731 / 365), -1);
  });
});
