import Decimal from 'decimal.js';
import type {
  OvdpIssue,
  OvdpPayoutKey,
  OvdpPayoutOverride,
  OvdpPurchase,
} from '../types/finance';
import { extractPdfPagesText } from './pdfExtractor';
import { splitOvdpPurchaseFunding } from './portfolioCalc';
import { dmyToIsoDate, parseUaNumber } from './ukrsibPdfParser';

const ZERO = new Decimal(0);

export type IcuTradeOperation = 'BUY' | 'SELL';

export type IcuCashOperationType = 'DEPOSIT' | 'COUPON' | 'WITHDRAWAL';

export interface IcuCashOperation {
  date: string; // YYYY-MM-DD
  type: IcuCashOperationType;
  /** Positive for DEPOSIT/COUPON, negative for WITHDRAWAL. */
  amountUah: number;
  currency: string;
  description: string;
}

export interface IcuParsedTrade {
  orderNumber: string;
  orderDate: string; // YYYY-MM-DD
  operation: IcuTradeOperation;
  contractNumber: string;
  contractDate: string; // YYYY-MM-DD
  execDate: string; // YYYY-MM-DD
  isin: string;
  quantity: number;
  priceUah: number;
  totalUah: number;
  currency: string;
}

export interface IcuCouponPayout {
  date: string; // YYYY-MM-DD
  amountUah: number;
  currency: string;
  description: string;
}

export interface IcuReportParseResult {
  reportDate?: string;
  periodFrom?: string;
  periodTo?: string;
  trades: IcuParsedTrade[];
  couponPayouts: IcuCouponPayout[];
  cashOperations: IcuCashOperation[];
  investmentLimitUah?: number;
  remainingLimitUah?: number;
}

export type IcuTradeMatchStatus = 'NEW' | 'DUPLICATE' | 'PRICE_DRIFT';

export interface IcuReconciledTrade {
  trade: IcuParsedTrade;
  status: IcuTradeMatchStatus;
  existingPurchase?: OvdpPurchase;
  suggestedReinvestment: boolean;
  suggestedReinvestedAmountUah: number;
  suggestedOwnAmountUah: number;
  fundingDrift: boolean;
  reinvestmentHint?: string;
}

export interface IcuMatchedCoupon {
  payout: IcuCouponPayout;
  matchedKey?: OvdpPayoutKey;
  matchedIsin?: string;
  matchedScheduleDate?: string;
  alreadyConfirmed: boolean;
  suggestedWithdrawnUah?: number;
  needsWithdrawalUpdate: boolean;
}

export interface IcuReconciliationResult {
  trades: IcuReconciledTrade[];
  coupons: IcuMatchedCoupon[];
  remainingLimitUah?: number;
  reportDate?: string;
}

const SECTION_2_MARKER = /РОЗДІЛ\s*2\s*[-–—]/i;
const SECTION_3_MARKER = /РОЗДІЛ\s*3\s*[-–—]/i;
const SECTION_4_MARKER = /РОЗДІЛ\s*4\s*[-–—]/i;
const SECTION_5_MARKER = /РОЗДІЛ\s*5\s*[-–—]/i;
const SECTION_6_MARKER = /РОЗДІЛ\s*6\s*[-–—]/i;

const ORDER_START_RE = /ЗМФ?-\d{6}-\d+/g;

const TRADE_DETAIL_RE =
  /^(ЗМФ?-\d{6}-\d+)\s+(\d{2}\.\d{2}\.\d{4})\s+.*?(Купівля|Продаж)\s+([^\s]+)\s+(\d{2}\.\d{2}\.\d{4})\s+.*?(UA\d{10})\s+(\d+)\s+(\d{1,3}(?:\s\d{3})*,\d{2})\s+(\d{1,3}(?:\s\d{3})*,\d{2})\s+(UAH|USD|EUR)(.*)$/;

const SECTION4_CASH_LINE_RE =
  /(\d{2}\.\d{2}\.\d{4})\s+(Зарахування купонного доходу за ФІ|Зарахування ГК|Списання ГК)\s+(-?\d{1,3}(?:\s\d{3})*,\d{2})\s+(UAH|USD|EUR)/gi;

const LIMIT_ROW_RE =
  /\bUAH\s+(\d{1,3}(?:\s\d{3})*,\d{2})(?:\s+(\d{1,3}(?:\s\d{3})*,\d{2}))?/;

