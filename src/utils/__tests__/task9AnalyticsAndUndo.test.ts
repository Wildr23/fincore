import { describe, expect, it } from 'vitest';
import {
  exportToJson,
  getPreImportSnapshot,
  importFromJson,
  restorePreImportSnapshot,
  savePreImportSnapshot,
  type FinCoreDB,
} from '../../db/database';
import {
  DEFAULT_APP_SETTINGS,
  type BankTransaction,
  type FinCoreData,
  type Loan,
  type OvdpIssue,
  type OvdpPurchase,
} from '../../types/finance';
import { calcRunwayMetrics } from '../budgetCalc';
import { generateLoanSchedule } from '../loanCalc';
import { simulateMortgage } from '../mortgageSimulator';
import { buildOvdpBondLadder, calcOvdpPortfolio } from '../portfolioCalc';
import {
  buildBankTransactionBaseKey,
  buildBankTransactionId,
  filterNewBankTransactions,
  findDuplicateBankTransactions,
} from '../ukrsibPdfParser';

function createInMemoryFinCoreDb(): FinCoreDB {
  const makeTable = <T extends Record<string, unknown>>(pk: string) => {
    const store = new Map<string, T>();
    return {
      toArray: async () => Array.from(store.values()).map((v) => structuredClone(v)),
      clear: async () => {
        store.clear();
      },
      bulkPut: async (rows: T[]) => {
        for (const row of rows) {
          store.set(String(row[pk]), structuredClone(row));
        }
      },
      bulkDelete: async (keys: string[]) => {
        for (const k of keys) {
          store.delete(k);
        }
      },
      get: async (key: string) => {
        const found = store.get(key);
        return found ? structuredClone(found) : undefined;
      },
      put: async (row: T) => {
        store.set(String(row[pk]), structuredClone(row));
        return row[pk];
      },
      delete: async (key: string) => {
        store.delete(key);
      },
    };
  };

  const fake = {
    fxTransactions: makeTable('id'),
    stockTransactions: makeTable('id'),
    ovdpIssues: makeTable('isin'),
    ovdpPurchases: makeTable('id'),
    ovdpPayoutOverrides: makeTable('key'),
    loans: makeTable('id'),
    loanPayments: makeTable('id'),
    physicalAssets: makeTable('id'),
    bankTransactions: makeTable('id'),
    netWorthSnapshots: makeTable('id'),
    meta: makeTable('key'),
    transaction: async (
      _mode: string,
      _tables: unknown,
      cb: () => Promise<unknown>,
    ) => cb(),
  };

  return fake as unknown as FinCoreDB;
}

function makeBankTx(
  overrides: Partial<BankTransaction> & {
    id: string;
    date: string;
    amountUah: number;
    description: string;
  },
): BankTransaction {
  return {
    month: overrides.date.slice(0, 7),
    originalCurrency: 'UAH',
    originalAmount: overrides.amountUah,
    category: 'LIVING',
    bankCategory: '',
    source: 'UKRSIB_PDF',
    ...overrides,
  };
}

