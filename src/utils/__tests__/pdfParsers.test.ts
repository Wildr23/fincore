import { describe, expect, it } from 'vitest';
import type { OvdpIssue, OvdpPurchase } from '../../types/finance';
import {
  averageMonthlySummaries,
  calcMonthlyBudgetSeries,
} from '../budgetCalc';
import { parseIcuReportText, reconcileIcuReport } from '../icuPdfParser';
import { parseUkrsibText } from '../ukrsibPdfParser';

const UKRSIB_SAMPLE_PAGES = [
  `CТАТУС ДАТА ОПЕРАЦІЇ ОПИС ОПЕРАЦІЇ РАХУНОК/КАРТКА КАТЕГОРІЯ СУМА ВАЛЮТА
Виконано 07.12.2026 Заробітна плата та аванси від ТОВ
"Елекс Софтвер"
Salary
UA593510050000026206805459251
Зарплата та
соціальні
надходження
116 468,79
Відхилено
Нам не
вдалося
успішно
виконати
операцію.
12.12.2026 Поповнення рахунку Salary
UA593510050000026206805459251
-705,00
Виконано 08.10.2026 страховий платіж;6809Га5о;Дикий
Роман Сергійович;21968,10
Salary
UA593510050000026206805459251
Миттєвий
переказ
-21 968,10
Виконано 07.12.2026 Поповнення власного рахунку Salary
UA593510050000026206805459251
Миттєвий
переказ
-22 137,47
Виконано 21.12.2026 Роман Сергійович Дикий, погашення автокредиту
Salary
UA593510050000026206805459251
Миттєвий
переказ
-22 000,00
Виконано 07.12.2026 Оплата за ФІ зг. ГД БО-260204-0045
від 04.02.2026 р., без ПДВ.
Salary
UA593510050000026206805459251
Миттєвий
переказ
-19 228,85
Виконано 07.07.2026 Списання коштів з карт.рах. за Salary 535432******9459 Продуктові -38,78 USD
Список операцій
Користувач: Тестовий Користувач`,
  `СТАТУС ДАТА ОПЕРАЦІЇ ОПИС ОПЕРАЦІЇ РАХУНОК/КАРТКА КАТЕГОРІЯ СУМА ВАЛЮТА
операцією Сплата за товар
втерміналі за картою
535432******9459, код авторизації
279516, від 07.07.2026
магазини
Виконано 10.12.2026 Дивіденди за листопад від ІНЖУР REIT
Salary
UA593510050000026206805459251
Безготівкове миттєве поповнення
150,50
Виконано 11.12.2026 Відміні операції купівлі товару
Salary
UA593510050000026206805459251
500,00
Виконано 12.12.2026 Комісія по рах. за миттєвий платіж
Salary
UA593510050000026206805459251
Комісії банку -2,00
Виконано 12.12.2026 Комісія по рах. за миттєвий платіж
Salary
UA593510050000026206805459251
Комісії банку -2,00
Інформація надана АТ УКРСИББАНК`,
];

const ICU_SAMPLE_TEXT = `
ЗВІТ ТОРГОВЦЯ вiд 14.12.2026 року
Торговець: ТОВ "ІНВЕСТИЦІЙНИЙ КАПІТАЛ УКРАЇНА"
за період: 01.01.2026 р. - 13.12.2026 р.

РОЗДІЛ 2 - РЕЄСТР ЗАМОВЛЕНЬ ТА ДОГОВОРІВ
ЗМФ-260810-1479 10.08.2026 AON Купівля БВ-260810-1948;2091759 10.08.2026 ПрАТ "ФБ
"Перспектива" UA4000239081 100 1 084,80 108 480,00 UAH - - - 10.08.2026 10.08.2026
ЗМФ-260822-0435
22.08.2026
AON Купівля БВ-260824-1692;2126935
24.08.2026 ПрАТ "ФБ
"Перспектива" UA4000239081 29 1 091,26 31 646,54 UAH - - - 24.08.2026 24.08.2026
ЗМФ-260826-2325 26.08.2026 AON Купівля БВ-260826-2763;2136847 26.08.2026 ПрАТ "ФБ
"Перспектива" UA4000239081 10 1 003,97 10 039,70 UAH - - -
26.08.2026 26.08.2026

РОЗДІЛ 4 - НЕТОРГОВІ ОПЕРАЦІЇ З ГК
10.08.2026 Зарахування ГК 108 480,00 UAH
26.08.2026 Зарахування купонного доходу за ФІ 10 686,00 UAH
27.08.2026 Списання ГК -646,30 UAH

РОЗДІЛ 6 - Ліміт інвестування
Валюта Ліміт інвестування *
Залишок ліміту для інвестування на кінець періоду**
UAH 59 453,41 59 453,41
`;

