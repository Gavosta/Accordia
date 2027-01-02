import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  User
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { CloudSyncPayload, tunerDatabase } from './tunerDatabase';
import { sessionRecorderDB } from './sessionRecorderStorage';
import { offlineSyncManager } from './offlineSyncManager';
import { TunerSettings, InstrumentPreset, TuningSessionRecord } from '../types/tuner';
import { SongData } from './songTabsParser';
import { extractTabsFromPdf } from './pdfTabExtractor';

export const DRIVE_APPDATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

export const GOOGLE_DRIVE_SCOPES = [
  DRIVE_APPDATA_SCOPE,
  DRIVE_FILE_SCOPE
];

const BACKUP_FILE_NAME = 'accordeur-virtuose-user-data.json';
const TAKE_FILE_PREFIX = 'accordeur-take-';
const TAKE_FILE_SUFFIX = '.audio';
const ACCORDIA_FOLDER_NAME = 'Accordia';

const GOOGLE_DOC_MIME = 'application/vnd.google-apps.document';
const GOOGLE_FOLDER_MIME = 'application/vnd.google-apps.folder';

// Reuse single Firebase app instance (used strictly for Google Sign-In OAuth)
const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of GOOGLE_DRIVE_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({ prompt: 'select_account' });

// Strictly in-memory OAuth access token cache (never stored in localStorage/sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;

export interface GoogleUserProfile {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

export interface DriveBackupMetadata {
  id: string;
  name: string;
  modifiedTime?: string;
  size?: string;
}

export interface DriveUserFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
  parents?: string[];
  iconType: 'doc' | 'pdf' | 'json' | 'text';
}

export interface FullDriveSyncResult {
  metadata: DriveBackupMetadata;
  mergedPayload: CloudSyncPayload;
  songsCount: number;
  instrumentsCount: number;
  sessionsCount: number;
  recordingsCount: number;
  uploadedTakesCount: number;
  downloadedTakesCount: number;
}

export interface DriveImportResult {
  songsImported: SongData[];
  sessionsImported: number;
  instrumentsImported: number;
  sourceFileName: string;
  format: 'song-text' | 'google-doc' | 'pdf' | 'json-backup' | 'json-songs';
}

export class DriveAuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.name = 'DriveAuthError';
    this.status = status;
  }
}

function formatFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  const msg = (err as { message?: string })?.message || '';

  switch (code) {
    case 'auth/popup-blocked':
      return 'La fenêtre de connexion Google a été bloquée par votre navigateur. Autorisez les pop-ups pour ce site puis réessayez.';
    case 'auth/popup-closed-by-user':
      return 'Connexion annulée : la fenêtre Google a été fermée avant la fin.';
    case 'auth/cancelled-popup-request':
      return 'Une autre tentative de connexion est déjà en cours.';
    case 'auth/unauthorized-domain': {
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      return host
        ? `Le domaine « ${host} » n'est pas encore autorisé pour la connexion Google. Vérifiez la configuration OAuth de l'application.`
        : 'Ce domaine n\'est pas encore autorisé pour la connexion Google. Vérifiez la configuration OAuth de l\'application.';
    }
    case 'auth/network-request-failed':
      return 'Erreur réseau lors de la connexion Google. Vérifiez votre connexion Internet.';
    case 'auth/operation-not-allowed':
      return 'La connexion Google n\'est pas activée sur ce projet.';
    case 'auth/access-denied':
      return 'Accès à Google Drive refusé. Autorisez les permissions demandées pour synchroniser vos fichiers.';
    default:
      if (msg.toLowerCase().includes('popup')) {
        return 'La fenêtre de connexion Google a été bloquée ou fermée. Autorisez les pop-ups puis réessayez.';
      }
      return msg || 'Échec de connexion avec Google.';
  }
}

export function initGoogleAuth(
  onAuthSuccess?: (user: GoogleUserProfile, hasToken: boolean) => void,
  onAuthSignedOut?: () => void
): () => void {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      const profile: GoogleUserProfile = {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        photoURL: user.photoURL
      };
      if (cachedAccessToken) {
        onAuthSuccess?.(profile, true);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthSuccess?.(profile, false);
      }
    } else {
      cachedAccessToken = null;
      onAuthSignedOut?.();
    }
  });
}

export async function signInWithGoogleDrive(): Promise<{
  user: GoogleUserProfile;
  accessToken: string;
}> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error("Impossible d'obtenir le jeton d'accès Google Drive. Veuillez réessayer.");
    }

    cachedAccessToken = credential.accessToken;
    return {
      user: {
        uid: result.user.uid,
        email: result.user.email,
        displayName: result.user.displayName,
        photoURL: result.user.photoURL
      },
      accessToken: cachedAccessToken
    };
  } catch (err) {
    throw new Error(formatFirebaseAuthError(err));
  } finally {
    isSigningIn = false;
  }
}

export async function signOutGoogleDrive(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut();
}

export function getCachedDriveToken(): string | null {
  return cachedAccessToken;
}

async function ensureFreshToken(tokenOverride?: string): Promise<string> {
  if (tokenOverride) return tokenOverride;
  if (cachedAccessToken) return cachedAccessToken;
  const res = await signInWithGoogleDrive();
  return res.accessToken;
}

