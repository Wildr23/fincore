export type CurrencyCode = 'USD' | 'EUR' | 'UAH';

export type FxSource = 'NBU' | 'PRIVAT' | 'MONO' | 'MANUAL';

export type OvdpPayoutType = 'COUPON' | 'REDEMPTION';

export type OvdpPayoutKey = `${string}_${string}`;

export type LoanType = 'AUTO' | 'MORTGAGE';

export type LoanCurrency = 'UAH' | 'USD';

export type LoanScheduleType = 'ANNUITY' | 'CLASSIC' | 'FIXED_EQUAL';

export type PhysicalAssetCategory = 'REAL_ESTATE' | 'VEHICLE' | 'OTHER';

export type BankTransactionCategory =
  | 'SALARY'
  | 'CREDIT_EOSELIA'
  | 'CREDIT_SUZUKI'
  | 'INSURANCE'
  | 'OVDP_TRANSFER'
  | 'LIVING'
  | 'OTHER_INCOME';

export type BankTransactionSource = 'UKRSIB_PDF' | 'MANUAL';

export interface BankTransaction {
  id: string;
  date: string; // ISO YYYY-MM-DD
  month: string; // YYYY-MM
  amountUah: number; // positive = inflow, negative = outflow
  originalCurrency: CurrencyCode;
  originalAmount: number;
  category: BankTransactionCategory;
  description: string;
  bankCategory: string;
  source: BankTransactionSource;
}

export interface BankCategoryRule {
  keyword: string;
  category: BankTransactionCategory;
  direction?: 'IN' | 'OUT' | 'ANY';
}

export interface SinkingFundItem {
  id: string;
  name: string;
  annualAmountUah: number;
}

export interface PhysicalAsset {
  id: string;
  name: string;
  category: PhysicalAssetCategory;
  valuationCurrency: CurrencyCode;
  estimatedValue: number;
  historicalPrice?: number;
  historicalCurrency?: CurrencyCode;
  areaSqm?: number;
  city?: string;
  pricePerSqmUsd?: number;
  carMake?: string;
  carModel?: string;
  carYear?: number;
  mileageKm?: number;
  valuationUpdatedAt?: string; // ISO YYYY-MM-DD
  annualChangePct?: number; // e.g., -8 for vehicle depreciation
  linkedLoanId?: string;
  purchaseDate?: string; // ISO YYYY-MM-DD
  notes?: string;
}

export interface FxRates {
  usdUah: number;
  eurUah: number;
}

export interface FxTransaction {
  id: string;
  date: string; // ISO YYYY-MM-DD
  currency: CurrencyCode;
  amount: number; // positive = inflow/buy, negative = outflow/sell
  rateUah: number; // UAH per 1 unit of currency (1 for UAH)
  comment: string;
}

export interface StockTransaction {
  id: string;
  date: string; // ISO YYYY-MM-DD
  ticker: string;
  exchange?: string;
  shares: number; // positive = buy, negative = sell
  priceUsd: number;
  feeUsd: number;
  comment: string;
}

export interface OvdpScheduleItem {
  date: string; // ISO YYYY-MM-DD
  type: OvdpPayoutType;
}

export interface OvdpIssue {
  isin: string;
  nominalUah: number;
  couponUah: number;
  redemptionUah: number;
  maturityDate: string; // ISO YYYY-MM-DD
  schedule: OvdpScheduleItem[];
}

export interface OvdpPurchase {
  id: string;
  purchaseDate: string; // ISO YYYY-MM-DD
  isin: string;
  isReinvestment: boolean;
  /** Exact UAH portion funded from OVDP payouts (0 <= value <= priceUah * quantity). */
  reinvestedAmountUah?: number;
  priceUah: number;
  quantity: number;
  usdRateAtPurchase: number;
}

export interface OvdpPayoutOverride {
  key: OvdpPayoutKey; // "${isin}_${date}"
  actualUsdRate?: number;
  receivedConfirmed?: boolean;
  qtyOverride?: number;
  /** Coupon/redemption cash withdrawn back to a bank account (UAH). */
  withdrawnUah?: number;
}

