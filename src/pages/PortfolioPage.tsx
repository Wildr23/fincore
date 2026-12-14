import {
  Building2,
  Car,
  Check,
  ChevronDown,
  ChevronRight,
  Edit3,
  ExternalLink,
  Package,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { FinanceStore } from '../hooks/useFinanceStore';
import type {
  CurrencyCode,
  PhysicalAsset,
  PhysicalAssetCategory,
} from '../types/finance';
import {
  buildAutoRiaUrl,
  buildLunStatUrl,
  calcIndicativeDepreciatedValue,
  calcPricePerSqmUsd,
  calcRealEstateValueFromSqm,
  findLunCityBenchmark,
  LUN_BENCHMARK_REFERENCE_DATE,
  LUN_CITY_BENCHMARKS,
} from '../utils/assetValuation';
import {
  createId,
  formatMoney,
  formatNumber,
  formatPercent,
  formatRate,
  formatShortDate,
  type DisplayCurrency,
} from '../utils/format';
import { getTodayIsoDate } from '../utils/loanCalc';

export interface PortfolioPageProps {
  store: FinanceStore;
  displayCurrency: DisplayCurrency;
}

type PortfolioSegment = 'cash' | 'assets' | 'stocks';

type OperationKind = 'cash' | 'stocks';

const ASSET_CATEGORY_LABELS: Record<PhysicalAssetCategory, string> = {
  REAL_ESTATE: 'Нерухомість',
  VEHICLE: 'Авто',
  OTHER: 'Інше',
};

interface PhysicalAssetModalProps {
  store: FinanceStore;
  initialAsset?: PhysicalAsset | null;
  onClose: () => void;
}

function PhysicalAssetModal({
  store,
  initialAsset,
  onClose,
}: PhysicalAssetModalProps) {
  const [name, setName] = useState(initialAsset?.name ?? '');
  const [category, setCategory] = useState<PhysicalAssetCategory>(
    initialAsset?.category ?? 'REAL_ESTATE',
  );
  const [valuationCurrency, setValuationCurrency] = useState<CurrencyCode>(
    initialAsset?.valuationCurrency ?? 'USD',
  );
  const [estimatedValue, setEstimatedValue] = useState(
    initialAsset ? String(initialAsset.estimatedValue) : '',
  );
  const [historicalCurrency, setHistoricalCurrency] = useState<CurrencyCode>(
    initialAsset?.historicalCurrency ??
      initialAsset?.valuationCurrency ??
      'USD',
  );
  const [historicalPrice, setHistoricalPrice] = useState(
    initialAsset?.historicalPrice !== undefined
      ? String(initialAsset.historicalPrice)
      : '',
  );
  const [areaSqm, setAreaSqm] = useState(
    initialAsset?.areaSqm !== undefined ? String(initialAsset.areaSqm) : '',
  );
  const [city, setCity] = useState(initialAsset?.city ?? '');
  const [pricePerSqmUsd, setPricePerSqmUsd] = useState(
    initialAsset?.pricePerSqmUsd !== undefined
      ? String(initialAsset.pricePerSqmUsd)
      : '',
  );
  const [lunMarketType, setLunMarketType] = useState<'secondary' | 'primary'>(
    'secondary',
  );
  const [carMake, setCarMake] = useState(initialAsset?.carMake ?? '');
  const [carModel, setCarModel] = useState(initialAsset?.carModel ?? '');
  const [carYear, setCarYear] = useState(
    initialAsset?.carYear !== undefined ? String(initialAsset.carYear) : '',
  );
  const [mileageThousandsKm, setMileageThousandsKm] = useState(
    initialAsset?.mileageKm !== undefined
      ? String(Math.round((initialAsset.mileageKm / 1000) * 10) / 10)
      : '',
  );
  const [annualChangePct, setAnnualChangePct] = useState(
    initialAsset?.annualChangePct !== undefined
      ? String(initialAsset.annualChangePct)
      : '',
  );
  const [linkedLoanId, setLinkedLoanId] = useState(
    initialAsset?.linkedLoanId ?? '',
  );
  const [purchaseDate, setPurchaseDate] = useState(
    initialAsset?.purchaseDate ?? '',
  );
  const [notes, setNotes] = useState(initialAsset?.notes ?? '');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const selectedLunBenchmark = useMemo(
    () => findLunCityBenchmark(city),
    [city],
  );

  const lunUrl = useMemo(() => buildLunStatUrl(city), [city]);

  const parsedCarYearForUrl = useMemo(() => {
    const n = Number(carYear);
    return Number.isInteger(n) && n >= 1970 && n <= 2035 ? n : undefined;
  }, [carYear]);

  const autoRiaUrl = useMemo(
    () =>
      buildAutoRiaUrl({
        carMake,
        carModel,
        carYear: parsedCarYearForUrl,
      }),
    [carMake, carModel, parsedCarYearForUrl],
  );

  const depreciatedHintValue = useMemo(() => {
    const hist = Number(historicalPrice.replace(',', '.'));
    const pct = Number(annualChangePct.replace(',', '.'));
    if (!Number.isFinite(hist) || hist <= 0 || !Number.isFinite(pct)) {
      return null;
    }
    return calcIndicativeDepreciatedValue(hist, pct, purchaseDate);
  }, [historicalPrice, annualChangePct, purchaseDate]);

  const handleApplyLunBenchmark = () => {
    if (!selectedLunBenchmark) {
      return;
    }
    const benchmarkPrice =
      lunMarketType === 'secondary'
        ? selectedLunBenchmark.secondaryUsdPerSqm
        : selectedLunBenchmark.primaryUsdPerSqm;
    setPricePerSqmUsd(String(benchmarkPrice));
    const parsedArea = Number(areaSqm.replace(',', '.'));
    if (Number.isFinite(parsedArea) && parsedArea > 0) {
      setValuationCurrency('USD');
      setEstimatedValue(
        String(calcRealEstateValueFromSqm(parsedArea, benchmarkPrice)),
      );
    }
  };

  const handlePricePerSqmChange = (val: string) => {
    setPricePerSqmUsd(val);
    const parsedSqmPrice = Number(val.replace(',', '.'));
    const parsedArea = Number(areaSqm.replace(',', '.'));
    if (
      Number.isFinite(parsedSqmPrice) &&
      parsedSqmPrice > 0 &&
      Number.isFinite(parsedArea) &&
      parsedArea > 0
    ) {
      setValuationCurrency('USD');
      setEstimatedValue(
        String(calcRealEstateValueFromSqm(parsedArea, parsedSqmPrice)),
      );
    }
  };

  const handleAreaChange = (val: string) => {
    setAreaSqm(val);
    const parsedArea = Number(val.replace(',', '.'));
    const parsedSqmPrice = Number(pricePerSqmUsd.replace(',', '.'));
    if (
      category === 'REAL_ESTATE' &&
      Number.isFinite(parsedArea) &&
      parsedArea > 0 &&
      Number.isFinite(parsedSqmPrice) &&
      parsedSqmPrice > 0 &&
      valuationCurrency === 'USD'
    ) {
      setEstimatedValue(
        String(calcRealEstateValueFromSqm(parsedArea, parsedSqmPrice)),
      );
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanName = name.trim();
    const parsedVal = Number(estimatedValue.replace(',', '.'));
    const parsedHistoricalPrice = historicalPrice.trim()
      ? Number(historicalPrice.replace(',', '.'))
      : undefined;
    const parsedArea = areaSqm.trim()
      ? Number(areaSqm.replace(',', '.'))
      : undefined;
    const parsedPricePerSqm =
      category === 'REAL_ESTATE' && pricePerSqmUsd.trim()
        ? Number(pricePerSqmUsd.replace(',', '.'))
        : undefined;
    const parsedCarYear =
      category === 'VEHICLE' && carYear.trim()
        ? Number(carYear.trim())
        : undefined;
    const parsedMileageKm =
      category === 'VEHICLE' && mileageThousandsKm.trim()
        ? Math.round(Number(mileageThousandsKm.replace(',', '.')) * 1000)
        : undefined;
    const parsedChange = annualChangePct.trim()
      ? Number(annualChangePct.replace(',', '.'))
      : undefined;

    if (!cleanName) {
      setError('Вкажіть назву активу (наприклад, Квартира або Suzuki).');
      return;
    }
    if (!Number.isFinite(parsedVal) || parsedVal <= 0) {
      setError('Вкажіть оціночну вартість більше 0.');
      return;
    }
    if (
      parsedHistoricalPrice !== undefined &&
      (!Number.isFinite(parsedHistoricalPrice) || parsedHistoricalPrice <= 0)
    ) {
      setError('Ціна купівлі має бути числом більше 0.');
      return;
    }
    if (
      parsedArea !== undefined &&
      (!Number.isFinite(parsedArea) || parsedArea <= 0)
    ) {
      setError('Площа має бути числом більше 0.');
      return;
    }
    if (
      parsedPricePerSqm !== undefined &&
      (!Number.isFinite(parsedPricePerSqm) || parsedPricePerSqm <= 0)
    ) {
      setError('Ціна за м² має бути числом більше 0.');
      return;
    }
    if (
      parsedCarYear !== undefined &&
      (!Number.isInteger(parsedCarYear) ||
        parsedCarYear < 1970 ||
        parsedCarYear > 2035)
    ) {
      setError('Рік випуску авто має бути коректним цілим роком.');
      return;
    }
    if (
      parsedMileageKm !== undefined &&
      (!Number.isFinite(parsedMileageKm) || parsedMileageKm < 0)
    ) {
      setError('Пробіг не може бути від’ємним.');
      return;
    }
    if (parsedChange !== undefined && !Number.isFinite(parsedChange)) {
      setError('Вкажіть коректний річний % зміни вартості.');
      return;
    }

    const valueChanged =
      !initialAsset ||
      Math.abs(initialAsset.estimatedValue - parsedVal) > 0.001 ||
      initialAsset.valuationCurrency !== valuationCurrency;
    const nextValuationUpdatedAt = valueChanged
      ? getTodayIsoDate()
      : initialAsset?.valuationUpdatedAt;

    setIsSaving(true);
    try {
      await store.savePhysicalAsset({
        id: initialAsset?.id ?? createId('asset'),
        name: cleanName,
        category,
        valuationCurrency,
        estimatedValue: parsedVal,
        historicalPrice: parsedHistoricalPrice,
        historicalCurrency:
          parsedHistoricalPrice !== undefined ? historicalCurrency : undefined,
        areaSqm: parsedArea,
        city: category === 'REAL_ESTATE' ? city || undefined : undefined,
        pricePerSqmUsd:
          category === 'REAL_ESTATE' ? parsedPricePerSqm : undefined,
        carMake:
          category === 'VEHICLE' ? carMake.trim() || undefined : undefined,
        carModel:
          category === 'VEHICLE' ? carModel.trim() || undefined : undefined,
        carYear: category === 'VEHICLE' ? parsedCarYear : undefined,
        mileageKm: category === 'VEHICLE' ? parsedMileageKm : undefined,
        valuationUpdatedAt: nextValuationUpdatedAt,
        annualChangePct: parsedChange,
        linkedLoanId: linkedLoanId || undefined,
        purchaseDate: purchaseDate || undefined,
        notes: notes.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Помилка збереження майна');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="asset-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <h2
            id="asset-modal-title"
            className="text-lg font-semibold text-slate-900 dark:text-white"
          >
            {initialAsset ? 'Редагувати майно' : 'Додати майно'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрити"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Назва
              </span>
              <input
                type="text"
                placeholder="Квартира єОселя / Suzuki"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Категорія
              </span>
              <select
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as PhysicalAssetCategory)
                }
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="REAL_ESTATE">Нерухомість</option>
                <option value="VEHICLE">Авто</option>
                <option value="OTHER">Інше</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Валюта оцінки
              </span>
              <select
                value={valuationCurrency}
                onChange={(e) =>
                  setValuationCurrency(e.target.value as CurrencyCode)
                }
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="USD">USD ($)</option>
                <option value="UAH">UAH (₴)</option>
                <option value="EUR">EUR (€)</option>
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Оціночна вартість
              </span>
              <input
                type="number"
                step="any"
                min="0"
                placeholder="85000"
                value={estimatedValue}
                onChange={(e) => setEstimatedValue(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Валюта купівлі
              </span>
              <select
                value={historicalCurrency}
                onChange={(e) =>
                  setHistoricalCurrency(e.target.value as CurrencyCode)
                }
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="USD">USD ($)</option>
                <option value="UAH">UAH (₴)</option>
                <option value="EUR">EUR (€)</option>
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Ціна купівлі (опційно)
              </span>
              <input
                type="number"
                step="any"
                min="0"
                placeholder="За замовч. = оцінці"
                value={historicalPrice}
                onChange={(e) => setHistoricalPrice(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
              />
            </label>
          </div>

          <label className="block">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Пов’язаний кредит / розстрочка (опційно)
            </span>
            <select
              value={linkedLoanId}
              onChange={(e) => setLinkedLoanId(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="">Без кредиту (100% власний капітал)</option>
              {store.loans.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({l.currency ?? 'UAH'})
                </option>
              ))}
            </select>
          </label>

          {/* Real Estate Market Valuation Helper (LUN) */}
          {category === 'REAL_ESTATE' && (
            <div className="space-y-2.5 rounded-xl border border-indigo-500/25 bg-indigo-500/6 p-3 dark:bg-indigo-500/10">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-indigo-900 dark:text-indigo-200">
                  Орієнтир ринку (ЛУН · {LUN_BENCHMARK_REFERENCE_DATE})
                </span>
                <a
                  href={lunUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-300"
                >
                  <span>Перевірити на ЛУН</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="block">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Місто
                  </span>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="">Не обрано</option>
                    {LUN_CITY_BENCHMARKS.map((c) => (
                      <option key={c.id} value={c.nameUk}>
                        {c.nameUk}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Площа (м²)
                  </span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="61"
                    value={areaSqm}
                    onChange={(e) => handleAreaChange(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
                  />
                </label>

                <label className="block">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Ціна за м² ($)
                  </span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="1500"
                    value={pricePerSqmUsd}
                    onChange={(e) => handlePricePerSqmChange(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
                  />
                </label>
              </div>

              {selectedLunBenchmark && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
                  <div className="inline-flex rounded-lg bg-white/80 p-0.5 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => setLunMarketType('secondary')}
                      className={`rounded-md px-2 py-0.5 font-medium transition tabular-nums ${
                        lunMarketType === 'secondary'
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Вторинний: ${selectedLunBenchmark.secondaryUsdPerSqm}/м²
                    </button>
                    <button
                      type="button"
                      onClick={() => setLunMarketType('primary')}
                      className={`rounded-md px-2 py-0.5 font-medium transition tabular-nums ${
                        lunMarketType === 'primary'
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Первинний: ${selectedLunBenchmark.primaryUsdPerSqm}/м²
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={handleApplyLunBenchmark}
                    className="rounded-lg bg-indigo-600 px-2.5 py-1 font-semibold text-white transition hover:bg-indigo-500"
                  >
                    Підставити орієнтир ЛУН
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Vehicle Market Valuation Helper (AUTO.RIA) */}
          {category === 'VEHICLE' && (
            <div className="space-y-2.5 rounded-xl border border-sky-500/25 bg-sky-500/6 p-3 dark:bg-sky-500/10">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-sky-900 dark:text-sky-200">
                  Параметри авто (AUTO.RIA)
                </span>
                <a
                  href={autoRiaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 hover:underline dark:text-sky-300"
                >
                  <span>Середня ціна на AUTO.RIA</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Марка
                  </span>
                  <input
                    type="text"
                    placeholder="Suzuki"
                    value={carMake}
                    onChange={(e) => setCarMake(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </label>

                <label className="block">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Модель
                  </span>
                  <input
                    type="text"
                    placeholder="Vitara"
                    value={carModel}
                    onChange={(e) => setCarModel(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </label>

                <label className="block">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Рік
                  </span>
                  <input
                    type="number"
                    step="1"
                    min="1970"
                    max="2035"
                    placeholder="2023"
                    value={carYear}
                    onChange={(e) => setCarYear(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
                  />
                </label>

                <label className="block">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Пробіг (тис. км)
                  </span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="45"
                    value={mileageThousandsKm}
                    onChange={(e) => setMileageThousandsKm(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
                  />
                </label>
              </div>

              {depreciatedHintValue !== null && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/80 px-2.5 py-1.5 text-[11px] text-slate-700 dark:bg-slate-800/80 dark:text-slate-200 tabular-nums">
                  <span>
                    Орієнтир з амортизацією ({annualChangePct}%/рік):{' '}
                    <strong>
                      {formatMoney(depreciatedHintValue, historicalCurrency, 0)}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setValuationCurrency(historicalCurrency);
                      setEstimatedValue(String(depreciatedHintValue));
                    }}
                    className="rounded-md bg-sky-600/15 px-2 py-0.5 font-semibold text-sky-700 hover:bg-sky-600/25 dark:text-sky-300"
                  >
                    Підставити
                  </button>
                </div>
              )}
            </div>
          )}

          <div
            className={`grid gap-2.5 ${
              category === 'REAL_ESTATE' ? 'grid-cols-2' : 'grid-cols-3'
            }`}
          >
            {category !== 'REAL_ESTATE' && (
              <label className="block">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Площа (м²)
                </span>
                <input
                  type="number"
                  step="any"
                  min="0"
                  placeholder="61"
                  value={areaSqm}
                  onChange={(e) => setAreaSqm(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
                />
              </label>
            )}

            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Зміна/рік (%)
              </span>
              <input
                type="number"
                step="any"
                placeholder="-8"
                value={annualChangePct}
                onChange={(e) => setAnnualChangePct(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Дата купівлі
              </span>
              <input
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </label>
          </div>

          <label className="block">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Нотатки
            </span>
            <input
              type="text"
              placeholder="Опційно…"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </label>

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Скасувати
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="min-h-[44px] rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-60"
            >
              {isSaving ? 'Збереження…' : 'Зберегти'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface OperationModalProps {
  initialKind: OperationKind;
  store: FinanceStore;
  onClose: () => void;
}

function AddOperationModal({
  initialKind,
  store,
  onClose,
}: OperationModalProps) {
  const [kind, setKind] = useState<OperationKind>(initialKind);
  const [date, setDate] = useState<string>(() => getTodayIsoDate());
  const [direction, setDirection] = useState<'buy' | 'sell'>('buy');

  // FX fields
  const [currency, setCurrency] = useState<CurrencyCode>('USD');
  const [amount, setAmount] = useState<string>('');
  const [rateUah, setRateUah] = useState<string>(() =>
    String(store.activeRates.usdUah),
  );
  const [isFetchingRate, setIsFetchingRate] = useState(false);
  const [rateHint, setRateHint] = useState<string | null>(null);

  // Stock fields
  const [ticker, setTicker] = useState<string>('');
  const [exchange, setExchange] = useState<string>('');
  const [shares, setShares] = useState<string>('');
  const [priceUsd, setPriceUsd] = useState<string>('');
  const [feeUsd, setFeeUsd] = useState<string>('0');

  const [comment, setComment] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Auto-fill historical NBU rate when date or currency changes
  useEffect(() => {
    if (kind !== 'cash' || currency === 'UAH' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return;
    }

    let cancelled = false;
    const loadRate = async () => {
      setIsFetchingRate(true);
      setRateHint(null);
      try {
        const nbuRate = await store.getHistoricalFxRate(currency, date);
        if (!cancelled) {
          setRateUah(nbuRate.toFixed(4).replace(/\.?0+$/, ''));
          setRateHint(`Курс НБУ за ${formatShortDate(date)}`);
        }
      } catch {
        if (!cancelled) {
          const fallback =
            currency === 'USD'
              ? store.activeRates.usdUah
              : store.activeRates.eurUah;
          setRateUah(String(fallback));
          setRateHint('Не вдалося завантажити курс НБУ — підставлено поточний');
        }
      } finally {
        if (!cancelled) {
          setIsFetchingRate(false);
        }
      }
    };

    void loadRate();
    return () => {
      cancelled = true;
    };
  }, [kind, currency, date, store]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!date) {
      setError('Вкажіть дату операції.');
      return;
    }

    setIsSaving(true);
    try {
      if (kind === 'cash') {
        const parsedAmount = Number(amount.replace(',', '.'));
        const parsedRate = currency === 'UAH' ? 1 : Number(rateUah.replace(',', '.'));
        if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
          setError('Вкажіть коректну суму більше 0.');
          return;
        }
        if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
          setError('Вкажіть коректний курс більше 0.');
          return;
        }

        const signedAmount =
          direction === 'buy' ? parsedAmount : -parsedAmount;
        await store.saveFxTransaction({
          id: createId('fx'),
          date,
          currency,
          amount: signedAmount,
          rateUah: parsedRate,
          comment: comment.trim(),
        });
      } else {
        const cleanTicker = ticker.trim().toUpperCase();
        const parsedShares = Number(shares.replace(',', '.'));
        const parsedPrice = Number(priceUsd.replace(',', '.'));
        const parsedFee = Number((feeUsd || '0').replace(',', '.'));

        if (!cleanTicker) {
          setError('Вкажіть тікер (наприклад, VOO або AAPL).');
          return;
        }
        if (!Number.isFinite(parsedShares) || parsedShares <= 0) {
          setError('Вкажіть коректну кількість акцій більше 0.');
          return;
        }
        if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
          setError('Вкажіть коректну ціну в USD більше 0.');
          return;
        }
        if (!Number.isFinite(parsedFee) || parsedFee < 0) {
          setError('Комісія не може бути від’ємною.');
          return;
        }

        const signedShares =
          direction === 'buy' ? parsedShares : -parsedShares;
        await store.saveStockTransaction({
          id: createId('stk'),
          date,
          ticker: cleanTicker,
          exchange: exchange.trim() || undefined,
          shares: signedShares,
          priceUsd: parsedPrice,
          feeUsd: parsedFee,
          comment: comment.trim(),
        });
      }

      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Помилка збереження операції');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-op-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <h2
            id="add-op-title"
            className="text-lg font-semibold text-slate-900 dark:text-white"
          >
            Нова операція
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрити"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Kind Switcher */}
        <div className="mt-4 grid grid-cols-2 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setKind('cash')}
            className={`min-h-[38px] rounded-lg text-xs font-semibold transition ${
              kind === 'cash'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Готівка / Валюта
          </button>
          <button
            type="button"
            onClick={() => setKind('stocks')}
            className={`min-h-[38px] rounded-lg text-xs font-semibold transition ${
              kind === 'stocks'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Акції / ETF
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3.5">
          {/* Date & Direction */}
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Дата
              </span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Тип операції
              </span>
              <select
                value={direction}
                onChange={(e) => setDirection(e.target.value as 'buy' | 'sell')}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="buy">
                  {kind === 'cash' ? 'Купівля / Надходження' : 'Купівля'}
                </option>
                <option value="sell">
                  {kind === 'cash' ? 'Продаж / Витрата' : 'Продаж'}
                </option>
              </select>
            </label>
          </div>

          {kind === 'cash' ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Валюта
                  </span>
                  <select
                    value={currency}
                    onChange={(e) => {
                      const next = e.target.value as CurrencyCode;
                      setCurrency(next);
                      if (next === 'UAH') {
                        setRateUah('1');
                        setRateHint('Курс гривні завжди 1.00');
                        setIsFetchingRate(false);
                      }
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="UAH">UAH (₴)</option>
                  </select>
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Сума
                  </span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="1000"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    required
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
                  />
                </label>
              </div>

              <label className="block">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Курс (₴ за 1 {currency})
                  </span>
                  {isFetchingRate && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                      <RefreshCw className="h-3 w-3 animate-spin" />
                      Завантаження НБУ…
                    </span>
                  )}
                </div>
                <input
                  type="number"
                  step="any"
                  min="0"
                  disabled={currency === 'UAH'}
                  value={rateUah}
                  onChange={(e) => setRateUah(e.target.value)}
                  required
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
                />
                {rateHint && (
                  <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                    {rateHint}
                  </span>
                )}
              </label>
            </>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Тікер
                  </span>
                  <input
                    type="text"
                    placeholder="VOO, AAPL…"
                    value={ticker}
                    onChange={(e) => setTicker(e.target.value.toUpperCase())}
                    required
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm uppercase text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Біржа (опційно)
                  </span>
                  <input
                    type="text"
                    placeholder="NASDAQ, NYSE"
                    value={exchange}
                    onChange={(e) => setExchange(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <label className="block">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Кількість
                  </span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="5"
                    value={shares}
                    onChange={(e) => setShares(e.target.value)}
                    required
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Ціна ($)
                  </span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="450.00"
                    value={priceUsd}
                    onChange={(e) => setPriceUsd(e.target.value)}
                    required
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Комісія ($)
                  </span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="0"
                    value={feeUsd}
                    onChange={(e) => setFeeUsd(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
                  />
                </label>
              </div>
            </>
          )}

          <label className="block">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Коментар
            </span>
            <input
              type="text"
              placeholder="Опційно…"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </label>

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Скасувати
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="min-h-[44px] rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-60"
            >
              {isSaving ? 'Збереження…' : 'Зберегти'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function PortfolioPage({ store, displayCurrency }: PortfolioPageProps) {
  const {
    cashSummary,
    stockSummary,
    physicalAssetsSummary,
    fxTransactions,
    stockTransactions,
    activeRates,
    isRefreshingQuotes,
    refreshStockPrices,
    saveStockTransaction,
    bulkSaveStockTransactions,
    savePhysicalAsset,
    deleteFxTransaction,
    deleteStockTransaction,
    deletePhysicalAsset,
  } = store;

  const [segment, setSegment] = useState<PortfolioSegment>('cash');
  const [showClosed, setShowClosed] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showAssetModal, setShowAssetModal] = useState(false);
  const [editingAsset, setEditingAsset] = useState<PhysicalAsset | null>(null);
  const [quickPriceAssetId, setQuickPriceAssetId] = useState<string | null>(
    null,
  );
  const [quickPriceValue, setQuickPriceValue] = useState('');
  const [isClosingStocks, setIsClosingStocks] = useState(false);

  const handleSaveQuickPrice = async (asset: PhysicalAsset) => {
    const parsed = Number(quickPriceValue.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setQuickPriceAssetId(null);
      return;
    }
    const nextPricePerSqm =
      asset.category === 'REAL_ESTATE' &&
      asset.valuationCurrency === 'USD' &&
      asset.areaSqm &&
      asset.areaSqm > 0
        ? Math.round(parsed / asset.areaSqm)
        : asset.pricePerSqmUsd;
    await savePhysicalAsset({
      ...asset,
      estimatedValue: parsed,
      pricePerSqmUsd: nextPricePerSqm,
      valuationUpdatedAt: getTodayIsoDate(),
    });
    setQuickPriceAssetId(null);
  };

  const handleClosePosition = async (
    ticker: string,
    shares: number,
    closePriceUsd: number,
    exchange?: string,
  ) => {
    if (
      !window.confirm(
        `Закрити позицію ${ticker} (${formatNumber(shares, shares % 1 === 0 ? 0 : 4)} шт. по ${formatMoney(closePriceUsd, 'USD', 2)})?`,
      )
    ) {
      return;
    }
    setIsClosingStocks(true);
    try {
      await saveStockTransaction({
        id: createId('stk'),
        date: getTodayIsoDate(),
        ticker,
        exchange,
        shares: -shares,
        priceUsd: closePriceUsd,
        feeUsd: 0,
        comment: 'Закриття позиції',
      });
    } finally {
      setIsClosingStocks(false);
    }
  };

  const handleCloseAllPositions = async () => {
    if (stockSummary.activeHoldings.length === 0) {
      return;
    }
    if (
      !window.confirm(
        `Закрити всі активні позиції (${stockSummary.activeHoldings.length}) за поточною/середньою ціною?`,
      )
    ) {
      return;
    }
    setIsClosingStocks(true);
    try {
      const today = getTodayIsoDate();
      const closeTxs = stockSummary.activeHoldings.map((h) => ({
        id: createId('stk'),
        date: today,
        ticker: h.ticker,
        exchange: h.exchange,
        shares: -h.shares,
        priceUsd: h.currentPriceUsd ?? h.avgCostPerShareUsd,
        feeUsd: 0,
        comment: 'Закриття всіх позицій',
      }));
      await bulkSaveStockTransactions(closeTxs);
    } finally {
      setIsClosingStocks(false);
    }
  };

  const sortedFxTx = useMemo(
    () => [...fxTransactions].sort((a, b) => b.date.localeCompare(a.date)),
    [fxTransactions],
  );

  const sortedStockTx = useMemo(
    () => [...stockTransactions].sort((a, b) => b.date.localeCompare(a.date)),
    [stockTransactions],
  );

  const pickVal = (uah: number, usd: number) =>
    displayCurrency === 'UAH' ? uah : usd;

  return (
    <div className="min-w-0 max-w-full space-y-5">
      {/* Top Toolbar: Segmented Control + Add Operation Button */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex max-w-full overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xs dark:border-slate-800 dark:bg-slate-900"
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            aria-selected={segment === 'cash'}
            onClick={() => setSegment('cash')}
            className={`min-h-[40px] rounded-lg px-4 py-1.5 text-sm font-semibold transition ${
              segment === 'cash'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            Готівка
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={segment === 'assets'}
            onClick={() => setSegment('assets')}
            className={`min-h-[40px] rounded-lg px-4 py-1.5 text-sm font-semibold transition ${
              segment === 'assets'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            Майно ({physicalAssetsSummary.items.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={segment === 'stocks'}
            onClick={() => setSegment('stocks')}
            className={`min-h-[40px] rounded-lg px-4 py-1.5 text-sm font-semibold transition ${
              segment === 'stocks'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            Акції / ETF
          </button>
        </div>

        <div className="flex items-center gap-2">
          {segment === 'stocks' && stockSummary.activeHoldings.length > 0 && (
            <button
              type="button"
              disabled={isRefreshingQuotes}
              onClick={() => void refreshStockPrices()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <RefreshCw
                className={`h-4 w-4 text-emerald-600 dark:text-emerald-400 ${
                  isRefreshingQuotes ? 'animate-spin' : ''
                }`}
              />
              <span>Оновити котирування</span>
            </button>
          )}

          {segment === 'assets' ? (
            <button
              type="button"
              onClick={() => {
                setEditingAsset(null);
                setShowAssetModal(true);
              }}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-500"
            >
              <Plus className="h-4 w-4" />
              <span>Додати майно</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-500"
            >
              <Plus className="h-4 w-4" />
              <span>Операція</span>
            </button>
          )}
        </div>
      </div>

      {/* Segment 1: Cash (USD / EUR / UAH) */}
      {segment === 'cash' && (
        <div className="space-y-5">
          {/* Currency Balance Cards */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Долар США (USD)
              </div>
              <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {formatMoney(cashSummary.balances.USD, 'USD', 2)}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                ≈ {formatMoney(cashSummary.uahEquivalents.USD, 'UAH', 0)} · курс{' '}
                {formatRate(activeRates.usdUah)}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Євро (EUR)
              </div>
              <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {formatMoney(cashSummary.balances.EUR, 'EUR', 2)}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                ≈ {formatMoney(cashSummary.uahEquivalents.EUR, 'UAH', 0)} · курс{' '}
                {formatRate(activeRates.eurUah)}
              </div>
            </div>

            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/8 p-4 shadow-xs dark:bg-emerald-500/12">
              <div className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                Загальна готівка
              </div>
              <div className="mt-1.5 text-2xl font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                {formatMoney(
                  pickVal(cashSummary.totalCashUah, cashSummary.totalCashUsd),
                  displayCurrency,
                )}
              </div>
              <div className="mt-1 text-xs text-emerald-700/80 dark:text-emerald-300/80 tabular-nums">
                {cashSummary.balances.UAH !== 0
                  ? `Вкл. ${formatMoney(cashSummary.balances.UAH, 'UAH', 0)}`
                  : `EUR/USD: ${formatRate(cashSummary.eurUsdRate)}`}
              </div>
            </div>
          </div>

          {/* FX Transactions Table */}
          <section className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Історія валютних операцій ({sortedFxTx.length})
              </h2>
            </div>

            {sortedFxTx.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                Валютних операцій ще немає. Натисніть «+ Операція», щоб додати першу.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Дата</th>
                      <th className="px-4 py-3 font-semibold">Сума</th>
                      <th className="px-4 py-3 font-semibold">Курс</th>
                      <th className="px-4 py-3 font-semibold">Еквівалент ₴</th>
                      <th className="px-4 py-3 font-semibold">Коментар</th>
                      <th className="px-4 py-3 text-right font-semibold">Дії</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {sortedFxTx.map((tx) => {
                      const isPositive = tx.amount >= 0;
                      return (
                        <tr
                          key={tx.id}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                        >
                          <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                            {formatShortDate(tx.date)}
                          </td>
                          <td
                            className={`whitespace-nowrap px-4 py-3 font-semibold tabular-nums ${
                              isPositive
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {formatMoney(tx.amount, tx.currency, 2, true)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                            {formatRate(tx.rateUah)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-700 dark:text-slate-200 tabular-nums">
                            {formatMoney(tx.amount * tx.rateUah, 'UAH', 0, true)}
                          </td>
                          <td className="max-w-[220px] truncate px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                            {tx.comment || '—'}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => void deleteFxTransaction(tx.id)}
                              aria-label="Видалити операцію"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Segment 2: Physical Assets (Майно) */}
      {segment === 'assets' && (
        <div className="space-y-5">
          {/* Assets Summary KPIs */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Оціночна вартість майна
              </div>
              <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {formatMoney(
                  pickVal(
                    physicalAssetsSummary.totalValueUah,
                    physicalAssetsSummary.totalValueUsd,
                  ),
                  displayCurrency,
                  0,
                )}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                ≈{' '}
                {formatMoney(
                  displayCurrency === 'UAH'
                    ? physicalAssetsSummary.totalValueUsd
                    : physicalAssetsSummary.totalValueUah,
                  displayCurrency === 'UAH' ? 'USD' : 'UAH',
                  0,
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Пов’язані борги
              </div>
              <div className="mt-1.5 text-2xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                {formatMoney(
                  pickVal(
                    physicalAssetsSummary.totalLinkedDebtUah,
                    physicalAssetsSummary.totalLinkedDebtUsd,
                  ),
                  displayCurrency,
                  0,
                )}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                ≈{' '}
                {formatMoney(
                  displayCurrency === 'UAH'
                    ? physicalAssetsSummary.totalLinkedDebtUsd
                    : physicalAssetsSummary.totalLinkedDebtUah,
                  displayCurrency === 'UAH' ? 'USD' : 'UAH',
                  0,
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/8 p-4 shadow-xs dark:bg-emerald-500/12">
              <div className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                Власний капітал (Equity)
              </div>
              <div className="mt-1.5 text-2xl font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                {formatMoney(
                  pickVal(
                    physicalAssetsSummary.totalEquityUah,
                    physicalAssetsSummary.totalEquityUsd,
                  ),
                  displayCurrency,
                  0,
                )}
              </div>
              <div className="mt-1 text-xs text-emerald-700/80 dark:text-emerald-300/80 tabular-nums">
                ≈{' '}
                {formatMoney(
                  displayCurrency === 'UAH'
                    ? physicalAssetsSummary.totalEquityUsd
                    : physicalAssetsSummary.totalEquityUah,
                  displayCurrency === 'UAH' ? 'USD' : 'UAH',
                  0,
                )}
              </div>
            </div>
          </div>

          {physicalAssetsSummary.items.length === 0 ? (
            <section className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-10 text-center dark:border-slate-700 dark:bg-slate-900/50">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Фізичних активів ще немає. Додайте квартиру, авто чи інше майно, щоб бачити власний капітал (Equity) і загальний Net Worth.
              </p>
            </section>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {physicalAssetsSummary.items.map((item) => {
                const { asset } = item;
                const Icon =
                  asset.category === 'REAL_ESTATE'
                    ? Building2
                    : asset.category === 'VEHICLE'
                      ? Car
                      : Package;
                const derivedSqmUsd =
                  asset.category === 'REAL_ESTATE'
                    ? (asset.pricePerSqmUsd ??
                      calcPricePerSqmUsd(item.valueUsd, asset.areaSqm))
                    : null;
                const externalMarketUrl =
                  asset.category === 'REAL_ESTATE'
                    ? buildLunStatUrl(asset.city)
                    : asset.category === 'VEHICLE'
                      ? buildAutoRiaUrl({
                          carMake: asset.carMake,
                          carModel: asset.carModel,
                          carYear: asset.carYear,
                        })
                      : null;
                const externalMarketLabel =
                  asset.category === 'REAL_ESTATE' ? 'ЛУН' : 'AUTO.RIA';
                const isQuickEditingPrice = quickPriceAssetId === asset.id;

                return (
                  <article
                    key={asset.id}
                    className="min-w-0 max-w-full rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/12 text-indigo-600 dark:text-indigo-400">
                          <Icon className="h-5 w-5" />
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                              {asset.name}
                            </h3>
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {ASSET_CATEGORY_LABELS[asset.category]}
                            </span>
                            {asset.city && (
                              <span className="rounded-md bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                                {asset.city}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {asset.category === 'REAL_ESTATE' &&
                              asset.areaSqm !== undefined && (
                                <span>{formatNumber(asset.areaSqm, 1)} м²</span>
                              )}
                            {derivedSqmUsd !== null && (
                              <span className="font-medium text-slate-700 dark:text-slate-200">
                                {formatMoney(derivedSqmUsd, 'USD', 0)}/м²
                              </span>
                            )}
                            {asset.category === 'VEHICLE' &&
                              (asset.carMake || asset.carModel) && (
                                <span className="font-medium text-slate-700 dark:text-slate-200">
                                  {[asset.carMake, asset.carModel]
                                    .filter(Boolean)
                                    .join(' ')}
                                </span>
                              )}
                            {asset.category === 'VEHICLE' &&
                              asset.carYear !== undefined && (
                                <span>{asset.carYear} р.</span>
                              )}
                            {asset.category === 'VEHICLE' &&
                              asset.mileageKm !== undefined && (
                                <span>
                                  {formatNumber(asset.mileageKm / 1000, 0)} тис. км
                                </span>
                              )}
                            {asset.annualChangePct !== undefined && (
                              <span>
                                {formatPercent(asset.annualChangePct, 1, true)}/рік
                              </span>
                            )}
                            {asset.purchaseDate && (
                              <span>Куплено {formatShortDate(asset.purchaseDate)}</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAsset(asset);
                            setShowAssetModal(true);
                          }}
                          aria-label="Редагувати майно"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Видалити «${asset.name}»?`)) {
                              void deletePhysicalAsset(asset.id);
                            }
                          }}
                          aria-label="Видалити майно"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-4 grid grid-cols-3 gap-2.5 rounded-xl bg-slate-50/80 p-3 text-xs dark:bg-slate-800/50">
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Оціночна вартість
                        </div>
                        <div className="mt-0.5 font-bold text-slate-900 dark:text-white tabular-nums">
                          {formatMoney(item.valueUsd, 'USD', 0)}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatMoney(item.valueUah, 'UAH', 0)}
                        </div>
                      </div>

                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Залишок боргу
                        </div>
                        <div className="mt-0.5 font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                          {formatMoney(item.linkedDebtUsd, 'USD', 0)}
                        </div>
                        <div className="truncate text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {item.linkedLoanName
                            ? item.linkedLoanName
                            : formatMoney(item.linkedDebtUah, 'UAH', 0)}
                        </div>
                      </div>

                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Власний капітал
                        </div>
                        <div
                          className={`mt-0.5 font-bold tabular-nums ${
                            item.equityUah >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {formatMoney(item.equityUsd, 'USD', 0)}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatMoney(item.equityUah, 'UAH', 0)} (
                          {formatPercent(item.equityPct, 0)})
                        </div>
                      </div>
                    </div>

                    {item.hasHistoricalPrice && (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-800/30">
                        <div className="min-w-0 text-slate-600 dark:text-slate-300 tabular-nums">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            Ціна купівлі:{' '}
                          </span>
                          <span className="font-semibold text-slate-800 dark:text-slate-100">
                            {formatMoney(item.historicalValueUsd, 'USD', 0)}
                          </span>
                          <span className="ml-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            ({formatMoney(item.historicalValueUah, 'UAH', 0)})
                          </span>
                        </div>
                        <div
                          className={`min-w-0 font-semibold tabular-nums ${
                            item.capitalGainUah >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          <span>
                            Δ {formatMoney(item.capitalGainUsd, 'USD', 0, true)}
                          </span>
                          <span className="ml-1.5 text-[11px] font-medium opacity-85">
                            ({formatMoney(item.capitalGainUah, 'UAH', 0, true)},{' '}
                            {formatPercent(item.capitalGainPct, 1, true)})
                          </span>
                        </div>
                      </div>
                    )}

                    <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-all"
                        style={{ width: `${item.equityPct}%` }}
                      />
                    </div>

                    {/* Valuation footer: last update date, quick price update, external market link */}
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>
                        {asset.valuationUpdatedAt
                          ? `Оцінка від ${formatShortDate(asset.valuationUpdatedAt)}`
                          : 'Дата оцінки не вказана'}
                      </span>

                      <div className="flex flex-wrap items-center gap-2">
                        {isQuickEditingPrice ? (
                          <div className="inline-flex items-center gap-1">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={quickPriceValue}
                              onChange={(e) => setQuickPriceValue(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  void handleSaveQuickPrice(asset);
                                } else if (e.key === 'Escape') {
                                  setQuickPriceAssetId(null);
                                }
                              }}
                              aria-label="Нова оціночна вартість"
                              className="w-24 rounded-lg border border-emerald-500 bg-white px-2 py-0.5 text-xs font-semibold text-slate-900 focus:outline-none dark:bg-slate-800 dark:text-white tabular-nums"
                            />
                            <span className="font-semibold">
                              {asset.valuationCurrency === 'USD'
                                ? '$'
                                : asset.valuationCurrency === 'EUR'
                                  ? '€'
                                  : '₴'}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleSaveQuickPrice(asset)}
                              aria-label="Зберегти ціну"
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-emerald-600 text-white hover:bg-emerald-500"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setQuickPriceAssetId(null)}
                              aria-label="Скасувати"
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setQuickPriceAssetId(asset.id);
                              setQuickPriceValue(String(asset.estimatedValue));
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-0.5 font-medium text-slate-600 transition hover:border-emerald-500 hover:text-emerald-600 dark:border-slate-700 dark:text-slate-300 dark:hover:border-emerald-500 dark:hover:text-emerald-400"
                          >
                            <RefreshCw className="h-3 w-3" />
                            <span>Оновити ціну</span>
                          </button>
                        )}

                        {externalMarketUrl && (
                          <a
                            href={externalMarketUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/25 bg-indigo-500/8 px-2 py-0.5 font-semibold text-indigo-700 transition hover:bg-indigo-500/15 dark:text-indigo-300"
                          >
                            <span>{externalMarketLabel}</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </div>

                    {asset.notes && (
                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                        {asset.notes}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Segment 3: Stocks / ETF */}
      {segment === 'stocks' && (
        <div className="space-y-5">
          {/* Stocks Summary KPIs */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Ринкова вартість
              </div>
              <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {formatMoney(
                  pickVal(
                    stockSummary.totalMarketValueUsd * activeRates.usdUah,
                    stockSummary.totalMarketValueUsd,
                  ),
                  displayCurrency,
                )}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Вкладено: {formatMoney(stockSummary.totalCostBasisUsd, 'USD', 2)}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Нереалізований P&amp;L
              </div>
              <div
                className={`mt-1.5 text-2xl font-bold tabular-nums ${
                  stockSummary.totalUnrealizedPnlUsd >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatMoney(stockSummary.totalUnrealizedPnlUsd, 'USD', 2, true)}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {formatPercent(stockSummary.totalPnlPct, 2, true)}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Реалізований P&amp;L
              </div>
              <div
                className={`mt-1.5 text-2xl font-bold tabular-nums ${
                  stockSummary.totalRealizedPnlUsd >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatMoney(stockSummary.totalRealizedPnlUsd, 'USD', 2, true)}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Позицій: {stockSummary.activeHoldings.length} актив. /{' '}
                {stockSummary.closedHoldings.length} закр.
              </div>
            </div>
          </div>

          {/* Active Holdings */}
          <section className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Активні позиції ({stockSummary.activeHoldings.length})
              </h2>
              {stockSummary.activeHoldings.length > 0 && (
                <button
                  type="button"
                  disabled={isClosingStocks}
                  onClick={() => void handleCloseAllPositions()}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-xs font-semibold text-rose-700 transition hover:bg-rose-500/20 disabled:opacity-60 dark:text-rose-300"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Закрити всі позиції</span>
                </button>
              )}
            </div>

            {stockSummary.activeHoldings.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                Активних позицій в акціях чи ETF немає.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Тікер</th>
                      <th className="px-4 py-3 font-semibold">Кількість</th>
                      <th className="px-4 py-3 font-semibold">Сер. ціна</th>
                      <th className="px-4 py-3 font-semibold">Поточна</th>
                      <th className="px-4 py-3 font-semibold">Вартість</th>
                      <th className="px-4 py-3 font-semibold">P&amp;L</th>
                      <th className="px-4 py-3 text-right font-semibold">Дії</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {stockSummary.activeHoldings.map((h) => (
                      <tr
                        key={h.ticker}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                      >
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {h.ticker}
                          </div>
                          {h.exchange && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {h.exchange}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                          {formatNumber(h.shares, h.shares % 1 === 0 ? 0 : 4)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-300 tabular-nums">
                          {formatMoney(h.avgCostPerShareUsd, 'USD', 2)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                          {h.currentPriceUsd !== null ? (
                            formatMoney(h.currentPriceUsd, 'USD', 2)
                          ) : (
                            <span className="text-xs text-amber-600 dark:text-amber-400">
                              Немає ціни
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-semibold tabular-nums">
                          {formatMoney(
                            pickVal(
                              h.marketValueUsd * activeRates.usdUah,
                              h.marketValueUsd,
                            ),
                            displayCurrency,
                          )}
                        </td>
                        <td
                          className={`whitespace-nowrap px-4 py-3 font-semibold tabular-nums ${
                            h.unrealizedPnlUsd >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          <div>
                            {formatMoney(h.unrealizedPnlUsd, 'USD', 2, true)}
                          </div>
                          <div className="text-[11px] opacity-80">
                            {formatPercent(h.unrealizedPnlPct, 1, true)}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <button
                            type="button"
                            disabled={isClosingStocks}
                            onClick={() =>
                              void handleClosePosition(
                                h.ticker,
                                h.shares,
                                h.currentPriceUsd ?? h.avgCostPerShareUsd,
                                h.exchange,
                              )
                            }
                            className="inline-flex min-h-[32px] items-center rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-700 disabled:opacity-60 dark:border-slate-700 dark:text-slate-300 dark:hover:text-rose-300"
                          >
                            Закрити позицію
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Collapsible Closed Positions */}
          {stockSummary.closedHoldings.length > 0 && (
            <section className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setShowClosed((prev) => !prev)}
                className="flex min-h-[48px] w-full items-center justify-between px-5 py-3 text-left text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/40"
              >
                <span className="flex items-center gap-2">
                  {showClosed ? (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-slate-400" />
                  )}
                  <span>
                    Закриті позиції ({stockSummary.closedHoldings.length})
                  </span>
                </span>
                <span
                  className={`text-xs font-semibold tabular-nums ${
                    stockSummary.totalRealizedPnlUsd >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatMoney(stockSummary.totalRealizedPnlUsd, 'USD', 2, true)}
                </span>
              </button>

              {showClosed && (
                <div className="overflow-x-auto border-t border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">Тікер</th>
                        <th className="px-4 py-2.5 font-semibold">Угод</th>
                        <th className="px-4 py-2.5 font-semibold">Комісії</th>
                        <th className="px-4 py-2.5 font-semibold">
                          Реалізований P&amp;L
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {stockSummary.closedHoldings.map((h) => (
                        <tr key={h.ticker}>
                          <td className="px-4 py-2.5 font-medium text-slate-700 dark:text-slate-200">
                            {h.ticker}
                          </td>
                          <td className="px-4 py-2.5 text-xs text-slate-500 tabular-nums">
                            {h.transactionCount}
                          </td>
                          <td className="px-4 py-2.5 text-xs text-slate-500 tabular-nums">
                            {formatMoney(h.totalFeesUsd, 'USD', 2)}
                          </td>
                          <td
                            className={`px-4 py-2.5 font-semibold tabular-nums ${
                              h.realizedPnlUsd >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {formatMoney(h.realizedPnlUsd, 'USD', 2, true)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* Stock Transactions Log */}
          {sortedStockTx.length > 0 && (
            <section className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Журнал угод ({sortedStockTx.length})
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Дата</th>
                      <th className="px-4 py-2.5 font-semibold">Тікер</th>
                      <th className="px-4 py-2.5 font-semibold">Кількість</th>
                      <th className="px-4 py-2.5 font-semibold">Ціна</th>
                      <th className="px-4 py-2.5 font-semibold">Коментар</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Дії</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {sortedStockTx.map((tx) => (
                      <tr
                        key={tx.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                      >
                        <td className="whitespace-nowrap px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                          {formatShortDate(tx.date)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-semibold text-slate-900 dark:text-white">
                          {tx.ticker}
                        </td>
                        <td
                          className={`whitespace-nowrap px-4 py-2.5 font-semibold tabular-nums ${
                            tx.shares >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {formatNumber(tx.shares, tx.shares % 1 === 0 ? 0 : 4, true)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-xs tabular-nums">
                          {formatMoney(tx.priceUsd, 'USD', 2)}
                        </td>
                        <td className="max-w-[200px] truncate px-4 py-2.5 text-xs text-slate-500 dark:text-slate-400">
                          {tx.comment || '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => void deleteStockTransaction(tx.id)}
                            aria-label="Видалити угоду"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* Add Operation Modal */}
      {showAddModal && (
        <AddOperationModal
          initialKind={segment === 'stocks' ? 'stocks' : 'cash'}
          store={store}
          onClose={() => setShowAddModal(false)}
        />
      )}

      {/* Add / Edit Physical Asset Modal */}
      {showAssetModal && (
        <PhysicalAssetModal
          store={store}
          initialAsset={editingAsset}
          onClose={() => {
            setShowAssetModal(false);
            setEditingAsset(null);
          }}
        />
      )}
    </div>
  );
}
