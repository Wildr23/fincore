import { CheckCircle2, RotateCcw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { HelpModal } from './components/HelpModal';
import { Layout, type NavTabId } from './components/Layout';
import { SettingsModal } from './components/SettingsModal';
import { useFinanceStore } from './hooks/useFinanceStore';
import { BudgetPage } from './pages/BudgetPage';
import { LoansPage } from './pages/LoansPage';
import { OvdpPage } from './pages/OvdpPage';
import { OverviewPage } from './pages/OverviewPage';
import { PortfolioPage } from './pages/PortfolioPage';
import { SimulatorPage } from './pages/SimulatorPage';
import type { DisplayCurrency } from './utils/format';

const THEME_STORAGE_KEY = 'fincore_theme';

function getInitialTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') {
    return 'dark';
  }
  const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
  if (saved === 'light' || saved === 'dark') {
    return saved;
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

export function App() {
  const store = useFinanceStore();
  const [activeTab, setActiveTab] = useState<NavTabId>('overview');
  const [displayCurrency, setDisplayCurrency] = useState<DisplayCurrency>('UAH');
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [isUndoingImport, setIsUndoingImport] = useState(false);

  const formatUndoTime = (iso: string): string => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) {
      return '--:--';
    }
    return d.toLocaleTimeString('uk-UA', {
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const handleBannerUndo = async () => {
    setIsUndoingImport(true);
    try {
      await store.undoLastImport();
    } finally {
      setIsUndoingImport(false);
    }
  };

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.setAttribute('data-theme', theme);
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const handleSyncAction = () => {
    const { syncSnapshot } = store;
    if (!syncSnapshot.isConfigured) {
      setSettingsOpen(true);
      return;
    }
    if (syncSnapshot.status === 'auth_required' || syncSnapshot.needsReauth) {
      void store.reconnectGoogleAndSync();
      return;
    }
    void store.syncNow();
  };

  return (
    <Layout
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      displayCurrency={displayCurrency}
      onChangeDisplayCurrency={setDisplayCurrency}
      theme={theme}
      onToggleTheme={handleToggleTheme}
      activeRates={store.activeRates}
      isRefreshingFx={store.isRefreshingFx}
      onRefreshFx={() => void store.refreshFxRates(true)}
      syncSnapshot={store.syncSnapshot}
      onSyncAction={handleSyncAction}
      onResolveConflict={store.resolveSyncConflict}
      onOpenHelp={() => setHelpOpen(true)}
      onOpenSettings={() => setSettingsOpen(true)}
    >
      {store.isLoading ? (
        <div className="flex min-h-[260px] items-center justify-center text-sm text-slate-500 dark:text-slate-400">
          Завантаження даних…
        </div>
      ) : (
        <>
          {store.recentImportNotice && store.lastPreImportSnapshot && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-900 shadow-xs dark:text-emerald-200">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>
                  <strong>{store.recentImportNotice.reason}:</strong>{' '}
                  {store.recentImportNotice.summary}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isUndoingImport}
                  onClick={() => void handleBannerUndo()}
                  className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-800 transition hover:bg-amber-500/25 disabled:opacity-50 dark:text-amber-200"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>
                    {isUndoingImport
                      ? 'Відкат…'
                      : `Відкотити останній імпорт (${formatUndoTime(store.lastPreImportSnapshot.timestamp)})`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={store.dismissRecentImportNotice}
                  aria-label="Сховати повідомлення"
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {activeTab === 'overview' && (
            <OverviewPage store={store} displayCurrency={displayCurrency} />
          )}
          {activeTab === 'budget' && (
            <BudgetPage
              store={store}
              displayCurrency={displayCurrency}
              onNavigateSimulator={() => setActiveTab('simulator')}
            />
          )}
          {activeTab === 'ovdp' && (
            <OvdpPage store={store} displayCurrency={displayCurrency} />
          )}
          {activeTab === 'loans' && (
            <LoansPage store={store} displayCurrency={displayCurrency} />
          )}
          {activeTab === 'simulator' && (
            <SimulatorPage store={store} displayCurrency={displayCurrency} />
          )}
          {activeTab === 'portfolio' && (
            <PortfolioPage store={store} displayCurrency={displayCurrency} />
          )}
        </>
      )}

      {settingsOpen && (
        <SettingsModal store={store} onClose={() => setSettingsOpen(false)} />
      )}
      {helpOpen && <HelpModal onClose={() => setHelpOpen(false)} />}
    </Layout>
  );
}

export default App;
