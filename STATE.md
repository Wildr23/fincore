# FinCore State

## Completed Tasks
- **Tasks 1–7**: Domain types, IndexedDB, Google Drive Sync, Market Data, Store, Overview/Portfolio/OVDP/Loans/Simulator UI, Physical Assets, Multi-Currency Loans, 4-Strategy Goal Simulator, PWA — verified.
- **Task 8**: Browser PDF Importers (UKRSIBBANK & ICU Trade) + Monthly Cash-Flow («Бюджет») + Mobile Overflow & Property Cost-Basis — verified.
- **Task 9: Charts Fix, USD Loan Sanitizer, Partial OVDP Reinvestment & Market Valuation Helpers** — verified (`vitest`: 42/42, `npm run build`: 0).

## Key Files & Exports
- `src/index.css` & `src/pages/OverviewPage.tsx`: Removed `.recharts-wrapper` from `max-width: 100%` (fixes blank Recharts charts); 1-point snapshot dot + trend-line hint.
- `src/components/Layout.tsx`: Single Settings button in top header (removed duplicate desktop sidebar footer button).
- `src/types/finance.ts`: `OvdpPurchase.reinvestedAmountUah?`, `OvdpPayoutOverride.withdrawnUah?`, `PhysicalAsset` market fields (`city?`, `pricePerSqmUsd?`, `carMake?`, `carModel?`, `carYear?`, `mileageKm?`, `valuationUpdatedAt?`).
- `src/db/database.ts` & `src/hooks/useFinanceStore.ts`: `sanitizeUsdLoanPayments`, `sanitizeDatabaseLoanPayments` (idempotent USD loan UAH-payment fixer on `importFromJson` + DB load).
- `src/pages/LoansPage.tsx`: USD loan progress shows `₴ ($)` paid totals; closed-loan (`unpaidCount === 0`) summary card w/ total `₴`/`$` paid and weighted-avg repayment FX rate.
- `src/utils/portfolioCalc.ts`: `splitOvdpPurchaseFunding` (`OWN`/`MIXED`/`REINVEST`), `OvdpPortfolioSummary.withdrawnPayoutsUah`, `availableReinvestPoolUah`, `OvdpPayoutRow.withdrawnUah`.
- `src/pages/OvdpPage.tsx`: 3-way funding switcher (`Власні кошти` | `Частково (мікс)` | `Реінвестування`), live uninvested pool pill + 1-click «Використати залишок», linked own/reinvest inputs, mixed badges, `OvdpPayoutConfirmModal` w/ `withdrawnUah`.
- `src/utils/icuPdfParser.ts` & `src/components/IcuImportModal.tsx`: Parses all Section 4 cash rows (`DEPOSIT`/`COUPON`/`WITHDRAWAL`), 2-bucket chronological cash ledger, editable `reinvestedAmountUah` per new trade, historical funding-split reconciliation toggle.
- `src/utils/assetValuation.ts` & `src/pages/PortfolioPage.tsx`: `LUN_CITY_BENCHMARKS`, `findLunCityBenchmark`, `calcRealEstateValueFromSqm`, `calcPricePerSqmUsd`, `calcIndicativeDepreciatedValue`, `buildLunStatUrl`, `buildAutoRiaUrl`; LUN/AUTO.RIA modal helpers, `valuationUpdatedAt` auto-tracking, quick «Оновити ціну» & external links on cards.
- `src/utils/__tests__/fixesAndValuation.test.ts`: Unit tests for USD loan sanitizer, partial OVDP reinvestment + pool, ICU 2-bucket ledger, LUN/AUTO.RIA helpers.
- `b:\Finance\fincore_data_v5.json`: Fixed `apt19-01`..`apt19-17` to native USD (`$25 900` / `714 062 ₴`), exact `reinvestedAmountUah` on 7 mixed OVDP purchases, `withdrawnUah: 646.3` (`511 459.08 ₴` own, `43 367.35 ₴` reinv., `0.00 ₴` pool).

## Next Task Readiness
- All 5 bug fixes/improvements verified (`42/42` tests, `npm run build` clean). Note: Node/npx resides at `C:\Program Files\nodejs` if not in default shell PATH.