function handleDriveResponseError(status: number, errText: string, actionLabel: string): never {
  if (status === 401) {
    cachedAccessToken = null;
    throw new DriveAuthError(
      'Session Google Drive expirée. Veuillez vous reconnecter avec Google.',
      401
    );
  }
  if (status === 403) {
    throw new DriveAuthError(
      `Autorisation insuffisante pour ${actionLabel}. Reconnectez-vous en acceptant l'accès Google Drive.`,
      403
    );
  }
  throw new Error(`Erreur Google Drive (${status}) : ${errText}`);
}

async function listAppDataFiles(token: string): Promise<DriveBackupMetadata[]> {
  const url =
    'https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&pageSize=100&fields=files(id,name,modifiedTime,size)&orderBy=modifiedTime desc';
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` }
  });

  if (!response.ok) {
    handleDriveResponseError(response.status, await response.text(), 'lire la sauvegarde privée');
  }

  const data = await response.json();
  return (data.files || []) as DriveBackupMetadata[];
}

/**
 * Find the app's private backup file in the user's Google Drive appDataFolder
 */
export async function getDriveBackupMetadata(
  tokenOverride?: string
): Promise<DriveBackupMetadata | null> {
  const token = await ensureFreshToken(tokenOverride);
  const query = encodeURIComponent(`name='${BACKUP_FILE_NAME}' and trashed=false`);
  const url = `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${query}&fields=files(id,name,modifiedTime,size)&orderBy=modifiedTime desc`;

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` }
  });

  if (!response.ok) {
    handleDriveResponseError(response.status, await response.text(), 'vérifier la sauvegarde');
  }

  const data = await response.json();
  const files = (data.files || []) as DriveBackupMetadata[];
  return files.length > 0 ? files[0] : null;
}

async function uploadAudioTakeToDrive(recordingId: string, blob: Blob, token: string): Promise<void> {
  const fileName = `${TAKE_FILE_PREFIX}${recordingId}${TAKE_FILE_SUFFIX}`;
  const metadata = {
    name: fileName,
    parents: ['appDataFolder'],
    mimeType: blob.type || 'audio/webm'
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', blob);

  const response = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form
    }
  );

  if (!response.ok) {
    handleDriveResponseError(response.status, await response.text(), 'envoyer un audio');
  }
}

async function downloadAudioTakeFromDrive(fileId: string, token: string): Promise<Blob> {
  const response = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!response.ok) {
    handleDriveResponseError(response.status, await response.text(), 'télécharger un audio');
  }
  return await response.blob();
}

/**
 * Save/Update user data JSON directly to user's Google Drive appDataFolder
 */
export async function uploadUserBackupToDrive(
  payload: CloudSyncPayload,
  tokenOverride?: string,
  existingMeta?: DriveBackupMetadata | null
): Promise<DriveBackupMetadata> {
  const token = await ensureFreshToken(tokenOverride);
  const existing = existingMeta !== undefined ? existingMeta : await getDriveBackupMetadata(token);

  const metadata = existing
    ? { name: BACKUP_FILE_NAME, mimeType: 'application/json' }
    : { name: BACKUP_FILE_NAME, parents: ['appDataFolder'], mimeType: 'application/json' };

  const boundary = 'accordeur_virtuose_boundary_' + Date.now();
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(payload)}\r\n` +
    `--${boundary}--`;

  const uploadUrl = existing
    ? `https://www.googleapis.com/upload/drive/v3/files/${existing.id}?uploadType=multipart&fields=id,name,modifiedTime,size`
    : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size`;

  const response = await fetch(uploadUrl, {
    method: existing ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': `multipart/related; boundary=${boundary}`
    },
    body
  });

  if (!response.ok) {
    handleDriveResponseError(response.status, await response.text(), 'sauvegarder sur Drive');
  }

  return (await response.json()) as DriveBackupMetadata;
}

/**
 * Download user backup JSON from user's Google Drive appDataFolder
 */
export async function downloadUserBackupFromDrive(
  tokenOverride?: string
): Promise<{ metadata: DriveBackupMetadata; payload: CloudSyncPayload } | null> {
  const token = await ensureFreshToken(tokenOverride);
  const existing = await getDriveBackupMetadata(token);
  if (!existing) return null;

  const response = await fetch(
    `https://www.googleapis.com/drive/v3/files/${existing.id}?alt=media`,
    {
      headers: { Authorization: `Bearer ${token}` }
    }
  );

  if (!response.ok) {
    handleDriveResponseError(response.status, await response.text(), 'lire la sauvegarde Drive');
  }

  const payload = (await response.json()) as CloudSyncPayload;
  return { metadata: existing, payload };
}

/**
 * Explicit direction 1: LOCAL -> GOOGLE DRIVE (uploads all local data and audio takes, overwriting remote backup)
 */