describe('Content-based UKRSIB deduplication & duplicate cleanup', () => {
  it('skips incoming PDF transactions that match seeded ukrsib-* records despite mismatched IDs and IBAN noise', () => {
    const seededExisting: BankTransaction[] = [
      makeBankTx({
        id: 'ukrsib-2026-12-12-0001',
        date: '2026-12-12',
        amountUah: -2,
        description:
          'Комісія по рах. UA593510050000026206805459251 UAH за миттєвий зовнішній платіж СЕП',
      }),
      makeBankTx({
        id: 'ukrsib-2026-12-12-0002',
        date: '2026-12-12',
        amountUah: -704,
        description: 'Поповнення рахунку',
      }),
    ];

    const incomingFromPdf: BankTransaction[] = [
      makeBankTx({
        id: buildBankTransactionId(
          '2026-12-12',
          -2,
          'Комісія по рах. UAH за миттєвий зовнішній платіж СЕП',
          0,
        ),
        date: '2026-12-12',
        amountUah: -2,
        description: 'Комісія по рах. UAH за миттєвий зовнішній платіж СЕП',
      }),
      makeBankTx({
        id: buildBankTransactionId('2026-12-12', -704, 'Поповнення рахунку', 0),
        date: '2026-12-12',
        amountUah: -704,
        description: 'Поповнення рахунку',
      }),
      makeBankTx({
        id: buildBankTransactionId('2026-12-13', -350, 'Сільпо продукти', 0),
        date: '2026-12-13',
        amountUah: -350,
        description: 'Сільпо продукти',
      }),
    ];

    expect(buildBankTransactionBaseKey(seededExisting[0]!)).toBe(
      buildBankTransactionBaseKey(incomingFromPdf[0]!),
    );

    const res = filterNewBankTransactions(seededExisting, incomingFromPdf);
    expect(res.duplicateCount).toBe(2);
    expect(res.newTransactions).toHaveLength(1);
    expect(res.newTransactions[0]!.date).toBe('2026-12-13');
  });

  it('respects per-key occurrence counters (#1, #2) for legitimate same-day repeated transactions', () => {
    const existing: BankTransaction[] = [
      makeBankTx({
        id: 'ukrsib-2026-12-07-0001',
        date: '2026-12-07',
        amountUah: -2,
        description: 'Комісія по рах. UAH за миттєвий платіж',
      }),
      makeBankTx({
        id: 'ukrsib-2026-12-07-0002',
        date: '2026-12-07',
        amountUah: -2,
        description: 'Комісія по рах. UAH за миттєвий платіж',
      }),
    ];

    const incoming: BankTransaction[] = [
      makeBankTx({
        id: buildBankTransactionId(
          '2026-12-07',
          -2,
          'Комісія по рах. UAH за миттєвий платіж',
          0,
        ),
        date: '2026-12-07',
        amountUah: -2,
        description: 'Комісія по рах. UAH за миттєвий платіж',
      }),
      makeBankTx({
        id: buildBankTransactionId(
          '2026-12-07',
          -2,
          'Комісія по рах. UAH за миттєвий платіж',
          1,
        ),
        date: '2026-12-07',
        amountUah: -2,
        description: 'Комісія по рах. UAH за миттєвий платіж',
      }),
      makeBankTx({
        id: buildBankTransactionId(
          '2026-12-07',
          -2,
          'Комісія по рах. UAH за миттєвий платіж',
          2,
        ),
        date: '2026-12-07',
        amountUah: -2,
        description: 'Комісія по рах. UAH за миттєвий платіж',
      }),
    ];

    // #1 and #2 exist; #3 is genuinely new
    const res = filterNewBankTransactions(existing, incoming);
    expect(res.duplicateCount).toBe(2);
    expect(res.newTransactions).toHaveLength(1);
    expect(res.newTransactions[0]!.id.endsWith('_2')).toBe(true);
  });

  it('detects existing seeded+hash duplicates while keeping genuine repeated same-day rows', () => {
    const cleanSeeded: BankTransaction[] = [
      makeBankTx({
        id: 'ukrsib-2026-12-07-0001',
        date: '2026-12-07',
        amountUah: -2,
        description: 'Комісія по рах. UA593510050000026206805459251 UAH за платіж',
      }),
      makeBankTx({
        id: 'ukrsib-2026-12-07-0002',
        date: '2026-12-07',
        amountUah: -2,
        description: 'Комісія по рах. UA593510050000026206805459251 UAH за платіж',
      }),
    ];

    // No duplicates in clean seeded batch
    expect(findDuplicateBankTransactions(cleanSeeded).duplicateIds).toHaveLength(0);

    // After accidental PDF re-import added hash duplicates for the same 2 rows
    const doubled: BankTransaction[] = [
      ...cleanSeeded,
      makeBankTx({
        id: buildBankTransactionId('2026-12-07', -2, 'Комісія по рах. UAH за платіж', 0),
        date: '2026-12-07',
        amountUah: -2,
        description: 'Комісія по рах. UAH за платіж',
      }),
      makeBankTx({
        id: buildBankTransactionId('2026-12-07', -2, 'Комісія по рах. UAH за платіж', 1),
        date: '2026-12-07',
        amountUah: -2,
        description: 'Комісія по рах. UAH за платіж',
      }),
    ];

    const plan = findDuplicateBankTransactions(doubled);
    expect(plan.duplicateIds).toHaveLength(2);
    expect(plan.kept).toHaveLength(2);
    // Keeps original seeded IDs
    expect(plan.kept.map((t) => t.id)).toEqual([
      'ukrsib-2026-12-07-0001',
      'ukrsib-2026-12-07-0002',
    ]);
  });
});

