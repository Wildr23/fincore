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
