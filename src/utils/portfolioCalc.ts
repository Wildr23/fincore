import Decimal from 'decimal.js';
import type {
  CurrencyCode,
  FxRates,
  FxTransaction,
  OvdpIssue,
  OvdpPayoutKey,
  OvdpPayoutOverride,
  OvdpPayoutType,
  OvdpPurchase,
  PhysicalAsset,
  StockTransaction,
} from '../types/finance';

const ZERO = new Decimal(0);
const HUNDRED = new Decimal(100);
const DAYS_PER_YEAR = new Decimal(365);
const SHARE_EPSILON = new Decimal('1e-8');
const MS_PER_DAY = 86_400_000;

export function parseIsoDateUtcMs(isoDate: string): number {
  const [yearStr, monthStr, dayStr] = isoDate.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  return Date.UTC(year, month - 1, day);
}

export function daysBetweenIsoDates(fromDate: string, toDate: string): number {
  return (parseIsoDateUtcMs(toDate) - parseIsoDateUtcMs(fromDate)) / MS_PER_DAY;
}

export interface CashSummary {
  balances: Record<CurrencyCode, number>;
  uahEquivalents: Record<CurrencyCode, number>;
  usdEquivalents: Record<CurrencyCode, number>;
  totalCashUah: number;
  totalCashUsd: number;
  eurUsdRate: number;
}

export function calcCashSummary(
  transactions: FxTransaction[],
  rates: FxRates,
): CashSummary {
  const bal: Record<CurrencyCode, Decimal> = {
    USD: ZERO,
    EUR: ZERO,
    UAH: ZERO,
  };

  for (const tx of transactions) {
    bal[tx.currency] = bal[tx.currency].plus(tx.amount);
  }

  const usdUah = new Decimal(rates.usdUah);
  const eurUah = new Decimal(rates.eurUah);
  const hasUsdRate = usdUah.gt(ZERO);

  // EUR -> USD MUST be derived via EURUAH / USDUAH
  const eurUsdRate = hasUsdRate ? eurUah.div(usdUah) : ZERO;

  const uahFromUsd = bal.USD.mul(usdUah);
  const uahFromEur = bal.EUR.mul(eurUah);
  const uahFromUah = bal.UAH;
  const totalCashUah = uahFromUah.plus(uahFromUsd).plus(uahFromEur);

  const usdFromUsd = bal.USD;
  const usdFromEur = bal.EUR.mul(eurUsdRate);
  const usdFromUah = hasUsdRate ? bal.UAH.div(usdUah) : ZERO;
  const totalCashUsd = usdFromUsd.plus(usdFromEur).plus(usdFromUah);

  return {
    balances: {
      USD: bal.USD.toNumber(),
      EUR: bal.EUR.toNumber(),
      UAH: bal.UAH.toNumber(),
    },
    uahEquivalents: {
      USD: uahFromUsd.toNumber(),
      EUR: uahFromEur.toNumber(),
      UAH: uahFromUah.toNumber(),
    },
    usdEquivalents: {
      USD: usdFromUsd.toNumber(),
      EUR: usdFromEur.toNumber(),
      UAH: usdFromUah.toNumber(),
    },
    totalCashUah: totalCashUah.toNumber(),
    totalCashUsd: totalCashUsd.toNumber(),
    eurUsdRate: eurUsdRate.toNumber(),
  };
}

export interface StockHolding {
  ticker: string;
  exchange?: string;
  shares: number;
  isActive: boolean;
  avgBuyPriceUsd: number;
  avgCostPerShareUsd: number;
  costBasisUsd: number;
  currentPriceUsd: number | null;
  marketValueUsd: number;
  unrealizedPnlUsd: number;
  unrealizedPnlPct: number;
  realizedPnlUsd: number;
  totalPnlUsd: number;
  totalFeesUsd: number;
  transactionCount: number;
}

export interface StockPortfolioSummary {
  holdings: StockHolding[];
  activeHoldings: StockHolding[];
  closedHoldings: StockHolding[];
  totalCostBasisUsd: number;
  totalMarketValueUsd: number;
  totalUnrealizedPnlUsd: number;
  totalRealizedPnlUsd: number;
  totalPnlUsd: number;
  totalPnlPct: number;
}

