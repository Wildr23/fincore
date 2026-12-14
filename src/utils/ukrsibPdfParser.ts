import type {
  BankCategoryRule,
  BankTransaction,
  BankTransactionCategory,
  CurrencyCode,
  FxRates,
} from '../types/finance';
import { extractPdfPagesText } from './pdfExtractor';

export interface UkrsibParseOptions {
  fxRates: FxRates;
  customRules?: BankCategoryRule[];
}

export interface UkrsibParseResult {
  transactions: BankTransaction[];
  skippedDeclined: number;
  skippedUnparsed: number;
  totalRecordsFound: number;
}

const RECORD_START_RE = /^(Виконано|Відхилено|В обробці)(?=\s|$)/;
const DATE_DMY_RE = /\b(\d{2})\.(\d{2})\.(\d{4})\b/;

// Matches trailing money amount like "-21 968,10" or "116 468,79" or "-38,78 USD"
// Explicitly rejects amounts immediately preceded by ';' (e.g. ";21968,10" inside insurance descriptions)
const AMOUNT_END_RE =
  /(?<![;\d])(-?\d{1,3}(?:[\s\u00A0]\d{3})*,\d{2})(?:\s+(USD|EUR|UAH))?$/;

const HEADER_FOOTER_PATTERNS: RegExp[] = [
  /^[CС]ТАТУС\s+ДАТА ОПЕРАЦІЇ/i,
  /^Список операцій$/i,
  /^Користувач:/i,
  /^Інформація надана/i,
  /^Сторінка\s+\d+/i,
  /^АТ\s+["«]?УКРСИББАНК["»]?/i,
];

const KNOWN_BANK_CATEGORIES = [
  'Зарплата та соціальні надходження',
  'Безготівкове миттєве поповнення',
  'Комісії банку',
  'Миттєвий переказ',
  'Продуктові магазини',
  'Переказ на карту',
  'Переказ на картку',
  'Зняття готівки',
  'Оплата товарів та послуг',
  'Страхування',
  'Комунальні послуги',
  'Аптеки',
  'АЗС',
  'Транспорт',
  'Кафе та ресторани',
  'Розваги',
  'Податки та збори',
];