export async function pushLocalToDriveFull(
  localSettings: TunerSettings,
  localInstrumentId: string,
  tokenOverride?: string
): Promise<FullDriveSyncResult> {
  const token = await ensureFreshToken(tokenOverride);
  const allDriveFiles = await listAppDataFiles(token);
  const mainFile = allDriveFiles.find((f) => f.name === BACKUP_FILE_NAME) || null;

  const remoteTakeMap = new Map<string, DriveBackupMetadata>();
  for (const f of allDriveFiles) {
    if (f.name.startsWith(TAKE_FILE_PREFIX) && f.name.endsWith(TAKE_FILE_SUFFIX)) {
      const recId = f.name.slice(TAKE_FILE_PREFIX.length, f.name.length - TAKE_FILE_SUFFIX.length);
      remoteTakeMap.set(recId, f);
    }
  }

  const payload = tunerDatabase.exportSyncPayload(localSettings, localInstrumentId);
  const deletedRecIds = new Set(payload.deletedRecordingIds || []);
  const localTakeIds = new Set(await sessionRecorderDB.getAllAudioTakeIds());
  let uploadedTakesCount = 0;

  // Delete remote takes that were deleted locally
  for (const [recId, fileMeta] of remoteTakeMap.entries()) {
    if (deletedRecIds.has(recId)) {
      await deleteUserBackupFromDrive(fileMeta.id, token);
      remoteTakeMap.delete(recId);
    }
  }

  // Upload all missing local audio takes
  for (const rec of payload.recordings || []) {
    if (localTakeIds.has(rec.id) && !remoteTakeMap.has(rec.id)) {
      const blob = await sessionRecorderDB.getAudioTake(rec.id);
      if (blob) {
        await uploadAudioTakeToDrive(rec.id, blob, token);
        uploadedTakesCount++;
      }
    }
  }

  const savedMeta = await uploadUserBackupToDrive(payload, token, mainFile);
  offlineSyncManager.markSynced(savedMeta.modifiedTime || new Date().toISOString());

  return {
    metadata: savedMeta,
    mergedPayload: payload,
    songsCount: payload.songs.length,
    instrumentsCount: payload.customInstruments.length,
    sessionsCount: payload.sessions.length,
    recordingsCount: (payload.recordings || []).length,
    uploadedTakesCount,
    downloadedTakesCount: 0
  };
}

/**
 * Explicit direction 2: GOOGLE DRIVE -> LOCAL (merge or replace local data from Drive backup)
 */
export async function pullDriveToLocalFull(
  mode: 'merge' | 'replace',
  localSettings: TunerSettings,
  localInstrumentId: string,
  tokenOverride?: string
): Promise<FullDriveSyncResult | null> {
  const token = await ensureFreshToken(tokenOverride);
  const downloaded = await downloadUserBackupFromDrive(token);
  if (!downloaded) return null;

  if (mode === 'replace') {
    const stats = await tunerDatabase.importCloudSyncPayload(downloaded.payload);
    const restoredAudio = await restoreAudioTakesFromDrive(
      (downloaded.payload.recordings || []).map((r) => r.id),
      token
    );
    offlineSyncManager.markSynced(downloaded.metadata.modifiedTime || new Date().toISOString());
    notifyDataRestored({
      songsCount: stats.songsCount,
      instrumentsCount: stats.instrumentsCount,
      sessionsCount: stats.sessionsCount,
      recordingsCount: stats.recordingsCount,
      downloadedTakesCount: restoredAudio,
      settings: downloaded.payload.settings,
      currentInstrumentId: downloaded.payload.currentInstrumentId
    });
    return {
      metadata: downloaded.metadata,
      mergedPayload: downloaded.payload,
      songsCount: stats.songsCount,
      instrumentsCount: stats.instrumentsCount,
      sessionsCount: stats.sessionsCount,
      recordingsCount: stats.recordingsCount,
      uploadedTakesCount: 0,
      downloadedTakesCount: restoredAudio
    };
  }

  // Merge mode: combine Drive into local without losing local additions
  const mergeRes = await tunerDatabase.mergeCloudSyncPayload(
    downloaded.payload,
    localSettings,
    localInstrumentId
  );

  const allDriveFiles = await listAppDataFiles(token);
  const remoteTakeMap = new Map<string, DriveBackupMetadata>();
  for (const f of allDriveFiles) {
    if (f.name.startsWith(TAKE_FILE_PREFIX) && f.name.endsWith(TAKE_FILE_SUFFIX)) {
      const recId = f.name.slice(TAKE_FILE_PREFIX.length, f.name.length - TAKE_FILE_SUFFIX.length);
      remoteTakeMap.set(recId, f);
    }
  }
  const localTakeIds = new Set(await sessionRecorderDB.getAllAudioTakeIds());
  let downloadedTakesCount = 0;

  for (const rec of mergeRes.mergedPayload.recordings || []) {
    const remoteFile = remoteTakeMap.get(rec.id);
    if (!localTakeIds.has(rec.id) && remoteFile) {
      const blob = await downloadAudioTakeFromDrive(remoteFile.id, token);
      await sessionRecorderDB.saveAudioTake(rec.id, blob);
      downloadedTakesCount++;
    }
  }

  offlineSyncManager.markSynced(downloaded.metadata.modifiedTime || new Date().toISOString());
  notifyDataRestored({
    songsCount: mergeRes.songsCount,
    instrumentsCount: mergeRes.instrumentsCount,
    sessionsCount: mergeRes.sessionsCount,
    recordingsCount: mergeRes.recordingsCount,
    downloadedTakesCount,
    settings: mergeRes.mergedPayload.settings,
    currentInstrumentId: mergeRes.mergedPayload.currentInstrumentId
  });
  return {
    metadata: downloaded.metadata,
    mergedPayload: mergeRes.mergedPayload,
    songsCount: mergeRes.songsCount,
    instrumentsCount: mergeRes.instrumentsCount,
    sessionsCount: mergeRes.sessionsCount,
    recordingsCount: mergeRes.recordingsCount,
    uploadedTakesCount: 0,
    downloadedTakesCount
  };
}