export function calcStockHoldings(
  transactions: StockTransaction[],
  currentPricesUsd: Record<string, number> = {},
): StockPortfolioSummary {
  const grouped = new Map<
    string,
    Array<{ tx: StockTransaction; index: number }>
  >();

  transactions.forEach((tx, index) => {
    const ticker = tx.ticker.trim().toUpperCase();
    const list = grouped.get(ticker);
    if (list) {
      list.push({ tx, index });
    } else {
      grouped.set(ticker, [{ tx, index }]);
    }
  });

  const normalizedPrices = new Map<string, Decimal>();
  for (const [ticker, price] of Object.entries(currentPricesUsd)) {
    normalizedPrices.set(ticker.trim().toUpperCase(), new Decimal(price));
  }

  const holdings: StockHolding[] = [];

  for (const [ticker, entries] of grouped.entries()) {
    entries.sort((a, b) => {
      if (a.tx.date !== b.tx.date) {
        return a.tx.date < b.tx.date ? -1 : 1;
      }
      return a.index - b.index;
    });

    let netShares = ZERO;
    let costPool = ZERO;
    let buyQtySum = ZERO;
    let buyGrossSum = ZERO;
    let buyFeesSum = ZERO;
    let totalFees = ZERO;
    let realizedPnl = ZERO;
    let exchange: string | undefined;

    for (const { tx } of entries) {
      if (tx.exchange) {
        exchange = tx.exchange;
      }
      const qty = new Decimal(tx.shares);
      const price = new Decimal(tx.priceUsd);
      const fee = new Decimal(tx.feeUsd);
      totalFees = totalFees.plus(fee);

      if (qty.gt(ZERO)) {
        const gross = qty.mul(price);
        buyQtySum = buyQtySum.plus(qty);
        buyGrossSum = buyGrossSum.plus(gross);
        buyFeesSum = buyFeesSum.plus(fee);
        costPool = costPool.plus(gross).plus(fee);
        netShares = netShares.plus(qty);
      } else if (qty.lt(ZERO)) {
        const sellQty = qty.abs();
        const avgCostBeforeSell = netShares.gt(ZERO)
          ? costPool.div(netShares)
          : ZERO;
        const matchedQty = Decimal.min(sellQty, Decimal.max(netShares, ZERO));
        const soldCost = avgCostBeforeSell.mul(matchedQty);
        const proceeds = sellQty.mul(price).minus(fee);

        realizedPnl = realizedPnl.plus(proceeds.minus(soldCost));
        costPool = Decimal.max(ZERO, costPool.minus(soldCost));
        netShares = netShares.minus(sellQty);
      }
    }

    const isActive = netShares.abs().gte(SHARE_EPSILON);
    const finalShares = isActive ? netShares : ZERO;
    const costBasis = isActive ? costPool : ZERO;

    const avgBuyPrice = buyQtySum.gt(ZERO)
      ? buyGrossSum.div(buyQtySum)
      : ZERO;
    const avgCostPerShare = isActive
      ? costBasis.div(finalShares)
      : buyQtySum.gt(ZERO)
        ? buyGrossSum.plus(buyFeesSum).div(buyQtySum)
        : ZERO;

    const livePrice = normalizedPrices.get(ticker) ?? null;

    let marketValue = ZERO;
    let unrealizedPnl = ZERO;
    let unrealizedPnlPct = ZERO;

    if (isActive) {
      if (livePrice !== null) {
        marketValue = finalShares.mul(livePrice);
        unrealizedPnl = marketValue.minus(costBasis);
        unrealizedPnlPct = costBasis.gt(ZERO)
          ? unrealizedPnl.div(costBasis).mul(HUNDRED)
          : ZERO;
      } else {
        marketValue = costBasis;
      }
    }

    const totalPnl = realizedPnl.plus(unrealizedPnl);

    holdings.push({
      ticker,
      exchange,
      shares: finalShares.toNumber(),
      isActive,
      avgBuyPriceUsd: avgBuyPrice.toNumber(),
      avgCostPerShareUsd: avgCostPerShare.toNumber(),
      costBasisUsd: costBasis.toNumber(),
      currentPriceUsd: livePrice !== null ? livePrice.toNumber() : null,
      marketValueUsd: marketValue.toNumber(),
      unrealizedPnlUsd: unrealizedPnl.toNumber(),
      unrealizedPnlPct: unrealizedPnlPct.toNumber(),
      realizedPnlUsd: realizedPnl.toNumber(),
      totalPnlUsd: totalPnl.toNumber(),
      totalFeesUsd: totalFees.toNumber(),
      transactionCount: entries.length,
    });
  }

  holdings.sort((a, b) => {
    if (a.isActive !== b.isActive) {
      return a.isActive ? -1 : 1;
    }
    return b.marketValueUsd - a.marketValueUsd || a.ticker.localeCompare(b.ticker);
  });

  const activeHoldings = holdings.filter((h) => h.isActive);
  const closedHoldings = holdings.filter((h) => !h.isActive);

  let totalCostBasis = ZERO;
  let totalMarketValue = ZERO;
  let totalUnrealizedPnl = ZERO;
  let totalRealizedPnl = ZERO;

  for (const h of holdings) {
    totalCostBasis = totalCostBasis.plus(h.costBasisUsd);
    totalMarketValue = totalMarketValue.plus(h.marketValueUsd);
    totalUnrealizedPnl = totalUnrealizedPnl.plus(h.unrealizedPnlUsd);
    totalRealizedPnl = totalRealizedPnl.plus(h.realizedPnlUsd);
  }

  const totalPnl = totalUnrealizedPnl.plus(totalRealizedPnl);
  const totalPnlPct = totalCostBasis.gt(ZERO)
    ? totalUnrealizedPnl.div(totalCostBasis).mul(HUNDRED)
    : ZERO;

  return {
    holdings,
    activeHoldings,
    closedHoldings,
    totalCostBasisUsd: totalCostBasis.toNumber(),
    totalMarketValueUsd: totalMarketValue.toNumber(),
    totalUnrealizedPnlUsd: totalUnrealizedPnl.toNumber(),
    totalRealizedPnlUsd: totalRealizedPnl.toNumber(),
    totalPnlUsd: totalPnl.toNumber(),
    totalPnlPct: totalPnlPct.toNumber(),
  };
}