export function parseUaNumber(raw: string): number {
  const cleaned = raw.replace(/[\s\u00A0]/g, '').replace(',', '.');
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

export function dmyToIsoDate(dmy: string): string {
  const match = dmy.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (!match) {
    return '';
  }
  return `${match[3]}-${match[2]}-${match[1]}`;
}

export function normalizeBankDescription(desc: string): string {
  return desc
    .replace(/\bSalary\b/gi, ' ')
    .replace(/\bUA\d{27}\b/gi, ' ')
    .replace(/\b\d{6}\*{4,6}\d{4}\b/g, ' ')
    .toLowerCase()
    .replace(/[\s\u00A0]+/g, ' ')
    .replace(/[^a-zа-яіїєґ0-9 ]/gi, '')
    .trim()
    .replace(/\s+/g, '_');
}

export function normalizeDescriptionForId(desc: string): string {
  return normalizeBankDescription(desc);
}

/**
 * Canonical content base key ignoring transaction ID differences
 * (e.g. seeded `ukrsib-YYYY-MM-DD-0001` vs PDF hash IDs).
 */
export function buildBankTransactionBaseKey(
  tx: Pick<BankTransaction, 'date' | 'amountUah' | 'description'>,
): string {
  const amountCents = Math.round(tx.amountUah * 100);
  const descKey = normalizeBankDescription(tx.description).slice(0, 32);
  return `${tx.date}|${amountCents}|${descKey}`;
}

export function buildBankTransactionId(
  date: string,
  amountUah: number,
  description: string,
  seqIndexOnSameDay: number,
): string {
  const normalizedDesc = normalizeDescriptionForId(description).slice(0, 40);
  const amountKey = amountUah.toFixed(2);
  return `${date}_${amountKey}_${normalizedDesc}_${seqIndexOnSameDay}`;
}

export interface BankTransactionFilterResult {
  newTransactions: BankTransaction[];
  duplicateCount: number;
}

/**
 * Deduplicates incoming UKRSIB transactions against existing records using
 * canonical content fingerprints with per-key occurrence counters (#1, #2, ...),
 * completely ignoring `id` differences.
 */
export function filterNewBankTransactions(
  existing: BankTransaction[],
  incoming: BankTransaction[],
): BankTransactionFilterResult {
  const existingIds = new Set(existing.map((tx) => tx.id));
  const existingCounts = new Map<string, number>();

  for (const tx of existing) {
    const baseKey = buildBankTransactionBaseKey(tx);
    existingCounts.set(baseKey, (existingCounts.get(baseKey) ?? 0) + 1);
  }

  const incomingCounts = new Map<string, number>();
  const newTransactions: BankTransaction[] = [];
  let duplicateCount = 0;

  for (const tx of incoming) {
    const baseKey = buildBankTransactionBaseKey(tx);
    const occ = (incomingCounts.get(baseKey) ?? 0) + 1;
    incomingCounts.set(baseKey, occ);

    const existingCount = existingCounts.get(baseKey) ?? 0;
    if (existingIds.has(tx.id) || occ <= existingCount) {
      duplicateCount += 1;
    } else {
      newTransactions.push(tx);
    }
  }

  return { newTransactions, duplicateCount };
}

const PDF_HASH_ID_RE = /^\d{4}-\d{2}-\d{2}_.+_(\d+)$/;

function classifyBankIdFamily(tx: BankTransaction): {
  family: string;
  priority: number;
  explicitOcc?: number;
} {
  if (tx.id.startsWith('ukrsib-')) {
    return { family: 'ukrsib_seed', priority: 0 };
  }
  const hashMatch = tx.id.match(PDF_HASH_ID_RE);
  if (hashMatch) {
    return {
      family: 'pdf_hash',
      priority: 1,
      explicitOcc: Number(hashMatch[1]) + 1,
    };
  }
  const prefixMatch = tx.id.match(/^([a-zA-Z]+)[-_]/);
  const family = prefixMatch ? `prefix_${prefixMatch[1]!.toLowerCase()}` : 'other';
  return { family, priority: tx.source === 'MANUAL' ? 0 : 2 };
}

export interface BankDuplicateCleanupPlan {
  duplicateIds: string[];
  kept: BankTransaction[];
}

/**
 * Detects duplicate rows already persisted in `bankTransactions` (e.g. legacy
 * `ukrsib-YYYY-MM-DD-0001` rows doubled by a PDF re-import with hash IDs)
 * while preserving genuine same-day repeated transactions within the same source batch.
 */
export function findDuplicateBankTransactions(
  transactions: BankTransaction[],
): BankDuplicateCleanupPlan {
  if (transactions.length <= 1) {
    return { duplicateIds: [], kept: transactions };
  }

  const annotated = transactions.map((tx) => {
    const meta = classifyBankIdFamily(tx);
    return {
      tx,
      baseKey: buildBankTransactionBaseKey(tx),
      ...meta,
    };
  });

  // Sort deterministically: keep seeded/manual rows before hash-imported duplicates
  annotated.sort((a, b) => {
    if (a.priority !== b.priority) {
      return a.priority - b.priority;
    }
    return a.tx.id.localeCompare(b.tx.id);
  });

  // Assign per-(family, baseKey) occurrence counter (#1, #2, ...)
  const familyKeyCounts = new Map<string, number>();
  const seenFingerprints = new Set<string>();
  const duplicateIds: string[] = [];
  const kept: BankTransaction[] = [];

  for (const item of annotated) {
    let occ: number;
    if (item.explicitOcc !== undefined) {
      occ = item.explicitOcc;
    } else {
      const fk = `${item.family}::${item.baseKey}`;
      occ = (familyKeyCounts.get(fk) ?? 0) + 1;
      familyKeyCounts.set(fk, occ);
    }

    const fingerprint = `${item.baseKey}#${occ}`;
    if (seenFingerprints.has(fingerprint)) {
      duplicateIds.push(item.tx.id);
    } else {
      seenFingerprints.add(fingerprint);
      kept.push(item.tx);
    }
  }

  return { duplicateIds, kept };
}

/**
 * Auto-categorizes a UKRSIBBANK transaction based on user custom rules first,
 * then built-in rules tuned to the user's real statement.
 */
export function categorizeBankTransaction(
  description: string,
  amountUah: number,
  customRules?: BankCategoryRule[],
): BankTransactionCategory {
  const lower = description.toLowerCase();

  // 1. User custom keyword rules take priority
  if (customRules && customRules.length > 0) {
    for (const rule of customRules) {
      const kw = rule.keyword.trim().toLowerCase();
      if (!kw) {
        continue;
      }
      if (rule.direction === 'IN' && amountUah < 0) {
        continue;
      }
      if (rule.direction === 'OUT' && amountUah >= 0) {
        continue;
      }
      if (lower.includes(kw)) {
        return rule.category;
      }
    }
  }

  // 2. Positive inflows
  if (amountUah >= 0) {
    if (
      lower.includes('заробітна плата') ||
      lower.includes('відпускні') ||
      lower.includes('остаточний розрахунок')
    ) {
      return 'SALARY';
    }
    if (
      lower.includes('бо-260204-0045') ||
      lower.includes('операцій з фі')
    ) {
      return 'OVDP_TRANSFER';
    }
    if (
      lower.includes('відміні операції') ||
      lower.includes('повернення товару')
    ) {
      return 'LIVING';
    }
    return 'OTHER_INCOME';
  }

  // 3. Negative outflows
  const absAmount = Math.abs(amountUah);

  if (
    lower.includes('бо-260204-0045') ||
    lower.includes('інвестиційний капітал україна')
  ) {
    return 'OVDP_TRANSFER';
  }

  if (lower.includes('поповнення власного рахунку')) {
    return 'CREDIT_EOSELIA';
  }

  if (
    lower.includes('страховий платіж')
  ) {
    return 'INSURANCE';
  }

  if (
    lower.includes('роман сергійович дикий') &&
    absAmount >= 21_900 &&
    absAmount <= 22_100
  ) {
    return 'CREDIT_SUZUKI';
  }

  return 'LIVING';
}

function isHeaderOrFooterLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) {
    return true;
  }
  return HEADER_FOOTER_PATTERNS.some((re) => re.test(trimmed));
}