export interface DataRestoredEventDetail {
  songsCount: number;
  instrumentsCount: number;
  sessionsCount: number;
  recordingsCount: number;
  downloadedTakesCount: number;
  settings?: TunerSettings;
  currentInstrumentId?: string;
}

function notifyDataRestored(detail: DataRestoredEventDetail): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<DataRestoredEventDetail>('accordia:data-restored', { detail }));
  }
}

/**
 * Automatically check Google Drive on sign-in and non-destructively merge/restore
 * songs, custom tunings, tuning sessions, studio recordings, and settings.
 */
export async function autoRestoreFromDriveOnLogin(
  localSettings: TunerSettings,
  localInstrumentId: string,
  tokenOverride?: string
): Promise<{
  restored: boolean;
  result: FullDriveSyncResult | null;
}> {
  const result = await pullDriveToLocalFull('merge', localSettings, localInstrumentId, tokenOverride);
  if (!result) {
    return { restored: false, result: null };
  }
  return { restored: true, result };
}

/**
 * Full bidirectional synchronization between local offline storage (IndexedDB/localStorage)
 * and the user's personal Google Drive appDataFolder (tabs, lyrics, tunings, logs, settings, and studio recordings).
 */
export async function performFullBidirectionalDriveSync(
  localSettings: TunerSettings,
  localInstrumentId: string,
  tokenOverride?: string
): Promise<FullDriveSyncResult> {
  const token = await ensureFreshToken(tokenOverride);
  const allDriveFiles = await listAppDataFiles(token);

  const mainFile = allDriveFiles.find((f) => f.name === BACKUP_FILE_NAME) || null;
  const remoteTakeMap = new Map<string, DriveBackupMetadata>();
  for (const f of allDriveFiles) {
    if (f.name.startsWith(TAKE_FILE_PREFIX) && f.name.endsWith(TAKE_FILE_SUFFIX)) {
      const recId = f.name.slice(TAKE_FILE_PREFIX.length, f.name.length - TAKE_FILE_SUFFIX.length);
      remoteTakeMap.set(recId, f);
    }
  }

  let remotePayload: CloudSyncPayload | null = null;
  if (mainFile) {
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${mainFile.id}?alt=media`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (res.ok) {
      remotePayload = (await res.json()) as CloudSyncPayload;
    } else if (res.status === 401) {
      handleDriveResponseError(res.status, await res.text(), 'lire la sauvegarde Drive');
    }
  }

  // Merge JSON data locally (caches everything in IndexedDB + localStorage for offline access)
  const mergeRes = await tunerDatabase.mergeCloudSyncPayload(
    remotePayload,
    localSettings,
    localInstrumentId
  );

  const deletedRecIds = new Set(mergeRes.mergedPayload.deletedRecordingIds || []);
  const localTakeIds = new Set(await sessionRecorderDB.getAllAudioTakeIds());
  let uploadedTakesCount = 0;
  let downloadedTakesCount = 0;

  // 1. Delete remote audio takes whose recordings were deleted by user
  for (const [recId, fileMeta] of remoteTakeMap.entries()) {
    if (deletedRecIds.has(recId)) {
      await deleteUserBackupFromDrive(fileMeta.id, token);
      remoteTakeMap.delete(recId);
    }
  }

  // 2. Sync audio take Blobs incrementally (upload missing local takes, download missing remote takes for offline playback)
  for (const rec of mergeRes.mergedPayload.recordings || []) {
    const hasLocal = localTakeIds.has(rec.id);
    const remoteFile = remoteTakeMap.get(rec.id);

    if (hasLocal && !remoteFile) {
      const blob = await sessionRecorderDB.getAudioTake(rec.id);
      if (blob) {
        await uploadAudioTakeToDrive(rec.id, blob, token);
        uploadedTakesCount++;
      }
    } else if (!hasLocal && remoteFile) {
      const blob = await downloadAudioTakeFromDrive(remoteFile.id, token);
      await sessionRecorderDB.saveAudioTake(rec.id, blob);
      downloadedTakesCount++;
    }
  }

  // 3. Upload merged JSON manifest back to Google Drive
  const savedMeta = await uploadUserBackupToDrive(mergeRes.mergedPayload, token, mainFile);
  offlineSyncManager.markSynced(savedMeta.modifiedTime || new Date().toISOString());
  notifyDataRestored({
    songsCount: mergeRes.songsCount,
    instrumentsCount: mergeRes.instrumentsCount,
    sessionsCount: mergeRes.sessionsCount,
    recordingsCount: mergeRes.recordingsCount,
    downloadedTakesCount,
    settings: mergeRes.mergedPayload.settings,
    currentInstrumentId: mergeRes.mergedPayload.currentInstrumentId
  });

  return {
    metadata: savedMeta,
    mergedPayload: mergeRes.mergedPayload,
    songsCount: mergeRes.songsCount,
    instrumentsCount: mergeRes.instrumentsCount,
    sessionsCount: mergeRes.sessionsCount,
    recordingsCount: mergeRes.recordingsCount,
    uploadedTakesCount,
    downloadedTakesCount
  };
}

/**
 * Also download all remote audio takes when user explicitly restores from Google Drive
 */
export async function restoreAudioTakesFromDrive(
  recordingIds: string[],
  tokenOverride?: string
): Promise<number> {
  const token = await ensureFreshToken(tokenOverride);
  const allDriveFiles = await listAppDataFiles(token);
  const remoteTakeMap = new Map<string, DriveBackupMetadata>();
  for (const f of allDriveFiles) {
    if (f.name.startsWith(TAKE_FILE_PREFIX) && f.name.endsWith(TAKE_FILE_SUFFIX)) {
      const recId = f.name.slice(TAKE_FILE_PREFIX.length, f.name.length - TAKE_FILE_SUFFIX.length);
      remoteTakeMap.set(recId, f);
    }
  }

  let restored = 0;
  for (const recId of recordingIds) {
    const fileMeta = remoteTakeMap.get(recId);
    if (fileMeta) {
      const blob = await downloadAudioTakeFromDrive(fileMeta.id, token);
      await sessionRecorderDB.saveAudioTake(recId, blob);
      restored++;
    }
  }
  return restored;
}

/**
 * Delete user's backup file (and audio takes) from Google Drive appDataFolder
 */
export async function deleteUserBackupFromDrive(
  fileId: string,
  tokenOverride?: string
): Promise<void> {
  const token = await ensureFreshToken(tokenOverride);
  const response = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` }
  });

  if (response.status === 404) return;
  if (!response.ok) {
    handleDriveResponseError(response.status, await response.text(), 'supprimer la sauvegarde');
  }
}

