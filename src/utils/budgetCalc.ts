import type {
  BankTransaction,
  BankTransactionCategory,
} from '../types/finance';

export interface MonthlyBudgetSummary {
  month: string; // YYYY-MM or label
  salaryUah: number;
  otherIncomeUah: number;
  totalIncomeUah: number;
  eoseliaUah: number;
  suzukiUah: number;
  totalCreditsUah: number;
  insuranceUah: number;
  livingUah: number;
  freeCashUah: number;
  ovdpInvestedUah: number;
  netBalanceAfterOvdpUah: number;
  txCount: number;
}

export interface CategoryMeta {
  label: string;
  shortLabel: string;
  badgeClasses: string;
}

export const BANK_CATEGORY_META: Record<BankTransactionCategory, CategoryMeta> = {
  SALARY: {
    label: 'Зарплата',
    shortLabel: 'ЗП',
    badgeClasses:
      'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  },
  OTHER_INCOME: {
    label: 'Інший дохід',
    shortLabel: 'Дохід',
    badgeClasses:
      'bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-500/30',
  },
  CREDIT_EOSELIA: {
    label: 'єОселя',
    shortLabel: 'єОселя',
    badgeClasses:
      'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
  },
  CREDIT_SUZUKI: {
    label: 'Автокредит Suzuki',
    shortLabel: 'Suzuki',
    badgeClasses:
      'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30',
  },
  INSURANCE: {
    label: 'Страхування',
    shortLabel: 'Страховки',
    badgeClasses:
      'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  },
  OVDP_TRANSFER: {
    label: 'ОВДП (ICU)',
    shortLabel: 'ОВДП',
    badgeClasses:
      'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
  },
  LIVING: {
    label: 'Побут і сім’я',
    shortLabel: 'Побут',
    badgeClasses:
      'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
  },
};

export const ALL_BANK_CATEGORIES: BankTransactionCategory[] = [
  'SALARY',
  'OTHER_INCOME',
  'CREDIT_EOSELIA',
  'CREDIT_SUZUKI',
  'INSURANCE',
  'OVDP_TRANSFER',
  'LIVING',
];

export function calcMonthSummary(
  month: string,
  txs: BankTransaction[],
): MonthlyBudgetSummary {
  let salaryUah = 0;
  let otherIncomeUah = 0;
  let eoseliaNet = 0;
  let suzukiNet = 0;
  let insuranceNet = 0;
  let livingNet = 0;
  let ovdpNet = 0;

  for (const tx of txs) {
    switch (tx.category) {
      case 'SALARY':
        salaryUah += tx.amountUah;
        break;
      case 'OTHER_INCOME':
        otherIncomeUah += tx.amountUah;
        break;
      case 'CREDIT_EOSELIA':
        eoseliaNet += tx.amountUah;
        break;
      case 'CREDIT_SUZUKI':
        suzukiNet += tx.amountUah;
        break;
      case 'INSURANCE':
        insuranceNet += tx.amountUah;
        break;
      case 'LIVING':
        livingNet += tx.amountUah;
        break;
      case 'OVDP_TRANSFER':
        ovdpNet += tx.amountUah;
        break;
    }
  }

  const totalIncomeUah = salaryUah + otherIncomeUah;
  const eoseliaUah = Math.max(0, -eoseliaNet);
  const suzukiUah = Math.max(0, -suzukiNet);
  const totalCreditsUah = eoseliaUah + suzukiUah;
  const insuranceUah = Math.max(0, -insuranceNet);
  const livingUah = Math.max(0, -livingNet);
  const freeCashUah =
    totalIncomeUah - totalCreditsUah - insuranceUah - livingUah;
  const ovdpInvestedUah = -ovdpNet; // positive when net outflow to ICU
  const netBalanceAfterOvdpUah = freeCashUah - ovdpInvestedUah;

  return {
    month,
    salaryUah,
    otherIncomeUah,
    totalIncomeUah,
    eoseliaUah,
    suzukiUah,
    totalCreditsUah,
    insuranceUah,
    livingUah,
    freeCashUah,
    ovdpInvestedUah,
    netBalanceAfterOvdpUah,
    txCount: txs.length,
  };
}

export function calcMonthlyBudgetSeries(
  transactions: BankTransaction[],
): MonthlyBudgetSummary[] {
  const byMonth = new Map<string, BankTransaction[]>();
  for (const tx of transactions) {
    const key = tx.month || tx.date.slice(0, 7);
    const list = byMonth.get(key);
    if (list) {
      list.push(tx);
    } else {
      byMonth.set(key, [tx]);
    }
  }

  return Array.from(byMonth.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, txs]) => calcMonthSummary(month, txs));
}

