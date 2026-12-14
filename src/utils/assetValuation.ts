import { daysBetweenIsoDates } from './portfolioCalc';

export interface LunCityBenchmark {
  id: string;
  nameUk: string;
  lunSlug: string;
  secondaryUsdPerSqm: number;
  primaryUsdPerSqm: number;
}

/** Reference period label for built-in LUN Statistics $/m² benchmarks. */
export const LUN_BENCHMARK_REFERENCE_DATE = 'Грудень 2026';

/**
 * Indicative average $/m² prices across major Ukrainian cities based on LUN Statistics
 * (secondary and primary residential markets).
 */
export const LUN_CITY_BENCHMARKS: readonly LunCityBenchmark[] = [
  { id: 'kyiv', nameUk: 'Київ', lunSlug: 'kyiv', secondaryUsdPerSqm: 1550, primaryUsdPerSqm: 1350 },
  { id: 'lviv', nameUk: 'Львів', lunSlug: 'lviv', secondaryUsdPerSqm: 1500, primaryUsdPerSqm: 1380 },
  { id: 'uzhhorod', nameUk: 'Ужгород', lunSlug: 'uzhhorod', secondaryUsdPerSqm: 1250, primaryUsdPerSqm: 1150 },
  { id: 'chernivtsi', nameUk: 'Чернівці', lunSlug: 'chernivtsi', secondaryUsdPerSqm: 1120, primaryUsdPerSqm: 1020 },
  { id: 'vinnytsia', nameUk: 'Вінниця', lunSlug: 'vinnytsia', secondaryUsdPerSqm: 1080, primaryUsdPerSqm: 980 },
  { id: 'odesa', nameUk: 'Одеса', lunSlug: 'odesa', secondaryUsdPerSqm: 1050, primaryUsdPerSqm: 980 },
  { id: 'ivano-frankivsk', nameUk: 'Івано-Франківськ', lunSlug: 'ivano-frankivsk', secondaryUsdPerSqm: 1020, primaryUsdPerSqm: 920 },
  { id: 'lutsk', nameUk: 'Луцьк', lunSlug: 'lutsk', secondaryUsdPerSqm: 1000, primaryUsdPerSqm: 920 },
  { id: 'rivne', nameUk: 'Рівне', lunSlug: 'rivne', secondaryUsdPerSqm: 980, primaryUsdPerSqm: 900 },
  { id: 'ternopil', nameUk: 'Тернопіль', lunSlug: 'ternopil', secondaryUsdPerSqm: 960, primaryUsdPerSqm: 860 },
  { id: 'cherkasy', nameUk: 'Черкаси', lunSlug: 'cherkasy', secondaryUsdPerSqm: 940, primaryUsdPerSqm: 860 },
  { id: 'dnipro', nameUk: 'Дніпро', lunSlug: 'dnipro', secondaryUsdPerSqm: 920, primaryUsdPerSqm: 1050 },
  { id: 'khmelnytskyi', nameUk: 'Хмельницький', lunSlug: 'khmelnytskyi', secondaryUsdPerSqm: 900, primaryUsdPerSqm: 820 },
  { id: 'poltava', nameUk: 'Полтава', lunSlug: 'poltava', secondaryUsdPerSqm: 880, primaryUsdPerSqm: 850 },
  { id: 'kharkiv', nameUk: 'Харків', lunSlug: 'kharkiv', secondaryUsdPerSqm: 680, primaryUsdPerSqm: 720 },
] as const;

export function findLunCityBenchmark(
  city?: string,
): LunCityBenchmark | undefined {
  if (!city) {
    return undefined;
  }
  const needle = city.trim().toLowerCase();
  if (!needle) {
    return undefined;
  }
  return LUN_CITY_BENCHMARKS.find(
    (item) =>
      item.id === needle ||
      item.lunSlug === needle ||
      item.nameUk.toLowerCase() === needle,
  );
}

/**
 * Computes estimated property value in USD from area (m²) and price per m² ($).
 */
export function calcRealEstateValueFromSqm(
  areaSqm: number,
  pricePerSqmUsd: number,
): number {
  if (
    !Number.isFinite(areaSqm) ||
    !Number.isFinite(pricePerSqmUsd) ||
    areaSqm <= 0 ||
    pricePerSqmUsd <= 0
  ) {
    return 0;
  }
  return Math.round(areaSqm * pricePerSqmUsd);
}

/**
 * Derives price per m² in USD from total USD value and area (m²).
 */
export function calcPricePerSqmUsd(
  valueUsd: number,
  areaSqm?: number,
): number | null {
  if (
    !Number.isFinite(valueUsd) ||
    valueUsd <= 0 ||
    areaSqm === undefined ||
    !Number.isFinite(areaSqm) ||
    areaSqm <= 0
  ) {
    return null;
  }
  return Math.round(valueUsd / areaSqm);
}

/**
 * Computes an indicative depreciated (or appreciated) value based on historical price,
 * annual % change, and elapsed time since purchaseDate.
 */
export function calcIndicativeDepreciatedValue(
  historicalPrice: number,
  annualChangePct: number,
  purchaseDate?: string,
  asOfDate: string = new Date().toISOString().slice(0, 10),
): number | null {
  if (
    !Number.isFinite(historicalPrice) ||
    historicalPrice <= 0 ||
    !Number.isFinite(annualChangePct) ||
    !purchaseDate ||
    !/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate)
  ) {
    return null;
  }
  const elapsedDays = daysBetweenIsoDates(purchaseDate, asOfDate);
  if (!Number.isFinite(elapsedDays) || elapsedDays <= 0) {
    return Math.round(historicalPrice);
  }
  const years = elapsedDays / 365;
  const factor = Math.max(0, 1 + annualChangePct / 100);
  return Math.round(historicalPrice * Math.pow(factor, years));
}

/**
 * Builds a direct link to LUN Statistics for the selected city.
 */
export function buildLunStatUrl(city?: string): string {
  const match = findLunCityBenchmark(city);
  if (match) {
    return `https://lun.ua/stat/${match.lunSlug}`;
  }
  return 'https://lun.ua/stat';
}

function slugifyAutoRiaSegment(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export interface AutoRiaUrlParams {
  carMake?: string;
  carModel?: string;
  carYear?: number;
}

/**
 * Builds a direct AUTO.RIA search / price comparison link pre-filtered by make, model, and year.
 */
export function buildAutoRiaUrl(params: AutoRiaUrlParams): string {
  const makeSlug = params.carMake ? slugifyAutoRiaSegment(params.carMake) : '';
  const modelSlug = params.carModel
    ? slugifyAutoRiaSegment(params.carModel)
    : '';
  const validYear =
    params.carYear !== undefined &&
    Number.isInteger(params.carYear) &&
    params.carYear >= 1970 &&
    params.carYear <= 2035
      ? params.carYear
      : undefined;

  let baseUrl = 'https://auto.ria.com/uk/car/used/';
  if (makeSlug && modelSlug) {
    baseUrl = `https://auto.ria.com/uk/car/${makeSlug}/${modelSlug}/`;
  } else if (makeSlug) {
    baseUrl = `https://auto.ria.com/uk/car/${makeSlug}/`;
  }

  if (validYear !== undefined) {
    return `${baseUrl}?year[0].gte=${validYear}&year[0].lte=${validYear}`;
  }
  return baseUrl;
}