export type OvdpFundingMode = 'OWN' | 'MIXED' | 'REINVEST';

export interface OvdpPurchaseFundingSplit {
  totalUah: number;
  reinvestedUah: number;
  ownUah: number;
  mode: OvdpFundingMode;
}

const FUNDING_EPSILON = new Decimal('0.005');

/**
 * Splits an OVDP purchase into own funds vs reinvested payout funds.
 * Uses explicit reinvestedAmountUah when provided (clamped to [0, totalUah]);
 * falls back to legacy boolean isReinvestment otherwise.
 */
export function splitOvdpPurchaseFunding(
  purchase: OvdpPurchase,
): OvdpPurchaseFundingSplit {
  const total = new Decimal(purchase.priceUah).mul(purchase.quantity);
  let reinv: Decimal;

  if (
    purchase.reinvestedAmountUah !== undefined &&
    Number.isFinite(purchase.reinvestedAmountUah)
  ) {
    reinv = Decimal.min(
      total,
      Decimal.max(ZERO, new Decimal(purchase.reinvestedAmountUah)),
    );
  } else {
    reinv = purchase.isReinvestment ? total : ZERO;
  }

  const own = Decimal.max(ZERO, total.minus(reinv));

  let mode: OvdpFundingMode;
  if (reinv.lte(FUNDING_EPSILON)) {
    mode = 'OWN';
  } else if (own.lte(FUNDING_EPSILON)) {
    mode = 'REINVEST';
  } else {
    mode = 'MIXED';
  }

  return {
    totalUah: total.toNumber(),
    reinvestedUah: reinv.toNumber(),
    ownUah: own.toNumber(),
    mode,
  };
}

export interface OvdpCalcOptions {
  currentUsdRate: number;
  ovdpSpread?: number;
  ovdpGoalUah?: number;
  asOfDate?: string;
}

export interface OvdpPayoutRow {
  key: OvdpPayoutKey;
  isin: string;
  date: string;
  type: OvdpPayoutType;
  calculatedQty: number;
  eligibleQty: number;
  hasQtyOverride: boolean;
  unitPayoutUah: number;
  amountUah: number;
  appliedUsdRate: number;
  amountUsd: number;
  isPaid: boolean;
  withdrawnUah: number;
}

export interface OvdpIssueSummary {
  isin: string;
  maturityDate: string;
  totalQuantity: number;
  ownInvestedUah: number;
  reinvestedUah: number;
  totalCostUah: number;
  receivedPayoutsUah: number;
  futurePayoutsUah: number;
  accruedInterestUah: number;
  currentMarketValueUah: number;
}

export interface OvdpGoalProgress {
  goalUah: number;
  currentValueUah: number;
  remainingUah: number;
  progressPct: number;
  cappedProgressPct: number;
}

export interface OvdpPortfolioSummary {
  payouts: OvdpPayoutRow[];
  perIsin: OvdpIssueSummary[];
  ownInvestedUah: number;
  ownInvestedUsd: number;
  reinvestedUah: number;
  reinvestedUsd: number;
  totalCostUah: number;
  totalCostUsd: number;
  receivedPayoutsUah: number;
  receivedPayoutsUsd: number;
  withdrawnPayoutsUah: number;
  availableReinvestPoolUah: number;
  accruedInterestUah: number;
  currentMarketValueUah: number;
  currentMarketValueUsd: number;
  futurePayoutsUah: number;
  futurePayoutsUsd: number;
  totalPayoutsUah: number;
  totalPayoutsUsd: number;
  expectedProfitUah: number;
  expectedProfitUsd: number;
  simpleAnnualYieldUah: number;
  breakevenUsdRate: number;
  goalProgress: OvdpGoalProgress;
}

