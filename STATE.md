# FinCore State

## Completed Tasks
- **Tasks 1–8**: Domain types, IndexedDB, Google Drive Sync, Market Data, Store, Overview/Portfolio/OVDP/Loans/Simulator UI, Physical Assets, Multi-Currency Loans, 4-Strategy Goal Simulator, PDF Importers (UKRSIB/ICU), Monthly Budget, PWA — verified.
- **Task 9a**: Charts Fix, USD Loan Sanitizer, Partial OVDP Reinvestment & Market Valuation Helpers — verified (`42/42`).
- **Task 9b: UKRSIB Dedup Fix, 1-Step Import Undo, Overview Quick Actions & Advanced Analytics** — verified (`vitest`: 52/52, `npm run build`: 0).

## Key Files & Exports
- `src/types/finance.ts`: `SinkingFundItem`, `AppSettings.sinkingFunds?`, `PreImportSnapshot`, `OvdpPurchase.reinvestedAmountUah?`, `OvdpPayoutOverride.withdrawnUah?`, `PhysicalAsset` market fields.
- `src/utils/ukrsibPdfParser.ts`: `normalizeBankDescription`, `buildBankTransactionBaseKey`, `filterNewBankTransactions`, `findDuplicateBankTransactions` (canonical content fingerprint + per-key occurrence counter `#1..#n`, IBAN/card noise stripping, legacy `ukrsib-*` vs hash dedup).
- `src/db/database.ts`: `META_KEYS.LAST_PRE_IMPORT_SNAPSHOT`, `savePreImportSnapshot`, `getPreImportSnapshot`, `restorePreImportSnapshot`, auto-snapshot in `importFromJson`; `sanitizeUsdLoanPayments`, `sanitizeDatabaseLoanPayments`.
- `src/hooks/useFinanceStore.ts`: `lastPreImportSnapshot`, `recentImportNotice`, `saveUndoSnapshot`, `undoLastImport`, `notifyImportCompleted`, `dismissRecentImportNotice`, `importBankTransactions`, `deduplicateBankTransactions`.
- `src/components/SettingsModal.tsx`, `src/components/IcuImportModal.tsx`, `src/App.tsx`: 1-step «Відкотити останній імпорт (HH:MM)» button in Settings Backup & post-import inline action banner for JSON/UKRSIB/ICU imports.
- `src/utils/budgetCalc.ts` & `src/pages/BudgetPage.tsx`: `calcRunwayMetrics` (`RunwayMetrics`); content-dedup UKRSIB import preview, auto-shown «Видалити дублікати» cleanup button, collapsible Sinking Funds card («Річні витрати (резерв/міс)») w/ «Чесний вільний ресурс».
- `src/pages/OverviewPage.tsx`: Runway pills (**Готівка: X.X міс.** / **Готівка + ОВДП: Y.Y міс.**) on Liquid Capital card; 1-tap «Сплачено» (Loan) & «Отримано / Реінвестувати» (OVDP confirm + pre-filled `OvdpPurchaseModal`) in 60-day events.
- `src/utils/portfolioCalc.ts` & `src/pages/OvdpPage.tsx`: `buildOvdpBondLadder` (`OvdpBondLadderPoint`), exported `OvdpPurchaseModal`/`PurchaseDraft`, Recharts stacked half-year Bond Ladder (`Купони` + `Погашення номіналу`).
- `src/utils/mortgageSimulator.ts` & `src/pages/SimulatorPage.tsx`: `ArbitrageComparison`, `MortgageSimPoint.directPrepayBalanceUah/Usd`, «Арбітраж (ОВДП vs Дострокове)» KPI badge + dashed direct-prepayment chart line.
- `src/utils/__tests__/task9AnalyticsAndUndo.test.ts`: Unit tests for UKRSIB dedup/cleanup, 1-step undo restore, runway, bond ladder, and OVDP-vs-prepayment arbitrage.

## Next Task Readiness
- All Task 9 items verified (`52/52` tests across 6 suites, `npm run build` clean). Note: Node/npx resides at `C:\Program Files\nodejs` if not in default shell PATH.
