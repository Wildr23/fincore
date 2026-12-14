# FinCore State

## Completed Tasks
- **Task 1: Domain Types, IndexedDB & Financial Engine** — verified (`vitest`: 7/7, `tsc -b`: 0, `oxlint`: 0).
- **Task 2: Google Drive Sync, Market Data & Store Hook** — verified (`vitest`: 19/19, `tsc --noEmit`: 0, `oxlint`: 0).
- **Task 3: App Shell, Overview, Portfolio & Settings** — verified (`tsc --noEmit`: 0, `oxlint`: 0, `vitest`: 19/19).
- **Task 4: OVDP & Loans Screens** — verified (`tsc --noEmit`: 0, `oxlint`: 0, `vitest`: 19/19).
- **Task 5: Interactive Mortgage Simulator, PWA Config & Build** — verified (`vitest`: 19/19, `oxlint`: 0, `npm run build`: 0, PWA `sw.js` + `manifest.webmanifest` generated).
- **Fix: OAuth Session Persistence & JSON Import Auto-Sync** — verified (`tsc --noEmit`: 0, `vitest`: 22/22).

## Key Files & Exports
- `vite.config.ts`, `index.html`, `public/pwa-icon.svg`: Tailwind v4 + `vite-plugin-pwa` («Капітал» standalone manifest, SVG icon, Workbox precache).
- `src/utils/format.ts`: `DisplayCurrency`, `formatNumber`, `formatMoney`, `formatCompactMoney`, `formatPercent`, `formatRate`, `formatShortDate`, `formatDateTime`, `createId`.
- `src/types/finance.ts`: Domain types (`CurrencyCode`, `FxSource`, `FxRates`, `FxTransaction`, `StockTransaction`, `OvdpIssue`, `OvdpPurchase`, `OvdpPayoutOverride`, `Loan`, `LoanPayment`, `NetWorthSnapshot`, `AppSettings`, `FinCoreData`, `DEFAULT_APP_SETTINGS`).
- `src/db/database.ts`: `FinCoreDB`, `db`, `META_KEYS`, `getMetaValue`, `setMetaValue`, `getAppSettings`, `saveAppSettings`, `exportToJson`, `importFromJson`.
- `src/utils/portfolioCalc.ts`, `src/utils/loanCalc.ts`, `src/utils/mortgageSimulator.ts`: `calcCashSummary`, `calcStockHoldings`, `calcOvdpPortfolio`, `calcLoanSummary`, `getTodayIsoDate`, `simulateMortgage`.
- `src/services/googleDriveSync.ts` & `src/services/marketData.ts`: Drive sync (`googleDriveSync`, `GIS_SESSION_STORAGE_KEY`, `GisSession`, `pushToDrive`, silent refresh & `fincore_gis_session` persistence) + NBU/Monobank FX & stock quotes.
- `src/hooks/useFinanceStore.ts`: `useFinanceStore` (`FinanceStore`, `NetWorthSummary`, auto-sync mutations, `importBackup` w/ pending mark + `pushToDrive`).
- `src/components/Layout.tsx` & `src/components/SettingsModal.tsx`: App shell (`Layout`, `NavTabId`) and settings/backup modal.
- `src/pages/OverviewPage.tsx`, `PortfolioPage.tsx`, `OvdpPage.tsx`, `LoansPage.tsx`: Core dashboard, portfolio, OVDP, and loans tabs.
- `src/pages/SimulatorPage.tsx`: `SimulatorPage` (interactive controls, auto-loan redirect toggle w/ savings badge, KPI strip, Recharts dual-line `₴`/`$` chart w/ Crossing & `2036-10` step-up lines, collapsible sensitivity matrices).
- `src/App.tsx`: All 5 tabs wired (`overview`, `ovdp`, `loans`, `simulator`, `portfolio`).
- `README.md`: Local dev, Google Cloud OAuth Client ID setup, Cloudflare Pages & GitHub Pages deployment.

## Next Task Readiness
- All 5 planned tasks complete and production-ready (`dist/` built cleanly).
- Note: Node/npx resides at `C:\Program Files\nodejs` if not in default shell PATH.