export function calcOvdpPortfolio(
  issues: OvdpIssue[],
  purchases: OvdpPurchase[],
  overrides: OvdpPayoutOverride[],
  options: OvdpCalcOptions,
): OvdpPortfolioSummary {
  const asOfDate = options.asOfDate ?? new Date().toISOString().slice(0, 10);
  const currentUsdRateDec = new Decimal(options.currentUsdRate);
  const effectiveUsdRate = currentUsdRateDec.plus(options.ovdpSpread ?? 0);
  const overrideMap = new Map<OvdpPayoutKey, OvdpPayoutOverride>();
  for (const ov of overrides) {
    overrideMap.set(ov.key, ov);
  }

  const issueMap = new Map<string, OvdpIssue>();
  const purchasesByIsin = new Map<string, OvdpPurchase[]>();
  for (const issue of issues) {
    issueMap.set(issue.isin, issue);
    purchasesByIsin.set(issue.isin, []);
  }
  for (const purchase of purchases) {
    const list = purchasesByIsin.get(purchase.isin);
    if (list) {
      list.push(purchase);
    } else {
      purchasesByIsin.set(purchase.isin, [purchase]);
    }
  }

  const payouts: OvdpPayoutRow[] = [];
  const receivedByIsin = new Map<string, Decimal>();
  const futureByIsin = new Map<string, Decimal>();

  let receivedPayoutsUah = ZERO;
  let receivedPayoutsUsd = ZERO;
  let withdrawnPayoutsUah = ZERO;
  let futurePayoutsUah = ZERO;
  let futurePayoutsUsd = ZERO;

  for (const issue of issues) {
    const isinPurchases = purchasesByIsin.get(issue.isin) ?? [];

    for (const item of issue.schedule) {
      const key: OvdpPayoutKey = `${issue.isin}_${item.date}`;
      const ov = overrideMap.get(key);

      // Strict purchaseDate < row.date rule
      let calcQty = ZERO;
      for (const p of isinPurchases) {
        if (p.purchaseDate < item.date) {
          calcQty = calcQty.plus(p.quantity);
        }
      }

      const hasQtyOverride = ov?.qtyOverride !== undefined;
      const eligibleQty = hasQtyOverride
        ? new Decimal(ov!.qtyOverride!)
        : calcQty;

      const unitPayout = new Decimal(
        item.type === 'COUPON' ? issue.couponUah : issue.redemptionUah,
      );
      const amountUah = eligibleQty.mul(unitPayout);

      const isPaid = ov?.receivedConfirmed === true;
      const withdrawnUah =
        ov?.withdrawnUah !== undefined && Number.isFinite(ov.withdrawnUah)
          ? Math.max(0, ov.withdrawnUah)
          : 0;
      const appliedUsdRate =
        ov?.actualUsdRate !== undefined
          ? new Decimal(ov.actualUsdRate)
          : effectiveUsdRate;
      const amountUsd = appliedUsdRate.gt(ZERO)
        ? amountUah.div(appliedUsdRate)
        : ZERO;

      if (isPaid) {
        receivedPayoutsUah = receivedPayoutsUah.plus(amountUah);
        receivedPayoutsUsd = receivedPayoutsUsd.plus(amountUsd);
        if (withdrawnUah > 0) {
          withdrawnPayoutsUah = withdrawnPayoutsUah.plus(withdrawnUah);
        }
        receivedByIsin.set(
          issue.isin,
          (receivedByIsin.get(issue.isin) ?? ZERO).plus(amountUah),
        );
      } else {
        futurePayoutsUah = futurePayoutsUah.plus(amountUah);
        futurePayoutsUsd = futurePayoutsUsd.plus(amountUsd);
        futureByIsin.set(
          issue.isin,
          (futureByIsin.get(issue.isin) ?? ZERO).plus(amountUah),
        );
      }

      payouts.push({
        key,
        isin: issue.isin,
        date: item.date,
        type: item.type,
        calculatedQty: calcQty.toNumber(),
        eligibleQty: eligibleQty.toNumber(),
        hasQtyOverride,
        unitPayoutUah: unitPayout.toNumber(),
        amountUah: amountUah.toNumber(),
        appliedUsdRate: appliedUsdRate.toNumber(),
        amountUsd: amountUsd.toNumber(),
        isPaid,
        withdrawnUah,
      });
    }
  }

  payouts.sort((a, b) => {
    if (a.date !== b.date) {
      return a.date < b.date ? -1 : 1;
    }
    if (a.isin !== b.isin) {
      return a.isin.localeCompare(b.isin);
    }
    if (a.type !== b.type) {
      return a.type === 'COUPON' ? -1 : 1;
    }
    return 0;
  });

  let ownInvestedUah = ZERO;
  let ownInvestedUsd = ZERO;
  let reinvestedUah = ZERO;
  let reinvestedUsd = ZERO;
  let totalUahYears = ZERO;

  const ownByIsin = new Map<string, Decimal>();
  const reinvByIsin = new Map<string, Decimal>();
  const qtyByIsin = new Map<string, Decimal>();

  for (const p of purchases) {
    const qty = new Decimal(p.quantity);
    const split = splitOvdpPurchaseFunding(p);
    const costUah = new Decimal(split.totalUah);
    const ownPartUah = new Decimal(split.ownUah);
    const reinvPartUah = new Decimal(split.reinvestedUah);
    const rate = new Decimal(p.usdRateAtPurchase);
    const ownPartUsd = rate.gt(ZERO) ? ownPartUah.div(rate) : ZERO;
    const reinvPartUsd = rate.gt(ZERO) ? reinvPartUah.div(rate) : ZERO;

    qtyByIsin.set(p.isin, (qtyByIsin.get(p.isin) ?? ZERO).plus(qty));

    if (reinvPartUah.gt(ZERO)) {
      reinvestedUah = reinvestedUah.plus(reinvPartUah);
      reinvestedUsd = reinvestedUsd.plus(reinvPartUsd);
      reinvByIsin.set(
        p.isin,
        (reinvByIsin.get(p.isin) ?? ZERO).plus(reinvPartUah),
      );
    }
    if (ownPartUah.gt(ZERO)) {
      ownInvestedUah = ownInvestedUah.plus(ownPartUah);
      ownInvestedUsd = ownInvestedUsd.plus(ownPartUsd);
      ownByIsin.set(
        p.isin,
        (ownByIsin.get(p.isin) ?? ZERO).plus(ownPartUah),
      );
    }

    const issue = issueMap.get(p.isin);
    if (issue) {
      const days = Math.max(0, daysBetweenIsoDates(p.purchaseDate, issue.maturityDate));
      const years = new Decimal(days).div(DAYS_PER_YEAR);
      totalUahYears = totalUahYears.plus(costUah.mul(years));
    }
  }

  const availableReinvestPoolUah = Decimal.max(
    ZERO,
    receivedPayoutsUah.minus(reinvestedUah).minus(withdrawnPayoutsUah),
  );

  const totalCostUah = ownInvestedUah.plus(reinvestedUah);
  const totalCostUsd = ownInvestedUsd.plus(reinvestedUsd);
  const totalPayoutsUah = receivedPayoutsUah.plus(futurePayoutsUah);
  const totalPayoutsUsd = receivedPayoutsUsd.plus(futurePayoutsUsd);

  const expectedProfitUah = totalPayoutsUah.minus(totalCostUah);
  const expectedProfitUsd = totalPayoutsUsd.minus(totalCostUsd);

  const simpleAnnualYieldUah = totalUahYears.gt(ZERO)
    ? expectedProfitUah.div(totalUahYears).mul(HUNDRED)
    : ZERO;

  // breakevenUsdRate = futurePayoutsUah / ownInvestedUsd
  const breakevenUsdRate = ownInvestedUsd.gt(ZERO)
    ? futurePayoutsUah.div(ownInvestedUsd)
    : ZERO;

  const goalUah = new Decimal(options.ovdpGoalUah ?? 0);
  const remainingGoalUah = Decimal.max(ZERO, goalUah.minus(futurePayoutsUah));
  const rawProgressPct = goalUah.gt(ZERO)
    ? futurePayoutsUah.div(goalUah).mul(HUNDRED)
    : ZERO;
  const cappedProgressPct = Decimal.min(HUNDRED, Decimal.max(ZERO, rawProgressPct));

  const perIsin: OvdpIssueSummary[] = [];
  let totalAccruedInterestUah = ZERO;
  let totalCurrentMarketValueUah = ZERO;

  for (const issue of issues) {
    const own = ownByIsin.get(issue.isin) ?? ZERO;
    const reinv = reinvByIsin.get(issue.isin) ?? ZERO;
    const totalQty = qtyByIsin.get(issue.isin) ?? ZERO;

    const redemptionRow = issue.schedule.find((s) => s.type === 'REDEMPTION');
    const isRedemptionPaid = redemptionRow
      ? overrideMap.get(`${issue.isin}_${redemptionRow.date}`)?.receivedConfirmed ===
        true
      : false;
    const isActiveIssue =
      totalQty.gt(ZERO) && !isRedemptionPaid && issue.maturityDate >= asOfDate;

    let issueAccruedUah = ZERO;
    let issueMarketValueUah = ZERO;

    if (isActiveIssue) {
      const nominal = new Decimal(issue.nominalUah > 0 ? issue.nominalUah : 1000);
      const coupon = new Decimal(issue.couponUah);

      if (coupon.gt(ZERO)) {
        const couponDates = Array.from(
          new Set(
            issue.schedule
              .filter((s) => s.type === 'COUPON')
              .map((s) => s.date),
          ),
        ).sort();

        let elapsedFraction = ZERO;
        if (couponDates.length > 0) {
          let prevCouponDate: string | null = null;
          let nextCouponDate: string | null = null;

          for (const d of couponDates) {
            if (d <= asOfDate) {
              prevCouponDate = d;
            } else if (nextCouponDate === null) {
              nextCouponDate = d;
            }
          }

          if (prevCouponDate !== null && nextCouponDate !== null) {
            const periodDays = daysBetweenIsoDates(prevCouponDate, nextCouponDate);
            if (periodDays > 0) {
              const elapsedDays = daysBetweenIsoDates(prevCouponDate, asOfDate);
              const ratio = Math.min(1, Math.max(0, elapsedDays / periodDays));
              elapsedFraction = new Decimal(ratio);
            }
          } else if (prevCouponDate === null && nextCouponDate !== null) {
            const inferredPeriodDays =
              couponDates.length >= 2
                ? daysBetweenIsoDates(couponDates[0]!, couponDates[1]!)
                : 182;
            const periodDays = inferredPeriodDays > 0 ? inferredPeriodDays : 182;
            const remainingDays = daysBetweenIsoDates(asOfDate, nextCouponDate);
            const elapsedDays = periodDays - remainingDays;
            const ratio = Math.min(1, Math.max(0, elapsedDays / periodDays));
            elapsedFraction = new Decimal(ratio);
          } else if (prevCouponDate !== null && nextCouponDate === null) {
            if (issue.maturityDate > prevCouponDate) {
              const periodDays = daysBetweenIsoDates(
                prevCouponDate,
                issue.maturityDate,
              );
              const elapsedDays = daysBetweenIsoDates(prevCouponDate, asOfDate);
              const ratio = Math.min(1, Math.max(0, elapsedDays / periodDays));
              elapsedFraction = new Decimal(ratio);
            }
          }
        }

        issueAccruedUah = totalQty.mul(coupon).mul(elapsedFraction);
      }

      issueMarketValueUah = totalQty.mul(nominal).plus(issueAccruedUah);
      totalAccruedInterestUah = totalAccruedInterestUah.plus(issueAccruedUah);
      totalCurrentMarketValueUah =
        totalCurrentMarketValueUah.plus(issueMarketValueUah);
    }

    perIsin.push({
      isin: issue.isin,
      maturityDate: issue.maturityDate,
      totalQuantity: totalQty.toNumber(),
      ownInvestedUah: own.toNumber(),
      reinvestedUah: reinv.toNumber(),
      totalCostUah: own.plus(reinv).toNumber(),
      receivedPayoutsUah: (receivedByIsin.get(issue.isin) ?? ZERO).toNumber(),
      futurePayoutsUah: (futureByIsin.get(issue.isin) ?? ZERO).toNumber(),
      accruedInterestUah: issueAccruedUah.toNumber(),
      currentMarketValueUah: issueMarketValueUah.toNumber(),
    });
  }

  const totalCurrentMarketValueUsd = currentUsdRateDec.gt(ZERO)
    ? totalCurrentMarketValueUah.div(currentUsdRateDec)
    : ZERO;

  return {
    payouts,
    perIsin,
    ownInvestedUah: ownInvestedUah.toNumber(),
    ownInvestedUsd: ownInvestedUsd.toNumber(),
    reinvestedUah: reinvestedUah.toNumber(),
    reinvestedUsd: reinvestedUsd.toNumber(),
    totalCostUah: totalCostUah.toNumber(),
    totalCostUsd: totalCostUsd.toNumber(),
    receivedPayoutsUah: receivedPayoutsUah.toNumber(),
    receivedPayoutsUsd: receivedPayoutsUsd.toNumber(),
    withdrawnPayoutsUah: withdrawnPayoutsUah.toNumber(),
    availableReinvestPoolUah: availableReinvestPoolUah.toNumber(),
    accruedInterestUah: totalAccruedInterestUah.toNumber(),
    currentMarketValueUah: totalCurrentMarketValueUah.toNumber(),
    currentMarketValueUsd: totalCurrentMarketValueUsd.toNumber(),
    futurePayoutsUah: futurePayoutsUah.toNumber(),
    futurePayoutsUsd: futurePayoutsUsd.toNumber(),
    totalPayoutsUah: totalPayoutsUah.toNumber(),
    totalPayoutsUsd: totalPayoutsUsd.toNumber(),
    expectedProfitUah: expectedProfitUah.toNumber(),
    expectedProfitUsd: expectedProfitUsd.toNumber(),
    simpleAnnualYieldUah: simpleAnnualYieldUah.toNumber(),
    breakevenUsdRate: breakevenUsdRate.toNumber(),
    goalProgress: {
      goalUah: goalUah.toNumber(),
      currentValueUah: futurePayoutsUah.toNumber(),
      remainingUah: remainingGoalUah.toNumber(),
      progressPct: rawProgressPct.toNumber(),
      cappedProgressPct: cappedProgressPct.toNumber(),
    },
  };
}