function extractBankCategory(fullText: string): string {
  const normalized = fullText.replace(/\s+/g, ' ');
  for (const cat of KNOWN_BANK_CATEGORIES) {
    if (normalized.toLowerCase().includes(cat.toLowerCase())) {
      return cat;
    }
  }
  return '';
}

function cleanDescription(
  lines: string[],
  dateStr: string,
  amountLineIdx: number,
  amountMatchRaw: string,
  bankCategory: string,
): string {
  const cleanedLines = lines.map((line, idx) => {
    let text = line;
    if (idx === 0) {
      text = text.replace(RECORD_START_RE, '').trim();
      text = text.replace(dateStr, '').trim();
    }
    if (idx === amountLineIdx && amountMatchRaw) {
      text = text.slice(0, Math.max(0, text.lastIndexOf(amountMatchRaw))).trim();
    }
    return text;
  });

  let joined = cleanedLines.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();

  // Strip account/card noise
  joined = joined
    .replace(/\bSalary\b/g, ' ')
    .replace(/\bUA\d{27}\b/g, ' ')
    .replace(/\b\d{6}\*{4,6}\d{4}\b/g, ' ');

  if (bankCategory) {
    const idx = joined.toLowerCase().lastIndexOf(bankCategory.toLowerCase());
    if (idx >= 0) {
      joined = `${joined.slice(0, idx)} ${joined.slice(idx + bankCategory.length)}`;
    }
  }

  return joined.replace(/\s+/g, ' ').trim();
}

/**
 * Pure parser for extracted UKRSIBBANK statement text (array of pages or full string).
 */
