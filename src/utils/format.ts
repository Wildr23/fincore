import type { CurrencyCode } from '../types/finance';

export type DisplayCurrency = 'UAH' | 'USD';

/**
 * Formats a number using space as thousand separator and optional decimal places.
 */
export function formatNumber(
  value: number,
  decimals = 0,
  showSign = false,
): string {
  const safe = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(safe);
  const fixed = abs.toFixed(decimals);
  const [intPart, fracPart] = fixed.split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const sign = safe < 0 ? '−' : showSign && safe > 0 ? '+' : '';
  return fracPart !== undefined ? `${sign}${grouped}.${fracPart}` : `${sign}${grouped}`;
}

export function currencySymbol(currency: CurrencyCode | DisplayCurrency): string {
  switch (currency) {
    case 'UAH':
      return '₴';
    case 'USD':
      return '$';
    case 'EUR':
      return '€';
  }
}

export function formatMoney(
  value: number,
  currency: CurrencyCode | DisplayCurrency,
  decimals?: number,
  showSign = false,
): string {
  const resolvedDecimals = decimals ?? (currency === 'UAH' ? 0 : 2);
  const formatted = formatNumber(value, resolvedDecimals, showSign);
  const symbol = currencySymbol(currency);
  if (currency === 'UAH') {
    return `${formatted} ${symbol}`;
  }
  if (formatted.startsWith('−') || formatted.startsWith('+')) {
    return `${formatted[0]}${symbol}${formatted.slice(1)}`;
  }
  return `${symbol}${formatted}`;
}

export function formatCompactMoney(
  value: number,
  currency: DisplayCurrency,
): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '−' : '';
  const sym = currencySymbol(currency);
  if (abs >= 1_000_000) {
    const num = (abs / 1_000_000).toFixed(2);
    return currency === 'UAH' ? `${sign}${num} млн ${sym}` : `${sign}${sym}${num}M`;
  }
  if (abs >= 10_000) {
    const num = (abs / 1_000).toFixed(1);
    return currency === 'UAH' ? `${sign}${num} тис ${sym}` : `${sign}${sym}${num}k`;
  }
  return formatMoney(value, currency, 0);
}

export function formatPercent(value: number, decimals = 1, showSign = false): string {
  const formatted = formatNumber(value, decimals, showSign);
  return `${formatted}%`;
}

export function formatRate(value: number): string {
  return formatNumber(value, 2);
}

const UK_MONTHS_SHORT = [
  'січ',
  'лют',
  'бер',
  'кві',
  'тра',
  'чер',
  'лип',
  'сер',
  'вер',
  'жов',
  'лис',
  'гру',
];

export function formatShortDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) {
    return isoDate;
  }
  const year = parts[0];
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const monthLabel = UK_MONTHS_SHORT[monthIdx] ?? parts[1];
  return `${day} ${monthLabel} ${year}`;
}

export function formatDateTime(isoTimestamp: string | null): string {
  if (!isoTimestamp) {
    return '—';
  }
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) {
    return isoTimestamp;
  }
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${day}.${month}.${year} ${hours}:${minutes}`;
}

export function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}
