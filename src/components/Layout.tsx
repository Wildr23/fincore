import {
  AlertTriangle,
  Briefcase,
  Calculator,
  Cloud,
  CloudAlert,
  CloudOff,
  CreditCard,
  HelpCircle,
  Landmark,
  LayoutDashboard,
  Moon,
  RefreshCw,
  Settings,
  Sun,
  Wallet,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type {
  ConflictResolution,
  SyncConflictPayload,
  SyncSnapshot,
} from '../services/googleDriveSync';
import type { FxRates } from '../types/finance';
import {
  formatDateTime,
  formatRate,
  type DisplayCurrency,
} from '../utils/format';

export type NavTabId =
  | 'overview'
  | 'budget'
  | 'ovdp'
  | 'loans'
  | 'simulator'
  | 'portfolio';

export interface NavItem {
  id: NavTabId;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Огляд', shortLabel: 'Огляд', icon: LayoutDashboard },
  { id: 'budget', label: 'Бюджет', shortLabel: 'Бюджет', icon: Wallet },
  { id: 'ovdp', label: 'ОВДП', shortLabel: 'ОВДП', icon: Landmark },
  { id: 'loans', label: 'Кредити', shortLabel: 'Кредити', icon: CreditCard },
  { id: 'simulator', label: 'Симулятор', shortLabel: 'Симул.', icon: Calculator },
  { id: 'portfolio', label: 'Портфель', shortLabel: 'Портфель', icon: Briefcase },
];

export interface LayoutProps {
  activeTab: NavTabId;
  onSelectTab: (tab: NavTabId) => void;
  displayCurrency: DisplayCurrency;
  onChangeDisplayCurrency: (currency: DisplayCurrency) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  activeRates: FxRates;
  isRefreshingFx: boolean;
  onRefreshFx: () => void;
  syncSnapshot: SyncSnapshot;
  onSyncAction: () => void;
  onResolveConflict: (resolution: ConflictResolution) => Promise<SyncSnapshot>;
  onOpenHelp: () => void;
  onOpenSettings: () => void;
  children: ReactNode;
}

function getSyncPillConfig(snapshot: SyncSnapshot) {
  switch (snapshot.status) {
    case 'synced':
      return {
        label: 'Синхр.',
        title: snapshot.lastSyncedAt
          ? `Синхронізовано: ${formatDateTime(snapshot.lastSyncedAt)}`
          : 'Синхронізовано з Google Drive',
        icon: Cloud,
        classes:
          'bg-emerald-500/10 text-emerald-700 border-emerald-500/30 dark:text-emerald-300 dark:bg-emerald-500/15',
      };
    case 'syncing':
      return {
        label: 'Синхронізація…',
        title: 'Виконується синхронізація з Google Drive',
        icon: RefreshCw,
        spin: true,
        classes:
          'bg-sky-500/10 text-sky-700 border-sky-500/30 dark:text-sky-300 dark:bg-sky-500/15',
      };
    case 'pending':
      return {
        label: snapshot.needsReauth ? 'Увійти' : 'Очікує',
        title: snapshot.needsReauth
          ? 'Необхідно повторно увійти в Google Drive для синхронізації змін'
          : 'Є несинхронізовані локальні зміни. Натисніть для синхронізації.',
        icon: CloudAlert,
        classes:
          'bg-amber-500/10 text-amber-700 border-amber-500/30 dark:text-amber-300 dark:bg-amber-500/15',
      };
    case 'conflict':
      return {
        label: 'Конфлікт',
        title: 'Виявлено конфлікт версій між пристроєм і Google Drive',
        icon: AlertTriangle,
        classes:
          'bg-rose-500/10 text-rose-700 border-rose-500/30 dark:text-rose-300 dark:bg-rose-500/15',
      };
    case 'offline':
      return {
        label: 'Офлайн',
        title: 'Немає з’єднання з мережею',
        icon: CloudOff,
        classes:
          'bg-slate-500/10 text-slate-600 border-slate-400/30 dark:text-slate-300 dark:bg-slate-500/15',
      };
    case 'auth_required':
    default:
      return {
        label: snapshot.isConfigured ? 'Drive' : 'Локально',
        title: snapshot.isConfigured
          ? 'Натисніть, щоб увійти в Google Drive'
          : 'Налаштуйте Google Client ID у Налаштуваннях',
        icon: Cloud,
        classes:
          'bg-slate-500/10 text-slate-700 border-slate-300 dark:text-slate-300 dark:border-slate-700 dark:bg-slate-800/70',
      };
  }
}

function ConflictResolutionModal({
  conflict,
  onResolve,
}: {
  conflict: SyncConflictPayload;
  onResolve: (resolution: ConflictResolution) => Promise<SyncSnapshot>;
}) {
  const [resolving, setResolving] = useState<ConflictResolution | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleResolve = async (resolution: ConflictResolution) => {
    setResolving(resolution);
    setError(null);
    try {
      await onResolve(resolution);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Помилка вирішення конфлікту');
    } finally {
      setResolving(null);
    }
  };

  const countRecords = (data: SyncConflictPayload['localData']) => ({
    fx: data.fxTransactions.length,
    stocks: data.stockTransactions.length,
    ovdp: data.ovdpPurchases.length,
    loans: data.loans.length,
    snapshots: data.netWorthSnapshots.length,
  });

  const localCounts = countRecords(conflict.localData);
  const remoteCounts = countRecords(conflict.remoteData);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="conflict-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-rose-500/30 bg-white p-5 shadow-2xl dark:bg-slate-900">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <h2
              id="conflict-modal-title"
              className="text-lg font-semibold text-slate-900 dark:text-slate-50"
            >
              Конфлікт синхронізації Google Drive
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Дані змінилися одночасно на цьому пристрої та в Google Drive. Оберіть, яку версію зберегти.
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-800/50">
            <div className="text-xs font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
              Локальна версія
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Оновлено: {formatDateTime(conflict.localUpdatedAt)}
            </div>
            <ul className="mt-2.5 space-y-1 text-xs text-slate-700 dark:text-slate-300 tabular-nums">
              <li>Валютні операції: {localCounts.fx}</li>
              <li>Акції / ETF: {localCounts.stocks}</li>
              <li>Купівлі ОВДП: {localCounts.ovdp}</li>
              <li>Кредити: {localCounts.loans}</li>
              <li>Знімки капіталу: {localCounts.snapshots}</li>
            </ul>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-800/50">
            <div className="text-xs font-semibold uppercase tracking-wide text-sky-600 dark:text-sky-400">
              Версія Google Drive
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Змінено: {formatDateTime(conflict.remoteModifiedTime)}
            </div>
            <ul className="mt-2.5 space-y-1 text-xs text-slate-700 dark:text-slate-300 tabular-nums">
              <li>Валютні операції: {remoteCounts.fx}</li>
              <li>Акції / ETF: {remoteCounts.stocks}</li>
              <li>Купівлі ОВДП: {remoteCounts.ovdp}</li>
              <li>Кредити: {remoteCounts.loans}</li>
              <li>Знімки капіталу: {remoteCounts.snapshots}</li>
            </ul>
          </div>
        </div>

        {error && (
          <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={resolving !== null}
            onClick={() => void handleResolve('use_remote')}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            {resolving === 'use_remote'
              ? 'Завантаження…'
              : 'Завантажити з Drive'}
          </button>
          <button
            type="button"
            disabled={resolving !== null}
            onClick={() => void handleResolve('use_local')}
            className="min-h-[44px] rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-500 disabled:opacity-50"
          >
            {resolving === 'use_local'
              ? 'Збереження…'
              : 'Залишити локальні та перезаписати Drive'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function Layout({
  activeTab,
  onSelectTab,
  displayCurrency,
  onChangeDisplayCurrency,
  theme,
  onToggleTheme,
  activeRates,
  isRefreshingFx,
  onRefreshFx,
  syncSnapshot,
  onSyncAction,
  onResolveConflict,
  onOpenHelp,
  onOpenSettings,
  children,
}: LayoutProps) {
  const syncPill = getSyncPillConfig(syncSnapshot);
  const SyncIcon = syncPill.icon;

  return (
    <div className="flex min-h-svh w-full max-w-full overflow-x-clip bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-50">
      {/* Desktop Left Sidebar (>= 768px) */}
      <aside className="hidden md:flex md:w-60 md:shrink-0 md:flex-col md:border-r md:border-slate-200 md:bg-white dark:md:border-slate-800 dark:md:bg-slate-900/90">
        <div className="flex h-16 items-center gap-2.5 border-b border-slate-200 px-5 dark:border-slate-800">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-sm font-bold text-white shadow-sm">
            FC
          </div>
          <div>
            <div className="text-base font-bold leading-tight tracking-tight text-slate-900 dark:text-white">
              FinCore
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Особисті фінанси
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Головна навігація">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                  isActive
                    ? 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onOpenSettings}
            className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100"
          >
            <Settings className="h-5 w-5 shrink-0" />
            <span>Налаштування</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 max-w-full flex-1 flex-col overflow-x-clip">
        {/* Top Header */}
        <header className="sticky top-0 z-30 max-w-full border-b border-slate-200/80 bg-white/90 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-900/90">
          <div className="mx-auto flex min-h-[60px] w-full max-w-6xl min-w-0 items-center justify-between gap-1.5 px-3 py-2 sm:gap-2 sm:px-6">
            {/* Mobile Brand / Active Page Title */}
            <div className="flex min-w-0 items-center gap-2 md:hidden">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-xs font-bold text-white">
                FC
              </div>
              <span className="truncate text-sm font-semibold tracking-tight text-slate-900 dark:text-white">
                {NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? 'FinCore'}
              </span>
            </div>

            {/* Desktop Page Title */}
            <div className="hidden md:block">
              <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
                {NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? 'FinCore'}
              </h1>
            </div>

            {/* Right Controls */}
            <div className="flex shrink-0 items-center gap-1 sm:gap-2">
              {/* Live USD/EUR Rate Pill */}
              <button
                type="button"
                onClick={onRefreshFx}
                disabled={isRefreshingFx}
                title="Оновити курси валют USD / EUR"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100/80 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-200/80 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 tabular-nums"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400 ${
                    isRefreshingFx ? 'animate-spin' : ''
                  }`}
                />
                <span>${formatRate(activeRates.usdUah)}</span>
                <span className="hidden text-slate-400 sm:inline">/</span>
                <span className="hidden sm:inline">
                  €{formatRate(activeRates.eurUah)}
                </span>
              </button>

              {/* Global ₴ / $ Toggle */}
              <div
                className="inline-flex rounded-full border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800"
                role="group"
                aria-label="Валюта відображення"
              >
                <button
                  type="button"
                  onClick={() => onChangeDisplayCurrency('UAH')}
                  className={`min-h-[32px] min-w-[32px] rounded-full px-2 text-xs font-semibold transition ${
                    displayCurrency === 'UAH'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  ₴
                </button>
                <button
                  type="button"
                  onClick={() => onChangeDisplayCurrency('USD')}
                  className={`min-h-[32px] min-w-[32px] rounded-full px-2 text-xs font-semibold transition ${
                    displayCurrency === 'USD'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  $
                </button>
              </div>

              {/* Google Drive Sync Status Pill */}
              <button
                type="button"
                onClick={onSyncAction}
                title={syncPill.title}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition hover:opacity-90 ${syncPill.classes}`}
              >
                <SyncIcon
                  className={`h-3.5 w-3.5 shrink-0 ${
                    syncPill.spin ? 'animate-spin' : ''
                  }`}
                />
                <span className="hidden sm:inline">{syncPill.label}</span>
              </button>

              {/* Theme Toggle */}
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={
                  theme === 'dark'
                    ? 'Увімкнути світлу тему'
                    : 'Увімкнути темну тему'
                }
                title={theme === 'dark' ? 'Світла тема' : 'Темна тема'}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
              >
                {theme === 'dark' ? (
                  <Sun className="h-4 w-4" />
                ) : (
                  <Moon className="h-4 w-4" />
                )}
              </button>

              {/* Help / FAQ Icon */}
              <button
                type="button"
                onClick={onOpenHelp}
                aria-label="Довідка та чеклист"
                title="Довідка та щомісячний чеклист"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
              >
                <HelpCircle className="h-4 w-4" />
              </button>

              {/* Settings Icon */}
              <button
                type="button"
                onClick={onOpenSettings}
                aria-label="Налаштування"
                title="Налаштування"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
              >
                <Settings className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Main Content Area */}
        <main className="mx-auto w-full min-w-0 max-w-6xl flex-1 overflow-x-clip px-3 pb-24 pt-4 sm:px-6 md:pb-8 md:pt-6">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (< 768px, 6 tabs, >=44px touch targets) */}
      <nav
        aria-label="Мобільна навігація"
        className="fixed inset-x-0 bottom-0 z-30 max-w-full overflow-x-clip border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden dark:border-slate-800 dark:bg-slate-900/95"
      >
        <div className="grid w-full grid-cols-6">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition ${
                  isActive
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span className="truncate">{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Conflict Resolution Modal */}
      {syncSnapshot.status === 'conflict' && syncSnapshot.conflict && (
        <ConflictResolutionModal
          conflict={syncSnapshot.conflict}
          onResolve={onResolveConflict}
        />
      )}
    </div>
  );
}
