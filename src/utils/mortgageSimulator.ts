import Decimal from 'decimal.js';
import type {
  Loan,
  LoanPayment,
  PlannedGoalPrefs,
  PlannedGoalStrategy,
} from '../types/finance';
import {
  calcScenarioUsdRate,
  generateLoanSchedule,
  getTodayIsoDate,
} from './loanCalc';

const ZERO = new Decimal(0);
const ONE = new Decimal(1);
const TWELVE = new Decimal(12);
const HUNDRED = new Decimal(100);

export interface MortgageSimulatorInput {
  startPotUah: number;
  monthlyContributionUah: number;
  annualYieldPct: number;
  taxPct: number;
  annualDevaluationPct: number;
  redirectAutoLoan: boolean;
  currentUsdRate: number;
  areaSqm?: number;
  asOfDate?: string;
  yieldSteps?: number[];
  contributionSteps?: number[];
  devaluationSteps?: number[];
  plannedGoal?: PlannedGoalPrefs;
}

export interface MortgageSimulatorContext {
  mortgageLoan: Loan;
  mortgagePayments: LoanPayment[];
  autoLoan?: Loan | null;
  autoLoanPayments?: LoanPayment[];
}

export interface MortgageSimPoint {
  monthIndex: number;
  paymentNumber: number;
  dueDate: string;
  remainingBalanceUah: number;
  remainingBalanceUsd: number;
  monthlyPaymentUah: number;
  monthlyInterestUah: number;
  baseContributionUah: number;
  autoRedirectUah: number;
  totalContributionUah: number;
  incomeUah: number;
  potUah: number;
  potUsd: number;
  directPrepayBalanceUah: number;
  directPrepayBalanceUsd: number;
  usdRate: number;
  isCrossed: boolean;
}

export interface ArbitrageComparison {
  ovdpPayoffDate: string | null;
  ovdpMonthsToPayoff: number | null;
  directPayoffDate: string | null;
  directMonthsToPayoff: number | null;
  monthsAdvantage: number; // directMonths - ovdpMonths (>0 means OVDP faster)
  ovdpInterestPaidUah: number;
  directInterestPaidUah: number;
  ovdpIncomeEarnedUah: number;
  netAdvantageUah: number; // >0 means OVDP outperforms direct prepayment
  netAdvantageUsd: number;
  effectiveMortgageRatePct: number;
  ovdpWins: boolean;
}

export interface CrossingPoint {
  monthIndex: number;
  monthsToCrossing: number;
  paymentNumber: number;
  date: string;
  potUah: number;
  potUsd: number;
  remainingBalanceUah: number;
  surplusUah: number;
  usdRate: number;
  beforeStepUp: boolean;
}

export interface SensitivityCell {
  annualYieldPct: number;
  monthlyContributionUah: number;
  crossingDate: string | null;
  monthsToCrossing: number | null;
  beforeStepUp: boolean;
  savedInterestUah: number;
  savedInterestUsd: number;
}

export interface SensitivityMatrix {
  yields: number[];
  contributions: number[];
  rows: SensitivityCell[][];
}

export interface FxSensitivityRow {
  annualDevaluationPct: number;
  crossingDate: string | null;
  monthsToCrossing: number | null;
  projectedUsdRateAtCrossing: number;
  savedInterestUah: number;
  savedInterestUsd: number;
  remainingMortgageTotalUsd: number;
  potAtCrossingUsd: number;
}

export interface MortgageUsdBreakevenScenario {
  totalUahToPay: number;
  totalScenarioLoanPaymentsUsd: number;
  purchasePricePerSqmUsd: number;
  effectivePricePerSqmUsd: number;
  deltaPricePerSqmUsd: number;
  avgBreakevenUsdRate: number;
  breakevenAnnualDevaluationPct: number;
}

export interface MortgageUsdBreakevenAnalysis {
  areaSqm: number;
  downPaymentUsd: number;
  principalUsdAtPurchase: number;
  purchasePricePerSqmUsd: number;
  fullTerm: MortgageUsdBreakevenScenario;
  earlyPayoff: MortgageUsdBreakevenScenario;
}

export interface GoalStrategyPoint extends MortgageSimPoint {
  plannedLoanRemainingUah: number;
  plannedLoanRemainingUsd: number;
  totalDebtUah: number;
  totalDebtUsd: number;
  goalOutflowUah: number;
  goalWithdrawalUah: number;
}

export interface GoalStrategyResult {
  strategy: PlannedGoalStrategy;
  label: string;
  debtFreeDate: string | null;
  monthsToDebtFree: number | null;
  deltaMonthsVsBaseline: number | null;
  extraBudgetShortfallUah: number;
  loanOverpaymentUah: number;
  netSurplusAtFreedomUah: number;
  goalUahAtTargetDate: number;
  monthlyGoalBurdenUah: number;
  peakMonthlyGoalBurdenUah: number;
  isOptimal: boolean;
  series: GoalStrategyPoint[];
}

export interface CashFlowLoadPoint {
  dueDate: string;
  monthLabel: string;
  mortgagePaymentUah: number;
  autoLoanPaymentUah: number;
  goalOutflowUah: number;
  totalOutflowUah: number;
}

export interface PlannedGoalComparisonResult {
  goalName: string;
  targetDate: string;
  targetMonthDueDate: string;
  monthsUntilTarget: number;
  goalUahAtTargetDate: number;
  goalUsdAtTargetDate: number;
  fxRateAtTargetDate: number;
  baselineDebtFreeDate: string | null;
  baselineMonthsToDebtFree: number | null;
  optimalStrategy: PlannedGoalStrategy;
  strategies: Record<PlannedGoalStrategy, GoalStrategyResult>;
  orderedStrategies: GoalStrategyResult[];
  cashFlowByStrategy: Record<PlannedGoalStrategy, CashFlowLoadPoint[]>;
}

export interface MortgageSimulationResult {
  monthlyRate: number;
  netAnnualYieldPct: number;
  autoRedirectMonthlyUah: number;
  autoRedirectStartAfterDate: string | null;
  series: MortgageSimPoint[];
  crossingPoint: CrossingPoint | null;
  beforeStepUp: boolean;
  savedInterestUah: number;
  savedInterestUsd: number;
  next12mInterestUah: number;
  next12mTotalPaymentsUah: number;
  annualPotIncomeUah: number;
  interestCoverage12mPct: number;
  totalPaymentCoverage12mPct: number;
  fullCoverageCapitalUah: number;
  selfPayingCapitalUah: number;
  remainingForInterestCoverageUah: number;
  remainingForInterestCoverageUsd: number;
  remainingForSelfPayingUah: number;
  remainingForSelfPayingUsd: number;
  usdBreakeven: MortgageUsdBreakevenAnalysis;
  sensitivityMatrix: SensitivityMatrix;
  fxSensitivityTable: FxSensitivityRow[];
  plannedGoalComparison: PlannedGoalComparisonResult | null;
  arbitrage: ArbitrageComparison;
}