export interface PhysicalAssetDebtLookup {
  loanId: string;
  loanName: string;
  remainingPrincipalUah: number;
  remainingPrincipalUsd: number;
}

export interface PhysicalAssetValuation {
  asset: PhysicalAsset;
  valueUah: number;
  valueUsd: number;
  historicalValueUah: number;
  historicalValueUsd: number;
  hasHistoricalPrice: boolean;
  capitalGainUah: number;
  capitalGainUsd: number;
  capitalGainPct: number;
  linkedLoanName: string | null;
  linkedDebtUah: number;
  linkedDebtUsd: number;
  equityUah: number;
  equityUsd: number;
  equityPct: number;
}

export interface PhysicalAssetsSummary {
  items: PhysicalAssetValuation[];
  totalValueUah: number;
  totalValueUsd: number;
  totalHistoricalValueUah: number;
  totalHistoricalValueUsd: number;
  totalCapitalGainUah: number;
  totalCapitalGainUsd: number;
  totalLinkedDebtUah: number;
  totalLinkedDebtUsd: number;
  totalEquityUah: number;
  totalEquityUsd: number;
}

function convertCurrencyToUahUsd(
  amount: number,
  currency: CurrencyCode,
  usdRate: Decimal,
  eurRate: Decimal,
  hasUsd: boolean,
): { uah: Decimal; usd: Decimal } {
  const raw = new Decimal(Math.max(0, amount));
  if (currency === 'USD') {
    return {
      usd: raw,
      uah: hasUsd ? raw.mul(usdRate) : ZERO,
    };
  }
  if (currency === 'EUR') {
    const uah = raw.mul(eurRate);
    return {
      uah,
      usd: hasUsd ? uah.div(usdRate) : ZERO,
    };
  }
  return {
    uah: raw,
    usd: hasUsd ? raw.div(usdRate) : ZERO,
  };
}