export function parseUkrsibText(
  pagesOrText: string[] | string,
  options: UkrsibParseOptions,
): UkrsibParseResult {
  const rawLines = (
    Array.isArray(pagesOrText) ? pagesOrText.join('\n') : pagesOrText
  )
    .split(/\r?\n/)
    .map((line) => line.replace(/\u00A0/g, ' ').trim())
    .filter((line) => !isHeaderOrFooterLine(line));

  // Split into records starting with Виконано / Відхилено / В обробці
  const records: string[][] = [];
  let current: string[] | null = null;

  for (const line of rawLines) {
    if (RECORD_START_RE.test(line)) {
      if (current) {
        records.push(current);
      }
      current = [line];
    } else if (current) {
      current.push(line);
    }
  }
  if (current) {
    records.push(current);
  }

  let skippedDeclined = 0;
  let skippedUnparsed = 0;
  const parsedDrafts: Array<Omit<BankTransaction, 'id'>> = [];

  for (const recLines of records) {
    const firstLine = recLines[0] ?? '';
    const statusMatch = firstLine.match(RECORD_START_RE);
    const status = statusMatch?.[1] ?? '';

    if (status === 'Відхилено') {
      skippedDeclined += 1;
      continue;
    }

    const joinedAll = recLines.join(' ');
    const dateMatch = joinedAll.match(DATE_DMY_RE);
    if (!dateMatch) {
      skippedUnparsed += 1;
      continue;
    }

    const rawDate = dateMatch[0];
    const isoDate = dmyToIsoDate(rawDate);
    if (!isoDate) {
      skippedUnparsed += 1;
      continue;
    }

    // Find the last line in the record ending with a valid money amount (not preceded by ';')
    let amountLineIdx = -1;
    let amountMatch: RegExpMatchArray | null = null;
    for (let i = 0; i < recLines.length; i++) {
      const m = recLines[i]!.match(AMOUNT_END_RE);
      if (m) {
        amountLineIdx = i;
        amountMatch = m;
      }
    }

    if (!amountMatch || amountLineIdx < 0) {
      skippedUnparsed += 1;
      continue;
    }

    const originalAmount = parseUaNumber(amountMatch[1]!);
    if (!Number.isFinite(originalAmount)) {
      skippedUnparsed += 1;
      continue;
    }

    const currencyRaw = (amountMatch[2] ?? 'UAH').toUpperCase();
    const originalCurrency: CurrencyCode =
      currencyRaw === 'USD' || currencyRaw === 'EUR' ? currencyRaw : 'UAH';

    let amountUah = originalAmount;
    if (originalCurrency === 'USD') {
      amountUah = Math.round(originalAmount * options.fxRates.usdUah * 100) / 100;
    } else if (originalCurrency === 'EUR') {
      amountUah = Math.round(originalAmount * options.fxRates.eurUah * 100) / 100;
    }

    const bankCategory = extractBankCategory(joinedAll);
    const description =
      cleanDescription(
        recLines,
        rawDate,
        amountLineIdx,
        amountMatch[0],
        bankCategory,
      ) || bankCategory || 'Банківська операція';

    const category = categorizeBankTransaction(
      description,
      amountUah,
      options.customRules,
    );

    parsedDrafts.push({
      date: isoDate,
      month: isoDate.slice(0, 7),
      amountUah,
      originalCurrency,
      originalAmount,
      category,
      description,
      bankCategory,
      source: 'UKRSIB_PDF',
    });
  }

  // Assign deterministic IDs with per-day sequence counter for identical (date, amount, desc)
  const seqCounters = new Map<string, number>();
  const transactions: BankTransaction[] = parsedDrafts.map((draft) => {
    const baseKey = `${draft.date}_${draft.amountUah.toFixed(2)}_${normalizeDescriptionForId(draft.description).slice(0, 40)}`;
    const seq = seqCounters.get(baseKey) ?? 0;
    seqCounters.set(baseKey, seq + 1);
    return {
      ...draft,
      id: buildBankTransactionId(draft.date, draft.amountUah, draft.description, seq),
    };
  });

  return {
    transactions,
    skippedDeclined,
    skippedUnparsed,
    totalRecordsFound: records.length,
  };
}

export async function parseUkrsibPdf(
  file: File,
  options: UkrsibParseOptions,
): Promise<UkrsibParseResult> {
  const pages = await extractPdfPagesText(file);
  return parseUkrsibText(pages, options);
}