interface AutoRedirectSchedule {
  monthlyUah: Decimal;
  finalPaymentDate: string | null;
  finalYearMonth: string | null;
}

interface CoreSimulationOutput {
  monthlyRate: Decimal;
  netAnnualYield: Decimal;
  series: MortgageSimPoint[];
  crossingPoint: CrossingPoint | null;
  beforeStepUp: boolean;
  savedInterestUah: Decimal;
  savedInterestUsd: Decimal;
  remainingMortgageTotalUsd: Decimal;
  arbitrage: ArbitrageComparison;
}

function resolveAutoRedirect(
  redirectAutoLoan: boolean,
  autoLoan?: Loan | null,
  autoLoanPayments?: LoanPayment[],
): AutoRedirectSchedule {
  if (
    !redirectAutoLoan ||
    !autoLoan ||
    !autoLoan.isActive ||
    autoLoan.type !== 'AUTO' ||
    !autoLoanPayments ||
    autoLoanPayments.length === 0
  ) {
    return { monthlyUah: ZERO, finalPaymentDate: null, finalYearMonth: null };
  }

  const relevant = autoLoanPayments
    .filter((p) => p.loanId === autoLoan.id)
    .slice()
    .sort((a, b) =>
      a.dueDate !== b.dueDate
        ? a.dueDate < b.dueDate
          ? -1
          : 1
        : a.paymentNumber - b.paymentNumber,
    );

  if (relevant.length === 0) {
    return { monthlyUah: ZERO, finalPaymentDate: null, finalYearMonth: null };
  }

  const finalPaymentDate = relevant[relevant.length - 1]!.dueDate;
  const finalYearMonth = finalPaymentDate.slice(0, 7);

  const unpaid = relevant.filter((p) => !p.isPaid);
  const basis = unpaid.length > 0 ? unpaid : [relevant[relevant.length - 1]!];

  let sum = ZERO;
  for (const p of basis) {
    sum = sum.plus(p.totalPaymentUah);
  }
  const monthlyUah = sum.div(basis.length);

  return {
    monthlyUah,
    finalPaymentDate,
    finalYearMonth,
  };
}