export function calcPhysicalAssetsSummary(
  assets: PhysicalAsset[],
  rates: FxRates,
  linkedDebts: PhysicalAssetDebtLookup[],
): PhysicalAssetsSummary {
  const usdRate = new Decimal(rates.usdUah);
  const eurRate = new Decimal(rates.eurUah);
  const hasUsd = usdRate.gt(ZERO);

  const debtByLoanId = new Map<string, PhysicalAssetDebtLookup>();
  for (const d of linkedDebts) {
    debtByLoanId.set(d.loanId, d);
  }

  let totalValueUah = ZERO;
  let totalValueUsd = ZERO;
  let totalHistoricalValueUah = ZERO;
  let totalHistoricalValueUsd = ZERO;
  let totalLinkedDebtUah = ZERO;
  let totalLinkedDebtUsd = ZERO;
  let totalEquityUah = ZERO;
  let totalEquityUsd = ZERO;

  const items: PhysicalAssetValuation[] = assets.map((asset) => {
    const { uah: valUah, usd: valUsd } = convertCurrencyToUahUsd(
      asset.estimatedValue,
      asset.valuationCurrency,
      usdRate,
      eurRate,
      hasUsd,
    );

    const hasHistoricalPrice =
      asset.historicalPrice !== undefined &&
      Number.isFinite(asset.historicalPrice) &&
      asset.historicalPrice > 0;

    const { uah: histUah, usd: histUsd } = hasHistoricalPrice
      ? convertCurrencyToUahUsd(
          asset.historicalPrice!,
          asset.historicalCurrency ?? asset.valuationCurrency,
          usdRate,
          eurRate,
          hasUsd,
        )
      : { uah: valUah, usd: valUsd };

    const capitalGainUah = valUah.minus(histUah);
    const capitalGainUsd = valUsd.minus(histUsd);
    const capitalGainPct = histUah.gt(ZERO)
      ? capitalGainUah.div(histUah).mul(HUNDRED)
      : ZERO;

    const linked = asset.linkedLoanId
      ? debtByLoanId.get(asset.linkedLoanId)
      : undefined;
    const debtUah = new Decimal(linked?.remainingPrincipalUah ?? 0);
    const debtUsd = new Decimal(
      linked?.remainingPrincipalUsd ??
        (hasUsd ? debtUah.div(usdRate).toNumber() : 0),
    );

    const eqUah = valUah.minus(debtUah);
    const eqUsd = valUsd.minus(debtUsd);
    const equityPct = valUah.gt(ZERO)
      ? Decimal.max(ZERO, Decimal.min(HUNDRED, eqUah.div(valUah).mul(HUNDRED)))
      : ZERO;

    totalValueUah = totalValueUah.plus(valUah);
    totalValueUsd = totalValueUsd.plus(valUsd);
    totalHistoricalValueUah = totalHistoricalValueUah.plus(histUah);
    totalHistoricalValueUsd = totalHistoricalValueUsd.plus(histUsd);
    totalLinkedDebtUah = totalLinkedDebtUah.plus(debtUah);
    totalLinkedDebtUsd = totalLinkedDebtUsd.plus(debtUsd);
    totalEquityUah = totalEquityUah.plus(eqUah);
    totalEquityUsd = totalEquityUsd.plus(eqUsd);

    return {
      asset,
      valueUah: valUah.toNumber(),
      valueUsd: valUsd.toNumber(),
      historicalValueUah: histUah.toNumber(),
      historicalValueUsd: histUsd.toNumber(),
      hasHistoricalPrice,
      capitalGainUah: capitalGainUah.toNumber(),
      capitalGainUsd: capitalGainUsd.toNumber(),
      capitalGainPct: capitalGainPct.toNumber(),
      linkedLoanName: linked?.loanName ?? null,
      linkedDebtUah: debtUah.toNumber(),
      linkedDebtUsd: debtUsd.toNumber(),
      equityUah: eqUah.toNumber(),
      equityUsd: eqUsd.toNumber(),
      equityPct: equityPct.toNumber(),
    };
  });

  const totalCapitalGainUah = totalValueUah.minus(totalHistoricalValueUah);
  const totalCapitalGainUsd = totalValueUsd.minus(totalHistoricalValueUsd);

  return {
    items,
    totalValueUah: totalValueUah.toNumber(),
    totalValueUsd: totalValueUsd.toNumber(),
    totalHistoricalValueUah: totalHistoricalValueUah.toNumber(),
    totalHistoricalValueUsd: totalHistoricalValueUsd.toNumber(),
    totalCapitalGainUah: totalCapitalGainUah.toNumber(),
    totalCapitalGainUsd: totalCapitalGainUsd.toNumber(),
    totalLinkedDebtUah: totalLinkedDebtUah.toNumber(),
    totalLinkedDebtUsd: totalLinkedDebtUsd.toNumber(),
    totalEquityUah: totalEquityUah.toNumber(),
    totalEquityUsd: totalEquityUsd.toNumber(),
  };
}