export function averageMonthlySummaries(
  months: MonthlyBudgetSummary[],
  label: string,
): MonthlyBudgetSummary {
  const count = months.length;
  if (count === 0) {
    return calcMonthSummary(label, []);
  }
  const avg = (selector: (m: MonthlyBudgetSummary) => number) =>
    months.reduce((sum, m) => sum + selector(m), 0) / count;

  return {
    month: label,
    salaryUah: avg((m) => m.salaryUah),
    otherIncomeUah: avg((m) => m.otherIncomeUah),
    totalIncomeUah: avg((m) => m.totalIncomeUah),
    eoseliaUah: avg((m) => m.eoseliaUah),
    suzukiUah: avg((m) => m.suzukiUah),
    totalCreditsUah: avg((m) => m.totalCreditsUah),
    insuranceUah: avg((m) => m.insuranceUah),
    livingUah: avg((m) => m.livingUah),
    freeCashUah: avg((m) => m.freeCashUah),
    ovdpInvestedUah: avg((m) => m.ovdpInvestedUah),
    netBalanceAfterOvdpUah: avg((m) => m.netBalanceAfterOvdpUah),
    txCount: Math.round(avg((m) => m.txCount)),
  };
}

export interface RunwayInput {
  bankTransactions: BankTransaction[];
  cashUah: number;
  ovdpUah: number;
  activeLoanMonthlyUah?: number;
  asOfDate?: string; // ISO YYYY-MM-DD
}

export interface RunwayMetrics {
  monthlyBurnUah: number;
  cashRunwayMonths: number | null;
  cashPlusOvdpRunwayMonths: number | null;
  source: 'BANK_3M' | 'LOANS_FALLBACK' | 'NONE';
  monthsUsed: number;
}

/**
 * Calculates emergency runway (in months) using average monthly burn
 * (`CREDIT_* + INSURANCE + LIVING`, excluding `OVDP_TRANSFER`) from the last
 * 3 full calendar months of bank transactions, falling back to active loan
 * monthly obligations if no bank history exists.
 */
export function calcRunwayMetrics(input: RunwayInput): RunwayMetrics {
  const currentYearMonth = (
    input.asOfDate ?? new Date().toISOString().slice(0, 10)
  ).slice(0, 7);

  const series = calcMonthlyBudgetSeries(input.bankTransactions);
  const fullMonths = series.filter((m) => m.month < currentYearMonth);
  const candidateSlice =
    fullMonths.length > 0 ? fullMonths.slice(-3) : series.slice(-3);

  let bankBurnSum = 0;
  for (const m of candidateSlice) {
    bankBurnSum += m.totalCreditsUah + m.insuranceUah + m.livingUah;
  }

  let monthlyBurnUah = 0;
  let source: RunwayMetrics['source'] = 'NONE';
  let monthsUsed = 0;

  if (candidateSlice.length > 0 && bankBurnSum > 0) {
    monthlyBurnUah = bankBurnSum / candidateSlice.length;
    source = 'BANK_3M';
    monthsUsed = candidateSlice.length;
  } else if (
    input.activeLoanMonthlyUah !== undefined &&
    input.activeLoanMonthlyUah > 0
  ) {
    monthlyBurnUah = input.activeLoanMonthlyUah;
    source = 'LOANS_FALLBACK';
  }

  if (monthlyBurnUah <= 0) {
    return {
      monthlyBurnUah: 0,
      cashRunwayMonths: null,
      cashPlusOvdpRunwayMonths: null,
      source: 'NONE',
      monthsUsed: 0,
    };
  }

  const safeCash = Math.max(0, input.cashUah);
  const safeCashPlusOvdp = Math.max(0, input.cashUah + input.ovdpUah);

  return {
    monthlyBurnUah,
    cashRunwayMonths: safeCash / monthlyBurnUah,
    cashPlusOvdpRunwayMonths: safeCashPlusOvdp / monthlyBurnUah,
    source,
    monthsUsed,
  };
}