describe('1-step pre-import undo snapshot', () => {
  it('automatically snapshots before importFromJson and atomically restores previous state', async () => {
    const fakeDb = createInMemoryFinCoreDb();

    const originalPayload: FinCoreData = {
      schemaVersion: 1,
      exportedAt: '2026-12-01T10:00:00.000Z',
      fxTransactions: [
        {
          id: 'fx-1',
          date: '2026-11-01',
          currency: 'USD',
          amount: 1000,
          rateUah: 41.5,
          comment: 'Initial USD',
        },
      ],
      stockTransactions: [],
      ovdpIssues: [],
      ovdpPurchases: [],
      ovdpPayoutOverrides: [],
      loans: [],
      loanPayments: [],
      physicalAssets: [],
      bankTransactions: [
        makeBankTx({
          id: 'ukrsib-2026-11-05-0001',
          date: '2026-11-05',
          amountUah: 90_000,
          category: 'SALARY',
          description: 'Заробітна плата',
        }),
      ],
      netWorthSnapshots: [],
      settings: {
        ...DEFAULT_APP_SETTINGS,
        sinkingFunds: [{ id: 'sf-1', name: 'КАСКО', annualAmountUah: 24_000 }],
      },
    };

    // Seed initial DB without undo snapshot
    await importFromJson(originalPayload, fakeDb, { skipUndoSnapshot: true });
    expect(await getPreImportSnapshot(fakeDb)).toBeUndefined();

    // Overwrite DB via JSON import (triggers automatic pre-import snapshot)
    const badImport: FinCoreData = {
      ...originalPayload,
      fxTransactions: [],
      bankTransactions: [],
      settings: { ...DEFAULT_APP_SETTINGS, sinkingFunds: [] },
    };
    await importFromJson(badImport, fakeDb, { undoReason: 'Імпорт JSON' });

    const afterImport = await exportToJson(fakeDb);
    expect(afterImport.fxTransactions).toHaveLength(0);
    expect(afterImport.bankTransactions).toHaveLength(0);

    const snap = await getPreImportSnapshot(fakeDb);
    expect(snap).toBeDefined();
    expect(snap!.reason).toBe('Імпорт JSON');
    expect(snap!.data.fxTransactions).toHaveLength(1);

    // Restore 1-step undo
    const restored = await restorePreImportSnapshot(fakeDb);
    expect(restored).not.toBeNull();
    expect(await getPreImportSnapshot(fakeDb)).toBeUndefined();

    const afterUndo = await exportToJson(fakeDb);
    expect(afterUndo.fxTransactions).toHaveLength(1);
    expect(afterUndo.fxTransactions[0]!.id).toBe('fx-1');
    expect(afterUndo.bankTransactions).toHaveLength(1);
    expect(afterUndo.settings.sinkingFunds).toHaveLength(1);
    expect(afterUndo.settings.sinkingFunds![0]!.annualAmountUah).toBe(24_000);
  });

  it('supports manual pre-import snapshot before PDF imports and restores cleanly', async () => {
    const fakeDb = createInMemoryFinCoreDb();
    await savePreImportSnapshot('Імпорт PDF (Укрсиб)', fakeDb);
    await fakeDb.bankTransactions.bulkPut([
      makeBankTx({
        id: 'new-1',
        date: '2026-12-10',
        amountUah: -500,
        description: 'Test',
      }),
    ]);

    expect((await exportToJson(fakeDb)).bankTransactions).toHaveLength(1);
    await restorePreImportSnapshot(fakeDb);
    expect((await exportToJson(fakeDb)).bankTransactions).toHaveLength(0);
  });
});

