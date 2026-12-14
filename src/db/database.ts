import Dexie, { type EntityTable } from 'dexie';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type FinCoreData,
  type FxTransaction,
  type Loan,
  type LoanPayment,
  type MetaRecord,
  type NetWorthSnapshot,
  type OvdpIssue,
  type OvdpPayoutOverride,
  type OvdpPurchase,
  type StockTransaction,
} from '../types/finance';

export const META_KEYS = {
  SETTINGS: 'settings',
  SYNC_STATE: 'syncState',
  CACHED_FX_RATES: 'cachedFxRates',
  CACHED_STOCK_PRICES: 'cachedStockPrices',
  LAST_IMPORTED_AT: 'lastImportedAt',
} as const;

export class FinCoreDB extends Dexie {
  fxTransactions!: EntityTable<FxTransaction, 'id'>;
  stockTransactions!: EntityTable<StockTransaction, 'id'>;
  ovdpIssues!: EntityTable<OvdpIssue, 'isin'>;
  ovdpPurchases!: EntityTable<OvdpPurchase, 'id'>;
  ovdpPayoutOverrides!: EntityTable<OvdpPayoutOverride, 'key'>;
  loans!: EntityTable<Loan, 'id'>;
  loanPayments!: EntityTable<LoanPayment, 'id'>;
  netWorthSnapshots!: EntityTable<NetWorthSnapshot, 'id'>;
  meta!: EntityTable<MetaRecord, 'key'>;

  constructor(name = 'FinCoreDB') {
    super(name);
    this.version(1).stores({
      fxTransactions: 'id, date, currency',
      stockTransactions: 'id, date, ticker',
      ovdpIssues: 'isin, maturityDate',
      ovdpPurchases: 'id, purchaseDate, isin, isReinvestment',
      ovdpPayoutOverrides: 'key',
      loans: 'id, type, isActive',
      loanPayments: 'id, loanId, [loanId+paymentNumber], dueDate, isPaid',
      netWorthSnapshots: 'id, date',
      meta: 'key',
    });
  }
}

export const db = new FinCoreDB();

export async function getMetaValue<T>(
  key: string,
  database: FinCoreDB = db,
): Promise<T | undefined> {
  const record = await database.meta.get(key);
  return record?.value as T | undefined;
}

export async function setMetaValue<T>(
  key: string,
  value: T,
  database: FinCoreDB = db,
): Promise<void> {
  await database.meta.put({
    key,
    value,
    updatedAt: new Date().toISOString(),
  });
}

export async function getAppSettings(
  database: FinCoreDB = db,
): Promise<AppSettings> {
  const saved = await getMetaValue<Partial<AppSettings>>(
    META_KEYS.SETTINGS,
    database,
  );
  return { ...DEFAULT_APP_SETTINGS, ...saved };
}

export async function saveAppSettings(
  settings: AppSettings,
  database: FinCoreDB = db,
): Promise<void> {
  await setMetaValue(META_KEYS.SETTINGS, settings, database);
}

export async function exportToJson(
  database: FinCoreDB = db,
): Promise<FinCoreData> {
  return database.transaction(
    'r',
    [
      database.fxTransactions,
      database.stockTransactions,
      database.ovdpIssues,
      database.ovdpPurchases,
      database.ovdpPayoutOverrides,
      database.loans,
      database.loanPayments,
      database.netWorthSnapshots,
      database.meta,
    ],
    async () => {
      const [
        fxTransactions,
        stockTransactions,
        ovdpIssues,
        ovdpPurchases,
        ovdpPayoutOverrides,
        loans,
        loanPayments,
        netWorthSnapshots,
        settingsRecord,
      ] = await Promise.all([
        database.fxTransactions.toArray(),
        database.stockTransactions.toArray(),
        database.ovdpIssues.toArray(),
        database.ovdpPurchases.toArray(),
        database.ovdpPayoutOverrides.toArray(),
        database.loans.toArray(),
        database.loanPayments.toArray(),
        database.netWorthSnapshots.toArray(),
        database.meta.get(META_KEYS.SETTINGS),
      ]);

      const settings: AppSettings = {
        ...DEFAULT_APP_SETTINGS,
        ...((settingsRecord?.value as Partial<AppSettings> | undefined) ?? {}),
      };

      return {
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        fxTransactions,
        stockTransactions,
        ovdpIssues,
        ovdpPurchases,
        ovdpPayoutOverrides,
        loans,
        loanPayments,
        netWorthSnapshots,
        settings,
      };
    },
  );
}

