import Decimal from 'decimal.js';
import { liveQuery } from 'dexie';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type DependencyList,
} from 'react';
import {
  db,
  exportToJson,
  getMetaValue,
  importFromJson,
  META_KEYS,
  saveAppSettings,
} from '../db/database';
import {
  googleDriveSync,
  type ConflictResolution,
  type SyncSnapshot,
} from '../services/googleDriveSync';
import {
  extractPriceNumberMap,
  fetchMonobankRates,
  fetchNbuHistoricalRate,
  fetchNbuRates,
  fetchStockQuotes,
  normalizeCachedStockPrices,
  resolveEffectiveFxRates,
  setManualStockPrice as persistManualStockPrice,
  type CachedFxRatesStore,
  type CachedStockPricesMap,
  type StockQuoteEntry,
} from '../services/marketData';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type FinCoreData,
  type FxRates,
  type FxTransaction,
  type Loan,
  type LoanPayment,
  type NetWorthSnapshot,
  type OvdpIssue,
  type OvdpPayoutKey,
  type OvdpPayoutOverride,
  type OvdpPurchase,
  type StockTransaction,
} from '../types/finance';
import { calcLoanSummary, getTodayIsoDate, type LoanSummary } from '../utils/loanCalc';
import {
  simulateMortgage,
  type MortgageSimulationResult,
  type MortgageSimulatorInput,
} from '../utils/mortgageSimulator';
import {
  calcCashSummary,
  calcOvdpPortfolio,
  calcStockHoldings,
  type CashSummary,
  type OvdpPortfolioSummary,
  type StockPortfolioSummary,
} from '../utils/portfolioCalc';