export interface OvdpBondLadderPoint {
  period: string; // e.g. '2027 H1', '2027 H2'
  couponsUah: number;
  redemptionsUah: number;
  totalUah: number;
  couponsUsd: number;
  redemptionsUsd: number;
  totalUsd: number;
}

/**
 * Groups all future unpaid OVDP cash flows by half-year (YYYY H1 / YYYY H2)
 * split into coupons vs nominal redemptions for the Bond Ladder chart.
 */
export function buildOvdpBondLadder(
  payouts: OvdpPayoutRow[],
): OvdpBondLadderPoint[] {
  const buckets = new Map<string, OvdpBondLadderPoint>();

  for (const row of payouts) {
    if (row.isPaid || row.eligibleQty <= 0 || row.amountUah <= 0) {
      continue;
    }
    const year = row.date.slice(0, 4);
    const month = Number(row.date.slice(5, 7));
    if (!year || !Number.isFinite(month) || month < 1 || month > 12) {
      continue;
    }
    const half = month <= 6 ? 'H1' : 'H2';
    const period = `${year} ${half}`;

    let bucket = buckets.get(period);
    if (!bucket) {
      bucket = {
        period,
        couponsUah: 0,
        redemptionsUah: 0,
        totalUah: 0,
        couponsUsd: 0,
        redemptionsUsd: 0,
        totalUsd: 0,
      };
      buckets.set(period, bucket);
    }

    if (row.type === 'REDEMPTION') {
      bucket.redemptionsUah += row.amountUah;
      bucket.redemptionsUsd += row.amountUsd;
    } else {
      bucket.couponsUah += row.amountUah;
      bucket.couponsUsd += row.amountUsd;
    }
    bucket.totalUah += row.amountUah;
    bucket.totalUsd += row.amountUsd;
  }

  return Array.from(buckets.values())
    .sort((a, b) => a.period.localeCompare(b.period))
    .map((b) => ({
      ...b,
      couponsUah: Math.round(b.couponsUah * 100) / 100,
      redemptionsUah: Math.round(b.redemptionsUah * 100) / 100,
      totalUah: Math.round(b.totalUah * 100) / 100,
      couponsUsd: Math.round(b.couponsUsd * 100) / 100,
      redemptionsUsd: Math.round(b.redemptionsUsd * 100) / 100,
      totalUsd: Math.round(b.totalUsd * 100) / 100,
    }));
}
