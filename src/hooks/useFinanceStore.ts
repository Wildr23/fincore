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
  mergeAppSettings,
  META_KEYS,
  restorePreImportSnapshot,
  sanitizeDatabaseLoanPayments,
  sanitizeUsdLoanPayments,
  saveAppSettings,
  savePreImportSnapshot,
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
  type BankTransaction,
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
  type PhysicalAsset,
  type PreImportSnapshot,
  type StockTransaction,
} from '../types/finance';
import {
  filterNewBankTransactions,
  findDuplicateBankTransactions,
} from '../utils/ukrsibPdfParser';
import { calcLoanSummary, getTodayIsoDate, type LoanSummary } from '../utils/loanCalc';
import {
  simulateMortgage,
  type MortgageSimulationResult,
  type MortgageSimulatorInput,
} from '../utils/mortgageSimulator';
import {
  calcCashSummary,
  calcOvdpPortfolio,
  calcPhysicalAssetsSummary,
  calcStockHoldings,
  type CashSummary,
  type OvdpPortfolioSummary,
  type PhysicalAssetsSummary,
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
  liquidAssetsUah: number;
  liquidAssetsUsd: number;
  physicalAssetsUah: number;
  physicalAssetsUsd: number;
  physicalEquityUah: number;
  physicalEquityUsd: number;
  totalAssetsUah: number;
  totalAssetsUsd: number;
  totalDebtUah: number;
  totalDebtUsd: number;
  totalDebtWithInterestUah: number;
  netWorthUah: number;
  netWorthUsd: number;
}

export interface RecentImportNotice {
  timestamp: string;
  reason: string;
  summary: string;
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
  physicalAssets: PhysicalAsset[];
  bankTransactions: BankTransaction[];
  netWorthSnapshots: NetWorthSnapshot[];
  settings: AppSettings;
  cachedFxRates: CachedFxRatesStore;
  cachedStockPrices: CachedStockPricesMap;
  lastPreImportSnapshot: PreImportSnapshot | null;
  recentImportNotice: RecentImportNotice | null;

  activeRates: FxRates;
  cashSummary: CashSummary;
  stockSummary: StockPortfolioSummary;
  ovdpSummary: OvdpPortfolioSummary;
  physicalAssetsSummary: PhysicalAssetsSummary;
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
  bulkSaveStockTransactions: (txs: StockTransaction[]) => Promise<void>;
  deleteStockTransaction: (id: string) => Promise<void>;
  saveOvdpIssue: (issue: OvdpIssue) => Promise<void>;
  deleteOvdpIssue: (isin: string) => Promise<void>;
  saveOvdpPurchase: (purchase: OvdpPurchase) => Promise<void>;
  bulkSaveOvdpPurchases: (purchases: OvdpPurchase[]) => Promise<void>;
  deleteOvdpPurchase: (id: string) => Promise<void>;
  saveOvdpPayoutOverride: (override: OvdpPayoutOverride) => Promise<void>;
  bulkSaveOvdpPayoutOverrides: (overrides: OvdpPayoutOverride[]) => Promise<void>;
  deleteOvdpPayoutOverride: (key: OvdpPayoutKey) => Promise<void>;
  saveBankTransaction: (tx: BankTransaction) => Promise<void>;
  bulkSaveBankTransactions: (txs: BankTransaction[]) => Promise<void>;
  importBankTransactions: (
    txs: BankTransaction[],
    reason?: string,
  ) => Promise<{ insertedCount: number; duplicateCount: number }>;
  deduplicateBankTransactions: () => Promise<number>;
  deleteBankTransaction: (id: string) => Promise<void>;
  saveLoan: (loan: Loan) => Promise<void>;
  deleteLoan: (id: string) => Promise<void>;
  savePhysicalAsset: (asset: PhysicalAsset) => Promise<void>;
  deletePhysicalAsset: (id: string) => Promise<void>;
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
  saveUndoSnapshot: (reason: string) => Promise<PreImportSnapshot>;
  undoLastImport: () => Promise<boolean>;
  notifyImportCompleted: (reason: string, summary: string) => void;
  dismissRecentImportNotice: () => void;
}

interface RawDbSnapshot {
  fxTransactions: FxTransaction[];
  stockTransactions: StockTransaction[];
  ovdpIssues: OvdpIssue[];
  ovdpPurchases: OvdpPurchase[];
  ovdpPayoutOverrides: OvdpPayoutOverride[];
  loans: Loan[];
  loanPayments: LoanPayment[];
  physicalAssets: PhysicalAsset[];
  bankTransactions: BankTransaction[];
  netWorthSnapshots: NetWorthSnapshot[];
  settings: AppSettings;
  cachedFxRates: CachedFxRatesStore;
  cachedStockPrices: CachedStockPricesMap;
  lastPreImportSnapshot: PreImportSnapshot | null;
}