export async function deleteAllDriveAppData(tokenOverride?: string): Promise<void> {
  const token = await ensureFreshToken(tokenOverride);
  const files = await listAppDataFiles(token);
  for (const file of files) {
    await deleteUserBackupFromDrive(file.id, token);
  }
}

// =========================================================================
// VISIBLE "Accordia" FOLDER: BROWSE, IMPORT & EXPORT TABS / LYRICS / JSON
// =========================================================================

function classifyDriveFile(name: string, mimeType: string): DriveUserFile['iconType'] | null {
  const lower = name.toLowerCase();
  if (mimeType === GOOGLE_DOC_MIME) return 'doc';
  if (mimeType === 'application/pdf' || lower.endsWith('.pdf')) return 'pdf';
  if (mimeType === 'application/json' || lower.endsWith('.json')) return 'json';
  if (
    mimeType.startsWith('text/') ||
    /\.(txt|tab|cho|chopro|chordpro|crd|pro|md|lyrics|lrc)$/i.test(lower)
  ) {
    return 'text';
  }
  return null;
}

function sanitizeDriveQueryString(raw: string): string {
  return raw.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/**
 * Find the visible "Accordia" folder in the user's Google Drive (returns null if not yet created)
 */
export async function findAccordiaFolder(
  tokenOverride?: string
): Promise<{ id: string; name: string; webViewLink?: string } | null> {
  const token = await ensureFreshToken(tokenOverride);
  const q = encodeURIComponent(
    `name='${ACCORDIA_FOLDER_NAME}' and mimeType='${GOOGLE_FOLDER_MIME}' and trashed=false`
  );
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,webViewLink)&pageSize=5`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!res.ok) {
    handleDriveResponseError(res.status, await res.text(), 'rechercher le dossier Accordia');
  }
  const data = await res.json();
  const files = data.files || [];
  return files.length > 0 ? files[0] : null;
}

/**
 * Find or create the visible "Accordia" folder in the user's Google Drive
 */
export async function findOrCreateAccordiaFolder(
  tokenOverride?: string
): Promise<{ id: string; name: string; webViewLink?: string }> {
  const token = await ensureFreshToken(tokenOverride);
  const existing = await findAccordiaFolder(token);
  if (existing) return existing;

  const res = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      name: ACCORDIA_FOLDER_NAME,
      mimeType: GOOGLE_FOLDER_MIME
    })
  });
  if (!res.ok) {
    handleDriveResponseError(res.status, await res.text(), 'créer le dossier Accordia');
  }
  return await res.json();
}

/**
 * List compatible files (tabs, lyrics, Google Docs, PDFs, JSON backups) in the user's Google Drive
 */
export async function listUserDriveFiles(options?: {
  query?: string;
  filter?: 'all' | 'accordia' | 'docs' | 'tabs' | 'pdf' | 'json';
  tokenOverride?: string;
}): Promise<{ files: DriveUserFile[]; accordiaFolder: { id: string; name: string; webViewLink?: string } | null }> {
  const token = await ensureFreshToken(options?.tokenOverride);
  const filter = options?.filter || 'all';
  const search = (options?.query || '').trim();

  const accordiaFolder = await findAccordiaFolder(token).catch(() => null);

  const clauses: string[] = ['trashed = false', `mimeType != '${GOOGLE_FOLDER_MIME}'`];

  if (filter === 'accordia') {
    if (!accordiaFolder) {
      return { files: [], accordiaFolder: null };
    }
    clauses.push(`'${accordiaFolder.id}' in parents`);
  } else if (filter === 'docs') {
    clauses.push(`mimeType = '${GOOGLE_DOC_MIME}'`);
  } else if (filter === 'pdf') {
    clauses.push(`mimeType = 'application/pdf'`);
  } else if (filter === 'json') {
    clauses.push(`(mimeType = 'application/json' or name contains '.json')`);
  } else if (filter === 'tabs') {
    clauses.push(
      `(mimeType contains 'text/' or name contains '.txt' or name contains '.cho' or name contains '.chopro' or name contains '.chordpro' or name contains '.tab' or name contains '.crd' or name contains '.md' or name contains '.lrc')`
    );
  }

  if (search) {
    clauses.push(`name contains '${sanitizeDriveQueryString(search)}'`);
  }

  const q = encodeURIComponent(clauses.join(' and '));
  const url = `https://www.googleapis.com/drive/v3/files?q=${q}&pageSize=60&orderBy=modifiedTime desc&fields=files(id,name,mimeType,modifiedTime,size,webViewLink,parents)`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!res.ok) {
    handleDriveResponseError(res.status, await res.text(), 'lister les fichiers Google Drive');
  }

  const data = await res.json();
  const rawFiles: Array<{
    id: string;
    name: string;
    mimeType: string;
    modifiedTime?: string;
    size?: string;
    webViewLink?: string;
    parents?: string[];
  }> = data.files || [];

  const compatible: DriveUserFile[] = [];
  for (const f of rawFiles) {
    const iconType = classifyDriveFile(f.name, f.mimeType);
    if (!iconType) continue;
    // Exclude JSON backup files belonging to other apps sharing the same OAuth project (e.g. kinetik-*)
    if (iconType === 'json') {
      const isInAccordiaFolder = Boolean(accordiaFolder && f.parents?.includes(accordiaFolder.id));
      const lower = f.name.toLowerCase();
      if (!isInAccordiaFolder && !lower.includes('accordia') && !lower.includes('accordeur')) {
        continue;
      }
    }
    compatible.push({ ...f, iconType });
  }

  return { files: compatible, accordiaFolder };
}

