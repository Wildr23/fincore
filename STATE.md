# FinCore State

## Completed Tasks
- **Tasks 1–5**: Domain types, IndexedDB, Google Drive Sync, Market Data, Store, Overview/Portfolio/OVDP/Loans/Simulator UI, PWA build — verified.
- **Task 6**: Financial Math Fixes, Dual Mortgage Coverage & USD Breakeven (`$/m²`) — verified.
- **Task 7**: Physical Assets, Multi-Currency Loans & 4-Strategy What-If Goal Simulator — verified.
- **Task 8: Browser PDF Importers (UKRSIBBANK & ICU Trade) + Monthly Cash-Flow («Бюджет»)** — verified (`vitest`: 33/33, `npm run build`: 0).
- **Mobile Polish & Property Cost-Basis Update**: `overflow-x-clip` + `min-w-0 max-w-full` across layout/charts; `PhysicalAsset` historical price/currency & capital gain (`Δ` in `$`/`₴`) — verified (`vitest`: 33/33, `npm run build`: 0).

## Key Files & Exports
- `src/types/finance.ts`: `BankTransaction`, `BankTransactionCategory`, `BankTransactionSource`, `BankCategoryRule`, `AppSettings`, `SimulatorPrefs`, `FinCoreData`, `PhysicalAsset` (w/ `historicalPrice?`, `historicalCurrency?`), `Loan`, `PlannedGoalPrefs`.
- `src/utils/portfolioCalc.ts`: `calcPhysicalAssetsSummary` (`PhysicalAssetValuation` w/ `historicalValueUah/Usd`, `hasHistoricalPrice`, `capitalGainUah/Usd/Pct`; `PhysicalAssetsSummary` w/ totals).
- `src/index.css` & `src/components/Layout.tsx`: `overflow-x: clip`, `min-w-0 max-w-full` mobile overflow protection for viewport, main column, header, nav, and Recharts wrappers.
- `src/pages/PortfolioPage.tsx`: «Майно» tab & modal with `Оціночна вартість`, optional `Ціна купівлі` (`historicalPrice`/`historicalCurrency`), and capital gain/loss (`Δ` in `$` and `₴`).
- `src/db/database.ts`: `FinCoreDB` (Dexie v3 w/ `bankTransactions` & `physicalAssets` stores), `mergeAppSettings`, `exportToJson`, `importFromJson` (defaults `physicalAssets: []`, `bankTransactions: []`).
- `src/utils/pdfExtractor.ts`: `ensurePdfWorker` (`pdfjs-dist` worker `?url`), `extractPdfPagesText` (client-side PDF text extraction).
- `src/utils/ukrsibPdfParser.ts`: `parseUkrsibPdf`, `parseUkrsibText`, `categorizeBankTransaction`, `buildBankTransactionId`, `parseUaNumber`, `dmyToIsoDate`.
- `src/utils/icuPdfParser.ts`: `parseIcuReportPdf`, `parseIcuReportText`, `reconcileIcuReport` (Sections 2, 4, 6 + dedup + price-drift + reinvestment detection).
- `src/utils/budgetCalc.ts`: `calcMonthSummary`, `calcMonthlyBudgetSeries`, `averageMonthlySummaries`, `BANK_CATEGORY_META`, `ALL_BANK_CATEGORIES`.
- `src/hooks/useFinanceStore.ts`: `useFinanceStore` (`bankTransactions`, `saveBankTransaction`, `bulkSaveBankTransactions`, `deleteBankTransaction`, `bulkSaveOvdpPurchases`, `bulkSaveOvdpPayoutOverrides`, `physicalAssets`, `netWorthSummary`).
- `src/pages/BudgetPage.tsx`: Monthly Cash-Flow «Бюджет» tab, UKRSIB PDF dry-run import modal, «Чи вистачає ЗП?» traffic-light card, one-click push to Simulator, Recharts trend chart, transaction table w/ 1-tap category switcher & custom keyword rules.
- `src/components/IcuImportModal.tsx`: ICU Trade PDF dry-run preview (new trades w/ reinvestment toggle, optional price reconciliation, Section 4 coupon confirm, Section 6 limit).
- `src/components/HelpModal.tsx`: Monthly routines checklist modal (`?` button in `Layout.tsx` header).
- `src/pages/OvdpPage.tsx`: Header bar w/ **Ліміт ICU** pill badge & **Імпорт PDF-звіту ICU** button.
- `src/pages/SimulatorPage.tsx`: Reads persisted `simulatorPrefs.monthlyContributionUah`.
- `src/utils/__tests__/pdfParsers.test.ts`: Unit tests for UKRSIB parser, ICU parser/reconciliation, and budget cash-flow calculations.

## Next Task Readiness
- Task 8 complete and verified. Note: Node/npx resides at `C:\Program Files\nodejs` if not in default shell PATH.