export interface Loan {
  id: string;
  name: string;
  type: LoanType;
  currency?: LoanCurrency; // defaults to 'UAH'
  contractNumber: string;
  contractDate: string; // ISO YYYY-MM-DD
  totalAssetCostUah: number;
  downPaymentUah: number;
  principalUah: number;
  baseUsdRate: number;
  rateInitialPct: number;
  rateStepUpPct?: number;
  rateStepUpDate?: string; // ISO YYYY-MM-DD
  areaSqm?: number;
  downPaymentUsd?: number;
  isActive: boolean;
}

export interface LoanPayment {
  id: string;
  loanId: string;
  paymentNumber: number;
  dueDate: string; // ISO YYYY-MM-DD
  principalUah: number;
  interestUah: number;
  commissionUah: number;
  totalPaymentUah: number;
  remainingBalanceUah: number;
  isPaid: boolean;
  actualUsdRate?: number;
}

export interface NetWorthSnapshot {
  id: string;
  date: string; // ISO YYYY-MM-DD
  cashUah: number;
  cashUsd: number;
  stocksUsd: number;
  ovdpUah: number;
  debtUah: number;
  netWorthUah: number;
  netWorthUsd: number;
  usdRate: number;
  eurRate: number;
}

export type PlannedGoalStrategy =
  | 'WITHDRAW_OVDP'
  | 'SAVE_USD'
  | 'SAVE_UAH'
  | 'LOAN';

export interface PlannedGoalPrefs {
  enabled: boolean;
  name: string;
  amount: number;
  currency: 'USD' | 'UAH';
  targetDate: string; // YYYY-MM
  selectedStrategy: PlannedGoalStrategy;
  loanCurrency: LoanCurrency;
  termMonths: number;
  annualRatePct: number;
  monthlyFeePct: number;
  scheduleType: 'ANNUITY' | 'CLASSIC';
}

export interface SimulatorPrefs {
  annualDevaluationPct: number;
  monthlyContributionUah?: number;
  plannedGoal?: PlannedGoalPrefs;
}

export interface AppSettings {
  activeFxSource: FxSource;
  manualUsdRate: number;
  manualEurRate: number;
  ovdpSpread: number;
  ovdpGoalUah: number;
  finnhubKey: string;
  googleClientId: string;
  simulatorPrefs?: SimulatorPrefs;
  icuInvestmentLimitUah?: number;
  icuLimitUpdatedAt?: string;
  bankCategoryRules?: BankCategoryRule[];
  sinkingFunds?: SinkingFundItem[];
}

export interface PreImportSnapshot {
  timestamp: string; // ISO timestamp
  reason: string;
  data: FinCoreData;
}

export interface MetaRecord<T = unknown> {
  key: string;
  value: T;
  updatedAt: string; // ISO timestamp
}

export interface FinCoreData {
  schemaVersion: 1;
  exportedAt: string; // ISO timestamp
  fxTransactions: FxTransaction[];
  stockTransactions: StockTransaction[];
  ovdpIssues: OvdpIssue[];
  ovdpPurchases: OvdpPurchase[];
  ovdpPayoutOverrides: OvdpPayoutOverride[];
  loans: Loan[];
  loanPayments: LoanPayment[];
  physicalAssets?: PhysicalAsset[];
  bankTransactions?: BankTransaction[];
  netWorthSnapshots: NetWorthSnapshot[];
  settings: AppSettings;
}

export const DEFAULT_PLANNED_GOAL_PREFS: PlannedGoalPrefs = {
  enabled: false,
  name: 'Ремонт квартири',
  amount: 15_000,
  currency: 'USD',
  targetDate: '2028-05',
  selectedStrategy: 'WITHDRAW_OVDP',
  loanCurrency: 'UAH',
  termMonths: 24,
  annualRatePct: 18,
  monthlyFeePct: 0,
  scheduleType: 'ANNUITY',
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  activeFxSource: 'NBU',
  manualUsdRate: 41.5,
  manualEurRate: 45.0,
  ovdpSpread: 0,
  ovdpGoalUah: 0,
  finnhubKey: '',
  googleClientId: '',
  sinkingFunds: [],
  simulatorPrefs: {
    annualDevaluationPct: 5,
    plannedGoal: DEFAULT_PLANNED_GOAL_PREFS,
  },
};