function assertValidBackup(data: FinCoreData): void {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid backup payload: expected an object.');
  }
  if (data.schemaVersion !== 1) {
    throw new Error(
      `Unsupported backup schemaVersion: ${String((data as { schemaVersion?: unknown }).schemaVersion)}`,
    );
  }
  const arrayFields: Array<keyof FinCoreData> = [
    'fxTransactions',
    'stockTransactions',
    'ovdpIssues',
    'ovdpPurchases',
    'ovdpPayoutOverrides',
    'loans',
    'loanPayments',
    'netWorthSnapshots',
  ];
  for (const field of arrayFields) {
    if (!Array.isArray(data[field])) {
      throw new Error(`Invalid backup payload: "${field}" must be an array.`);
    }
  }
}

export async function importFromJson(
  data: FinCoreData,
  database: FinCoreDB = db,
): Promise<void> {
  assertValidBackup(data);

  const now = new Date().toISOString();
  const mergedSettings: AppSettings = {
    ...DEFAULT_APP_SETTINGS,
    ...(data.settings ?? {}),
  };

  await database.transaction(
    'rw',
    [
      database.fxTransactions,
      database.stockTransactions,
      database.ovdpIssues,
      database.ovdpPurchases,
      database.ovdpPayoutOverrides,
      database.loans,
      database.loanPayments,
      database.netWorthSnapshots,
      database.meta,
    ],
    async () => {
      await Promise.all([
        database.fxTransactions.clear(),
        database.stockTransactions.clear(),
        database.ovdpIssues.clear(),
        database.ovdpPurchases.clear(),
        database.ovdpPayoutOverrides.clear(),
        database.loans.clear(),
        database.loanPayments.clear(),
        database.netWorthSnapshots.clear(),
      ]);

      await Promise.all([
        data.fxTransactions.length > 0
          ? database.fxTransactions.bulkPut(data.fxTransactions)
          : Promise.resolve(),
        data.stockTransactions.length > 0
          ? database.stockTransactions.bulkPut(data.stockTransactions)
          : Promise.resolve(),
        data.ovdpIssues.length > 0
          ? database.ovdpIssues.bulkPut(data.ovdpIssues)
          : Promise.resolve(),
        data.ovdpPurchases.length > 0
          ? database.ovdpPurchases.bulkPut(data.ovdpPurchases)
          : Promise.resolve(),
        data.ovdpPayoutOverrides.length > 0
          ? database.ovdpPayoutOverrides.bulkPut(data.ovdpPayoutOverrides)
          : Promise.resolve(),
        data.loans.length > 0
          ? database.loans.bulkPut(data.loans)
          : Promise.resolve(),
        data.loanPayments.length > 0
          ? database.loanPayments.bulkPut(data.loanPayments)
          : Promise.resolve(),
        data.netWorthSnapshots.length > 0
          ? database.netWorthSnapshots.bulkPut(data.netWorthSnapshots)
          : Promise.resolve(),
        database.meta.put({
          key: META_KEYS.SETTINGS,
          value: mergedSettings,
          updatedAt: now,
        }),
        database.meta.put({
          key: META_KEYS.LAST_IMPORTED_AT,
          value: now,
          updatedAt: now,
        }),
      ]);
    },
  );
}
