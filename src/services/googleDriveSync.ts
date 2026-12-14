import {
  db,
  exportToJson,
  getAppSettings,
  getMetaValue,
  importFromJson,
  META_KEYS,
  setMetaValue,
  type FinCoreDB,
} from '../db/database';
import type { AppSettings, FinCoreData } from '../types/finance';

export const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
export const GIS_SESSION_STORAGE_KEY = 'fincore_gis_session';
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const DRIVE_FOLDER_NAME = 'FinCore';
export const DRIVE_FILE_NAME = 'fincore_data.json';
export const AUTO_SYNC_DEBOUNCE_MS = 2000;

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const TOKEN_EXPIRY_SAFETY_SEC = 60;
const FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';

export interface GisSession {
  accessToken: string;
  expiresAt: number;
  userHint: string | null;
}

export interface SessionStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type SyncStatus =
  | 'synced'
  | 'pending'
  | 'syncing'
  | 'offline'
  | 'auth_required'
  | 'conflict';

export type ConflictResolution = 'use_local' | 'use_remote';

export interface SyncConflictPayload {
  localData: FinCoreData;
  remoteData: FinCoreData;
  localUpdatedAt: string | null;
  remoteModifiedTime: string;
  lastSyncedModifiedTime: string | null;
}

export interface PersistedSyncMeta {
  folderId: string | null;
  fileId: string | null;
  lastSyncedModifiedTime: string | null;
  lastSyncedAt: string | null;
  hasPendingLocalChanges: boolean;
  localUpdatedAt: string | null;
  lastError: string | null;
}

export interface SyncSnapshot {
  status: SyncStatus;
  isSignedIn: boolean;
  needsReauth: boolean;
  tokenExpiresAt: number | null;
  lastSyncedAt: string | null;
  lastSyncedModifiedTime: string | null;
  hasPendingLocalChanges: boolean;
  conflict: SyncConflictPayload | null;
  error: string | null;
  fileId: string | null;
  folderId: string | null;
  isConfigured: boolean;
}

export interface SyncStorageAdapter {
  getSyncMeta(): Promise<PersistedSyncMeta | undefined>;
  setSyncMeta(meta: PersistedSyncMeta): Promise<void>;
  getSettings(): Promise<AppSettings>;
  exportLocalData(): Promise<FinCoreData>;
  importRemoteData(data: FinCoreData): Promise<void>;
}

export interface GoogleDriveSyncOptions {
  storage?: SyncStorageAdapter;
  sessionStorage?: SessionStorageAdapter | null;
  fetchFn?: typeof globalThis.fetch;
  nowFn?: () => number;
  isOnlineFn?: () => boolean;
  debounceMs?: number;
  loadGisFn?: () => Promise<void>;
}

interface GoogleOAuth2TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
  email?: string;
}

interface GoogleTokenClient {
  requestAccessToken(overrideConfig?: {
    prompt?: string;
    login_hint?: string;
    hint?: string;
  }): void;
}

interface GoogleOAuth2Namespace {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    callback: (response: GoogleOAuth2TokenResponse) => void;
    error_callback?: (error: { type?: string; message?: string }) => void;
  }): GoogleTokenClient;
  revoke?(token: string, done?: () => void): void;
}

interface WindowWithGoogle {
  google?: {
    accounts?: {
      oauth2?: GoogleOAuth2Namespace;
    };
  };
}

interface DriveFileMetadata {
  id: string;
  name?: string;
  modifiedTime: string;
  trashed?: boolean;
}

export class DriveAuthError extends Error {
  readonly status: number;

  constructor(message = 'Google Drive authentication expired or invalid.', status = 401) {
    super(message);
    this.name = 'DriveAuthError';
    this.status = status;
  }
}

export class DriveApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
  }
}

const DEFAULT_PERSISTED_META: PersistedSyncMeta = {
  folderId: null,
  fileId: null,
  lastSyncedModifiedTime: null,
  lastSyncedAt: null,
  hasPendingLocalChanges: false,
  localUpdatedAt: null,
  lastError: null,
};

export function createDexieSyncStorage(database: FinCoreDB = db): SyncStorageAdapter {
  return {
    getSyncMeta: () => getMetaValue<PersistedSyncMeta>(META_KEYS.SYNC_STATE, database),
    setSyncMeta: (meta) => setMetaValue(META_KEYS.SYNC_STATE, meta, database),
    getSettings: () => getAppSettings(database),
    exportLocalData: () => exportToJson(database),
    importRemoteData: (data) => importFromJson(data, database),
  };
}