describe('UKRSIBBANK PDF parser', () => {
  it('parses multi-page text, skips Відхилено, ignores ;21968,10, converts USD, and categorizes accurately', () => {
    const res = parseUkrsibText(UKRSIB_SAMPLE_PAGES, {
      fxRates: { usdUah: 42.0, eurUah: 45.0 },
    });

    expect(res.skippedDeclined).toBe(1);
    expect(res.skippedUnparsed).toBe(0);
    expect(res.transactions).toHaveLength(10);

    const salary = res.transactions.find((t) => t.category === 'SALARY');
    expect(salary).toBeDefined();
    expect(salary?.date).toBe('2026-12-07');
    expect(salary?.amountUah).toBe(116468.79);

    const insurance = res.transactions.find((t) => t.category === 'INSURANCE');
    expect(insurance).toBeDefined();
    expect(insurance?.date).toBe('2026-10-08');
    expect(insurance?.amountUah).toBe(-21968.1);

    const eoselia = res.transactions.find(
      (t) => t.category === 'CREDIT_EOSELIA',
    );
    expect(eoselia?.amountUah).toBe(-22137.47);

    const suzuki = res.transactions.find((t) => t.category === 'CREDIT_SUZUKI');
    expect(suzuki?.amountUah).toBe(-22000);

    const ovdp = res.transactions.find((t) => t.category === 'OVDP_TRANSFER');
    expect(ovdp?.amountUah).toBe(-19228.85);

    const usdTx = res.transactions.find((t) => t.originalCurrency === 'USD');
    expect(usdTx).toBeDefined();
    expect(usdTx?.date).toBe('2026-07-07');
    expect(usdTx?.originalAmount).toBe(-38.78);
    expect(usdTx?.amountUah).toBeCloseTo(-38.78 * 42.0, 2);
    expect(usdTx?.category).toBe('LIVING');

    const otherIncome = res.transactions.find(
      (t) => t.category === 'OTHER_INCOME',
    );
    expect(otherIncome?.amountUah).toBe(150.5);

    const refund = res.transactions.find(
      (t) => t.date === '2026-12-11' && t.amountUah === 500,
    );
    expect(refund?.category).toBe('LIVING');

    // Duplicate same-day identical commissions get distinct sequential IDs
    const commissions = res.transactions.filter((t) => t.amountUah === -2);
    expect(commissions).toHaveLength(2);
    expect(commissions[0]!.id).not.toBe(commissions[1]!.id);
    expect(commissions[0]!.id.endsWith('_0')).toBe(true);
    expect(commissions[1]!.id.endsWith('_1')).toBe(true);

    // Deterministic IDs on re-import
    const res2 = parseUkrsibText(UKRSIB_SAMPLE_PAGES, {
      fxRates: { usdUah: 42.0, eurUah: 45.0 },
    });
    expect(res2.transactions.map((t) => t.id)).toEqual(
      res.transactions.map((t) => t.id),
    );
  });

  it('applies custom keyword rules before built-in rules', () => {
    const res = parseUkrsibText(UKRSIB_SAMPLE_PAGES, {
      fxRates: { usdUah: 42.0, eurUah: 45.0 },
      customRules: [
        { keyword: 'інжур', category: 'SALARY', direction: 'IN' },
      ],
    });
    const injur = res.transactions.find((t) =>
      t.description.toLowerCase().includes('інжур'),
    );
    expect(injur?.category).toBe('SALARY');
  });
});