function runCoreSimulation(
  mortgageLoan: Loan,
  unpaidMortgage: LoanPayment[],
  autoRedirect: AutoRedirectSchedule,
  params: {
    startPotUah: number;
    monthlyContributionUah: number;
    annualYieldPct: number;
    taxPct: number;
    annualDevaluationPct: number;
    currentUsdRate: number;
    asOfDate: string;
  },
): CoreSimulationOutput {
  const yieldFrac = new Decimal(params.annualYieldPct).div(HUNDRED);
  const taxFrac = new Decimal(params.taxPct).div(HUNDRED);
  const netAnnualYield = yieldFrac.mul(ONE.minus(taxFrac));

  // mrate = (1 + yield * (1 - tax))^(1/12) - 1
  const onePlusNet = ONE.plus(netAnnualYield);
  const monthlyRate = onePlusNet.gt(ZERO)
    ? onePlusNet.pow(ONE.div(TWELVE)).minus(ONE)
    : ZERO;

  const startPot = new Decimal(params.startPotUah);
  const baseContrib = new Decimal(params.monthlyContributionUah);

  const series: MortgageSimPoint[] = [];
  let prevPot = startPot;
  let crossingPoint: CrossingPoint | null = null;
  let remainingMortgageTotalUsd = ZERO;

  // Direct early prepayment alternative model:
  // Put startPotUah directly into mortgage principal at month 0, then redirect
  // the exact same monthlyContributionUah (+ autoRedirect) into principal every month.
  const openingBalance =
    unpaidMortgage.length > 0
      ? new Decimal(unpaidMortgage[0]!.remainingBalanceUah).plus(
          unpaidMortgage[0]!.principalUah,
        )
      : ZERO;
  let directBal = Decimal.max(ZERO, openingBalance.minus(startPot));
  let directPayoffIdx: number | null =
    unpaidMortgage.length > 0 && directBal.lte(ZERO) ? 0 : null;
  let directInterestPaid = ZERO;
  let directCommissionPaid = ZERO;

  let ovdpInterestPaid = ZERO;
  let ovdpCommissionPaid = ZERO;
  let ovdpIncomeEarned = ZERO;

  for (let k = 0; k < unpaidMortgage.length; k++) {
    const payment = unpaidMortgage[k]!;
    const dueYearMonth = payment.dueDate.slice(0, 7);

    const autoExtra =
      autoRedirect.finalYearMonth !== null &&
      dueYearMonth > autoRedirect.finalYearMonth
        ? autoRedirect.monthlyUah
        : ZERO;

    const contrib = baseContrib.plus(autoExtra);

    // income[0] = 0; income[k] = pot[k-1] * mrate
    const income = k === 0 ? ZERO : prevPot.mul(monthlyRate);
    // pot[k] = pot[k-1] + income[k] + contrib[k]
    const pot = prevPot.plus(income).plus(contrib);

    const usdRate = new Decimal(
      calcScenarioUsdRate(
        params.currentUsdRate,
        params.annualDevaluationPct,
        params.asOfDate,
        payment.dueDate,
      ),
    );
    const hasUsdRate = usdRate.gt(ZERO);

    const remainingBal = new Decimal(payment.remainingBalanceUah);
    const potUsd = hasUsdRate ? pot.div(usdRate) : ZERO;
    const remainingBalUsd = hasUsdRate ? remainingBal.div(usdRate) : ZERO;
    const paymentUsd = hasUsdRate
      ? new Decimal(payment.totalPaymentUah).div(usdRate)
      : ZERO;
    remainingMortgageTotalUsd = remainingMortgageTotalUsd.plus(paymentUsd);

    // Track OVDP strategy mortgage interest/commission + OVDP income up to crossing
    if (crossingPoint === null) {
      ovdpInterestPaid = ovdpInterestPaid.plus(payment.interestUah);
      ovdpCommissionPaid = ovdpCommissionPaid.plus(payment.commissionUah);
      ovdpIncomeEarned = ovdpIncomeEarned.plus(income);
    }

    // Step direct prepayment balance for month k
    if (directBal.gt(ZERO)) {
      const annualMortgageRatePct =
        mortgageLoan.rateStepUpDate &&
        mortgageLoan.rateStepUpPct !== undefined &&
        payment.dueDate >= mortgageLoan.rateStepUpDate
          ? mortgageLoan.rateStepUpPct
          : mortgageLoan.rateInitialPct;
      const monthlyMortgageRate = new Decimal(annualMortgageRatePct)
        .div(HUNDRED)
        .div(TWELVE);
      const directInterest = directBal.mul(monthlyMortgageRate);
      const directComm = new Decimal(payment.commissionUah);
      const totalAvailable = new Decimal(payment.totalPaymentUah).plus(contrib);
      const payoffRequired = directBal.plus(directInterest).plus(directComm);

      directInterestPaid = directInterestPaid.plus(directInterest);
      directCommissionPaid = directCommissionPaid.plus(directComm);

      if (totalAvailable.gte(payoffRequired)) {
        directBal = ZERO;
        if (directPayoffIdx === null) {
          directPayoffIdx = k;
        }
      } else {
        const principalReduction = Decimal.max(
          ZERO,
          totalAvailable.minus(directInterest).minus(directComm),
        );
        directBal = Decimal.max(ZERO, directBal.minus(principalReduction));
        if (directBal.lte(ZERO) && directPayoffIdx === null) {
          directPayoffIdx = k;
        }
      }
    }

    const directPrepayBalanceUsd = hasUsdRate ? directBal.div(usdRate) : ZERO;
    const isCrossed = pot.gte(remainingBal);

    if (crossingPoint === null && isCrossed) {
      const beforeStepUp = mortgageLoan.rateStepUpDate
        ? payment.dueDate < mortgageLoan.rateStepUpDate
        : true;

      crossingPoint = {
        monthIndex: k,
        monthsToCrossing: k + 1,
        paymentNumber: payment.paymentNumber,
        date: payment.dueDate,
        potUah: pot.toNumber(),
        potUsd: potUsd.toNumber(),
        remainingBalanceUah: remainingBal.toNumber(),
        surplusUah: pot.minus(remainingBal).toNumber(),
        usdRate: usdRate.toNumber(),
        beforeStepUp,
      };
    }

    series.push({
      monthIndex: k,
      paymentNumber: payment.paymentNumber,
      dueDate: payment.dueDate,
      remainingBalanceUah: remainingBal.toNumber(),
      remainingBalanceUsd: remainingBalUsd.toNumber(),
      monthlyPaymentUah: payment.totalPaymentUah,
      monthlyInterestUah: payment.interestUah,
      baseContributionUah: baseContrib.toNumber(),
      autoRedirectUah: autoExtra.toNumber(),
      totalContributionUah: contrib.toNumber(),
      incomeUah: income.toNumber(),
      potUah: pot.toNumber(),
      potUsd: potUsd.toNumber(),
      directPrepayBalanceUah: directBal.toNumber(),
      directPrepayBalanceUsd: directPrepayBalanceUsd.toNumber(),
      usdRate: usdRate.toNumber(),
      isCrossed,
    });

    prevPot = pot;
  }

  let savedInterestUah = ZERO;
  let savedInterestUsd = ZERO;

  if (crossingPoint !== null) {
    for (let j = crossingPoint.monthIndex + 1; j < series.length; j++) {
      const point = series[j]!;
      const interest = new Decimal(point.monthlyInterestUah);
      savedInterestUah = savedInterestUah.plus(interest);
      if (point.usdRate > 0) {
        savedInterestUsd = savedInterestUsd.plus(interest.div(point.usdRate));
      }
    }
  }

  // Arbitrage comparison: net UAH advantage of OVDP over direct prepayment
  // Net cost(Direct) - Net cost(OVDP) =
  //   ovdpIncomeEarned - (ovdpInterestPaid - directInterestPaid) - (ovdpCommissionPaid - directCommissionPaid)
  const netAdvantageUah = ovdpIncomeEarned
    .minus(ovdpInterestPaid.minus(directInterestPaid))
    .minus(ovdpCommissionPaid.minus(directCommissionPaid));
  const refUsdRate =
    crossingPoint?.usdRate ??
    (directPayoffIdx !== null ? series[directPayoffIdx]?.usdRate : undefined) ??
    params.currentUsdRate;
  const netAdvantageUsd =
    refUsdRate > 0 ? netAdvantageUah.div(refUsdRate) : ZERO;

  const ovdpMonthsToPayoff = crossingPoint?.monthsToCrossing ?? null;
  const directMonthsToPayoff =
    directPayoffIdx !== null ? directPayoffIdx + 1 : null;
  const directPayoffDate =
    directPayoffIdx !== null ? (series[directPayoffIdx]?.dueDate ?? null) : null;
  const monthsAdvantage =
    ovdpMonthsToPayoff !== null && directMonthsToPayoff !== null
      ? directMonthsToPayoff - ovdpMonthsToPayoff
      : 0;

  const arbitrage: ArbitrageComparison = {
    ovdpPayoffDate: crossingPoint?.date ?? null,
    ovdpMonthsToPayoff,
    directPayoffDate,
    directMonthsToPayoff,
    monthsAdvantage,
    ovdpInterestPaidUah: ovdpInterestPaid.toNumber(),
    directInterestPaidUah: directInterestPaid.toNumber(),
    ovdpIncomeEarnedUah: ovdpIncomeEarned.toNumber(),
    netAdvantageUah: netAdvantageUah.toNumber(),
    netAdvantageUsd: netAdvantageUsd.toNumber(),
    effectiveMortgageRatePct: mortgageLoan.rateInitialPct,
    ovdpWins: netAdvantageUah.gte(ZERO),
  };

  return {
    monthlyRate,
    netAnnualYield,
    series,
    crossingPoint,
    beforeStepUp: crossingPoint !== null ? crossingPoint.beforeStepUp : false,
    savedInterestUah,
    savedInterestUsd,
    remainingMortgageTotalUsd,
    arbitrage,
  };
}

function buildDefaultYieldSteps(annualYieldPct: number): number[] {
  const center = Math.max(4, annualYieldPct);
  return [center - 4, center - 2, center, center + 2, center + 4];
}