describe('Runway calculation (Подушка безпеки в місяцях)', () => {
  it('uses last 3 full calendar months excluding OVDP_TRANSFER and current partial month', () => {
    const txs: BankTransaction[] = [
      // Month 0 (excluded because only last 3 full months used: 09, 10, 11)
      makeBankTx({
        id: 'm0',
        date: '2026-08-10',
        amountUah: -100_000,
        category: 'LIVING',
        description: 'Old month',
      }),
      // Month 1: 2026-09 -> burn = 20k + 5k + 25k = 50k (OVDP 30k excluded!)
      makeBankTx({
        id: 'm1-c',
        date: '2026-09-10',
        amountUah: -20_000,
        category: 'CREDIT_EOSELIA',
        description: 'єОселя',
      }),
      makeBankTx({
        id: 'm1-i',
        date: '2026-09-12',
        amountUah: -5_000,
        category: 'INSURANCE',
        description: 'Страховка',
      }),
      makeBankTx({
        id: 'm1-l',
        date: '2026-09-15',
        amountUah: -25_000,
        category: 'LIVING',
        description: 'Побут',
      }),
      makeBankTx({
        id: 'm1-o',
        date: '2026-09-20',
        amountUah: -30_000,
        category: 'OVDP_TRANSFER',
        description: 'ICU',
      }),
      // Month 2: 2026-10 -> burn = 60k
      makeBankTx({
        id: 'm2-c',
        date: '2026-10-10',
        amountUah: -20_000,
        category: 'CREDIT_SUZUKI',
        description: 'Suzuki',
      }),
      makeBankTx({
        id: 'm2-l',
        date: '2026-10-15',
        amountUah: -40_000,
        category: 'LIVING',
        description: 'Побут',
      }),
      // Month 3: 2026-11 -> burn = 40k
      makeBankTx({
        id: 'm3-l',
        date: '2026-11-15',
        amountUah: -40_000,
        category: 'LIVING',
        description: 'Побут',
      }),
      // Current partial month 2026-12 -> excluded from full-month average
      makeBankTx({
        id: 'm4-cur',
        date: '2026-12-05',
        amountUah: -5_000,
        category: 'LIVING',
        description: 'Partial month',
      }),
    ];

    // Avg burn = (50k + 60k + 40k) / 3 = 50,000 UAH/month
    const runway = calcRunwayMetrics({
      bankTransactions: txs,
      cashUah: 200_000,
      ovdpUah: 550_000,
      activeLoanMonthlyUah: 40_000,
      asOfDate: '2026-12-14',
    });

    expect(runway.source).toBe('BANK_3M');
    expect(runway.monthsUsed).toBe(3);
    expect(runway.monthlyBurnUah).toBeCloseTo(50_000, 2);
    expect(runway.cashRunwayMonths).toBeCloseTo(4.0, 2);
    expect(runway.cashPlusOvdpRunwayMonths).toBeCloseTo(15.0, 2);
  });

  it('falls back to active loan monthly obligations when no bank history exists', () => {
    const runway = calcRunwayMetrics({
      bankTransactions: [],
      cashUah: 100_000,
      ovdpUah: 300_000,
      activeLoanMonthlyUah: 25_000,
      asOfDate: '2026-12-14',
    });

    expect(runway.source).toBe('LOANS_FALLBACK');
    expect(runway.monthlyBurnUah).toBe(25_000);
    expect(runway.cashRunwayMonths).toBeCloseTo(4.0, 2);
    expect(runway.cashPlusOvdpRunwayMonths).toBeCloseTo(16.0, 2);
  });
});

