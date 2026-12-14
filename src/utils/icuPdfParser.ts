import type {
  OvdpIssue,
  OvdpPayoutKey,
  OvdpPayoutOverride,
  OvdpPurchase,
} from '../types/finance';
import { extractPdfPagesText } from './pdfExtractor';
import { dmyToIsoDate, parseUaNumber } from './ukrsibPdfParser';

export type IcuTradeOperation = 'BUY' | 'SELL';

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
  investmentLimitUah?: number;
  remainingLimitUah?: number;
}

export type IcuTradeMatchStatus = 'NEW' | 'DUPLICATE' | 'PRICE_DRIFT';

export interface IcuReconciledTrade {
  trade: IcuParsedTrade;
  status: IcuTradeMatchStatus;
  existingPurchase?: OvdpPurchase;
  suggestedReinvestment: boolean;
  reinvestmentHint?: string;
}

export interface IcuMatchedCoupon {
  payout: IcuCouponPayout;
  matchedKey?: OvdpPayoutKey;
  matchedIsin?: string;
  matchedScheduleDate?: string;
  alreadyConfirmed: boolean;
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

const COUPON_LINE_RE =
  /(\d{2}\.\d{2}\.\d{4})\s+Зарахування купонного доходу за ФІ\s+(\d{1,3}(?:\s\d{3})*,\d{2})\s+(UAH|USD|EUR)/gi;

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

  // Section 4: Non-trade cash operations (coupon payouts)
  const sec4Raw = sliceSection(rawText, SECTION_4_MARKER, [
    SECTION_5_MARKER,
    SECTION_6_MARKER,
  ]);

  const couponPayouts: IcuCouponPayout[] = [];
  if (sec4Raw) {
    const flat4 = sec4Raw.replace(/\s+/g, ' ');
    let cm: RegExpExecArray | null;
    COUPON_LINE_RE.lastIndex = 0;
    while ((cm = COUPON_LINE_RE.exec(flat4)) !== null) {
      const date = dmyToIsoDate(cm[1]!);
      const amountUah = parseUaNumber(cm[2]!);
      const currency = cm[3]!;
      if (date && Number.isFinite(amountUah) && amountUah > 0) {
        couponPayouts.push({
          date,
          amountUah,
          currency,
          description: 'Зарахування купонного доходу за ФІ',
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
 * Detects likely reinvestments when a coupon payout occurred in the preceding 10 days.
 */
export function reconcileIcuReport(
  parsed: IcuReportParseResult,
  existingPurchases: OvdpPurchase[],
  existingIssues: OvdpIssue[],
  existingOverrides: OvdpPayoutOverride[],
): IcuReconciliationResult {
  const usedPurchaseIds = new Set<string>();

  // Track available coupon cash pool by date for reinvestment detection
  const couponPool = parsed.couponPayouts
    .map((c) => ({ date: c.date, remainingUah: c.amountUah }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const buyTrades = parsed.trades
    .filter((t) => t.operation === 'BUY')
    .sort((a, b) => a.execDate.localeCompare(b.execDate));

  const reconciledTrades: IcuReconciledTrade[] = buyTrades.map((trade) => {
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
      return {
        trade,
        status: 'DUPLICATE',
        existingPurchase: exactMatch,
        suggestedReinvestment: exactMatch.isReinvestment,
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
      return {
        trade,
        status: 'PRICE_DRIFT',
        existingPurchase: driftMatch,
        suggestedReinvestment: driftMatch.isReinvestment,
      };
    }

    // 3. Brand-new trade: check if coupon payout occurred within preceding 10 days with enough cash
    let suggestedReinvestment = false;
    let reinvestmentHint: string | undefined;

    const eligibleCoupons = couponPool.filter((c) => {
      const daysSince = diffDaysIso(trade.execDate, c.date);
      return daysSince >= 0 && daysSince <= 10 && c.remainingUah > 0;
    });
    const availableCouponCash = eligibleCoupons.reduce(
      (sum, c) => sum + c.remainingUah,
      0,
    );

    if (availableCouponCash >= trade.totalUah * 0.9) {
      suggestedReinvestment = true;
      reinvestmentHint = `Купон ${eligibleCoupons[0]!.date} (${Math.round(availableCouponCash)} ₴)`;
      let toConsume = trade.totalUah;
      for (const c of eligibleCoupons) {
        const take = Math.min(c.remainingUah, toConsume);
        c.remainingUah -= take;
        toConsume -= take;
        if (toConsume <= 0) {
          break;
        }
      }
    }

    return {
      trade,
      status: 'NEW',
      suggestedReinvestment,
      reinvestmentHint,
    };
  });

  // Match Section 4 coupon payouts to scheduled payouts in existingIssues
  const overrideMap = new Map(existingOverrides.map((o) => [o.key, o]));
  const matchedCoupons: IcuMatchedCoupon[] = parsed.couponPayouts.map((payout) => {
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

    const alreadyConfirmed = Boolean(
      bestKey && overrideMap.get(bestKey)?.receivedConfirmed,
    );

    return {
      payout,
      matchedKey: bestKey,
      matchedIsin: bestIsin,
      matchedScheduleDate: bestScheduleDate,
      alreadyConfirmed,
    };
  });

  return {
    trades: reconciledTrades,
    coupons: matchedCoupons,
    remainingLimitUah: parsed.remainingLimitUah,
    reportDate: parsed.reportDate,
  };
}