function buildDefaultContributionSteps(monthlyContributionUah: number): number[] {
  if (monthlyContributionUah <= 0) {
    return [0, 10_000, 20_000, 30_000, 40_000];
  }
  const base = new Decimal(monthlyContributionUah);
  return [0.5, 0.75, 1, 1.25, 1.5].map((m) =>
    base.mul(m).toDecimalPlaces(2).toNumber(),
  );
}

const DEFAULT_DEVALUATION_STEPS = [0, 5, 10, 15, 20];
const DEFAULT_MORTGAGE_AREA_SQM = 61;

function computeScenarioPaymentsUsd(
  paidTotalUsd: Decimal,
  unpaidSlice: LoanPayment[],
  remainingPayoffUah: Decimal,
  remainingPayoffDate: string | null,
  currentUsdRate: number,
  annualDevaluationPct: number,
  asOfDate: string,
): number {
  let totalUsd = paidTotalUsd.toNumber();
  for (const p of unpaidSlice) {
    const fx = calcScenarioUsdRate(
      currentUsdRate,
      annualDevaluationPct,
      asOfDate,
      p.dueDate,
    );
    if (fx > 0) {
      totalUsd += p.totalPaymentUah / fx;
    }
  }
  if (remainingPayoffDate !== null && remainingPayoffUah.gt(ZERO)) {
    const fxT = calcScenarioUsdRate(
      currentUsdRate,
      annualDevaluationPct,
      asOfDate,
      remainingPayoffDate,
    );
    if (fxT > 0) {
      totalUsd += remainingPayoffUah.toNumber() / fxT;
    }
  }
  return totalUsd;
}

function solveBreakevenDevaluationPct(
  paidTotalUsd: Decimal,
  unpaidSlice: LoanPayment[],
  remainingPayoffUah: Decimal,
  remainingPayoffDate: string | null,
  principalUsdAtPurchase: number,
  currentUsdRate: number,
  asOfDate: string,
): number {
  if (principalUsdAtPurchase <= 0 || currentUsdRate <= 0) {
    return 0;
  }

  const evalDiff = (depPct: number) =>
    computeScenarioPaymentsUsd(
      paidTotalUsd,
      unpaidSlice,
      remainingPayoffUah,
      remainingPayoffDate,
      currentUsdRate,
      depPct,
      asOfDate,
    ) - principalUsdAtPurchase;

  if (evalDiff(0) <= 0) {
    return 0;
  }
  if (evalDiff(50) >= 0) {
    return 50;
  }

  let lo = 0;
  let hi = 50;
  for (let iter = 0; iter < 40; iter += 1) {
    const mid = (lo + hi) / 2;
    if (evalDiff(mid) > 0) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) / 2;
}

function buildUsdBreakevenScenario(params: {
  paidTotalUah: Decimal;
  paidTotalUsd: Decimal;
  unpaidSlice: LoanPayment[];
  remainingPayoffUah: Decimal;
  remainingPayoffDate: string | null;
  areaSqm: number;
  downPaymentUsd: number;
  principalUsdAtPurchase: number;
  purchasePricePerSqmUsd: number;
  currentUsdRate: number;
  annualDevaluationPct: number;
  asOfDate: string;
}): MortgageUsdBreakevenScenario {
  let unpaidUah = ZERO;
  for (const p of params.unpaidSlice) {
    unpaidUah = unpaidUah.plus(p.totalPaymentUah);
  }
  const totalUahToPay = params.paidTotalUah
    .plus(unpaidUah)
    .plus(params.remainingPayoffUah)
    .toNumber();

  const totalScenarioLoanPaymentsUsd = computeScenarioPaymentsUsd(
    params.paidTotalUsd,
    params.unpaidSlice,
    params.remainingPayoffUah,
    params.remainingPayoffDate,
    params.currentUsdRate,
    params.annualDevaluationPct,
    params.asOfDate,
  );

  const effectivePricePerSqmUsd =
    params.areaSqm > 0
      ? (params.downPaymentUsd + totalScenarioLoanPaymentsUsd) / params.areaSqm
      : 0;
  const deltaPricePerSqmUsd =
    effectivePricePerSqmUsd - params.purchasePricePerSqmUsd;

  const avgBreakevenUsdRate =
    params.principalUsdAtPurchase > 0
      ? totalUahToPay / params.principalUsdAtPurchase
      : 0;

  const breakevenAnnualDevaluationPct = solveBreakevenDevaluationPct(
    params.paidTotalUsd,
    params.unpaidSlice,
    params.remainingPayoffUah,
    params.remainingPayoffDate,
    params.principalUsdAtPurchase,
    params.currentUsdRate,
    params.asOfDate,
  );

  return {
    totalUahToPay,
    totalScenarioLoanPaymentsUsd,
    purchasePricePerSqmUsd: params.purchasePricePerSqmUsd,
    effectivePricePerSqmUsd,
    deltaPricePerSqmUsd,
    avgBreakevenUsdRate,
    breakevenAnnualDevaluationPct,
  };
}

const STRATEGY_LABELS: Record<PlannedGoalStrategy, string> = {
  WITHDRAW_OVDP: 'Зняти з ОВДП у дату X',
  SAVE_USD: 'Збирати окремо в $',
  SAVE_UAH: 'Збирати в ₴ під 0%',
  LOAN: 'Кредит у дату X',
};

const STRATEGY_ORDER: PlannedGoalStrategy[] = [
  'WITHDRAW_OVDP',
  'SAVE_USD',
  'SAVE_UAH',
  'LOAN',
];

function buildAutoPaymentByYearMonth(
  autoLoan?: Loan | null,
  autoLoanPayments?: LoanPayment[],
  currentUsdRate = 41.5,
): Map<string, number> {
  const map = new Map<string, number>();
  if (!autoLoan || !autoLoan.isActive || !autoLoanPayments) {
    return map;
  }
  const isUsd = autoLoan.currency === 'USD';
  for (const p of autoLoanPayments) {
    if (p.loanId !== autoLoan.id || p.isPaid) {
      continue;
    }
    const ym = p.dueDate.slice(0, 7);
    const amtUah = isUsd ? p.totalPaymentUah * currentUsdRate : p.totalPaymentUah;
    map.set(ym, (map.get(ym) ?? 0) + amtUah);
  }
  return map;
}