function diffDaysIso(dateA: string, dateB: string): number {
  const a = Date.parse(`${dateA}T00:00:00Z`);
  const b = Date.parse(`${dateB}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    return Number.POSITIVE_INFINITY;
  }
  return Math.round((a - b) / 86_400_000);
}

function sliceSection(
  fullText: string,
  startMarker: RegExp,
  endMarkers: RegExp[],
): string {
  const startMatch = fullText.match(startMarker);
  if (!startMatch || startMatch.index === undefined) {
    return '';
  }
  const fromIdx = startMatch.index;
  let endIdx = fullText.length;
  for (const endRe of endMarkers) {
    const sub = fullText.slice(fromIdx + startMatch[0].length);
    const m = sub.match(endRe);
    if (m && m.index !== undefined) {
      const candidate = fromIdx + startMatch[0].length + m.index;
      if (candidate < endIdx) {
        endIdx = candidate;
      }
    }
  }
  return fullText.slice(fromIdx, endIdx);
}

/**
 * Pure parser for ICU Trade broker report ("ЗВІТ ТОРГОВЦЯ") extracted text.
 */
export function parseIcuReportText(
  pagesOrText: string[] | string,
): IcuReportParseResult {
  const rawText = (
    Array.isArray(pagesOrText) ? pagesOrText.join('\n') : pagesOrText
  ).replace(/\u00A0/g, ' ');

  // Metadata
  const reportDateMatch = rawText.match(
    /ЗВІТ ТОРГОВЦЯ\s+в[іi]д\s+(\d{2}\.\d{2}\.\d{4})/i,
  );
  const periodMatch = rawText.match(
    /за період:\s*(\d{2}\.\d{2}\.\d{4})\s*р\.\s*[-–—]\s*(\d{2}\.\d{2}\.\d{4})/i,
  );

  // Section 2: Orders & Trades
  const sec2Raw = sliceSection(rawText, SECTION_2_MARKER, [
    SECTION_3_MARKER,
    SECTION_4_MARKER,
    SECTION_5_MARKER,
    SECTION_6_MARKER,
  ]);

  const trades: IcuParsedTrade[] = [];
  if (sec2Raw) {
    const flat = sec2Raw.replace(/\s+/g, ' ');
    const starts: number[] = [];
    let m: RegExpExecArray | null;
    ORDER_START_RE.lastIndex = 0;
    while ((m = ORDER_START_RE.exec(flat)) !== null) {
      starts.push(m.index);
    }

    for (let i = 0; i < starts.length; i++) {
      const chunk = flat
        .slice(starts[i], i + 1 < starts.length ? starts[i + 1] : flat.length)
        .trim();
      const match = chunk.match(TRADE_DETAIL_RE);
      if (!match) {
        continue;
      }
      const orderNumber = match[1]!;
      const orderDate = dmyToIsoDate(match[2]!);
      const operation: IcuTradeOperation =
        match[3] === 'Продаж' ? 'SELL' : 'BUY';
      const contractNumber = match[4]!;
      const contractDate = dmyToIsoDate(match[5]!);
      const isin = match[6]!;
      const quantity = Number.parseInt(match[7]!, 10);
      const priceUah = parseUaNumber(match[8]!);
      const totalUah = parseUaNumber(match[9]!);
      const currency = match[10]!;
      const tail = match[11] ?? '';

      // Extract trailing execution date if present (last DD.MM.YYYY in row)
      const tailDates = tail.match(/\d{2}\.\d{2}\.\d{4}/g);
      const execDate =
        tailDates && tailDates.length > 0
          ? dmyToIsoDate(tailDates[tailDates.length - 1]!)
          : contractDate;

      if (
        orderDate &&
        contractDate &&
        Number.isFinite(quantity) &&
        quantity > 0 &&
        Number.isFinite(priceUah) &&
        priceUah > 0
      ) {
        trades.push({
          orderNumber,
          orderDate,
          operation,
          contractNumber,
          contractDate,
          execDate: execDate || contractDate,
          isin,
          quantity,
          priceUah,
          totalUah,
          currency,
        });
      }
    }
  }

  // Section 4: Non-trade cash operations (deposits, coupon payouts, withdrawals)
  const sec4Raw = sliceSection(rawText, SECTION_4_MARKER, [
    SECTION_5_MARKER,
    SECTION_6_MARKER,
  ]);

  const cashOperations: IcuCashOperation[] = [];
  const couponPayouts: IcuCouponPayout[] = [];
  if (sec4Raw) {
    const flat4 = sec4Raw.replace(/\s+/g, ' ');
    let cm: RegExpExecArray | null;
    SECTION4_CASH_LINE_RE.lastIndex = 0;
    while ((cm = SECTION4_CASH_LINE_RE.exec(flat4)) !== null) {
      const date = dmyToIsoDate(cm[1]!);
      const rawDesc = cm[2]!.trim();
      const rawAmount = parseUaNumber(cm[3]!);
      const currency = cm[4]!;
      if (!date || !Number.isFinite(rawAmount) || rawAmount === 0) {
        continue;
      }

      const lowerDesc = rawDesc.toLowerCase();
      if (lowerDesc.includes('купонного доходу')) {
        const amountUah = Math.abs(rawAmount);
        cashOperations.push({
          date,
          type: 'COUPON',
          amountUah,
          currency,
          description: 'Зарахування купонного доходу за ФІ',
        });
        couponPayouts.push({
          date,
          amountUah,
          currency,
          description: 'Зарахування купонного доходу за ФІ',
        });
      } else if (lowerDesc.includes('списання')) {
        cashOperations.push({
          date,
          type: 'WITHDRAWAL',
          amountUah: -Math.abs(rawAmount),
          currency,
          description: 'Списання ГК',
        });
      } else {
        cashOperations.push({
          date,
          type: 'DEPOSIT',
          amountUah: Math.abs(rawAmount),
          currency,
          description: 'Зарахування ГК',
        });
      }
    }
  }

  // Section 6: Investment limit
  const sec6Raw = sliceSection(rawText, SECTION_6_MARKER, []);
  let investmentLimitUah: number | undefined;
  let remainingLimitUah: number | undefined;
  if (sec6Raw) {
    const flat6 = sec6Raw.replace(/\s+/g, ' ');
    const limMatch = flat6.match(LIMIT_ROW_RE);
    if (limMatch) {
      const firstVal = parseUaNumber(limMatch[1]!);
      const secondVal = limMatch[2] ? parseUaNumber(limMatch[2]) : undefined;
      if (Number.isFinite(firstVal)) {
        investmentLimitUah = firstVal;
        remainingLimitUah =
          secondVal !== undefined && Number.isFinite(secondVal)
            ? secondVal
            : firstVal;
      }
    }
  }

  return {
    reportDate: reportDateMatch ? dmyToIsoDate(reportDateMatch[1]!) : undefined,
    periodFrom: periodMatch ? dmyToIsoDate(periodMatch[1]!) : undefined,
    periodTo: periodMatch ? dmyToIsoDate(periodMatch[2]!) : undefined,
    trades,
    couponPayouts,
    cashOperations,
    investmentLimitUah,
    remainingLimitUah,
  };
}

export async function parseIcuReportPdf(
  file: File,
): Promise<IcuReportParseResult> {
  const pages = await extractPdfPagesText(file);
  return parseIcuReportText(pages);
}

/**
 * Reconciles parsed ICU trades and coupons against existing FinCore OVDP data.
 * Deduplicates by (isin, quantity, |priceUah - price| < 0.02, date within +-3 days).
 * Runs a chronological 2-bucket cash ledger (couponPoolUah vs ownPoolUah) using
 * Section 4 cash operations so partial reinvestments and bank withdrawals are
 * attributed accurately.
 */
export function reconcileIcuReport(
  parsed: IcuReportParseResult,
  existingPurchases: OvdpPurchase[],
  existingIssues: OvdpIssue[],
  existingOverrides: OvdpPayoutOverride[],
): IcuReconciliationResult {
  const usedPurchaseIds = new Set<string>();

  const buyTrades = parsed.trades
    .filter((t) => t.operation === 'BUY')
    .map((trade, idx) => ({ trade, idx }))
    .sort((a, b) => a.trade.execDate.localeCompare(b.trade.execDate) || a.idx - b.idx);

  // Build chronological 2-bucket cash ledger events (COUPON -> DEPOSIT -> TRADE -> WITHDRAWAL)
  type LedgerEvent =
    | { date: string; priority: 0; seq: number; kind: 'COUPON'; amountUah: number; couponIdx: number }
    | { date: string; priority: 1; seq: number; kind: 'DEPOSIT'; amountUah: number }
    | { date: string; priority: 2; seq: number; kind: 'TRADE'; tradeIdx: number; totalUah: number }
    | { date: string; priority: 3; seq: number; kind: 'WITHDRAWAL'; amountUah: number };

  const events: LedgerEvent[] = [];
  let seq = 0;

  const effectiveCashOps: IcuCashOperation[] =
    parsed.cashOperations && parsed.cashOperations.length > 0
      ? parsed.cashOperations
      : parsed.couponPayouts.map((c) => ({
          date: c.date,
          type: 'COUPON' as const,
          amountUah: c.amountUah,
          currency: c.currency,
          description: c.description,
        }));

  let couponOpCounter = 0;
  for (const op of effectiveCashOps) {
    if (op.currency !== 'UAH') {
      continue;
    }
    if (op.type === 'COUPON') {
      events.push({
        date: op.date,
        priority: 0,
        seq: seq++,
        kind: 'COUPON',
        amountUah: Math.abs(op.amountUah),
        couponIdx: couponOpCounter++,
      });
    } else if (op.type === 'DEPOSIT') {
      events.push({
        date: op.date,
        priority: 1,
        seq: seq++,
        kind: 'DEPOSIT',
        amountUah: Math.abs(op.amountUah),
      });
    } else if (op.type === 'WITHDRAWAL') {
      events.push({
        date: op.date,
        priority: 3,
        seq: seq++,
        kind: 'WITHDRAWAL',
        amountUah: Math.abs(op.amountUah),
      });
    }
  }

  buyTrades.forEach((entry, tradeIdx) => {
    events.push({
      date: entry.trade.execDate,
      priority: 2,
      seq: seq++,
      kind: 'TRADE',
      tradeIdx,
      totalUah: entry.trade.totalUah,
    });
  });

  events.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.priority - b.priority ||
      a.seq - b.seq,
  );

  let couponPoolUah = ZERO;
  let ownPoolUah = ZERO;
  let lastCouponIdx: number | null = null;
  const tradeFundingByIdx = new Map<
    number,
    { reinvestedUah: number; ownUah: number }
  >();
  const couponWithdrawalByIdx = new Map<number, Decimal>();

  for (const ev of events) {
    if (ev.kind === 'COUPON') {
      couponPoolUah = couponPoolUah.plus(ev.amountUah);
      lastCouponIdx = ev.couponIdx;
    } else if (ev.kind === 'DEPOSIT') {
      ownPoolUah = ownPoolUah.plus(ev.amountUah);
    } else if (ev.kind === 'TRADE') {
      const tradeTotal = new Decimal(ev.totalUah);
      const reinv = Decimal.min(couponPoolUah, tradeTotal)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      const clampedReinv = Decimal.max(ZERO, reinv);
      const ownUsed = Decimal.max(ZERO, tradeTotal.minus(clampedReinv))
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      couponPoolUah = Decimal.max(ZERO, couponPoolUah.minus(clampedReinv));
      ownPoolUah = Decimal.max(ZERO, ownPoolUah.minus(ownUsed));
      tradeFundingByIdx.set(ev.tradeIdx, {
        reinvestedUah: clampedReinv.toNumber(),
        ownUah: ownUsed.toNumber(),
      });
    } else if (ev.kind === 'WITHDRAWAL') {
      const wAbs = new Decimal(ev.amountUah);
      const fromCoupon = Decimal.min(couponPoolUah, wAbs)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      couponPoolUah = Decimal.max(ZERO, couponPoolUah.minus(fromCoupon));
      const remainder = Decimal.max(ZERO, wAbs.minus(fromCoupon));
      ownPoolUah = Decimal.max(ZERO, ownPoolUah.minus(remainder));
      if (lastCouponIdx !== null && fromCoupon.gt(ZERO)) {
        couponWithdrawalByIdx.set(
          lastCouponIdx,
          (couponWithdrawalByIdx.get(lastCouponIdx) ?? ZERO).plus(fromCoupon),
        );
      }
    }
  }

  const reconciledTrades: IcuReconciledTrade[] = buyTrades.map(
    ({ trade }, tradeIdx) => {
      const funding = tradeFundingByIdx.get(tradeIdx) ?? {
        reinvestedUah: 0,
        ownUah: trade.totalUah,
      };
      const suggestedReinvestedAmountUah = funding.reinvestedUah;
      const suggestedOwnAmountUah = funding.ownUah;
      const isFullReinvest =
        suggestedReinvestedAmountUah >= trade.totalUah - 0.01 &&
        trade.totalUah > 0;
      const isMixed =
        suggestedReinvestedAmountUah > 0.005 && suggestedOwnAmountUah > 0.005;

      let reinvestmentHint: string | undefined;
      if (isFullReinvest) {
        reinvestmentHint = '100% з пулу купонів (Розд. 4)';
      } else if (isMixed) {
        reinvestmentHint = `Мікс: ${suggestedReinvestedAmountUah.toFixed(2)} ₴ купон + ${suggestedOwnAmountUah.toFixed(2)} ₴ власні`;
      }

      // 1. Exact duplicate check: same ISIN, same qty, date within +-3 days, price within 0.02
      const exactMatch = existingPurchases.find(
        (p) =>
          !usedPurchaseIds.has(p.id) &&
          p.isin === trade.isin &&
          p.quantity === trade.quantity &&
          Math.abs(p.priceUah - trade.priceUah) < 0.02 &&
          Math.abs(diffDaysIso(p.purchaseDate, trade.execDate)) <= 3,
      );

      if (exactMatch) {
        usedPurchaseIds.add(exactMatch.id);
        const existingSplit = splitOvdpPurchaseFunding(exactMatch);
        const fundingDrift =
          Math.abs(existingSplit.reinvestedUah - suggestedReinvestedAmountUah) >=
          0.01;
        return {
          trade,
          status: 'DUPLICATE',
          existingPurchase: exactMatch,
          suggestedReinvestment: isFullReinvest,
          suggestedReinvestedAmountUah,
          suggestedOwnAmountUah,
          fundingDrift,
          reinvestmentHint,
        };
      }

      // 2. Price drift match: same ISIN, same qty, date within +-3 days, price differs >= 0.02
      const driftMatch = existingPurchases.find(
        (p) =>
          !usedPurchaseIds.has(p.id) &&
          p.isin === trade.isin &&
          p.quantity === trade.quantity &&
          Math.abs(diffDaysIso(p.purchaseDate, trade.execDate)) <= 3,
      );

      if (driftMatch) {
        usedPurchaseIds.add(driftMatch.id);
        const existingSplit = splitOvdpPurchaseFunding(driftMatch);
        const fundingDrift =
          Math.abs(existingSplit.reinvestedUah - suggestedReinvestedAmountUah) >=
          0.01;
        return {
          trade,
          status: 'PRICE_DRIFT',
          existingPurchase: driftMatch,
          suggestedReinvestment: isFullReinvest,
          suggestedReinvestedAmountUah,
          suggestedOwnAmountUah,
          fundingDrift,
          reinvestmentHint,
        };
      }

      // 3. Brand-new trade
      return {
        trade,
        status: 'NEW',
        suggestedReinvestment: isFullReinvest,
        suggestedReinvestedAmountUah,
        suggestedOwnAmountUah,
        fundingDrift: false,
        reinvestmentHint,
      };
    },
  );

  // Match Section 4 coupon payouts to scheduled payouts in existingIssues
  const overrideMap = new Map(existingOverrides.map((o) => [o.key, o]));
  const matchedCoupons: IcuMatchedCoupon[] = parsed.couponPayouts.map(
    (payout, idx) => {
      let bestKey: OvdpPayoutKey | undefined;
      let bestIsin: string | undefined;
      let bestScheduleDate: string | undefined;
      let bestDays = Number.POSITIVE_INFINITY;

      for (const issue of existingIssues) {
        for (const item of issue.schedule) {
          if (item.type !== 'COUPON') {
            continue;
          }
          const days = Math.abs(diffDaysIso(payout.date, item.date));
          if (days <= 5 && days < bestDays) {
            bestDays = days;
            bestKey = `${issue.isin}_${item.date}`;
            bestIsin = issue.isin;
            bestScheduleDate = item.date;
          }
        }
      }

      const existingOv = bestKey ? overrideMap.get(bestKey) : undefined;
      const alreadyConfirmed = Boolean(existingOv?.receivedConfirmed);
      const withdrawnDec = couponWithdrawalByIdx.get(idx);
      const suggestedWithdrawnUah =
        withdrawnDec && withdrawnDec.gt(ZERO)
          ? withdrawnDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber()
          : undefined;
      const needsWithdrawalUpdate = Boolean(
        bestKey &&
          suggestedWithdrawnUah !== undefined &&
          Math.abs((existingOv?.withdrawnUah ?? 0) - suggestedWithdrawnUah) >= 0.01,
      );

      return {
        payout,
        matchedKey: bestKey,
        matchedIsin: bestIsin,
        matchedScheduleDate: bestScheduleDate,
        alreadyConfirmed,
        suggestedWithdrawnUah,
        needsWithdrawalUpdate,
      };
    },
  );

  return {
    trades: reconciledTrades,
    coupons: matchedCoupons,
    remainingLimitUah: parsed.remainingLimitUah,
    reportDate: parsed.reportDate,
  };
}