export function useLiveQuery<T>(
  querier: () => Promise<T> | T,
  deps: DependencyList = [],
  defaultResult?: T,
): T | undefined {
  const [value, setValue] = useState<T | undefined>(defaultResult);

  useEffect(() => {
    const subscription = liveQuery(querier).subscribe({
      next: (result) => {
        setValue(result);
      },
    });
    return () => {
      subscription.unsubscribe();
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return value;
}

export interface NetWorthSummary {
  cashUah: number;
  cashUsd: number;
  stocksUah: number;
  stocksUsd: number;
  ovdpUah: number;
  ovdpUsd: number;
  totalAssetsUah: number;
  totalAssetsUsd: number;
  totalDebtUah: number;
  totalDebtUsd: number;
  totalDebtWithInterestUah: number;
  netWorthUah: number;
  netWorthUsd: number;
}

export interface FinanceStore {
  isLoading: boolean;
  fxTransactions: FxTransaction[];
  stockTransactions: StockTransaction[];
  ovdpIssues: OvdpIssue[];
  ovdpPurchases: OvdpPurchase[];
  ovdpPayoutOverrides: OvdpPayoutOverride[];
  loans: Loan[];
  loanPayments: LoanPayment[];
  netWorthSnapshots: NetWorthSnapshot[];
  settings: AppSettings;
  cachedFxRates: CachedFxRatesStore;
  cachedStockPrices: CachedStockPricesMap;

  activeRates: FxRates;
  cashSummary: CashSummary;
  stockSummary: StockPortfolioSummary;
  ovdpSummary: OvdpPortfolioSummary;
  loanSummaries: LoanSummary[];
  autoLoanSummary: LoanSummary | null;
  mortgageLoanSummary: LoanSummary | null;
  netWorthSummary: NetWorthSummary;
  runMortgageSimulation: (
    overrides?: Partial<MortgageSimulatorInput>,
  ) => MortgageSimulationResult | null;

  syncSnapshot: SyncSnapshot;
  signInGoogle: (prompt?: '' | 'consent' | 'select_account') => Promise<string>;
  reconnectGoogleAndSync: () => Promise<SyncSnapshot>;
  signOutGoogle: () => Promise<SyncSnapshot>;
  syncNow: () => Promise<SyncSnapshot>;
  forcePullGoogle: () => Promise<SyncSnapshot>;
  forcePushGoogle: () => Promise<SyncSnapshot>;
  resolveSyncConflict: (resolution: ConflictResolution) => Promise<SyncSnapshot>;

  isRefreshingFx: boolean;
  isRefreshingQuotes: boolean;
  marketDataError: string | null;
  refreshFxRates: (force?: boolean) => Promise<void>;
  refreshStockPrices: (tickers?: string[]) => Promise<CachedStockPricesMap>;
  setManualStockPrice: (ticker: string, priceUsd: number) => Promise<StockQuoteEntry>;
  getHistoricalFxRate: (currency: 'USD' | 'EUR', isoDate: string) => Promise<number>;

  saveFxTransaction: (tx: FxTransaction) => Promise<void>;
  deleteFxTransaction: (id: string) => Promise<void>;
  saveStockTransaction: (tx: StockTransaction) => Promise<void>;
  deleteStockTransaction: (id: string) => Promise<void>;
  saveOvdpIssue: (issue: OvdpIssue) => Promise<void>;
  deleteOvdpIssue: (isin: string) => Promise<void>;
  saveOvdpPurchase: (purchase: OvdpPurchase) => Promise<void>;
  deleteOvdpPurchase: (id: string) => Promise<void>;
  saveOvdpPayoutOverride: (override: OvdpPayoutOverride) => Promise<void>;
  deleteOvdpPayoutOverride: (key: OvdpPayoutKey) => Promise<void>;
  saveLoan: (loan: Loan) => Promise<void>;
  deleteLoan: (id: string) => Promise<void>;
  saveLoanPayment: (payment: LoanPayment) => Promise<void>;
  bulkSaveLoanPayments: (payments: LoanPayment[]) => Promise<void>;
  markLoanPaymentPaid: (
    id: string,
    isPaid: boolean,
    actualUsdRate?: number,
  ) => Promise<void>;
  saveNetWorthSnapshot: (snapshot: NetWorthSnapshot) => Promise<void>;
  recordTodayNetWorthSnapshot: () => Promise<NetWorthSnapshot>;
  deleteNetWorthSnapshot: (id: string) => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  importBackup: (data: FinCoreData) => Promise<void>;
  exportBackup: () => Promise<FinCoreData>;
}

interface RawDbSnapshot {
  fxTransactions: FxTransaction[];
  stockTransactions: StockTransaction[];
  ovdpIssues: OvdpIssue[];
  ovdpPurchases: OvdpPurchase[];
  ovdpPayoutOverrides: OvdpPayoutOverride[];
  loans: Loan[];
  loanPayments: LoanPayment[];
  netWorthSnapshots: NetWorthSnapshot[];
  settings: AppSettings;
  cachedFxRates: CachedFxRatesStore;
  cachedStockPrices: CachedStockPricesMap;
}

const EMPTY_RAW_SNAPSHOT: RawDbSnapshot = {
  fxTransactions: [],
  stockTransactions: [],
  ovdpIssues: [],
  ovdpPurchases: [],
  ovdpPayoutOverrides: [],
  loans: [],
  loanPayments: [],
  netWorthSnapshots: [],
  settings: DEFAULT_APP_SETTINGS,
  cachedFxRates: {},
  cachedStockPrices: {},
};

const DEFAULT_MORTGAGE_SIM_INPUT: Omit<
  MortgageSimulatorInput,
  'startPotUah' | 'currentUsdRate'
> = {
  monthlyContributionUah: 30_000,
  annualYieldPct: 12.35,
  taxPct: 0,
  annualDevaluationPct: 5,
  redirectAutoLoan: false,
};

export function useFinanceStore(): FinanceStore {
  const raw = useLiveQuery<RawDbSnapshot>(async () => {
    const [
      fxTransactions,
      stockTransactions,
      ovdpIssues,
      ovdpPurchases,
      ovdpPayoutOverrides,
      loans,
      loanPayments,
      netWorthSnapshots,
      savedSettings,
      cachedFx,
      rawStockPrices,
    ] = await Promise.all([
      db.fxTransactions.orderBy('date').toArray(),
      db.stockTransactions.orderBy('date').toArray(),
      db.ovdpIssues.orderBy('maturityDate').toArray(),
      db.ovdpPurchases.orderBy('purchaseDate').toArray(),
      db.ovdpPayoutOverrides.toArray(),
      db.loans.toArray(),
      db.loanPayments.orderBy('dueDate').toArray(),
      db.netWorthSnapshots.orderBy('date').toArray(),
      getMetaValue<Partial<AppSettings>>(META_KEYS.SETTINGS),
      getMetaValue<CachedFxRatesStore>(META_KEYS.CACHED_FX_RATES),
      getMetaValue<Record<string, StockQuoteEntry | number>>(
        META_KEYS.CACHED_STOCK_PRICES,
      ),
    ]);

    return {
      fxTransactions,
      stockTransactions,
      ovdpIssues,
      ovdpPurchases,
      ovdpPayoutOverrides,
      loans,
      loanPayments,
      netWorthSnapshots,
      settings: { ...DEFAULT_APP_SETTINGS, ...(savedSettings ?? {}) },
      cachedFxRates: cachedFx ?? {},
      cachedStockPrices: normalizeCachedStockPrices(rawStockPrices),
    };
  }, []);

  const isLoading = raw === undefined;
  const data = raw ?? EMPTY_RAW_SNAPSHOT;

  const syncSnapshot = useSyncExternalStore(
    googleDriveSync.subscribe,
    googleDriveSync.getSnapshot,
    googleDriveSync.getSnapshot,
  );

  useEffect(() => {
    void googleDriveSync.init();
  }, []);

  const [isRefreshingFx, setIsRefreshingFx] = useState(false);
  const [isRefreshingQuotes, setIsRefreshingQuotes] = useState(false);
  const [marketDataError, setMarketDataError] = useState<string | null>(null);

  const activeRates = useMemo(
    () => resolveEffectiveFxRates(data.settings, data.cachedFxRates),
    [data.settings, data.cachedFxRates],
  );

  const cashSummary = useMemo(
    () => calcCashSummary(data.fxTransactions, activeRates),
    [data.fxTransactions, activeRates],
  );

  const stockPriceMap = useMemo(
    () => extractPriceNumberMap(data.cachedStockPrices),
    [data.cachedStockPrices],
  );

  const stockSummary = useMemo(
    () => calcStockHoldings(data.stockTransactions, stockPriceMap),
    [data.stockTransactions, stockPriceMap],
  );

  const ovdpSummary = useMemo(
    () =>
      calcOvdpPortfolio(
        data.ovdpIssues,
        data.ovdpPurchases,
        data.ovdpPayoutOverrides,
        {
          currentUsdRate: activeRates.usdUah,
          ovdpSpread: data.settings.ovdpSpread,
          ovdpGoalUah: data.settings.ovdpGoalUah,
        },
      ),
    [
      data.ovdpIssues,
      data.ovdpPurchases,
      data.ovdpPayoutOverrides,
      activeRates.usdUah,
      data.settings.ovdpSpread,
      data.settings.ovdpGoalUah,
    ],
  );

  const loanSummaries = useMemo(
    () =>
      data.loans.map((loan) =>
        calcLoanSummary(loan, data.loanPayments, {
          currentUsdRate: activeRates.usdUah,
        }),
      ),
    [data.loans, data.loanPayments, activeRates.usdUah],
  );

  const autoLoanSummary = useMemo(
    () =>
      loanSummaries.find((s) => s.loan.type === 'AUTO' && s.loan.isActive) ??
      loanSummaries.find((s) => s.loan.type === 'AUTO') ??
      null,
    [loanSummaries],
  );

  const mortgageLoanSummary = useMemo(
    () =>
      loanSummaries.find((s) => s.loan.type === 'MORTGAGE' && s.loan.isActive) ??
      loanSummaries.find((s) => s.loan.type === 'MORTGAGE') ??
      null,
    [loanSummaries],
  );

  const netWorthSummary = useMemo<NetWorthSummary>(() => {
    const usdRate = new Decimal(activeRates.usdUah);
    const hasUsd = usdRate.gt(0);

    const cashUah = new Decimal(cashSummary.totalCashUah);
    const cashUsd = new Decimal(cashSummary.totalCashUsd);

    const stocksUsd = new Decimal(stockSummary.totalMarketValueUsd);
    const stocksUah = hasUsd ? stocksUsd.mul(usdRate) : new Decimal(0);

    const ovdpUah = new Decimal(ovdpSummary.futurePayoutsUah);
    const ovdpUsd = new Decimal(ovdpSummary.futurePayoutsUsd);

    const totalAssetsUah = cashUah.plus(stocksUah).plus(ovdpUah);
    const totalAssetsUsd = cashUsd.plus(stocksUsd).plus(ovdpUsd);

    let totalDebtUah = new Decimal(0);
    let totalDebtWithInterestUah = new Decimal(0);
    for (const s of loanSummaries) {
      if (!s.loan.isActive) {
        continue;
      }
      totalDebtUah = totalDebtUah.plus(s.remainingPrincipalUah);
      totalDebtWithInterestUah = totalDebtWithInterestUah.plus(s.remainingTotalUah);
    }

    const totalDebtUsd = hasUsd ? totalDebtUah.div(usdRate) : new Decimal(0);
    const netWorthUah = totalAssetsUah.minus(totalDebtUah);
    const netWorthUsd = totalAssetsUsd.minus(totalDebtUsd);

    return {
      cashUah: cashUah.toNumber(),
      cashUsd: cashUsd.toNumber(),
      stocksUah: stocksUah.toNumber(),
      stocksUsd: stocksUsd.toNumber(),
      ovdpUah: ovdpUah.toNumber(),
      ovdpUsd: ovdpUsd.toNumber(),
      totalAssetsUah: totalAssetsUah.toNumber(),
      totalAssetsUsd: totalAssetsUsd.toNumber(),
      totalDebtUah: totalDebtUah.toNumber(),
      totalDebtUsd: totalDebtUsd.toNumber(),
      totalDebtWithInterestUah: totalDebtWithInterestUah.toNumber(),
      netWorthUah: netWorthUah.toNumber(),
      netWorthUsd: netWorthUsd.toNumber(),
    };
  }, [activeRates.usdUah, cashSummary, stockSummary, ovdpSummary, loanSummaries]);

  const runMortgageSimulation = useCallback(
    (overrides?: Partial<MortgageSimulatorInput>): MortgageSimulationResult | null => {
      if (!mortgageLoanSummary) {
        return null;
      }
      const input: MortgageSimulatorInput = {
        ...DEFAULT_MORTGAGE_SIM_INPUT,
        startPotUah: ovdpSummary.futurePayoutsUah,
        currentUsdRate: activeRates.usdUah,
        ...overrides,
      };

      return simulateMortgage(
        {
          mortgageLoan: mortgageLoanSummary.loan,
          mortgagePayments: data.loanPayments,
          autoLoan: autoLoanSummary?.loan ?? null,
          autoLoanPayments: data.loanPayments,
        },
        input,
      );
    },
    [
      mortgageLoanSummary,
      autoLoanSummary,
      data.loanPayments,
      ovdpSummary.futurePayoutsUah,
      activeRates.usdUah,
    ],
  );

  const mutateAndSync = useCallback(async (action: () => Promise<void>) => {
    await action();
    await googleDriveSync.markLocalChange(true);
  }, []);

  // Market data actions
  const refreshFxRates = useCallback(
    async (force = false) => {
      setIsRefreshingFx(true);
      setMarketDataError(null);
      try {
        await Promise.allSettled([
          fetchNbuRates({ forceRefresh: force }),
          fetchMonobankRates(),
        ]);
      } catch (err) {
        setMarketDataError(err instanceof Error ? err.message : String(err));
      } finally {
        setIsRefreshingFx(false);
      }
    },
    [],
  );

  const refreshStockPrices = useCallback(
    async (tickers?: string[]): Promise<CachedStockPricesMap> => {
      setIsRefreshingQuotes(true);
      setMarketDataError(null);
      try {
        const targetTickers =
          tickers ?? stockSummary.activeHoldings.map((h) => h.ticker);
        return await fetchStockQuotes(targetTickers, {
          finnhubKey: data.settings.finnhubKey,
        });
      } catch (err) {
        setMarketDataError(err instanceof Error ? err.message : String(err));
        return data.cachedStockPrices;
      } finally {
        setIsRefreshingQuotes(false);
      }
    },
    [stockSummary.activeHoldings, data.settings.finnhubKey, data.cachedStockPrices],
  );

  const setManualStockPrice = useCallback(
    async (ticker: string, priceUsd: number): Promise<StockQuoteEntry> => {
      return persistManualStockPrice(ticker, priceUsd);
    },
    [],
  );

  const getHistoricalFxRate = useCallback(
    (currency: 'USD' | 'EUR', isoDate: string): Promise<number> => {
      return fetchNbuHistoricalRate(currency, isoDate);
    },
    [],
  );

  // Sync actions
  const signInGoogle = useCallback(
    (prompt?: '' | 'consent' | 'select_account') => googleDriveSync.signIn({ prompt }),
    [],
  );
  const reconnectGoogleAndSync = useCallback(
    () => googleDriveSync.reconnectAndSync(),
    [],
  );
  const signOutGoogle = useCallback(() => googleDriveSync.signOut(), []);
  const syncNow = useCallback(() => googleDriveSync.syncNow(), []);
  const forcePullGoogle = useCallback(() => googleDriveSync.forcePull(), []);
  const forcePushGoogle = useCallback(() => googleDriveSync.forcePush(), []);
  const resolveSyncConflict = useCallback(
    (resolution: ConflictResolution) => googleDriveSync.resolveConflict(resolution),
    [],
  );

  // Mutations
  const saveFxTransaction = useCallback(
    (tx: FxTransaction) =>
      mutateAndSync(async () => {
        await db.fxTransactions.put(tx);
      }),
    [mutateAndSync],
  );

  const deleteFxTransaction = useCallback(
    (id: string) =>
      mutateAndSync(async () => {
        await db.fxTransactions.delete(id);
      }),
    [mutateAndSync],
  );

  const saveStockTransaction = useCallback(
    (tx: StockTransaction) =>
      mutateAndSync(async () => {
        await db.stockTransactions.put(tx);
      }),
    [mutateAndSync],
  );

  const deleteStockTransaction = useCallback(
    (id: string) =>
      mutateAndSync(async () => {
        await db.stockTransactions.delete(id);
      }),
    [mutateAndSync],
  );

  const saveOvdpIssue = useCallback(
    (issue: OvdpIssue) =>
      mutateAndSync(async () => {
        await db.ovdpIssues.put(issue);
      }),
    [mutateAndSync],
  );

  const deleteOvdpIssue = useCallback(
    (isin: string) =>
      mutateAndSync(async () => {
        await db.ovdpIssues.delete(isin);
      }),
    [mutateAndSync],
  );

  const saveOvdpPurchase = useCallback(
    (purchase: OvdpPurchase) =>
      mutateAndSync(async () => {
        await db.ovdpPurchases.put(purchase);
      }),
    [mutateAndSync],
  );

  const deleteOvdpPurchase = useCallback(
    (id: string) =>
      mutateAndSync(async () => {
        await db.ovdpPurchases.delete(id);
      }),
    [mutateAndSync],
  );

  const saveOvdpPayoutOverride = useCallback(
    (override: OvdpPayoutOverride) =>
      mutateAndSync(async () => {
        await db.ovdpPayoutOverrides.put(override);
      }),
    [mutateAndSync],
  );

  const deleteOvdpPayoutOverride = useCallback(
    (key: OvdpPayoutKey) =>
      mutateAndSync(async () => {
        await db.ovdpPayoutOverrides.delete(key);
      }),
    [mutateAndSync],
  );

  const saveLoan = useCallback(
    (loan: Loan) =>
      mutateAndSync(async () => {
        await db.loans.put(loan);
      }),
    [mutateAndSync],
  );

  const deleteLoan = useCallback(
    (id: string) =>
      mutateAndSync(async () => {
        await db.transaction('rw', [db.loans, db.loanPayments], async () => {
          await db.loans.delete(id);
          await db.loanPayments.where('loanId').equals(id).delete();
        });
      }),
    [mutateAndSync],
  );

  const saveLoanPayment = useCallback(
    (payment: LoanPayment) =>
      mutateAndSync(async () => {
        await db.loanPayments.put(payment);
      }),
    [mutateAndSync],
  );

  const bulkSaveLoanPayments = useCallback(
    (payments: LoanPayment[]) =>
      mutateAndSync(async () => {
        await db.loanPayments.bulkPut(payments);
      }),
    [mutateAndSync],
  );

  const markLoanPaymentPaid = useCallback(
    (id: string, isPaid: boolean, actualUsdRate?: number) =>
      mutateAndSync(async () => {
        const existing = await db.loanPayments.get(id);
        if (!existing) {
          return;
        }
        await db.loanPayments.put({
          ...existing,
          isPaid,
          actualUsdRate: isPaid ? (actualUsdRate ?? existing.actualUsdRate) : undefined,
        });
      }),
    [mutateAndSync],
  );

  const saveNetWorthSnapshot = useCallback(
    (snapshot: NetWorthSnapshot) =>
      mutateAndSync(async () => {
        await db.netWorthSnapshots.put(snapshot);
      }),
    [mutateAndSync],
  );

  const recordTodayNetWorthSnapshot = useCallback(async (): Promise<NetWorthSnapshot> => {
    const today = getTodayIsoDate();
    const snapshot: NetWorthSnapshot = {
      id: `nw-${today}`,
      date: today,
      cashUah: netWorthSummary.cashUah,
      cashUsd: netWorthSummary.cashUsd,
      stocksUsd: netWorthSummary.stocksUsd,
      ovdpUah: netWorthSummary.ovdpUah,
      debtUah: netWorthSummary.totalDebtUah,
      netWorthUah: netWorthSummary.netWorthUah,
      netWorthUsd: netWorthSummary.netWorthUsd,
      usdRate: activeRates.usdUah,
      eurRate: activeRates.eurUah,
    };

    await mutateAndSync(async () => {
      await db.netWorthSnapshots.put(snapshot);
    });

    return snapshot;
  }, [netWorthSummary, activeRates, mutateAndSync]);

  const deleteNetWorthSnapshot = useCallback(
    (id: string) =>
      mutateAndSync(async () => {
        await db.netWorthSnapshots.delete(id);
      }),
    [mutateAndSync],
  );

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>): Promise<AppSettings> => {
      const next: AppSettings = { ...data.settings, ...patch };
      await mutateAndSync(async () => {
        await saveAppSettings(next);
      });
      await googleDriveSync.refreshConfiguration();
      return next;
    },
    [data.settings, mutateAndSync],
  );

  const importBackup = useCallback(async (backup: FinCoreData): Promise<void> => {
    await importFromJson(backup);
    await googleDriveSync.refreshConfiguration();
    await googleDriveSync.markLocalChange(false);
    if (googleDriveSync.getSnapshot().isSignedIn) {
      await googleDriveSync.pushToDrive();
    }
  }, []);

  const exportBackup = useCallback(() => exportToJson(), []);

  return {
    isLoading,
    fxTransactions: data.fxTransactions,
    stockTransactions: data.stockTransactions,
    ovdpIssues: data.ovdpIssues,
    ovdpPurchases: data.ovdpPurchases,
    ovdpPayoutOverrides: data.ovdpPayoutOverrides,
    loans: data.loans,
    loanPayments: data.loanPayments,
    netWorthSnapshots: data.netWorthSnapshots,
    settings: data.settings,
    cachedFxRates: data.cachedFxRates,
    cachedStockPrices: data.cachedStockPrices,

    activeRates,
    cashSummary,
    stockSummary,
    ovdpSummary,
    loanSummaries,
    autoLoanSummary,
    mortgageLoanSummary,
    netWorthSummary,
    runMortgageSimulation,

    syncSnapshot,
    signInGoogle,
    reconnectGoogleAndSync,
    signOutGoogle,
    syncNow,
    forcePullGoogle,
    forcePushGoogle,
    resolveSyncConflict,

    isRefreshingFx,
    isRefreshingQuotes,
    marketDataError,
    refreshFxRates,
    refreshStockPrices,
    setManualStockPrice,
    getHistoricalFxRate,

    saveFxTransaction,
    deleteFxTransaction,
    saveStockTransaction,
    deleteStockTransaction,
    saveOvdpIssue,
    deleteOvdpIssue,
    saveOvdpPurchase,
    deleteOvdpPurchase,
    saveOvdpPayoutOverride,
    deleteOvdpPayoutOverride,
    saveLoan,
    deleteLoan,
    saveLoanPayment,
    bulkSaveLoanPayments,
    markLoanPaymentPaid,
    saveNetWorthSnapshot,
    recordTodayNetWorthSnapshot,
    deleteNetWorthSnapshot,
    updateSettings,
    importBackup,
    exportBackup,
  };
}