export function simulatePlannedGoalStrategies(params: {
  unpaidMortgage: LoanPayment[];
  autoRedirect: AutoRedirectSchedule;
  autoLoan?: Loan | null;
  autoLoanPayments?: LoanPayment[];
  baselineCrossing: CrossingPoint | null;
  startPotUah: number;
  monthlyContributionUah: number;
  annualYieldPct: number;
  taxPct: number;
  annualDevaluationPct: number;
  currentUsdRate: number;
  asOfDate: string;
  goal: PlannedGoalPrefs;
}): PlannedGoalComparisonResult | null {
  const { unpaidMortgage, autoRedirect, goal } = params;
  if (!goal.enabled || goal.amount <= 0 || unpaidMortgage.length === 0) {
    return null;
  }

  // Locate target month index in unpaid mortgage timeline
  let targetIdx = unpaidMortgage.findIndex(
    (p) => p.dueDate.slice(0, 7) >= goal.targetDate,
  );
  if (targetIdx === -1) {
    targetIdx = unpaidMortgage.length - 1;
  }
  const monthsUntilTarget = targetIdx + 1;

  const yieldFrac = new Decimal(params.annualYieldPct).div(HUNDRED);
  const taxFrac = new Decimal(params.taxPct).div(HUNDRED);
  const netAnnualYield = yieldFrac.mul(ONE.minus(taxFrac));
  const onePlusNet = ONE.plus(netAnnualYield);
  const monthlyRate = onePlusNet.gt(ZERO)
    ? onePlusNet.pow(ONE.div(TWELVE)).minus(ONE)
    : ZERO;

  // Precompute FX rates along timeline
  const fxRates: Decimal[] = unpaidMortgage.map(
    (p) =>
      new Decimal(
        calcScenarioUsdRate(
          params.currentUsdRate,
          params.annualDevaluationPct,
          params.asOfDate,
          p.dueDate,
        ),
      ),
  );

  const fxAtTarget = fxRates[targetIdx] ?? new Decimal(params.currentUsdRate);
  const goalAmountDec = new Decimal(goal.amount);
  const goalUahAtTarget =
    goal.currency === 'USD' ? goalAmountDec.mul(fxAtTarget) : goalAmountDec;
  const goalUsdAtTarget =
    goal.currency === 'USD'
      ? goalAmountDec
      : fxAtTarget.gt(ZERO)
        ? goalAmountDec.div(fxAtTarget)
        : ZERO;

  const baseContrib = new Decimal(params.monthlyContributionUah);
  const startPot = new Decimal(params.startPotUah);
  const baselineMonths = params.baselineCrossing?.monthsToCrossing ?? null;

  // Pre-generate renovation loan schedule for LOAN strategy
  const safeTerm = Math.max(1, Math.min(240, Math.round(goal.termMonths || 24)));
  const loanPrincipalNative =
    goal.loanCurrency === 'USD'
      ? goalUsdAtTarget.toNumber()
      : goalUahAtTarget.toNumber();
  const loanSchedule = generateLoanSchedule({
    loanId: 'planned-goal-loan',
    principal: loanPrincipalNative,
    annualRatePct: Math.max(0, goal.annualRatePct),
    monthlyFeePct: Math.max(0, goal.monthlyFeePct),
    termMonths: safeTerm,
    firstPaymentDate: unpaidMortgage[targetIdx]!.dueDate,
    scheduleType: goal.scheduleType,
  });

  const autoPaymentByYm = buildAutoPaymentByYearMonth(
    params.autoLoan,
    params.autoLoanPayments,
    params.currentUsdRate,
  );

  const runStrategy = (strategy: PlannedGoalStrategy): GoalStrategyResult => {
    const series: GoalStrategyPoint[] = [];
    let prevPot = startPot;
    let extraShortfall = ZERO;
    let debtFreeIdx: number | null = null;
    let cumulativeLoanPaidUah = ZERO;
    let loanPaidUpToFreedomUah = ZERO;
    let loanRemAtFreedomUah = ZERO;
    let totalGoalBurdenUah = ZERO;
    let activeBurdenMonths = 0;
    let peakGoalBurdenUah = ZERO;

    const monthlyUsdTarget = goalUsdAtTarget.div(monthsUntilTarget);
    const monthlyUahTarget = goalUahAtTarget.div(monthsUntilTarget);

    for (let k = 0; k < unpaidMortgage.length; k += 1) {
      const payment = unpaidMortgage[k]!;
      const dueYm = payment.dueDate.slice(0, 7);
      const fx = fxRates[k]!;
      const hasFx = fx.gt(ZERO);

      const autoExtra =
        autoRedirect.finalYearMonth !== null && dueYm > autoRedirect.finalYearMonth
          ? autoRedirect.monthlyUah
          : ZERO;
      const budget = baseContrib.plus(autoExtra);

      let goalOutflow = ZERO;
      let goalWithdrawal = ZERO;
      let plannedLoanRemUah = ZERO;

      if (strategy === 'SAVE_USD' && k <= targetIdx) {
        goalOutflow = monthlyUsdTarget.mul(fx);
      } else if (strategy === 'SAVE_UAH' && k <= targetIdx) {
        goalOutflow = monthlyUahTarget;
      } else if (strategy === 'LOAN') {
        if (k === targetIdx) {
          plannedLoanRemUah = goalUahAtTarget;
        } else if (k > targetIdx && k <= targetIdx + loanSchedule.length) {
          const schedRow = loanSchedule[k - targetIdx - 1]!;
          if (goal.loanCurrency === 'USD') {
            goalOutflow = new Decimal(schedRow.totalPaymentUah).mul(fx);
            plannedLoanRemUah = new Decimal(schedRow.remainingBalanceUah).mul(fx);
          } else {
            goalOutflow = new Decimal(schedRow.totalPaymentUah);
            plannedLoanRemUah = new Decimal(schedRow.remainingBalanceUah);
          }
          cumulativeLoanPaidUah = cumulativeLoanPaidUah.plus(goalOutflow);
        }
      }

      if (goalOutflow.gt(ZERO)) {
        totalGoalBurdenUah = totalGoalBurdenUah.plus(goalOutflow);
        activeBurdenMonths += 1;
        if (goalOutflow.gt(peakGoalBurdenUah)) {
          peakGoalBurdenUah = goalOutflow;
        }
      }

      let ovdpContrib: Decimal;
      if (goalOutflow.gt(budget)) {
        extraShortfall = extraShortfall.plus(goalOutflow.minus(budget));
        ovdpContrib = ZERO;
      } else {
        ovdpContrib = budget.minus(goalOutflow);
      }

      const income = k === 0 ? ZERO : prevPot.mul(monthlyRate);
      let pot = prevPot.plus(income).plus(ovdpContrib);

      if (strategy === 'WITHDRAW_OVDP' && k === targetIdx) {
        goalWithdrawal = goalUahAtTarget;
        if (pot.gte(goalUahAtTarget)) {
          pot = pot.minus(goalUahAtTarget);
        } else {
          extraShortfall = extraShortfall.plus(goalUahAtTarget.minus(pot));
          pot = ZERO;
        }
      }

      const mortgageRemUah = new Decimal(payment.remainingBalanceUah);
      const totalDebtUah = mortgageRemUah.plus(plannedLoanRemUah);
      const potUsd = hasFx ? pot.div(fx) : ZERO;
      const mortgageRemUsd = hasFx ? mortgageRemUah.div(fx) : ZERO;
      const plannedLoanRemUsd = hasFx ? plannedLoanRemUah.div(fx) : ZERO;
      const totalDebtUsd = hasFx ? totalDebtUah.div(fx) : ZERO;

      // Fair apples-to-apples freedom: on or after targetDate, OVDP covers ALL debts
      const isCrossed = k >= targetIdx && pot.gte(totalDebtUah);
      if (debtFreeIdx === null && isCrossed) {
        debtFreeIdx = k;
        loanPaidUpToFreedomUah = cumulativeLoanPaidUah;
        loanRemAtFreedomUah = plannedLoanRemUah;
      }

      series.push({
        monthIndex: k,
        paymentNumber: payment.paymentNumber,
        dueDate: payment.dueDate,
        remainingBalanceUah: mortgageRemUah.toNumber(),
        remainingBalanceUsd: mortgageRemUsd.toNumber(),
        monthlyPaymentUah: payment.totalPaymentUah,
        monthlyInterestUah: payment.interestUah,
        baseContributionUah: baseContrib.toNumber(),
        autoRedirectUah: autoExtra.toNumber(),
        totalContributionUah: ovdpContrib.toNumber(),
        incomeUah: income.toNumber(),
        potUah: pot.toNumber(),
        potUsd: potUsd.toNumber(),
        directPrepayBalanceUah: 0,
        directPrepayBalanceUsd: 0,
        usdRate: fx.toNumber(),
        isCrossed,
        plannedLoanRemainingUah: plannedLoanRemUah.toNumber(),
        plannedLoanRemainingUsd: plannedLoanRemUsd.toNumber(),
        totalDebtUah: totalDebtUah.toNumber(),
        totalDebtUsd: totalDebtUsd.toNumber(),
        goalOutflowUah: goalOutflow.toNumber(),
        goalWithdrawalUah: goalWithdrawal.toNumber(),
      });

      prevPot = pot;
    }

    const debtFreePoint = debtFreeIdx !== null ? series[debtFreeIdx]! : null;
    const monthsToDebtFree = debtFreeIdx !== null ? debtFreeIdx + 1 : null;
    const deltaMonthsVsBaseline =
      monthsToDebtFree !== null && baselineMonths !== null
        ? monthsToDebtFree - baselineMonths
        : null;

    let loanOverpaymentUah = ZERO;
    if (strategy === 'LOAN') {
      const totalPaidAndRem =
        debtFreeIdx !== null
          ? loanPaidUpToFreedomUah.plus(loanRemAtFreedomUah)
          : cumulativeLoanPaidUah;
      loanOverpaymentUah = Decimal.max(ZERO, totalPaidAndRem.minus(goalUahAtTarget));
    }

    const netSurplusAtFreedomUah = debtFreePoint
      ? new Decimal(debtFreePoint.potUah)
          .minus(debtFreePoint.totalDebtUah)
          .minus(extraShortfall)
          .toNumber()
      : series.length > 0
        ? new Decimal(series[series.length - 1]!.potUah)
            .minus(series[series.length - 1]!.totalDebtUah)
            .minus(extraShortfall)
            .toNumber()
        : 0;

    return {
      strategy,
      label: STRATEGY_LABELS[strategy],
      debtFreeDate: debtFreePoint?.dueDate ?? null,
      monthsToDebtFree,
      deltaMonthsVsBaseline,
      extraBudgetShortfallUah: extraShortfall.toNumber(),
      loanOverpaymentUah: loanOverpaymentUah.toNumber(),
      netSurplusAtFreedomUah,
      goalUahAtTargetDate: goalUahAtTarget.toNumber(),
      monthlyGoalBurdenUah:
        activeBurdenMonths > 0
          ? totalGoalBurdenUah.div(activeBurdenMonths).toNumber()
          : 0,
      peakMonthlyGoalBurdenUah: peakGoalBurdenUah.toNumber(),
      isOptimal: false,
      series,
    };
  };

  const resultsList = STRATEGY_ORDER.map(runStrategy);

  // Pick optimal strategy fairly: earliest effective debt-free month (penalizing budget shortfall),
  // breaking ties by highest net surplus at freedom
  const contribScale = Math.max(10_000, params.monthlyContributionUah);
  const scoreStrategy = (r: GoalStrategyResult): number => {
    if (r.monthsToDebtFree === null) {
      return Number.POSITIVE_INFINITY;
    }
    const shortfallPenaltyMonths =
      r.extraBudgetShortfallUah > 0
        ? r.extraBudgetShortfallUah / contribScale
        : 0;
    return r.monthsToDebtFree + shortfallPenaltyMonths;
  };

  let optimal = resultsList[0]!;
  for (const candidate of resultsList.slice(1)) {
    const sCand = scoreStrategy(candidate);
    const sBest = scoreStrategy(optimal);
    if (Math.abs(sCand - sBest) > 0.05) {
      if (sCand < sBest) {
        optimal = candidate;
      }
    } else if (candidate.netSurplusAtFreedomUah > optimal.netSurplusAtFreedomUah) {
      optimal = candidate;
    }
  }
  optimal.isOptimal = true;

  const strategies = {} as Record<PlannedGoalStrategy, GoalStrategyResult>;
  const cashFlowByStrategy = {} as Record<
    PlannedGoalStrategy,
    CashFlowLoadPoint[]
  >;

  const cashFlowHorizon = Math.min(48, unpaidMortgage.length);
  for (const res of resultsList) {
    strategies[res.strategy] = res;
    const cfPoints: CashFlowLoadPoint[] = [];
    for (let k = 0; k < cashFlowHorizon; k += 1) {
      const pt = res.series[k]!;
      const ym = pt.dueDate.slice(0, 7);
      const [y, m] = ym.split('-');
      const autoPay = autoPaymentByYm.get(ym) ?? 0;
      cfPoints.push({
        dueDate: pt.dueDate,
        monthLabel: `${m}.${y?.slice(2) ?? ''}`,
        mortgagePaymentUah: Math.round(pt.monthlyPaymentUah),
        autoLoanPaymentUah: Math.round(autoPay),
        goalOutflowUah: Math.round(pt.goalOutflowUah),
        totalOutflowUah: Math.round(
          pt.monthlyPaymentUah + autoPay + pt.goalOutflowUah,
        ),
      });
    }
    cashFlowByStrategy[res.strategy] = cfPoints;
  }

  return {
    goalName: goal.name.trim() || 'Планована ціль',
    targetDate: goal.targetDate,
    targetMonthDueDate: unpaidMortgage[targetIdx]!.dueDate,
    monthsUntilTarget,
    goalUahAtTargetDate: goalUahAtTarget.toNumber(),
    goalUsdAtTargetDate: goalUsdAtTarget.toNumber(),
    fxRateAtTargetDate: fxAtTarget.toNumber(),
    baselineDebtFreeDate: params.baselineCrossing?.date ?? null,
    baselineMonthsToDebtFree: baselineMonths,
    optimalStrategy: optimal.strategy,
    strategies,
    orderedStrategies: resultsList,
    cashFlowByStrategy,
  };
}

