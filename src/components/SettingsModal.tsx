import {
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  Download,
  LogIn,
  LogOut,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import { useRef, useState, type ChangeEvent } from 'react';
import type { FinanceStore } from '../hooks/useFinanceStore';
import type { FinCoreData, FxSource } from '../types/finance';
import { formatDateTime } from '../utils/format';

export interface SettingsModalProps {
  store: FinanceStore;
  onClose: () => void;
}

const FX_SOURCES: Array<{ id: FxSource; label: string }> = [
  { id: 'NBU', label: 'НБУ' },
  { id: 'MONO', label: 'Monobank' },
  { id: 'MANUAL', label: 'Вручну' },
];

function isValidFinCoreData(raw: unknown): raw is FinCoreData {
  if (!raw || typeof raw !== 'object') {
    return false;
  }
  const obj = raw as Record<string, unknown>;
  return (
    Array.isArray(obj.fxTransactions) &&
    Array.isArray(obj.stockTransactions) &&
    Array.isArray(obj.ovdpIssues) &&
    Array.isArray(obj.ovdpPurchases) &&
    Array.isArray(obj.loans) &&
    Array.isArray(obj.loanPayments)
  );
}

export function SettingsModal({ store, onClose }: SettingsModalProps) {
  const {
    settings,
    syncSnapshot,
    updateSettings,
    signInGoogle,
    signOutGoogle,
    forcePullGoogle,
    forcePushGoogle,
    exportBackup,
    importBackup,
    lastPreImportSnapshot,
    undoLastImport,
  } = store;

  const [googleClientId, setGoogleClientId] = useState(settings.googleClientId);
  const [activeFxSource, setActiveFxSource] = useState<FxSource>(
    settings.activeFxSource === 'PRIVAT' ? 'NBU' : settings.activeFxSource,
  );
  const [manualUsdRate, setManualUsdRate] = useState(String(settings.manualUsdRate));
  const [manualEurRate, setManualEurRate] = useState(String(settings.manualEurRate));
  const [ovdpSpread, setOvdpSpread] = useState(String(settings.ovdpSpread));
  const [finnhubKey, setFinnhubKey] = useState(settings.finnhubKey);

  const [savingSettings, setSavingSettings] = useState(false);
  const [driveBusy, setDriveBusy] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // JSON Import preview state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importPreview, setImportPreview] = useState<{
    fileName: string;
    data: FinCoreData;
  } | null>(null);
  const [importing, setImporting] = useState(false);
  const [undoing, setUndoing] = useState(false);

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

  const handleUndoLastImport = async () => {
    setUndoing(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const ok = await undoLastImport();
      if (ok) {
        setStatusMsg('Останній імпорт відкочено. Дані відновлено.');
      } else {
        setErrorMsg('Знімок для відкату не знайдено.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Помилка відкату імпорту');
    } finally {
      setUndoing(false);
    }
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const parsedUsd = Number(manualUsdRate.replace(',', '.'));
      const parsedEur = Number(manualEurRate.replace(',', '.'));
      const parsedSpread = Number(ovdpSpread.replace(',', '.'));

      await updateSettings({
        googleClientId: googleClientId.trim(),
        activeFxSource,
        manualUsdRate:
          Number.isFinite(parsedUsd) && parsedUsd > 0
            ? parsedUsd
            : settings.manualUsdRate,
        manualEurRate:
          Number.isFinite(parsedEur) && parsedEur > 0
            ? parsedEur
            : settings.manualEurRate,
        ovdpSpread: Number.isFinite(parsedSpread) ? parsedSpread : 0,
        finnhubKey: finnhubKey.trim(),
      });
      setStatusMsg('Налаштування збережено.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Помилка збереження');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDriveSignIn = async () => {
    setDriveBusy('signin');
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      if (googleClientId.trim() !== settings.googleClientId) {
        await updateSettings({ googleClientId: googleClientId.trim() });
      }
      await signInGoogle('select_account');
      setStatusMsg('Успішний вхід у Google Drive.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Не вдалося увійти в Google Drive',
      );
    } finally {
      setDriveBusy(null);
    }
  };

  const handleDriveSignOut = async () => {
    setDriveBusy('signout');
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await signOutGoogle();
      setStatusMsg('Вихід із Google Drive виконано.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Помилка виходу');
    } finally {
      setDriveBusy(null);
    }
  };

  const handleForcePull = async () => {
    setDriveBusy('pull');
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const snap = await forcePullGoogle();
      if (snap.error) {
        setErrorMsg(snap.error);
      } else {
        setStatusMsg('Дані примусово завантажено з Google Drive.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Помилка завантаження');
    } finally {
      setDriveBusy(null);
    }
  };

  const handleForcePush = async () => {
    setDriveBusy('push');
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const snap = await forcePushGoogle();
      if (snap.error) {
        setErrorMsg(snap.error);
      } else {
        setStatusMsg('Локальні дані примусово відправлено в Google Drive.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Помилка відправки');
    } finally {
      setDriveBusy(null);
    }
  };

  const handleExportJson = async () => {
    setErrorMsg(null);
    try {
      const backup = await exportBackup();
      const blob = new Blob([JSON.stringify(backup, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `fincore_data_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setStatusMsg('Резервну копію JSON експортовано.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Помилка експорту JSON');
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    setStatusMsg(null);
    const file = e.target.files?.[0];
    if (!file) {
      return;
    }
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      if (!isValidFinCoreData(parsed)) {
        setErrorMsg(
          'Невірний формат файлу. Очікується резервна копія FinCore JSON.',
        );
        return;
      }
      setImportPreview({ fileName: file.name, data: parsed });
    } catch {
      setErrorMsg('Не вдалося прочитати JSON-файл.');
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview) {
      return;
    }
    setImporting(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await importBackup(importPreview.data);
      setImportPreview(null);
      setStatusMsg('Дані успішно імпортовано в локальну базу.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Помилка імпорту даних');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="flex max-h-[90svh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h2
            id="settings-modal-title"
            className="text-lg font-semibold text-slate-900 dark:text-white"
          >
            Налаштування
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрити налаштування"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          {statusMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{statusMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          {/* Section 1: Google Drive Sync */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <Cloud className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <span>Синхронізація Google Drive</span>
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {syncSnapshot.isSignedIn ? 'Підключено' : 'Не підключено'}
              </span>
            </div>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Google OAuth Client ID
              </span>
              <input
                type="text"
                value={googleClientId}
                onChange={(e) => setGoogleClientId(e.target.value)}
                placeholder="xxxxx.apps.googleusercontent.com"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </label>

            {syncSnapshot.lastSyncedAt && (
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Остання синхронізація: {formatDateTime(syncSnapshot.lastSyncedAt)}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {!syncSnapshot.isSignedIn ? (
                <button
                  type="button"
                  disabled={driveBusy !== null}
                  onClick={() => void handleDriveSignIn()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                >
                  <LogIn className="h-4 w-4" />
                  <span>{driveBusy === 'signin' ? 'Вхід…' : 'Увійти в Google'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={driveBusy !== null}
                  onClick={() => void handleDriveSignOut()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Вийти</span>
                </button>
              )}

              <button
                type="button"
                disabled={!syncSnapshot.isSignedIn || driveBusy !== null}
                onClick={() => void handleForcePull()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <CloudDownload className="h-4 w-4" />
                <span>
                  {driveBusy === 'pull' ? 'Завантаження…' : 'Force Pull'}
                </span>
              </button>

              <button
                type="button"
                disabled={!syncSnapshot.isSignedIn || driveBusy !== null}
                onClick={() => void handleForcePush()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <CloudUpload className="h-4 w-4" />
                <span>
                  {driveBusy === 'push' ? 'Відправка…' : 'Force Push'}
                </span>
              </button>
            </div>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Section 2: Market Rates & API Keys */}
          <section className="space-y-3.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Курси валют та ринкові дані
            </h3>

            <div>
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Джерело курсів USD / EUR
              </span>
              <div className="mt-1.5 grid grid-cols-3 gap-2">
                {FX_SOURCES.map((src) => (
                  <button
                    key={src.id}
                    type="button"
                    onClick={() => setActiveFxSource(src.id)}
                    className={`min-h-[40px] rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      activeFxSource === src.id
                        ? 'border-emerald-500 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {src.label}
                  </button>
                ))}
              </div>
            </div>

            {activeFxSource === 'MANUAL' && (
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Ручний курс USD (₴)
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    value={manualUsdRate}
                    onChange={(e) => setManualUsdRate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Ручний курс EUR (₴)
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    value={manualEurRate}
                    onChange={(e) => setManualEurRate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
                  />
                </label>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Спред ОВДП (₴ до курсу USD)
                </span>
                <input
                  type="number"
                  step="0.05"
                  value={ovdpSpread}
                  onChange={(e) => setOvdpSpread(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white tabular-nums"
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Finnhub API Key (опційно)
                </span>
                <input
                  type="password"
                  value={finnhubKey}
                  onChange={(e) => setFinnhubKey(e.target.value)}
                  placeholder="Резервний ключ котирувань"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </label>
            </div>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Section 3: JSON Import / Export */}
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Резервне копіювання (JSON)
            </h3>

            <div className="flex flex-wrap gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <Upload className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <span>Імпорт JSON</span>
              </button>

              <button
                type="button"
                onClick={() => void handleExportJson()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <Download className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <span>Експорт JSON</span>
              </button>

              {lastPreImportSnapshot && (
                <button
                  type="button"
                  disabled={undoing || importing}
                  onClick={() => void handleUndoLastImport()}
                  title={`Відкотити: ${lastPreImportSnapshot.reason} (${formatDateTime(lastPreImportSnapshot.timestamp)})`}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-800 transition hover:bg-amber-500/20 disabled:opacity-50 dark:text-amber-300"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>
                    {undoing
                      ? 'Відкат…'
                      : `Відкотити останній імпорт (${formatUndoTime(lastPreImportSnapshot.timestamp)})`}
                  </span>
                </button>
              )}
            </div>

            {/* Import Preview Summary */}
            {importPreview && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
                <div className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                  Попередній перегляд: {importPreview.fileName}
                </div>
                <div className="mt-1 text-[11px] text-amber-700/90 dark:text-amber-300/80">
                  Експортовано: {formatDateTime(importPreview.data.exportedAt)}
                </div>
                <ul className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-slate-700 dark:text-slate-200 tabular-nums">
                  <li>
                    Валютні операції: {importPreview.data.fxTransactions.length}
                  </li>
                  <li>
                    Акції / ETF: {importPreview.data.stockTransactions.length}
                  </li>
                  <li>Випуски ОВДП: {importPreview.data.ovdpIssues.length}</li>
                  <li>Купівлі ОВДП: {importPreview.data.ovdpPurchases.length}</li>
                  <li>Кредити: {importPreview.data.loans.length}</li>
                  <li>
                    Платежі по кредитах: {importPreview.data.loanPayments.length}
                  </li>
                  <li>
                    Знімки капіталу:{' '}
                    {importPreview.data.netWorthSnapshots?.length ?? 0}
                  </li>
                </ul>

                <div className="mt-3 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => setImportPreview(null)}
                    className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    Скасувати
                  </button>
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => void handleConfirmImport()}
                    className="min-h-[38px] rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-60"
                  >
                    {importing
                      ? 'Імпортування…'
                      : 'Підтвердити імпорт (замінить поточні дані)'}
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Закрити
          </button>
          <button
            type="button"
            disabled={savingSettings}
            onClick={() => void handleSaveSettings()}
            className="min-h-[42px] rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-60"
          >
            {savingSettings ? 'Збереження…' : 'Зберегти зміни'}
          </button>
        </div>
      </div>
    </div>
  );
}