const EMPTY_RAW_SNAPSHOT: RawDbSnapshot = {
  fxTransactions: [],
  stockTransactions: [],
  ovdpIssues: [],
  ovdpPurchases: [],
  ovdpPayoutOverrides: [],
  loans: [],
  loanPayments: [],
  physicalAssets: [],
  bankTransactions: [],
  netWorthSnapshots: [],
  settings: DEFAULT_APP_SETTINGS,
  cachedFxRates: {},
  cachedStockPrices: {},
  lastPreImportSnapshot: null,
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
      physicalAssets,
      bankTransactions,
      netWorthSnapshots,
      savedSettings,
      cachedFx,
      rawStockPrices,
      lastPreImportSnapshot,
    ] = await Promise.all([
      db.fxTransactions.orderBy('date').toArray(),
      db.stockTransactions.orderBy('date').toArray(),
      db.ovdpIssues.orderBy('maturityDate').toArray(),
      db.ovdpPurchases.orderBy('purchaseDate').toArray(),
      db.ovdpPayoutOverrides.toArray(),
      db.loans.toArray(),
      db.loanPayments.orderBy('dueDate').toArray(),
      db.physicalAssets.toArray(),
      db.bankTransactions.orderBy('date').toArray(),
      db.netWorthSnapshots.orderBy('date').toArray(),
      getMetaValue<Partial<AppSettings>>(META_KEYS.SETTINGS),
      getMetaValue<CachedFxRatesStore>(META_KEYS.CACHED_FX_RATES),
      getMetaValue<Record<string, StockQuoteEntry | number>>(
        META_KEYS.CACHED_STOCK_PRICES,
      ),
      getMetaValue<PreImportSnapshot>(META_KEYS.LAST_PRE_IMPORT_SNAPSHOT),
    ]);

    const { payments: sanitizedLoanPayments } = sanitizeUsdLoanPayments(
      loans,
      loanPayments,
    );

    return {
      fxTransactions,
      stockTransactions,
      ovdpIssues,
      ovdpPurchases,
      ovdpPayoutOverrides,
      loans,
      loanPayments: sanitizedLoanPayments,
      physicalAssets,
      bankTransactions,
      netWorthSnapshots,
      settings: mergeAppSettings(savedSettings),
      cachedFxRates: cachedFx ?? {},
      cachedStockPrices: normalizeCachedStockPrices(rawStockPrices),
      lastPreImportSnapshot: lastPreImportSnapshot ?? null,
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
    void sanitizeDatabaseLoanPayments();
    void googleDriveSync.init();
  }, []);

  const [isRefreshingFx, setIsRefreshingFx] = useState(false);
  const [isRefreshingQuotes, setIsRefreshingQuotes] = useState(false);
  const [marketDataError, setMarketDataError] = useState<string | null>(null);
  const [recentImportNotice, setRecentImportNotice] =
    useState<RecentImportNotice | null>(null);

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

  const defaultDevaluationPct =
    data.settings.simulatorPrefs?.annualDevaluationPct ?? 5;

  const loanSummaries = useMemo(
    () =>
      data.loans.map((loan) =>
        calcLoanSummary(loan, data.loanPayments, {
          currentUsdRate: activeRates.usdUah,
          annualDepreciationPct: defaultDevaluationPct,
        }),
      ),
    [data.loans, data.loanPayments, activeRates.usdUah, defaultDevaluationPct],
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

  const physicalAssetsSummary = useMemo(
    () =>
      calcPhysicalAssetsSummary(
        data.physicalAssets,
        activeRates,
        loanSummaries.map((s) => ({
          loanId: s.loan.id,
          loanName: s.loan.name,
          remainingPrincipalUah: s.loan.isActive ? s.remainingPrincipalUah : 0,
          remainingPrincipalUsd: s.loan.isActive ? s.remainingPrincipalUsd : 0,
        })),
      ),
    [data.physicalAssets, activeRates, loanSummaries],
  );

  const netWorthSummary = useMemo<NetWorthSummary>(() => {
    const usdRate = new Decimal(activeRates.usdUah);
    const hasUsd = usdRate.gt(0);

    const cashUah = new Decimal(cashSummary.totalCashUah);
    const cashUsd = new Decimal(cashSummary.totalCashUsd);

    const stocksUsd = new Decimal(stockSummary.totalMarketValueUsd);
    const stocksUah = hasUsd ? stocksUsd.mul(usdRate) : new Decimal(0);

    const ovdpUah = new Decimal(ovdpSummary.currentMarketValueUah);
    const ovdpUsd = hasUsd ? ovdpUah.div(usdRate) : new Decimal(0);

    const liquidAssetsUah = cashUah.plus(stocksUah).plus(ovdpUah);
    const liquidAssetsUsd = cashUsd.plus(stocksUsd).plus(ovdpUsd);

    const physicalAssetsUah = new Decimal(physicalAssetsSummary.totalValueUah);
    const physicalAssetsUsd = new Decimal(physicalAssetsSummary.totalValueUsd);
    const physicalEquityUah = new Decimal(physicalAssetsSummary.totalEquityUah);
    const physicalEquityUsd = new Decimal(physicalAssetsSummary.totalEquityUsd);

    const totalAssetsUah = liquidAssetsUah.plus(physicalAssetsUah);
    const totalAssetsUsd = liquidAssetsUsd.plus(physicalAssetsUsd);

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
      liquidAssetsUah: liquidAssetsUah.toNumber(),
      liquidAssetsUsd: liquidAssetsUsd.toNumber(),
      physicalAssetsUah: physicalAssetsUah.toNumber(),
      physicalAssetsUsd: physicalAssetsUsd.toNumber(),
      physicalEquityUah: physicalEquityUah.toNumber(),
      physicalEquityUsd: physicalEquityUsd.toNumber(),
      totalAssetsUah: totalAssetsUah.toNumber(),
      totalAssetsUsd: totalAssetsUsd.toNumber(),
      totalDebtUah: totalDebtUah.toNumber(),
      totalDebtUsd: totalDebtUsd.toNumber(),
      totalDebtWithInterestUah: totalDebtWithInterestUah.toNumber(),
      netWorthUah: netWorthUah.toNumber(),
      netWorthUsd: netWorthUsd.toNumber(),
    };
  }, [
    activeRates.usdUah,
    cashSummary,
    stockSummary,
    ovdpSummary,
    physicalAssetsSummary,
    loanSummaries,
  ]);

  const runMortgageSimulation = useCallback(
    (overrides?: Partial<MortgageSimulatorInput>): MortgageSimulationResult | null => {
      if (!mortgageLoanSummary) {
        return null;
      }
      const input: MortgageSimulatorInput = {
        ...DEFAULT_MORTGAGE_SIM_INPUT,
        annualDevaluationPct: defaultDevaluationPct,
        startPotUah: ovdpSummary.currentMarketValueUah,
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
      ovdpSummary.currentMarketValueUah,
      activeRates.usdUah,
      defaultDevaluationPct,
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

  const bulkSaveStockTransactions = useCallback(
    (txs: StockTransaction[]) =>
      mutateAndSync(async () => {
        if (txs.length > 0) {
          await db.stockTransactions.bulkPut(txs);
        }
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

  const bulkSaveOvdpPurchases = useCallback(
    (purchases: OvdpPurchase[]) =>
      mutateAndSync(async () => {
        if (purchases.length > 0) {
          await db.ovdpPurchases.bulkPut(purchases);
        }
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

  const bulkSaveOvdpPayoutOverrides = useCallback(
    (overrides: OvdpPayoutOverride[]) =>
      mutateAndSync(async () => {
        if (overrides.length > 0) {
          await db.ovdpPayoutOverrides.bulkPut(overrides);
        }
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

  const saveBankTransaction = useCallback(
    (tx: BankTransaction) =>
      mutateAndSync(async () => {
        await db.bankTransactions.put(tx);
      }),
    [mutateAndSync],
  );

  const bulkSaveBankTransactions = useCallback(
    (txs: BankTransaction[]) =>
      mutateAndSync(async () => {
        if (txs.length > 0) {
          await db.bankTransactions.bulkPut(txs);
        }
      }),
    [mutateAndSync],
  );

  const importBankTransactions = useCallback(
    async (
      txs: BankTransaction[],
      reason = 'Імпорт PDF (Укрсиб)',
    ): Promise<{ insertedCount: number; duplicateCount: number }> => {
      const existing = await db.bankTransactions.toArray();
      const { newTransactions, duplicateCount } = filterNewBankTransactions(
        existing,
        txs,
      );
      if (newTransactions.length === 0) {
        return { insertedCount: 0, duplicateCount };
      }
      const snap = await savePreImportSnapshot(reason);
      await mutateAndSync(async () => {
        await db.bankTransactions.bulkPut(newTransactions);
      });
      setRecentImportNotice({
        timestamp: snap.timestamp,
        reason,
        summary: `Додано ${newTransactions.length} банківських операцій`,
      });
      return {
        insertedCount: newTransactions.length,
        duplicateCount,
      };
    },
    [mutateAndSync],
  );

  const deduplicateBankTransactions = useCallback(async (): Promise<number> => {
    const existing = await db.bankTransactions.toArray();
    const { duplicateIds } = findDuplicateBankTransactions(existing);
    if (duplicateIds.length === 0) {
      return 0;
    }
    await mutateAndSync(async () => {
      await db.bankTransactions.bulkDelete(duplicateIds);
    });
    return duplicateIds.length;
  }, [mutateAndSync]);

  const deleteBankTransaction = useCallback(
    (id: string) =>
      mutateAndSync(async () => {
        await db.bankTransactions.delete(id);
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

  const savePhysicalAsset = useCallback(
    (asset: PhysicalAsset) =>
      mutateAndSync(async () => {
        await db.physicalAssets.put(asset);
      }),
    [mutateAndSync],
  );

  const deletePhysicalAsset = useCallback(
    (id: string) =>
      mutateAndSync(async () => {
        await db.physicalAssets.delete(id);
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
    await importFromJson(backup, db, { undoReason: 'Імпорт JSON' });
    await googleDriveSync.refreshConfiguration();
    await googleDriveSync.markLocalChange(false);
    if (googleDriveSync.getSnapshot().isSignedIn) {
      await googleDriveSync.pushToDrive();
    }
    setRecentImportNotice({
      timestamp: new Date().toISOString(),
      reason: 'Імпорт JSON',
      summary: 'Резервну копію JSON відновлено',
    });
  }, []);

  const exportBackup = useCallback(() => exportToJson(), []);

  const saveUndoSnapshot = useCallback(
    (reason: string): Promise<PreImportSnapshot> => savePreImportSnapshot(reason),
    [],
  );

  const undoLastImport = useCallback(async (): Promise<boolean> => {
    const restored = await restorePreImportSnapshot();
    if (!restored) {
      return false;
    }
    setRecentImportNotice(null);
    await googleDriveSync.refreshConfiguration();
    await googleDriveSync.markLocalChange(false);
    if (googleDriveSync.getSnapshot().isSignedIn) {
      await googleDriveSync.pushToDrive();
    }
    return true;
  }, []);

  const notifyImportCompleted = useCallback((reason: string, summary: string) => {
    setRecentImportNotice({
      timestamp: new Date().toISOString(),
      reason,
      summary,
    });
  }, []);

  const dismissRecentImportNotice = useCallback(() => {
    setRecentImportNotice(null);
  }, []);

  return {
    isLoading,
    fxTransactions: data.fxTransactions,
    stockTransactions: data.stockTransactions,
    ovdpIssues: data.ovdpIssues,
    ovdpPurchases: data.ovdpPurchases,
    ovdpPayoutOverrides: data.ovdpPayoutOverrides,
    loans: data.loans,
    loanPayments: data.loanPayments,
    physicalAssets: data.physicalAssets,
    bankTransactions: data.bankTransactions,
    netWorthSnapshots: data.netWorthSnapshots,
    settings: data.settings,
    cachedFxRates: data.cachedFxRates,
    cachedStockPrices: data.cachedStockPrices,
    lastPreImportSnapshot: data.lastPreImportSnapshot,
    recentImportNotice,

    activeRates,
    cashSummary,
    stockSummary,
    ovdpSummary,
    physicalAssetsSummary,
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
    bulkSaveStockTransactions,
    deleteStockTransaction,
    saveOvdpIssue,
    deleteOvdpIssue,
    saveOvdpPurchase,
    bulkSaveOvdpPurchases,
    deleteOvdpPurchase,
    saveOvdpPayoutOverride,
    bulkSaveOvdpPayoutOverrides,
    deleteOvdpPayoutOverride,
    saveBankTransaction,
    bulkSaveBankTransactions,
    importBankTransactions,
    deduplicateBankTransactions,
    deleteBankTransaction,
    saveLoan,
    deleteLoan,
    savePhysicalAsset,
    deletePhysicalAsset,
    saveLoanPayment,
    bulkSaveLoanPayments,
    markLoanPaymentPaid,
    saveNetWorthSnapshot,
    recordTodayNetWorthSnapshot,
    deleteNetWorthSnapshot,
    updateSettings,
    importBackup,
    exportBackup,
    saveUndoSnapshot,
    undoLastImport,
    notifyImportCompleted,
    dismissRecentImportNotice,
  };
}