export function simulateMortgage(
  context: MortgageSimulatorContext,
  input: MortgageSimulatorInput,
): MortgageSimulationResult {
  const asOfDate = input.asOfDate ?? getTodayIsoDate();

  const allMortgagePayments = context.mortgagePayments
    .filter((p) => p.loanId === context.mortgageLoan.id)
    .slice()
    .sort((a, b) =>
      a.paymentNumber !== b.paymentNumber
        ? a.paymentNumber - b.paymentNumber
        : a.dueDate < b.dueDate
          ? -1
          : 1,
    );

  const paidMortgage = allMortgagePayments.filter((p) => p.isPaid);
  const unpaidMortgage = allMortgagePayments.filter((p) => !p.isPaid);

  const autoRedirect = resolveAutoRedirect(
    input.redirectAutoLoan,
    context.autoLoan,
    context.autoLoanPayments,
  );

  const core = runCoreSimulation(
    context.mortgageLoan,
    unpaidMortgage,
    autoRedirect,
    {
      startPotUah: input.startPotUah,
      monthlyContributionUah: input.monthlyContributionUah,
      annualYieldPct: input.annualYieldPct,
      taxPct: input.taxPct,
      annualDevaluationPct: input.annualDevaluationPct,
      currentUsdRate: input.currentUsdRate,
      asOfDate,
    },
  );

  // 12-month interest & total payment coverage milestones
  let next12mInterest = ZERO;
  let next12mTotalPayments = ZERO;
  const slice12 = unpaidMortgage.slice(0, 12);
  for (const p of slice12) {
    next12mInterest = next12mInterest.plus(p.interestUah);
    next12mTotalPayments = next12mTotalPayments.plus(p.totalPaymentUah);
  }

  const startPot = new Decimal(input.startPotUah);
  const currentUsdRateDec = new Decimal(input.currentUsdRate);
  const annualPotIncome = startPot.mul(core.netAnnualYield);

  const interestCoverage12mPct = next12mInterest.gt(ZERO)
    ? annualPotIncome.div(next12mInterest).mul(HUNDRED)
    : startPot.gt(ZERO)
      ? HUNDRED
      : ZERO;

  const totalPaymentCoverage12mPct = next12mTotalPayments.gt(ZERO)
    ? annualPotIncome.div(next12mTotalPayments).mul(HUNDRED)
    : startPot.gt(ZERO)
      ? HUNDRED
      : ZERO;

  const fullCoverageCapital = core.netAnnualYield.gt(ZERO)
    ? next12mInterest.div(core.netAnnualYield)
    : ZERO;

  const selfPayingCapital = core.netAnnualYield.gt(ZERO)
    ? next12mTotalPayments.div(core.netAnnualYield)
    : ZERO;

  const remainingForInterestCoverageUah = Decimal.max(
    ZERO,
    fullCoverageCapital.minus(startPot),
  );
  const remainingForInterestCoverageUsd = currentUsdRateDec.gt(ZERO)
    ? remainingForInterestCoverageUah.div(currentUsdRateDec)
    : ZERO;

  const remainingForSelfPayingUah = Decimal.max(
    ZERO,
    selfPayingCapital.minus(startPot),
  );
  const remainingForSelfPayingUsd = currentUsdRateDec.gt(ZERO)
    ? remainingForSelfPayingUah.div(currentUsdRateDec)
    : ZERO;

  // Mortgage USD breakeven & effective $/m² analysis
  const rawArea = input.areaSqm ?? context.mortgageLoan.areaSqm ?? DEFAULT_MORTGAGE_AREA_SQM;
  const areaSqm = rawArea > 0 ? rawArea : DEFAULT_MORTGAGE_AREA_SQM;
  const baseUsdRate = context.mortgageLoan.baseUsdRate;
  const downPaymentUsd =
    context.mortgageLoan.downPaymentUsd !== undefined &&
    context.mortgageLoan.downPaymentUsd >= 0
      ? context.mortgageLoan.downPaymentUsd
      : baseUsdRate > 0
        ? context.mortgageLoan.downPaymentUah / baseUsdRate
        : 0;
  const principalUsdAtPurchase =
    baseUsdRate > 0 ? context.mortgageLoan.principalUah / baseUsdRate : 0;
  const purchasePricePerSqmUsd =
    areaSqm > 0 ? (downPaymentUsd + principalUsdAtPurchase) / areaSqm : 0;

  let paidTotalUah = ZERO;
  let paidTotalUsd = ZERO;
  for (const p of paidMortgage) {
    const amt = new Decimal(p.totalPaymentUah);
    paidTotalUah = paidTotalUah.plus(amt);
    const rate =
      p.actualUsdRate !== undefined && p.actualUsdRate > 0
        ? p.actualUsdRate
        : input.currentUsdRate;
    if (rate > 0) {
      paidTotalUsd = paidTotalUsd.plus(amt.div(rate));
    }
  }

  const fullTermBreakeven = buildUsdBreakevenScenario({
    paidTotalUah,
    paidTotalUsd,
    unpaidSlice: unpaidMortgage,
    remainingPayoffUah: ZERO,
    remainingPayoffDate: null,
    areaSqm,
    downPaymentUsd,
    principalUsdAtPurchase,
    purchasePricePerSqmUsd,
    currentUsdRate: input.currentUsdRate,
    annualDevaluationPct: input.annualDevaluationPct,
    asOfDate,
  });

  const earlyPayoffBreakeven =
    core.crossingPoint !== null
      ? buildUsdBreakevenScenario({
          paidTotalUah,
          paidTotalUsd,
          unpaidSlice: unpaidMortgage.slice(0, core.crossingPoint.monthIndex + 1),
          remainingPayoffUah: new Decimal(core.crossingPoint.remainingBalanceUah),
          remainingPayoffDate: core.crossingPoint.date,
          areaSqm,
          downPaymentUsd,
          principalUsdAtPurchase,
          purchasePricePerSqmUsd,
          currentUsdRate: input.currentUsdRate,
          annualDevaluationPct: input.annualDevaluationPct,
          asOfDate,
        })
      : fullTermBreakeven;

  const usdBreakeven: MortgageUsdBreakevenAnalysis = {
    areaSqm,
    downPaymentUsd,
    principalUsdAtPurchase,
    purchasePricePerSqmUsd,
    fullTerm: fullTermBreakeven,
    earlyPayoff: earlyPayoffBreakeven,
  };

  // Sensitivity matrix: 5 yields x 5 contributions
  const yields = input.yieldSteps ?? buildDefaultYieldSteps(input.annualYieldPct);
  const contributions =
    input.contributionSteps ??
    buildDefaultContributionSteps(input.monthlyContributionUah);

  const matrixRows: SensitivityCell[][] = yields.map((yPct) =>
    contributions.map((contribUah) => {
      const cellRun = runCoreSimulation(
        context.mortgageLoan,
        unpaidMortgage,
        autoRedirect,
        {
          startPotUah: input.startPotUah,
          monthlyContributionUah: contribUah,
          annualYieldPct: yPct,
          taxPct: input.taxPct,
          annualDevaluationPct: input.annualDevaluationPct,
          currentUsdRate: input.currentUsdRate,
          asOfDate,
        },
      );
      return {
        annualYieldPct: yPct,
        monthlyContributionUah: contribUah,
        crossingDate: cellRun.crossingPoint?.date ?? null,
        monthsToCrossing: cellRun.crossingPoint?.monthsToCrossing ?? null,
        beforeStepUp: cellRun.beforeStepUp,
        savedInterestUah: cellRun.savedInterestUah.toNumber(),
        savedInterestUsd: cellRun.savedInterestUsd.toNumber(),
      };
    }),
  );

  // FX sensitivity table
  const devaluationSteps = input.devaluationSteps ?? DEFAULT_DEVALUATION_STEPS;
  const fxSensitivityTable: FxSensitivityRow[] = devaluationSteps.map((depPct) => {
    const fxRun = runCoreSimulation(
      context.mortgageLoan,
      unpaidMortgage,
      autoRedirect,
      {
        startPotUah: input.startPotUah,
        monthlyContributionUah: input.monthlyContributionUah,
        annualYieldPct: input.annualYieldPct,
        taxPct: input.taxPct,
        annualDevaluationPct: depPct,
        currentUsdRate: input.currentUsdRate,
        asOfDate,
      },
    );

    const lastPoint =
      fxRun.series.length > 0 ? fxRun.series[fxRun.series.length - 1]! : null;
    const projectedUsdRateAtCrossing =
      fxRun.crossingPoint?.usdRate ?? lastPoint?.usdRate ?? input.currentUsdRate;
    const potAtCrossingUsd =
      fxRun.crossingPoint?.potUsd ?? lastPoint?.potUsd ?? 0;

    return {
      annualDevaluationPct: depPct,
      crossingDate: fxRun.crossingPoint?.date ?? null,
      monthsToCrossing: fxRun.crossingPoint?.monthsToCrossing ?? null,
      projectedUsdRateAtCrossing,
      savedInterestUah: fxRun.savedInterestUah.toNumber(),
      savedInterestUsd: fxRun.savedInterestUsd.toNumber(),
      remainingMortgageTotalUsd: fxRun.remainingMortgageTotalUsd.toNumber(),
      potAtCrossingUsd,
    };
  });

  const plannedGoalComparison = input.plannedGoal
    ? simulatePlannedGoalStrategies({
        unpaidMortgage,
        autoRedirect,
        autoLoan: context.autoLoan,
        autoLoanPayments: context.autoLoanPayments,
        baselineCrossing: core.crossingPoint,
        startPotUah: input.startPotUah,
        monthlyContributionUah: input.monthlyContributionUah,
        annualYieldPct: input.annualYieldPct,
        taxPct: input.taxPct,
        annualDevaluationPct: input.annualDevaluationPct,
        currentUsdRate: input.currentUsdRate,
        asOfDate,
        goal: input.plannedGoal,
      })
    : null;

  return {
    monthlyRate: core.monthlyRate.toNumber(),
    netAnnualYieldPct: core.netAnnualYield.mul(HUNDRED).toNumber(),
    autoRedirectMonthlyUah: autoRedirect.monthlyUah.toNumber(),
    autoRedirectStartAfterDate: autoRedirect.finalPaymentDate,
    series: core.series,
    crossingPoint: core.crossingPoint,
    beforeStepUp: core.beforeStepUp,
    savedInterestUah: core.savedInterestUah.toNumber(),
    savedInterestUsd: core.savedInterestUsd.toNumber(),
    next12mInterestUah: next12mInterest.toNumber(),
    next12mTotalPaymentsUah: next12mTotalPayments.toNumber(),
    annualPotIncomeUah: annualPotIncome.toNumber(),
    interestCoverage12mPct: interestCoverage12mPct.toNumber(),
    totalPaymentCoverage12mPct: totalPaymentCoverage12mPct.toNumber(),
    fullCoverageCapitalUah: fullCoverageCapital.toNumber(),
    selfPayingCapitalUah: selfPayingCapital.toNumber(),
    remainingForInterestCoverageUah: remainingForInterestCoverageUah.toNumber(),
    remainingForInterestCoverageUsd: remainingForInterestCoverageUsd.toNumber(),
    remainingForSelfPayingUah: remainingForSelfPayingUah.toNumber(),
    remainingForSelfPayingUsd: remainingForSelfPayingUsd.toNumber(),
    usdBreakeven,
    sensitivityMatrix: {
      yields,
      contributions,
      rows: matrixRows,
    },
    fxSensitivityTable,
    plannedGoalComparison,
    arbitrage: core.arbitrage,
  };
}