/**
 * Parse ChordPro or Accordia `#` metadata headers from imported tab/lyric text
 */
function parseSongMetadataFromText(
  rawText: string,
  fallbackFileName: string
): { title: string; artist: string; key?: string; capo?: number; youtubeUrl?: string; body: string } {
  const baseName = fallbackFileName.replace(/\.(txt|tab|cho|chopro|chordpro|crd|pro|md|lyrics|lrc|pdf)$/i, '').replace(/_/g, ' ').trim();
  let title = baseName || 'Morceau importé';
  let artist = 'Importé depuis Google Drive';
  let key: string | undefined;
  let capo: number | undefined;
  let youtubeUrl: string | undefined;

  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const bodyLines: string[] = [];
  let inLeadingHeaders = true;

  for (const line of lines) {
    const trimmed = line.trim();

    // ChordPro metadata tags
    const titleTag = trimmed.match(/^\{(?:t|title)\s*:\s*(.+?)\}$/i);
    if (titleTag) {
      title = titleTag[1].trim();
      continue;
    }
    const artistTag = trimmed.match(/^\{(?:st|subtitle|artist|a)\s*:\s*(.+?)\}$/i);
    if (artistTag) {
      artist = artistTag[1].trim();
      continue;
    }
    const keyTag = trimmed.match(/^\{(?:key|k)\s*:\s*(.+?)\}$/i);
    if (keyTag) {
      key = keyTag[1].trim();
      continue;
    }
    const capoTag = trimmed.match(/^\{capo\s*:\s*(\d+)\}$/i);
    if (capoTag) {
      capo = parseInt(capoTag[1], 10) || 0;
      continue;
    }

    // Accordia exported `#` header lines
    if (inLeadingHeaders) {
      if (!trimmed) {
        if (bodyLines.length === 0) continue;
        inLeadingHeaders = false;
      } else if (trimmed.startsWith('#')) {
        const artistMatch = trimmed.match(/^#\s*(?:Artiste|Artist)\s*:\s*(.+)$/i);
        const keyMatch = trimmed.match(/^#\s*(?:Tonalit[ée]|Key)\s*:\s*(.+)$/i);
        const capoMatch = trimmed.match(/^#\s*(?:Capodastre|Capo)\s*:\s*(\d+)/i);
        const youtubeMatch = trimmed.match(/^#\s*YouTube\s*:\s*(https?:\/\/\S+)/i);
        if (artistMatch) {
          artist = artistMatch[1].trim();
          continue;
        }
        if (keyMatch) {
          const val = keyMatch[1].trim();
          if (val && val !== 'N/C') key = val;
          continue;
        }
        if (capoMatch) {
          capo = parseInt(capoMatch[1], 10) || 0;
          continue;
        }
        if (youtubeMatch) {
          youtubeUrl = youtubeMatch[1].trim();
          continue;
        }
        const titleMatch = trimmed.match(/^#\s*(?:Titre|Title)\s*:\s*(.+)$/i) || trimmed.match(/^#\s+(.+)$/);
        if (titleMatch) {
          title = titleMatch[1].trim();
          continue;
        }
      } else {
        inLeadingHeaders = false;
      }
    }

    bodyLines.push(line);
  }

  // Fallback "Artist - Title" filename parsing
  if (title === baseName && artist === 'Importé depuis Google Drive' && baseName.includes(' - ')) {
    const parts = baseName.split(' - ');
    if (parts.length >= 2) {
      artist = parts[0].trim();
      title = parts.slice(1).join(' - ').trim();
    }
  }

  return {
    title,
    artist,
    key,
    capo,
    youtubeUrl,
    body: bodyLines.join('\n').trim() || rawText.trim()
  };
}

/**
 * Download & import a file from Google Drive directly into local IndexedDB (tabs, lyrics, PDF, Google Doc, or JSON backup)
 */
export async function importDriveFileIntoLocal(
  file: DriveUserFile,
  tokenOverride?: string
): Promise<DriveImportResult> {
  const token = await ensureFreshToken(tokenOverride);

  // 1. Google Doc -> export as plain text
  if (file.mimeType === GOOGLE_DOC_MIME) {
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${file.id}/export?mimeType=text/plain`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) {
      handleDriveResponseError(res.status, await res.text(), 'importer ce Google Doc');
    }
    const text = await res.text();
    const parsed = parseSongMetadataFromText(text, file.name);
    const saved = await tunerDatabase.saveSong({
      title: parsed.title,
      artist: parsed.artist,
      key: parsed.key,
      capo: parsed.capo || 0,
      youtubeUrl: parsed.youtubeUrl,
      rawText: parsed.body,
      isCustom: true,
      tags: ['Google Drive', 'Google Docs']
    });
    return {
      songsImported: [saved],
      sessionsImported: 0,
      instrumentsImported: 0,
      sourceFileName: file.name,
      format: 'google-doc'
    };
  }

  // 2. PDF -> download ArrayBuffer & run existing PDF/OCR extractor
  if (file.iconType === 'pdf') {
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) {
      handleDriveResponseError(res.status, await res.text(), 'télécharger ce PDF');
    }
    const buffer = await res.arrayBuffer();
    const extracted = await extractTabsFromPdf(buffer, file.name.replace(/\.pdf$/i, ''));
    const rawText = extracted.rawTextStandard || extracted.rawTextOriginal || extracted.rawTextBracketed;
    const saved = await tunerDatabase.saveSong({
      title: extracted.title || file.name.replace(/\.pdf$/i, ''),
      artist: extracted.artist || 'Importé depuis Google Drive',
      key: extracted.key || extracted.detectedKeySuggestion,
      capo: extracted.capo || 0,
      rawText,
      isCustom: true,
      tags: ['Google Drive', 'PDF']
    });
    return {
      songsImported: [saved],
      sessionsImported: 0,
      instrumentsImported: 0,
      sourceFileName: file.name,
      format: 'pdf'
    };
  }

  // 3. JSON -> either Accordia full backup or array/single song JSON
  if (file.iconType === 'json') {
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) {
      handleDriveResponseError(res.status, await res.text(), 'télécharger ce fichier JSON');
    }
    const text = await res.text();
    const data = JSON.parse(text);

    // Full backup format (sessions + customInstruments + songs)
    if (data && typeof data === 'object' && Array.isArray(data.sessions)) {
      const importStats = await tunerDatabase.importBackup(text);
      const importedSongs: SongData[] = Array.isArray(data.songs) ? data.songs : [];
      return {
        songsImported: importedSongs,
        sessionsImported: importStats.sessionsImported,
        instrumentsImported: importStats.instrumentsImported,
        sourceFileName: file.name,
        format: 'json-backup'
      };
    }

    // Songs library JSON ({ songs: [...] } or [...])
    const rawSongs: Array<Partial<SongData>> = Array.isArray(data)
      ? data
      : data && Array.isArray(data.songs)
      ? data.songs
      : data && typeof data === 'object' && typeof data.rawText === 'string'
      ? [data]
      : [];

    if (rawSongs.length === 0) {
      throw new Error('Ce fichier JSON ne contient aucune tablature ou sauvegarde Accordia reconnue.');
    }

    const savedSongs: SongData[] = [];
    for (const s of rawSongs) {
      if (!s.rawText) continue;
      const saved = await tunerDatabase.saveSong({
        id: s.id,
        title: s.title || file.name.replace(/\.json$/i, ''),
        artist: s.artist || 'Importé depuis Google Drive',
        key: s.key,
        capo: s.capo || 0,
        scrollSpeed: s.scrollSpeed,
        rawText: s.rawText,
        isCustom: s.isCustom ?? true,
        tags: s.tags && s.tags.length > 0 ? s.tags : ['Google Drive'],
        versionType: s.versionType,
        groupKey: s.groupKey
      });
      savedSongs.push(saved);
    }

    // Also import custom instruments if bundled alongside songs
    let instrumentsImported = 0;
    if (data && Array.isArray(data.customInstruments)) {
      for (const inst of data.customInstruments as InstrumentPreset[]) {
        if (inst?.id && inst?.name) {
          await tunerDatabase.saveCustomInstrument(inst);
          instrumentsImported++;
        }
      }
    }
    let sessionsImported = 0;
    if (data && Array.isArray(data.sessions)) {
      for (const sess of data.sessions as TuningSessionRecord[]) {
        if (sess?.instrumentId) {
          await tunerDatabase.saveSession(sess);
          sessionsImported++;
        }
      }
    }

    return {
      songsImported: savedSongs,
      sessionsImported,
      instrumentsImported,
      sourceFileName: file.name,
      format: 'json-songs'
    };
  }

  // 4. Plain text / ChordPro / Tab / Markdown / Lyrics
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!res.ok) {
    handleDriveResponseError(res.status, await res.text(), 'importer ce fichier texte');
  }
  const text = await res.text();
  if (!text.trim()) {
    throw new Error('Ce fichier Google Drive est vide.');
  }
  const parsed = parseSongMetadataFromText(text, file.name);
  const saved = await tunerDatabase.saveSong({
    title: parsed.title,
    artist: parsed.artist,
    key: parsed.key,
    capo: parsed.capo || 0,
    youtubeUrl: parsed.youtubeUrl,
    rawText: parsed.body,
    isCustom: true,
    tags: ['Google Drive']
  });
  return {
    songsImported: [saved],
    sessionsImported: 0,
    instrumentsImported: 0,
    sourceFileName: file.name,
    format: 'song-text'
  };
}

function formatSongAsExportText(song: SongData): string {
  const header = [
    `# ${song.title}`,
    `# Artiste: ${song.artist}`,
    `# Tonalité: ${song.key || 'N/C'}`,
    `# Capodastre: ${song.capo || 0}`,
    song.versionType ? `# Version: ${song.versionType}` : '',
    song.youtubeUrl ? `# YouTube: ${song.youtubeUrl}` : ''
  ]
    .filter(Boolean)
    .join('\n');
  return `${header}\n\n${song.rawText}`;
}

async function upsertFileInFolder(
  folderId: string,
  fileName: string,
  mimeType: string,
  content: string,
  token: string
): Promise<DriveUserFile> {
  const q = encodeURIComponent(
    `name='${sanitizeDriveQueryString(fileName)}' and '${folderId}' in parents and trashed=false`
  );
  const checkRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=5`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  let existingId: string | null = null;
  if (checkRes.ok) {
    const data = await checkRes.json();
    existingId = data.files?.[0]?.id || null;
  }

  const metadata = existingId
    ? { name: fileName, mimeType }
    : { name: fileName, parents: [folderId], mimeType };

  const boundary = 'accordia_file_' + Date.now();
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}; charset=UTF-8\r\n\r\n` +
    `${content}\r\n` +
    `--${boundary}--`;

  const url = existingId
    ? `https://www.googleapis.com/upload/drive/v3/files/${existingId}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,webViewLink,parents`
    : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,webViewLink,parents`;

  const res = await fetch(url, {
    method: existingId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': `multipart/related; boundary=${boundary}`
    },
    body
  });
  if (!res.ok) {
    handleDriveResponseError(res.status, await res.text(), `envoyer ${fileName}`);
  }
  const uploaded = await res.json();
  return {
    ...uploaded,
    iconType: classifyDriveFile(uploaded.name, uploaded.mimeType) || 'text'
  };
}

/**
 * Export a single song (tabs/lyrics/chords) into the visible "Accordia" folder on Google Drive
 */
export async function exportSongToDriveFolder(
  song: SongData,
  tokenOverride?: string
): Promise<{ file: DriveUserFile; folderName: string; folderLink?: string }> {
  const token = await ensureFreshToken(tokenOverride);
  const folder = await findOrCreateAccordiaFolder(token);
  const safeName = song.title.replace(/[<>:"/\\|?*]+/g, '').trim().replace(/\s+/g, '_') || 'tab';
  const fileName = `${safeName}.txt`;
  const file = await upsertFileInFolder(
    folder.id,
    fileName,
    'text/plain',
    formatSongAsExportText(song),
    token
  );
  return { file, folderName: folder.name, folderLink: folder.webViewLink };
}

/**
 * Export all local tabs/lyrics (+ optional full backup JSON) into the visible "Accordia" folder on Google Drive
 */
export async function exportLibraryJsonToDriveFolder(
  tokenOverride?: string
): Promise<{ file: DriveUserFile; folderName: string; folderLink?: string; songsCount: number }> {
  const token = await ensureFreshToken(tokenOverride);
  const folder = await findOrCreateAccordiaFolder(token);
  const backupJson = tunerDatabase.exportFullBackup();
  const songsCount = tunerDatabase.getSongs().length;
  const fileName = 'accordia-bibliotheque.json';
  const file = await upsertFileInFolder(
    folder.id,
    fileName,
    'application/json',
    backupJson,
    token
  );
  return { file, folderName: folder.name, folderLink: folder.webViewLink, songsCount };
}

/**
 * Upload a user-owned local video file (.mp4, .webm, .mov, etc.) into the visible "Accordia" folder on Google Drive
 */
export async function uploadVideoFileToDriveFolder(
  file: File,
  songTitle?: string,
  tokenOverride?: string
): Promise<{ id: string; name: string; webViewLink?: string; folderName: string }> {
  const token = await ensureFreshToken(tokenOverride);
  const folder = await findOrCreateAccordiaFolder(token);
  const safePrefix = songTitle
    ? songTitle.replace(/[<>:"/\\|?*]+/g, '').trim().replace(/\s+/g, '_') + '_'
    : '';
  const safeFileName = `${safePrefix}${file.name.replace(/[<>:"/\\|?*]+/g, '').trim()}`;

  const metadata = {
    name: safeFileName,
    parents: [folder.id],
    mimeType: file.type || 'video/mp4'
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', file);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form
    }
  );
  if (!res.ok) {
    handleDriveResponseError(res.status, await res.text(), 'envoyer cette vidéo sur Google Drive');
  }
  const uploaded = (await res.json()) as { id: string; name: string; webViewLink?: string };
  return { ...uploaded, folderName: folder.name };
}