describe('ICU Trade PDF parser & reconciliation', () => {
  it('parses Sections 2, 4, and 6 accurately', () => {
    const parsed = parseIcuReportText(ICU_SAMPLE_TEXT);

    expect(parsed.reportDate).toBe('2026-12-14');
    expect(parsed.periodFrom).toBe('2026-01-01');
    expect(parsed.periodTo).toBe('2026-12-13');
    expect(parsed.trades).toHaveLength(3);

    expect(parsed.trades[0]).toMatchObject({
      orderNumber: 'ЗМФ-260810-1479',
      operation: 'BUY',
      isin: 'UA4000239081',
      quantity: 100,
      priceUah: 1084.8,
      totalUah: 108480,
      execDate: '2026-08-10',
    });

    expect(parsed.trades[1]).toMatchObject({
      orderNumber: 'ЗМФ-260822-0435',
      quantity: 29,
      priceUah: 1091.26,
      execDate: '2026-08-24',
    });

    expect(parsed.couponPayouts).toHaveLength(1);
    expect(parsed.couponPayouts[0]).toMatchObject({
      date: '2026-08-26',
      amountUah: 10686,
      currency: 'UAH',
    });

    expect(parsed.remainingLimitUah).toBe(59453.41);
  });

  it('deduplicates exact matches, flags price drifts, detects reinvestment, and matches coupons', () => {
    const parsed = parseIcuReportText(ICU_SAMPLE_TEXT);

    const existingPurchases: OvdpPurchase[] = [
      {
        id: 'p1',
        purchaseDate: '2026-08-11', // within +-3 days of 2026-08-10
        isin: 'UA4000239081',
        isReinvestment: false,
        priceUah: 1084.81, // diff 0.01 < 0.02 -> DUPLICATE
        quantity: 100,
        usdRateAtPurchase: 41.2,
      },
      {
        id: 'p2',
        purchaseDate: '2026-08-24',
        isin: 'UA4000239081',
        isReinvestment: false,
        priceUah: 1090.0, // diff 1.26 >= 0.02 -> PRICE_DRIFT
        quantity: 29,
        usdRateAtPurchase: 41.3,
      },
    ];

    const existingIssues: OvdpIssue[] = [
      {
        isin: 'UA4000239081',
        nominalUah: 1000,
        couponUah: 82.2,
        redemptionUah: 1082.2,
        maturityDate: '2027-08-25',
        schedule: [
          { date: '2026-08-26', type: 'COUPON' },
          { date: '2027-08-25', type: 'REDEMPTION' },
        ],
      },
    ];

    const rec = reconcileIcuReport(
      parsed,
      existingPurchases,
      existingIssues,
      [],
    );

    const t1 = rec.trades.find((t) => t.trade.orderNumber === 'ЗМФ-260810-1479');
    const t2 = rec.trades.find((t) => t.trade.orderNumber === 'ЗМФ-260822-0435');
    const t3 = rec.trades.find((t) => t.trade.orderNumber === 'ЗМФ-260826-2325');

    expect(t1?.status).toBe('DUPLICATE');
    expect(t2?.status).toBe('PRICE_DRIFT');
    expect(t3?.status).toBe('NEW');
    // 10 039.70 UAH bought on 2026-08-26 right after 10 686.00 UAH coupon -> auto reinvestment!
    expect(t3?.suggestedReinvestment).toBe(true);

    expect(rec.coupons).toHaveLength(1);
    expect(rec.coupons[0]?.matchedKey).toBe('UA4000239081_2026-08-26');
    expect(rec.coupons[0]?.alreadyConfirmed).toBe(false);
    expect(rec.remainingLimitUah).toBe(59453.41);
  });
});

describe('Monthly budget calculations', () => {
  it('computes free cash accurately with living refund offset and averages', () => {
    const parsed = parseUkrsibText(UKRSIB_SAMPLE_PAGES, {
      fxRates: { usdUah: 42.0, eurUah: 45.0 },
    });
    const series = calcMonthlyBudgetSeries(parsed.transactions);
    const dec = series.find((m) => m.month === '2026-12');
    expect(dec).toBeDefined();
    expect(dec?.salaryUah).toBeCloseTo(116468.79, 2);
    expect(dec?.otherIncomeUah).toBeCloseTo(150.5, 2);
    expect(dec?.eoseliaUah).toBeCloseTo(22137.47, 2);
    expect(dec?.suzukiUah).toBeCloseTo(22000, 2);
    expect(dec?.ovdpInvestedUah).toBeCloseTo(19228.85, 2);
    // Living in Dec: +500 refund - 2 - 2 = +496 net -> livingUah clamped to 0
    expect(dec?.livingUah).toBe(0);
    expect(dec?.freeCashUah).toBeCloseTo(
      116468.79 + 150.5 - 22137.47 - 22000,
      2,
    );

    const avg = averageMonthlySummaries(series, 'AVG');
    expect(avg.totalIncomeUah).toBeGreaterThan(0);
  });
});