describe('OVDP Bond Ladder half-year grouping', () => {
  it('groups unpaid coupons and redemptions by YYYY H1 / YYYY H2', () => {
    const issues: OvdpIssue[] = [
      {
        isin: 'UA4000234567',
        nominalUah: 1000,
        couponUah: 75,
        redemptionUah: 1000,
        maturityDate: '2027-08-18',
        schedule: [
          { date: '2026-08-19', type: 'COUPON' },
          { date: '2027-02-17', type: 'COUPON' },
          { date: '2027-08-18', type: 'COUPON' },
          { date: '2027-08-18', type: 'REDEMPTION' },
        ],
      },
    ];
    const purchases: OvdpPurchase[] = [
      {
        id: 'p1',
        purchaseDate: '2026-01-10',
        isin: 'UA4000234567',
        isReinvestment: false,
        priceUah: 1000,
        quantity: 10,
        usdRateAtPurchase: 41.5,
      },
    ];
    const portfolio = calcOvdpPortfolio(
      issues,
      purchases,
      [{ key: 'UA4000234567_2026-08-19', receivedConfirmed: true }],
      { currentUsdRate: 41.5, asOfDate: '2026-12-14' },
    );

    const ladder = buildOvdpBondLadder(portfolio.payouts);
    expect(ladder.map((p) => p.period)).toEqual(['2027 H1', '2027 H2']);
    expect(ladder[0]!.couponsUah).toBe(750);
    expect(ladder[0]!.redemptionsUah).toBe(0);
    expect(ladder[1]!.couponsUah).toBe(750);
    expect(ladder[1]!.redemptionsUah).toBe(10_000);
  });
});

describe('OVDP vs Direct Prepayment Arbitrage', () => {
  const mortgageLoan: Loan = {
    id: 'loan-eoselia',
    name: 'єОселя 7%',
    type: 'MORTGAGE',
    currency: 'UAH',
    contractNumber: 'EO-1',
    contractDate: '2026-10-01',
    totalAssetCostUah: 2_500_000,
    downPaymentUah: 500_000,
    principalUah: 2_000_000,
    baseUsdRate: 41.5,
    rateInitialPct: 7,
    rateStepUpPct: 10,
    rateStepUpDate: '2036-10-01',
    isActive: true,
  };

  const mortgagePayments = generateLoanSchedule({
    loanId: mortgageLoan.id,
    principal: mortgageLoan.principalUah,
    annualRatePct: 7,
    termMonths: 120,
    firstPaymentDate: '2027-01-25',
    scheduleType: 'ANNUITY',
  });

  it('shows positive UAH advantage and faster or equal payoff for OVDP when yield (15%) > mortgage rate (7%)', () => {
    const res = simulateMortgage(
      { mortgageLoan, mortgagePayments },
      {
        startPotUah: 500_000,
        monthlyContributionUah: 35_000,
        annualYieldPct: 15,
        taxPct: 0,
        annualDevaluationPct: 5,
        redirectAutoLoan: false,
        currentUsdRate: 41.5,
        asOfDate: '2026-12-14',
      },
    );

    expect(res.arbitrage.ovdpWins).toBe(true);
    expect(res.arbitrage.netAdvantageUah).toBeGreaterThan(50_000);
    expect(res.arbitrage.ovdpMonthsToPayoff).not.toBeNull();
    expect(res.arbitrage.directMonthsToPayoff).not.toBeNull();
    expect(res.arbitrage.ovdpMonthsToPayoff!).toBeLessThanOrEqual(
      res.arbitrage.directMonthsToPayoff!,
    );
    // Direct prepayment balance reaches 0 at directPayoffDate
    const directIdx = res.arbitrage.directMonthsToPayoff! - 1;
    expect(res.series[directIdx]!.directPrepayBalanceUah).toBe(0);
  });

  it('shows direct prepayment winning when net OVDP yield (5%) < mortgage rate (7%)', () => {
    const res = simulateMortgage(
      { mortgageLoan, mortgagePayments },
      {
        startPotUah: 500_000,
        monthlyContributionUah: 35_000,
        annualYieldPct: 5,
        taxPct: 0,
        annualDevaluationPct: 5,
        redirectAutoLoan: false,
        currentUsdRate: 41.5,
        asOfDate: '2026-12-14',
      },
    );

    expect(res.arbitrage.ovdpWins).toBe(false);
    expect(res.arbitrage.netAdvantageUah).toBeLessThan(0);
    expect(res.arbitrage.directMonthsToPayoff!).toBeLessThanOrEqual(
      res.arbitrage.ovdpMonthsToPayoff!,
    );
  });
});