export function resolveGoogleClientId(
  settings?: Pick<AppSettings, 'googleClientId'>,
): string {
  const fromSettings = settings?.googleClientId?.trim() ?? '';
  if (fromSettings) {
    return fromSettings;
  }
  const envClientId = (
    import.meta as { env?: Record<string, string | undefined> }
  ).env?.VITE_GOOGLE_CLIENT_ID;
  return envClientId?.trim() ?? '';
}

let gisLoadPromise: Promise<void> | null = null;

export function loadGisScript(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(
      new Error('Google Identity Services requires a browser environment.'),
    );
  }

  const win = window as unknown as WindowWithGoogle;
  if (win.google?.accounts?.oauth2) {
    return Promise.resolve();
  }

  if (gisLoadPromise) {
    return gisLoadPromise;
  }

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GIS_SCRIPT_URL}"]`,
    );

    const handleLoad = () => {
      if ((window as unknown as WindowWithGoogle).google?.accounts?.oauth2) {
        resolve();
      } else {
        gisLoadPromise = null;
        reject(new Error('Google Identity Services loaded without oauth2 namespace.'));
      }
    };

    const handleError = () => {
      gisLoadPromise = null;
      reject(new Error('Failed to load Google Identity Services script.'));
    };

    if (existing) {
      existing.addEventListener('load', handleLoad, { once: true });
      existing.addEventListener('error', handleError, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.addEventListener('load', handleLoad, { once: true });
    script.addEventListener('error', handleError, { once: true });
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

function defaultIsOnline(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean') {
    return true;
  }
  return navigator.onLine;
}

function getDefaultSessionStorage(): SessionStorageAdapter | null {
  if (typeof window === 'undefined' || !('localStorage' in window)) {
    return null;
  }
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export class GoogleDriveSyncService {
  private readonly storage: SyncStorageAdapter;
  private readonly sessionStorage: SessionStorageAdapter | null;
  private readonly fetchFn: typeof globalThis.fetch;
  private readonly nowFn: () => number;
  private readonly isOnlineFn: () => boolean;
  private readonly debounceMs: number;
  private readonly loadGisFn: () => Promise<void>;

  private accessToken: string | null = null;
  private tokenExpiresAt: number | null = null;
  private userHint: string | null = null;
  private needsReauth = false;
  private isConfigured = false;
  private meta: PersistedSyncMeta = { ...DEFAULT_PERSISTED_META };
  private conflict: SyncConflictPayload | null = null;
  private initialized = false;
  private initPromise: Promise<SyncSnapshot> | null = null;
  private syncInFlight: Promise<SyncSnapshot> | null = null;
  private debounceTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  private listeners = new Set<() => void>();
  private onlineHandler: (() => void) | null = null;
  private offlineHandler: (() => void) | null = null;
  private snapshot: SyncSnapshot;

  constructor(options: GoogleDriveSyncOptions = {}) {
    this.storage = options.storage ?? createDexieSyncStorage();
    this.sessionStorage =
      options.sessionStorage !== undefined
        ? options.sessionStorage
        : getDefaultSessionStorage();
    this.fetchFn = options.fetchFn ?? ((...args) => globalThis.fetch(...args));
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.isOnlineFn = options.isOnlineFn ?? defaultIsOnline;
    this.debounceMs = options.debounceMs ?? AUTO_SYNC_DEBOUNCE_MS;
    this.loadGisFn = options.loadGisFn ?? loadGisScript;
    this.snapshot = this.buildSnapshot('auth_required');
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): SyncSnapshot => this.snapshot;

  async init(): Promise<SyncSnapshot> {
    if (this.initialized) {
      return this.snapshot;
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = (async () => {
      const [storedMeta, settings] = await Promise.all([
        this.storage.getSyncMeta(),
        this.storage.getSettings(),
      ]);

      this.meta = {
        ...DEFAULT_PERSISTED_META,
        ...(storedMeta ?? {}),
      };
      this.isConfigured = resolveGoogleClientId(settings).length > 0;
      this.attachNetworkListeners();

      let shouldBackgroundSync = false;
      let shouldSilentRefresh = false;

      if (!this.accessToken) {
        const savedSession = this.readPersistedSession();
        if (savedSession) {
          this.userHint = savedSession.userHint;
          if (this.nowFn() < savedSession.expiresAt) {
            this.accessToken = savedSession.accessToken;
            this.tokenExpiresAt = savedSession.expiresAt;
            this.needsReauth = false;
            shouldBackgroundSync = this.isOnlineFn();
          } else {
            this.accessToken = null;
            this.tokenExpiresAt = null;
            if (savedSession.userHint && this.isConfigured && this.isOnlineFn()) {
              shouldSilentRefresh = true;
            }
          }
        }
      }

      this.initialized = true;
      this.updateSnapshot(this.computeIdleStatus());

      if (shouldBackgroundSync) {
        void this.syncNow();
      } else if (shouldSilentRefresh) {
        void this.attemptSilentRefreshAndSync();
      }

      return this.snapshot;
    })();

    try {
      return await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  dispose(): void {
    if (this.debounceTimer !== null) {
      globalThis.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (typeof window !== 'undefined') {
      if (this.onlineHandler) {
        window.removeEventListener('online', this.onlineHandler);
        this.onlineHandler = null;
      }
      if (this.offlineHandler) {
        window.removeEventListener('offline', this.offlineHandler);
        this.offlineHandler = null;
      }
    }
  }

  setAccessToken(token: string | null, expiresInSec = 3600, userHint?: string | null): void {
    if (!token) {
      this.accessToken = null;
      this.tokenExpiresAt = null;
      this.clearPersistedSession();
      this.updateSnapshot(this.computeIdleStatus());
      return;
    }
    const expiresAt = this.nowFn() + (expiresInSec - TOKEN_EXPIRY_SAFETY_SEC) * 1000;
    this.accessToken = token;
    this.tokenExpiresAt = expiresAt;
    if (userHint !== undefined) {
      this.userHint = userHint;
    }
    this.needsReauth = false;
    this.writePersistedSession({
      accessToken: token,
      expiresAt,
      userHint: this.userHint,
    });
    this.updateSnapshot(this.computeIdleStatus());
  }

  async refreshConfiguration(): Promise<void> {
    const settings = await this.storage.getSettings();
    const configured = resolveGoogleClientId(settings).length > 0;
    if (configured !== this.isConfigured) {
      this.isConfigured = configured;
      this.updateSnapshot(this.snapshot.status);
    }
  }

  async signIn(options?: {
    prompt?: '' | 'consent' | 'select_account';
    clientId?: string;
    loginHint?: string;
  }): Promise<string> {
    await this.init();
    const settings = await this.storage.getSettings();
    const clientId = options?.clientId?.trim() || resolveGoogleClientId(settings);
    this.isConfigured = clientId.length > 0;

    if (!clientId) {
      const msg =
        'Google Client ID не налаштовано (вкажіть VITE_GOOGLE_CLIENT_ID або в Налаштуваннях).';
      await this.persistMeta({ lastError: msg });
      this.updateSnapshot(this.computeIdleStatus());
      throw new Error(msg);
    }

    const hint = options?.loginHint?.trim() || this.userHint;
    let token: string;

    if (hint && !this.getValidAccessToken() && options?.prompt !== 'consent') {
      try {
        token = await this.requestGisToken(clientId, {
          prompt: '',
          login_hint: hint,
        });
      } catch {
        token = await this.requestGisToken(clientId, {
          prompt: options?.prompt || 'select_account',
          login_hint: hint,
        });
      }
    } else {
      token = await this.requestGisToken(clientId, {
        prompt: options?.prompt ?? '',
        ...(hint ? { login_hint: hint } : {}),
      });
    }

    await this.persistMeta({ lastError: null });
    this.updateSnapshot(this.computeIdleStatus());
    return token;
  }

  async reconnectAndSync(options?: {
    prompt?: '' | 'consent' | 'select_account';
    clientId?: string;
  }): Promise<SyncSnapshot> {
    await this.signIn({ prompt: '', ...options });
    return this.syncNow();
  }

  async signOut(): Promise<SyncSnapshot> {
    await this.init();
    const token = this.accessToken;
    this.accessToken = null;
    this.tokenExpiresAt = null;
    this.userHint = null;
    this.needsReauth = false;
    this.clearPersistedSession();

    if (token && typeof window !== 'undefined') {
      const oauth2 = (window as unknown as WindowWithGoogle).google?.accounts?.oauth2;
      oauth2?.revoke?.(token);
    }

    if (this.debounceTimer !== null) {
      globalThis.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    this.updateSnapshot(this.computeIdleStatus());
    return this.snapshot;
  }

  async markLocalChange(autoSync = true): Promise<SyncSnapshot> {
    await this.init();
    const localUpdatedAt = new Date(this.nowFn()).toISOString();
    await this.persistMeta({
      hasPendingLocalChanges: true,
      localUpdatedAt,
      lastError: null,
    });

    if (this.conflict) {
      this.conflict = null;
    }

    this.updateSnapshot(this.isOnlineFn() ? 'pending' : 'offline');

    if (autoSync) {
      this.scheduleAutoSync(this.debounceMs);
    }

    return this.snapshot;
  }

  scheduleAutoSync(delayMs = this.debounceMs): void {
    if (this.debounceTimer !== null) {
      globalThis.clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = globalThis.setTimeout(() => {
      this.debounceTimer = null;
      void this.syncNow();
    }, delayMs);
  }

  async syncNow(): Promise<SyncSnapshot> {
    await this.init();

    if (this.debounceTimer !== null) {
      globalThis.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    if (this.syncInFlight) {
      return this.syncInFlight;
    }

    this.syncInFlight = this.performSync();
    try {
      return await this.syncInFlight;
    } finally {
      this.syncInFlight = null;
    }
  }

  async resolveConflict(resolution: ConflictResolution): Promise<SyncSnapshot> {
    await this.init();
    const activeConflict = this.conflict;
    if (!activeConflict) {
      return this.snapshot;
    }

    if (resolution === 'use_remote') {
      await this.storage.importRemoteData(activeConflict.remoteData);
      this.conflict = null;
      await this.persistMeta({
        lastSyncedModifiedTime: activeConflict.remoteModifiedTime,
        lastSyncedAt: new Date(this.nowFn()).toISOString(),
        hasPendingLocalChanges: false,
        lastError: null,
      });
      this.updateSnapshot('synced');
      return this.snapshot;
    }

    // resolution === 'use_local'
    if (!this.isOnlineFn()) {
      this.updateSnapshot('offline');
      return this.snapshot;
    }

    const token = this.getValidAccessToken();
    if (!token) {
      this.needsReauth = true;
      this.updateSnapshot('pending');
      return this.snapshot;
    }

    if (!this.meta.fileId) {
      throw new Error('Cannot resolve conflict: missing remote fileId.');
    }

    this.updateSnapshot('syncing');
    try {
      const localData = await this.storage.exportLocalData();
      const updated = await this.patchDataFile(token, this.meta.fileId, localData);
      this.conflict = null;
      await this.persistMeta({
        lastSyncedModifiedTime: updated.modifiedTime,
        lastSyncedAt: new Date(this.nowFn()).toISOString(),
        hasPendingLocalChanges: false,
        lastError: null,
      });
      this.updateSnapshot('synced');
      return this.snapshot;
    } catch (err) {
      return this.handleSyncError(err);
    }
  }

  async forcePull(): Promise<SyncSnapshot> {
    await this.init();
    if (!this.isOnlineFn()) {
      this.updateSnapshot('offline');
      return this.snapshot;
    }

    const token = this.getValidAccessToken();
    if (!token) {
      this.needsReauth = true;
      this.updateSnapshot(this.meta.hasPendingLocalChanges ? 'pending' : 'auth_required');
      return this.snapshot;
    }

    this.updateSnapshot('syncing');
    try {
      const { folderId, remoteFile } = await this.locateRemoteFile(token);
      if (!remoteFile) {
        await this.persistMeta({
          folderId,
          lastError: 'Файл резервної копії на Google Drive не знайдено.',
        });
        this.updateSnapshot(this.meta.hasPendingLocalChanges ? 'pending' : 'synced');
        return this.snapshot;
      }

      const remoteData = await this.downloadDataFile(token, remoteFile.id);
      await this.storage.importRemoteData(remoteData);
      this.conflict = null;
      await this.persistMeta({
        folderId,
        fileId: remoteFile.id,
        lastSyncedModifiedTime: remoteFile.modifiedTime,
        lastSyncedAt: new Date(this.nowFn()).toISOString(),
        hasPendingLocalChanges: false,
        lastError: null,
      });
      this.updateSnapshot('synced');
      return this.snapshot;
    } catch (err) {
      return this.handleSyncError(err);
    }
  }

  async pushToDrive(): Promise<SyncSnapshot> {
    await this.init();

    if (this.debounceTimer !== null) {
      globalThis.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    if (!this.isOnlineFn()) {
      this.updateSnapshot('offline');
      return this.snapshot;
    }

    const token = this.getValidAccessToken();
    if (!token) {
      this.needsReauth = true;
      this.updateSnapshot(this.meta.hasPendingLocalChanges ? 'pending' : 'auth_required');
      return this.snapshot;
    }

    this.updateSnapshot('syncing');
    try {
      const { folderId, remoteFile } = await this.locateRemoteFile(token);
      const localData = await this.storage.exportLocalData();
      const uploaded = remoteFile
        ? await this.patchDataFile(token, remoteFile.id, localData)
        : await this.createDataFile(token, folderId, localData);

      this.conflict = null;
      await this.persistMeta({
        folderId,
        fileId: uploaded.id,
        lastSyncedModifiedTime: uploaded.modifiedTime,
        lastSyncedAt: new Date(this.nowFn()).toISOString(),
        hasPendingLocalChanges: false,
        lastError: null,
      });
      this.updateSnapshot('synced');
      return this.snapshot;
    } catch (err) {
      return this.handleSyncError(err);
    }
  }

  async forcePush(): Promise<SyncSnapshot> {
    return this.pushToDrive();
  }

  private async performSync(): Promise<SyncSnapshot> {
    if (!this.isOnlineFn()) {
      this.updateSnapshot('offline');
      return this.snapshot;
    }

    const token = this.getValidAccessToken();
    if (!token) {
      // Never lose local edits on 1-hour token expiry: keep `pending` if edits exist.
      this.needsReauth = true;
      this.updateSnapshot(this.meta.hasPendingLocalChanges ? 'pending' : 'auth_required');
      return this.snapshot;
    }

    if (this.conflict) {
      this.updateSnapshot('conflict');
      return this.snapshot;
    }

    this.updateSnapshot('syncing');

    try {
      const { folderId, remoteFile } = await this.locateRemoteFile(token);

      // First-time upload when remote file doesn't exist yet
      if (!remoteFile) {
        const editTsBeforeUpload = this.meta.localUpdatedAt;
        const localData = await this.storage.exportLocalData();
        const created = await this.createDataFile(token, folderId, localData);
        const editedDuringUpload =
          this.meta.localUpdatedAt !== null &&
          this.meta.localUpdatedAt !== editTsBeforeUpload;

        await this.persistMeta({
          folderId,
          fileId: created.id,
          lastSyncedModifiedTime: created.modifiedTime,
          lastSyncedAt: new Date(this.nowFn()).toISOString(),
          hasPendingLocalChanges: editedDuringUpload,
          lastError: null,
        });

        this.updateSnapshot(editedDuringUpload ? 'pending' : 'synced');
        if (editedDuringUpload) {
          this.scheduleAutoSync(this.debounceMs);
        }
        return this.snapshot;
      }

      const remoteChanged =
        this.meta.lastSyncedModifiedTime === null ||
        remoteFile.modifiedTime !== this.meta.lastSyncedModifiedTime;

      // Case 1: Remote unchanged since last sync
      if (!remoteChanged) {
        if (this.meta.hasPendingLocalChanges) {
          const editTsBeforeUpload = this.meta.localUpdatedAt;
          const localData = await this.storage.exportLocalData();
          const patched = await this.patchDataFile(token, remoteFile.id, localData);
          const editedDuringUpload =
            this.meta.localUpdatedAt !== null &&
            this.meta.localUpdatedAt !== editTsBeforeUpload;

          await this.persistMeta({
            folderId,
            fileId: remoteFile.id,
            lastSyncedModifiedTime: patched.modifiedTime,
            lastSyncedAt: new Date(this.nowFn()).toISOString(),
            hasPendingLocalChanges: editedDuringUpload,
            lastError: null,
          });

          this.updateSnapshot(editedDuringUpload ? 'pending' : 'synced');
          if (editedDuringUpload) {
            this.scheduleAutoSync(this.debounceMs);
          }
        } else {
          await this.persistMeta({
            folderId,
            fileId: remoteFile.id,
            lastSyncedAt: new Date(this.nowFn()).toISOString(),
            lastError: null,
          });
          this.updateSnapshot('synced');
        }
        return this.snapshot;
      }

      // Case 2: Remote is newer and there are NO local pending edits -> pull & hydrate Dexie
      if (!this.meta.hasPendingLocalChanges) {
        const remoteData = await this.downloadDataFile(token, remoteFile.id);
        await this.storage.importRemoteData(remoteData);
        this.conflict = null;
        await this.persistMeta({
          folderId,
          fileId: remoteFile.id,
          lastSyncedModifiedTime: remoteFile.modifiedTime,
          lastSyncedAt: new Date(this.nowFn()).toISOString(),
          hasPendingLocalChanges: false,
          lastError: null,
        });
        this.updateSnapshot('synced');
        return this.snapshot;
      }

      // Case 3: Both remote and local changed -> expose conflict payload for UI modal
      const [remoteData, localData] = await Promise.all([
        this.downloadDataFile(token, remoteFile.id),
        this.storage.exportLocalData(),
      ]);

      await this.persistMeta({
        folderId,
        fileId: remoteFile.id,
        lastError: null,
      });

      this.conflict = {
        localData,
        remoteData,
        localUpdatedAt: this.meta.localUpdatedAt,
        remoteModifiedTime: remoteFile.modifiedTime,
        lastSyncedModifiedTime: this.meta.lastSyncedModifiedTime,
      };
      this.updateSnapshot('conflict');
      return this.snapshot;
    } catch (err) {
      return this.handleSyncError(err);
    }
  }

  private async handleSyncError(err: unknown): Promise<SyncSnapshot> {
    const message = err instanceof Error ? err.message : String(err);

    if (err instanceof DriveAuthError) {
      this.accessToken = null;
      this.tokenExpiresAt = null;
      this.clearPersistedSession();
      this.needsReauth = true;
      await this.persistMeta({ lastError: message });
      this.updateSnapshot(this.meta.hasPendingLocalChanges ? 'pending' : 'auth_required');
      return this.snapshot;
    }

    if (!this.isOnlineFn() || err instanceof TypeError) {
      await this.persistMeta({ lastError: message });
      this.updateSnapshot('offline');
      return this.snapshot;
    }

    await this.persistMeta({ lastError: message });
    this.updateSnapshot(this.meta.hasPendingLocalChanges ? 'pending' : 'synced');
    return this.snapshot;
  }

  private async locateRemoteFile(token: string): Promise<{
    folderId: string;
    remoteFile: DriveFileMetadata | null;
  }> {
    if (this.meta.folderId && this.meta.fileId) {
      const existing = await this.getFileMetadata(token, this.meta.fileId);
      if (existing && !existing.trashed) {
        return { folderId: this.meta.folderId, remoteFile: existing };
      }
    }

    const folderId = await this.findOrCreateFolder(token);
    const remoteFile = await this.findDataFile(token, folderId);
    return { folderId, remoteFile };
  }

  private async driveFetch(
    url: string,
    token: string,
    init: RequestInit = {},
  ): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);

    const response = await this.fetchFn(url, {
      ...init,
      headers,
    });

    if (response.status === 401) {
      this.clearPersistedSession();
      throw new DriveAuthError('Google Drive token expired (401).', 401);
    }

    return response;
  }

  private async findOrCreateFolder(token: string): Promise<string> {
    const q = `name = '${escapeDriveQueryValue(DRIVE_FOLDER_NAME)}' and mimeType = '${FOLDER_MIME_TYPE}' and trashed = false`;
    const listUrl = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(q)}&spaces=drive&fields=${encodeURIComponent('files(id,name)')}&pageSize=1`;
    const listRes = await this.driveFetch(listUrl, token);
    if (!listRes.ok) {
      throw new DriveApiError(
        `Failed to search Drive folder (${listRes.status}).`,
        listRes.status,
      );
    }

    const listJson = (await listRes.json()) as { files?: Array<{ id: string }> };
    const existingId = listJson.files?.[0]?.id;
    if (existingId) {
      return existingId;
    }

    const createRes = await this.driveFetch(
      `${DRIVE_API_BASE}/files?fields=id`,
      token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: DRIVE_FOLDER_NAME,
          mimeType: FOLDER_MIME_TYPE,
        }),
      },
    );

    if (!createRes.ok) {
      throw new DriveApiError(
        `Failed to create FinCore folder (${createRes.status}).`,
        createRes.status,
      );
    }

    const created = (await createRes.json()) as { id: string };
    return created.id;
  }

  private async findDataFile(
    token: string,
    folderId: string,
  ): Promise<DriveFileMetadata | null> {
    const q = `name = '${escapeDriveQueryValue(DRIVE_FILE_NAME)}' and '${escapeDriveQueryValue(folderId)}' in parents and trashed = false`;
    const url = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(q)}&spaces=drive&fields=${encodeURIComponent('files(id,name,modifiedTime)')}&pageSize=1`;
    const res = await this.driveFetch(url, token);
    if (!res.ok) {
      throw new DriveApiError(
        `Failed to search Drive file (${res.status}).`,
        res.status,
      );
    }
    const json = (await res.json()) as { files?: DriveFileMetadata[] };
    return json.files?.[0] ?? null;
  }

  private async getFileMetadata(
    token: string,
    fileId: string,
  ): Promise<DriveFileMetadata | null> {
    const url = `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?fields=id,name,modifiedTime,trashed`;
    const res = await this.driveFetch(url, token);
    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      throw new DriveApiError(
        `Failed to fetch Drive file metadata (${res.status}).`,
        res.status,
      );
    }
    return (await res.json()) as DriveFileMetadata;
  }

  private async downloadDataFile(
    token: string,
    fileId: string,
  ): Promise<FinCoreData> {
    const url = `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`;
    const res = await this.driveFetch(url, token);
    if (!res.ok) {
      throw new DriveApiError(
        `Failed to download Drive data (${res.status}).`,
        res.status,
      );
    }
    return (await res.json()) as FinCoreData;
  }

  private async createDataFile(
    token: string,
    folderId: string,
    data: FinCoreData,
  ): Promise<DriveFileMetadata> {
    const boundary = `fincore_boundary_${this.nowFn()}`;
    const metadata = JSON.stringify({
      name: DRIVE_FILE_NAME,
      parents: [folderId],
      mimeType: 'application/json',
    });
    const media = JSON.stringify(data);

    const body = [
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      metadata,
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      media,
      `--${boundary}--`,
      '',
    ].join('\r\n');

    const url = `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,modifiedTime`;
    const res = await this.driveFetch(url, token, {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    });

    if (!res.ok) {
      throw new DriveApiError(
        `Failed to upload Drive file (${res.status}).`,
        res.status,
      );
    }

    return (await res.json()) as DriveFileMetadata;
  }

  private async patchDataFile(
    token: string,
    fileId: string,
    data: FinCoreData,
  ): Promise<DriveFileMetadata> {
    const url = `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id,name,modifiedTime`;
    const res = await this.driveFetch(url, token, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify(data),
    });

    if (!res.ok) {
      throw new DriveApiError(
        `Failed to update Drive file (${res.status}).`,
        res.status,
      );
    }

    return (await res.json()) as DriveFileMetadata;
  }

  private async requestGisToken(
    clientId: string,
    requestConfig: { prompt: string; login_hint?: string },
  ): Promise<string> {
    await this.loadGisFn();

    const oauth2 = (window as unknown as WindowWithGoogle).google?.accounts?.oauth2;
    if (!oauth2) {
      throw new Error('Google OAuth2 client is unavailable.');
    }

    const { token, expiresAt, email } = await new Promise<{
      token: string;
      expiresAt: number;
      email: string | null;
    }>((resolve, reject) => {
      const client = oauth2.initTokenClient({
        client_id: clientId,
        scope: DRIVE_SCOPE,
        callback: (response) => {
          if (response.error || !response.access_token) {
            const errMsg =
              response.error_description ||
              response.error ||
              'Google authorization failed.';
            reject(new DriveAuthError(errMsg, 401));
            return;
          }
          const expiresInSec = Number(response.expires_in ?? 3600);
          const computedExpiresAt =
            this.nowFn() + (expiresInSec - TOKEN_EXPIRY_SAFETY_SEC) * 1000;
          resolve({
            token: response.access_token,
            expiresAt: computedExpiresAt,
            email: response.email?.trim() || null,
          });
        },
        error_callback: (err) => {
          reject(
            new DriveAuthError(
              err.message || err.type || 'Google authorization popup closed.',
              401,
            ),
          );
        },
      });

      client.requestAccessToken(requestConfig);
    });

    this.accessToken = token;
    this.tokenExpiresAt = expiresAt;
    if (email) {
      this.userHint = email;
    }
    this.needsReauth = false;
    this.writePersistedSession({
      accessToken: token,
      expiresAt,
      userHint: this.userHint,
    });

    if (!this.userHint) {
      void this.fetchAndPersistUserHint(token, expiresAt);
    }

    return token;
  }

  private async attemptSilentRefreshAndSync(): Promise<void> {
    if (!this.userHint || !this.isOnlineFn()) {
      return;
    }
    const settings = await this.storage.getSettings();
    const clientId = resolveGoogleClientId(settings);
    if (!clientId) {
      return;
    }
    try {
      await this.requestGisToken(clientId, {
        prompt: '',
        login_hint: this.userHint,
      });
      await this.persistMeta({ lastError: null });
      this.updateSnapshot(this.computeIdleStatus());
      await this.syncNow();
    } catch {
      this.needsReauth = true;
      this.updateSnapshot(this.computeIdleStatus());
    }
  }

  private async fetchAndPersistUserHint(token: string, expiresAt: number): Promise<void> {
    try {
      const res = await this.fetchFn(
        `${DRIVE_API_BASE}/about?fields=${encodeURIComponent('user(emailAddress)')}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );
      if (!res.ok) {
        return;
      }
      const json = (await res.json()) as { user?: { emailAddress?: string } };
      const email = json.user?.emailAddress?.trim();
      if (email && this.accessToken === token) {
        this.userHint = email;
        this.writePersistedSession({
          accessToken: token,
          expiresAt,
          userHint: email,
        });
      }
    } catch {
      // Non-fatal: userHint is optional
    }
  }

  private readPersistedSession(): GisSession | null {
    if (!this.sessionStorage) {
      return null;
    }
    try {
      const raw = this.sessionStorage.getItem(GIS_SESSION_STORAGE_KEY);
      if (!raw) {
        return null;
      }
      const parsed = JSON.parse(raw) as Partial<GisSession>;
      if (
        typeof parsed.accessToken !== 'string' ||
        !parsed.accessToken ||
        typeof parsed.expiresAt !== 'number' ||
        !Number.isFinite(parsed.expiresAt)
      ) {
        return null;
      }
      const userHint =
        typeof parsed.userHint === 'string' && parsed.userHint.trim().length > 0
          ? parsed.userHint.trim()
          : null;
      return {
        accessToken: parsed.accessToken,
        expiresAt: parsed.expiresAt,
        userHint,
      };
    } catch {
      return null;
    }
  }

  private writePersistedSession(session: GisSession): void {
    if (!this.sessionStorage) {
      return;
    }
    try {
      this.sessionStorage.setItem(GIS_SESSION_STORAGE_KEY, JSON.stringify(session));
    } catch {
      // Ignore storage quota or private mode errors
    }
  }

  private clearPersistedSession(): void {
    if (!this.sessionStorage) {
      return;
    }
    try {
      this.sessionStorage.removeItem(GIS_SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  private getValidAccessToken(): string | null {
    if (!this.accessToken || this.tokenExpiresAt === null) {
      return null;
    }
    if (this.nowFn() >= this.tokenExpiresAt) {
      this.accessToken = null;
      this.tokenExpiresAt = null;
      this.needsReauth = true;
      return null;
    }
    return this.accessToken;
  }

  private computeIdleStatus(): SyncStatus {
    if (this.conflict) {
      return 'conflict';
    }
    if (!this.isOnlineFn()) {
      return 'offline';
    }
    if (this.meta.hasPendingLocalChanges) {
      return 'pending';
    }
    if (!this.getValidAccessToken()) {
      return 'auth_required';
    }
    return 'synced';
  }

  private async persistMeta(patch: Partial<PersistedSyncMeta>): Promise<void> {
    this.meta = {
      ...this.meta,
      ...patch,
    };
    await this.storage.setSyncMeta(this.meta);
  }

  private buildSnapshot(status: SyncStatus): SyncSnapshot {
    const isSignedIn =
      this.accessToken !== null &&
      this.tokenExpiresAt !== null &&
      this.nowFn() < this.tokenExpiresAt;

    return {
      status,
      isSignedIn,
      needsReauth: this.needsReauth,
      tokenExpiresAt: this.tokenExpiresAt,
      lastSyncedAt: this.meta.lastSyncedAt,
      lastSyncedModifiedTime: this.meta.lastSyncedModifiedTime,
      hasPendingLocalChanges: this.meta.hasPendingLocalChanges,
      conflict: this.conflict,
      error: this.meta.lastError,
      fileId: this.meta.fileId,
      folderId: this.meta.folderId,
      isConfigured: this.isConfigured,
    };
  }

  private updateSnapshot(status: SyncStatus): void {
    this.snapshot = this.buildSnapshot(status);
    for (const listener of this.listeners) {
      listener();
    }
  }

  private attachNetworkListeners(): void {
    if (typeof window === 'undefined' || this.onlineHandler) {
      return;
    }
    this.onlineHandler = () => {
      if (this.meta.hasPendingLocalChanges && this.getValidAccessToken()) {
        void this.syncNow();
      } else {
        this.updateSnapshot(this.computeIdleStatus());
      }
    };
    this.offlineHandler = () => {
      this.updateSnapshot('offline');
    };
    window.addEventListener('online', this.onlineHandler);
    window.addEventListener('offline', this.offlineHandler);
  }
}

export const googleDriveSync = new GoogleDriveSyncService();
