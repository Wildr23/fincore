import Decimal from 'decimal.js';
import type { Loan, LoanPayment } from '../types/finance';
import { calcScenarioUsdRate, getTodayIsoDate } from './loanCalc';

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
  asOfDate?: string;
  yieldSteps?: number[];
  contributionSteps?: number[];
  devaluationSteps?: number[];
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
  usdRate: number;
  isCrossed: boolean;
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
  annualPotIncomeUah: number;
  interestCoverage12mPct: number;
  fullCoverageCapitalUah: number;
  sensitivityMatrix: SensitivityMatrix;
  fxSensitivityTable: FxSensitivityRow[];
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

  return {
    monthlyRate,
    netAnnualYield,
    series,
    crossingPoint,
    beforeStepUp: crossingPoint !== null ? crossingPoint.beforeStepUp : false,
    savedInterestUah,
    savedInterestUsd,
    remainingMortgageTotalUsd,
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

export function simulateMortgage(
  context: MortgageSimulatorContext,
  input: MortgageSimulatorInput,
): MortgageSimulationResult {
  const asOfDate = input.asOfDate ?? getTodayIsoDate();

  const unpaidMortgage = context.mortgagePayments
    .filter((p) => p.loanId === context.mortgageLoan.id && !p.isPaid)
    .slice()
    .sort((a, b) =>
      a.paymentNumber !== b.paymentNumber
        ? a.paymentNumber - b.paymentNumber
        : a.dueDate < b.dueDate
          ? -1
          : 1,
    );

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

  // 12-month interest coverage & 100% coverage capital
  let next12mInterest = ZERO;
  const slice12 = unpaidMortgage.slice(0, 12);
  for (const p of slice12) {
    next12mInterest = next12mInterest.plus(p.interestUah);
  }

  const startPot = new Decimal(input.startPotUah);
  const annualPotIncome = startPot.mul(core.netAnnualYield);

  const interestCoverage12mPct = next12mInterest.gt(ZERO)
    ? annualPotIncome.div(next12mInterest).mul(HUNDRED)
    : startPot.gt(ZERO)
      ? HUNDRED
      : ZERO;

  const fullCoverageCapital = core.netAnnualYield.gt(ZERO)
    ? next12mInterest.div(core.netAnnualYield)
    : ZERO;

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
    annualPotIncomeUah: annualPotIncome.toNumber(),
    interestCoverage12mPct: interestCoverage12mPct.toNumber(),
    fullCoverageCapitalUah: fullCoverageCapital.toNumber(),
    sensitivityMatrix: {
      yields,
      contributions,
      rows: matrixRows,
    },
    fxSensitivityTable,
  };
}
