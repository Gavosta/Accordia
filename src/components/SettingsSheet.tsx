import React, { useState, useRef, useEffect } from 'react';
import { TunerSettings } from '../types/tuner';
import { tunerDatabase, DatabaseStats } from '../utils/tunerDatabase';
import { GoogleSignInButton } from './GoogleSignInButton';
import {
  GoogleUserProfile,
  DriveBackupMetadata,
  DriveAuthError,
  signInWithGoogleDrive,
  autoRestoreFromDriveOnLogin,
  signOutGoogleDrive,
  getDriveBackupMetadata,
  performFullBidirectionalDriveSync,
  pushLocalToDriveFull,
  pullDriveToLocalFull,
  deleteAllDriveAppData,
  getCachedDriveToken
} from '../utils/googleDriveSync';
import { GoogleDriveBrowserModal, DriveBrowserMode } from './GoogleDriveBrowserModal';
import { sessionRecorderDB } from '../utils/sessionRecorderStorage';
import { OfflineSyncSnapshot, offlineSyncManager } from '../utils/offlineSyncManager';
import {
  GithubReleaseUpdateInfo,
  DesktopUpdateProgress,
  getCurrentInstalledVersionInfo,
  checkGithubReleaseUpdate,
  applyGithubOtaUpdate,
  forceReloadWebApp,
  resetToBuiltInApkBundle,
  subscribeDesktopUpdateProgress
} from '../utils/githubUpdater';
import { 
  Settings, 
  Check, 
  Database, 
  Zap, 
  Download, 
  Upload, 
  RefreshCw,
  Cloud,
  CloudDownload,
  CloudUpload,
  FolderOpen,
  LogOut,
  Trash2,
  AlertTriangle,
  Wifi,
  WifiOff
} from 'lucide-react';

interface SettingsSheetProps {
  settings: TunerSettings;
  onUpdateSettings: (newSettings: Partial<TunerSettings>) => void;
  currentInstrumentId?: string;
  onSelectInstrumentId?: (id: string) => void;
  isOpen: boolean;
  onClose: () => void;
  googleUser: GoogleUserProfile | null;
  hasDriveToken: boolean;
  onGoogleAuthUpdated?: (user: GoogleUserProfile | null, hasToken: boolean) => void;
  initialAvailableUpdate?: GithubReleaseUpdateInfo | null;
  offlineSync?: OfflineSyncSnapshot;
}

type PendingDriveConfirm =
  | { action: 'sync'; title: string; message: string; confirmLabel: string }
  | { action: 'push'; title: string; message: string; confirmLabel: string }
  | { action: 'pull-merge'; title: string; message: string; confirmLabel: string }
  | { action: 'restore'; title: string; message: string; confirmLabel: string }
  | { action: 'delete'; fileId: string; title: string; message: string; confirmLabel: string };

export const SettingsSheet: React.FC<SettingsSheetProps> = ({
  settings,
  onUpdateSettings,
  currentInstrumentId = 'guitar-standard',
  onSelectInstrumentId,
  isOpen,
  onClose,
  googleUser,
  hasDriveToken,
  onGoogleAuthUpdated,
  initialAvailableUpdate = null,
  offlineSync
}) => {
  const [dbStats, setDbStats] = useState<DatabaseStats>(() => tunerDatabase.getStats());
  const [optimizeMessage, setOptimizeMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Google Drive Sync state
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveStatusMsg, setDriveStatusMsg] = useState<string | null>(null);
  const [driveBackupMeta, setDriveBackupMeta] = useState<DriveBackupMetadata | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingDriveConfirm | null>(null);
  const [driveBrowserOpen, setDriveBrowserOpen] = useState(false);
  const [driveBrowserMode, setDriveBrowserMode] = useState<DriveBrowserMode>('import');

  // OTA Updater state
  const [installedVersion, setInstalledVersion] = useState<string>('1.0.0');
  const [platformFlags, setPlatformFlags] = useState<{
    isNativeAndroid: boolean;
    isWindowsDesktop: boolean;
    isUsingOtaBundle: boolean;
  }>({
    isNativeAndroid: false,
    isWindowsDesktop: false,
    isUsingOtaBundle: false
  });
  const [updateBusy, setUpdateBusy] = useState<boolean>(false);
  const [updateProgress, setUpdateProgress] = useState<DesktopUpdateProgress | null>(null);
  const [updateInfo, setUpdateInfo] = useState<GithubReleaseUpdateInfo | null>(initialAvailableUpdate);
  const [updateMessage, setUpdateMessage] = useState<string | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [showReleaseDownloads, setShowReleaseDownloads] = useState<boolean>(false);

  useEffect(() => {
    if (initialAvailableUpdate) {
      setUpdateInfo(initialAvailableUpdate);
    }
  }, [initialAvailableUpdate]);

  useEffect(() => {
    if (!isOpen) return;
    setDbStats(tunerDatabase.getStats());
    getCurrentInstalledVersionInfo().then((info) => {
      setInstalledVersion(info.version);
      setPlatformFlags({
        isNativeAndroid: info.isNativeAndroid,
        isWindowsDesktop: info.isWindowsDesktop,
        isUsingOtaBundle: info.isUsingOtaBundle
      });
    });

    const unsubProgress = subscribeDesktopUpdateProgress((progress) => {
      setUpdateProgress(progress);
    });

    if (googleUser && (hasDriveToken || getCachedDriveToken())) {
      getDriveBackupMetadata()
        .then((meta) => setDriveBackupMeta(meta))
        .catch(() => {});
    }

    return unsubProgress;
  }, [isOpen, googleUser, hasDriveToken]);

  if (!isOpen) return null;

  const a4Presets = [
    { freq: 440, label: '440 Hz', desc: 'Standard universel' },
    { freq: 432, label: '432 Hz', desc: 'Verdi / Harmonique' },
    { freq: 415, label: '415 Hz', desc: 'Baroque (demi-ton plus bas)' },
    { freq: 442, label: '442 Hz', desc: 'Orchestres européens' }
  ];

  const handleGoogleLogin = async () => {
    setDriveLoading(true);
    setDriveError(null);
    setDriveStatusMsg(null);
    try {
      const res = await signInWithGoogleDrive();
      onGoogleAuthUpdated?.(res.user, true);

      setDriveStatusMsg(`Connecté (${res.user.email || 'Google'}). Recherche et restauration automatique...`);

      // Automatically restore & non-destructively merge Drive backup upon sign-in
      const autoRes = await autoRestoreFromDriveOnLogin(settings, currentInstrumentId, res.accessToken);
      if (autoRes.restored && autoRes.result) {
        if (autoRes.result.mergedPayload.settings) {
          onUpdateSettings(autoRes.result.mergedPayload.settings);
        }
        if (autoRes.result.mergedPayload.currentInstrumentId && onSelectInstrumentId) {
          onSelectInstrumentId(autoRes.result.mergedPayload.currentInstrumentId);
        }
        setDriveBackupMeta(autoRes.result.metadata);
        setDbStats(tunerDatabase.getStats());
        setDriveStatusMsg(
          `Restauré automatiquement depuis Google Drive : ${autoRes.result.songsCount} tab(s), ${autoRes.result.recordingsCount} enregistrement(s) (${autoRes.result.downloadedTakesCount} audio), ${autoRes.result.instrumentsCount} accordage(s), ${autoRes.result.sessionsCount} session(s).`
        );
      } else {
        setDriveBackupMeta(null);
        setDbStats(tunerDatabase.getStats());
        setDriveStatusMsg(
          `Connecté (${res.user.email || 'Google'}). Aucune sauvegarde privée trouvée pour le moment : utilisez « Local → Drive » pour créer votre première sauvegarde.`
        );
      }
    } catch (err: any) {
      if (err instanceof DriveAuthError && err.status === 401) {
        onGoogleAuthUpdated?.(googleUser, false);
      }
      setDriveError(err?.message || 'Échec de connexion avec Google.');
    } finally {
      setDriveLoading(false);
    }
  };

  const handleGoogleLogout = async () => {
    setDriveLoading(true);
    setDriveError(null);
    try {
      await signOutGoogleDrive();
      setDriveBackupMeta(null);
      onGoogleAuthUpdated?.(null, false);
      setDriveStatusMsg('Compte Google déconnecté.');
    } catch (err: any) {
      setDriveError(err?.message || 'Erreur lors de la déconnexion.');
    } finally {
      setDriveLoading(false);
    }
  };

  const localRecordingsCount = sessionRecorderDB.getSessionsList().length;
  const isOnline = offlineSync?.isOnline ?? true;

  const requestDriveSync = () => {
    const netLabel = offlineSync?.networkLabel || 'Connexion active';
    const label = driveBackupMeta
      ? `${netLabel}. Cette synchronisation va fusionner vos données locales et Google Drive (${dbStats.songCount} tabs/paroles, ${localRecordingsCount} enregistrement(s) studio, ${dbStats.customInstrumentCount} accordages, ${dbStats.sessionCount} sessions et réglages) puis tout stocker localement pour un accès hors-ligne.`
      : `${netLabel}. Vos données locales (${dbStats.songCount} tabs/paroles, ${localRecordingsCount} enregistrement(s) studio, ${dbStats.customInstrumentCount} accordages, ${dbStats.sessionCount} sessions et réglages) vont être enregistrées dans votre espace privé Google Drive (sans Firebase).`;

    setPendingConfirm({
      action: 'sync',
      title: 'Synchroniser avec Google Drive',
      message: label,
      confirmLabel: 'Confirmer la synchronisation'
    });
  };

  const requestDrivePush = () => {
    setPendingConfirm({
      action: 'push',
      title: 'Transférer Local → Google Drive',
      message: `Vos données locales (${dbStats.songCount} tabs/paroles, ${localRecordingsCount} enregistrement(s) studio, ${dbStats.customInstrumentCount} accordage(s), ${dbStats.sessionCount} session(s) et réglages) vont remplacer votre sauvegarde privée sur Google Drive.`,
      confirmLabel: 'Envoyer vers Drive'
    });
  };

  const requestDrivePullMerge = () => {
    setPendingConfirm({
      action: 'pull-merge',
      title: 'Importer Google Drive → Local (Fusion)',
      message:
        'Les tabs, paroles, enregistrements studio, accordages et sessions de votre sauvegarde Google Drive vont être ajoutés et fusionnés avec vos données locales sans supprimer vos ajouts locaux.',
      confirmLabel: 'Importer & fusionner'
    });
  };

  const requestDriveRestore = () => {
    setPendingConfirm({
      action: 'restore',
      title: 'Remplacer local depuis Google Drive',
      message:
        'Cette action va remplacer les morceaux, paroles, enregistrements studio, accordages personnalisés, sessions et réglages locaux de cet appareil par ceux de votre compte Google Drive, puis les enregistrer hors-ligne.',
      confirmLabel: 'Confirmer le remplacement'
    });
  };

  const requestDriveDelete = () => {
    if (!driveBackupMeta) return;
    setPendingConfirm({
      action: 'delete',
      fileId: driveBackupMeta.id,
      title: 'Supprimer la sauvegarde Google Drive ?',
      message:
        'Tous les fichiers de sauvegarde (données et enregistrements) stockés dans votre espace privé Google Drive seront définitivement supprimés. Vos données locales sur cet appareil resteront intactes.',
      confirmLabel: 'Supprimer définitivement'
    });
  };

  const executePendingDriveAction = async () => {
    if (!pendingConfirm) return;
    const action = pendingConfirm;
    setPendingConfirm(null);
    setDriveLoading(true);
    setDriveError(null);
    setDriveStatusMsg(null);

    try {
      if (action.action === 'sync') {
        const res = await performFullBidirectionalDriveSync(settings, currentInstrumentId);
        if (res.mergedPayload.settings) {
          onUpdateSettings(res.mergedPayload.settings);
        }
        if (res.mergedPayload.currentInstrumentId && onSelectInstrumentId) {
          onSelectInstrumentId(res.mergedPayload.currentInstrumentId);
        }
        setDriveBackupMeta(res.metadata);
        setDbStats(tunerDatabase.getStats());
        onGoogleAuthUpdated?.(googleUser, true);
        setDriveStatusMsg(
          `Synchronisé & mis en cache hors-ligne : ${res.songsCount} tab(s), ${res.recordingsCount} enregistrement(s) (${res.uploadedTakesCount} envoyé(s), ${res.downloadedTakesCount} téléchargé(s)), ${res.instrumentsCount} accordage(s).`
        );
      } else if (action.action === 'push') {
        const res = await pushLocalToDriveFull(settings, currentInstrumentId);
        setDriveBackupMeta(res.metadata);
        setDbStats(tunerDatabase.getStats());
        onGoogleAuthUpdated?.(googleUser, true);
        setDriveStatusMsg(
          `Transféré Local → Drive : ${res.songsCount} tab(s)/paroles, ${res.recordingsCount} enregistrement(s) (${res.uploadedTakesCount} audio envoyé(s)), ${res.instrumentsCount} accordage(s), ${res.sessionsCount} session(s).`
        );
      } else if (action.action === 'pull-merge') {
        const res = await pullDriveToLocalFull('merge', settings, currentInstrumentId);
        if (!res) {
          setDriveError('Aucune sauvegarde privée trouvée dans votre Google Drive. Utilisez « Parcourir & importer depuis Drive » pour importer des fichiers.');
        } else {
          if (res.mergedPayload.settings) {
            onUpdateSettings(res.mergedPayload.settings);
          }
          if (res.mergedPayload.currentInstrumentId && onSelectInstrumentId) {
            onSelectInstrumentId(res.mergedPayload.currentInstrumentId);
          }
          setDriveBackupMeta(res.metadata);
          setDbStats(tunerDatabase.getStats());
          onGoogleAuthUpdated?.(googleUser, true);
          setDriveStatusMsg(
            `Importé Drive → Local (fusion) : ${res.songsCount} tab(s), ${res.recordingsCount} enregistrement(s) (${res.downloadedTakesCount} audio téléchargé(s)), ${res.instrumentsCount} accordage(s).`
          );
        }
      } else if (action.action === 'restore') {
        const res = await pullDriveToLocalFull('replace', settings, currentInstrumentId);
        if (!res) {
          setDriveError('Aucune sauvegarde trouvée dans votre Google Drive.');
        } else {
          if (res.mergedPayload.settings) {
            onUpdateSettings(res.mergedPayload.settings);
          }
          if (res.mergedPayload.currentInstrumentId && onSelectInstrumentId) {
            onSelectInstrumentId(res.mergedPayload.currentInstrumentId);
          }
          setDriveBackupMeta(res.metadata);
          setDbStats(tunerDatabase.getStats());
          onGoogleAuthUpdated?.(googleUser, true);
          setDriveStatusMsg(
            `Restauré hors-ligne depuis Drive : ${res.songsCount} tab(s), ${res.recordingsCount} enregistrement(s) (${res.downloadedTakesCount} audio), ${res.instrumentsCount} accordage(s).`
          );
        }
      } else if (action.action === 'delete') {
        await deleteAllDriveAppData();
        setDriveBackupMeta(null);
        setDriveStatusMsg('Sauvegarde supprimée de votre Google Drive.');
      }
    } catch (err: any) {
      if (err instanceof DriveAuthError && err.status === 401) {
        onGoogleAuthUpdated?.(googleUser, false);
      }
      setDriveError(err?.message || 'Erreur lors de la synchronisation Google Drive.');
    } finally {
      setDriveLoading(false);
    }
  };

  const handleSingleUpdateAction = async () => {
    setUpdateBusy(true);
    setUpdateError(null);
    setUpdateMessage(null);
    setUpdateProgress(null);
    try {
      const info = await checkGithubReleaseUpdate();
      setUpdateInfo(info);

      if (info.hasUpdate) {
        const result = await applyGithubOtaUpdate(info);
        setUpdateMessage(result.message);
        if (result.status === 'web-downloads' || result.status === 'desktop-download') {
          setShowReleaseDownloads(true);
        }
        const refreshed = await getCurrentInstalledVersionInfo();
        setInstalledVersion(refreshed.version);
        setPlatformFlags({
          isNativeAndroid: refreshed.isNativeAndroid,
          isWindowsDesktop: refreshed.isWindowsDesktop,
          isUsingOtaBundle: refreshed.isUsingOtaBundle
        });
      } else {
        setShowReleaseDownloads(false);
        setUpdateMessage(`Votre application (v${info.currentVersion}) est déjà à jour.`);
      }
    } catch (err: any) {
      setUpdateError(err?.message || 'Impossible de vérifier la mise à jour.');
    } finally {
      setUpdateBusy(false);
    }
  };

  const handleResetOtaBundle = async () => {
    setUpdateBusy(true);
    setUpdateError(null);
    try {
      await resetToBuiltInApkBundle();
      setUpdateMessage('Retour à la version intégrée effectué.');
    } catch (err: any) {
      setUpdateError(err?.message || 'Impossible de réinitialiser la version.');
    } finally {
      setUpdateBusy(false);
    }
  };

  const handleForceWebReload = async () => {
    setUpdateBusy(true);
    setUpdateError(null);
    setUpdateMessage('Vidage du cache et rechargement de la page...');
    await forceReloadWebApp();
  };

  const handleOptimizeDb = async () => {
    const res = await tunerDatabase.optimize();
    setDbStats(tunerDatabase.getStats());
    setOptimizeMessage(`Base compactée : ${res.cleanedRecords} doublon(s) nettoyé(s), index optimisés.`);
    setTimeout(() => setOptimizeMessage(null), 3500);
  };

  const handleExportBackup = () => {
    const json = tunerDatabase.exportFullBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `accordia_backup_${new Date().toISOString().slice(0, 10)}.json`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setDbStats(tunerDatabase.getStats());
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const res = await tunerDatabase.importBackup(text);
      setDbStats(tunerDatabase.getStats());
      setOptimizeMessage(`Restauration réussie : ${res.sessionsImported} session(s), ${res.instrumentsImported} instrument(s), ${res.songsImported} tab(s) importés.`);
      setTimeout(() => setOptimizeMessage(null), 4000);
    } catch (err: any) {
      setOptimizeMessage(`Erreur d'importation : ${err.message || 'Fichier invalide'}`);
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end sm:justify-center items-center bg-black/75 backdrop-blur-sm animate-in fade-in duration-200 p-0 sm:p-4">
      <div className="studio-panel border-t sm:border border-neutral-800/90 rounded-t-3xl sm:rounded-3xl w-full max-w-xl lg:max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden pb-safe">
        {/* Drag handle */}
        <div className="sm:hidden pt-2.5 pb-0.5">
          <div className="w-10 h-1 bg-neutral-700 rounded-full mx-auto" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-2.5 sm:py-3 border-b border-neutral-800/80">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-purple-500/10 border border-purple-500/30 flex items-center justify-center text-purple-400 shrink-0">
              <Settings className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-white truncate">
                Paramètres, Compte &amp; Mises à jour
              </h2>
              <p className="text-[11px] text-neutral-400 truncate">
                Google Drive (restauration auto), mises à jour directes &amp; calibrage audio
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-xl bg-neutral-800/90 hover:bg-neutral-700 text-xs font-semibold text-neutral-200 hover:text-white shrink-0 transition-colors"
          >
            Fermer
          </button>
        </div>

        {/* Body — Compact 2-column layout on desktop */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 lg:p-5 space-y-3.5 lg:space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 lg:gap-4 items-start">
          {/* 1. COMPTE GOOGLE & SYNCHRONISATION DRIVE + HORS-LIGNE (SANS FIREBASE) */}
          <div className="p-3.5 rounded-2xl bg-neutral-950/90 border border-sky-500/25 space-y-2.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <Cloud className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <h3 className="text-xs font-bold text-white uppercase font-mono tracking-wider leading-tight">
                    Compte Google · Drive &amp; Hors-ligne
                  </h3>
                  <p className="text-[11px] text-neutral-400 leading-snug mt-0.5">
                    Tabs, paroles, enregistrements et réglages stockés localement &amp; sur votre Drive
                  </p>
                </div>
              </div>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full border font-mono shrink-0 flex items-center gap-1 whitespace-nowrap ${
                  isOnline
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                }`}
              >
                {isOnline ? <Wifi className="w-2.5 h-2.5" /> : <WifiOff className="w-2.5 h-2.5" />}
                <span>{offlineSync?.networkLabel || (isOnline ? 'En ligne' : 'Hors-ligne')}</span>
              </span>
            </div>

            {(!googleUser || (!hasDriveToken && !getCachedDriveToken())) ? (
              <div className="space-y-2">
                {googleUser && (
                  <div className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
                    Session active ({googleUser.email || googleUser.displayName}). Reconnectez-vous pour autoriser la synchronisation Google Drive pour cette session.
                  </div>
                )}
                <GoogleSignInButton
                  onClick={handleGoogleLogin}
                  disabled={driveLoading || !isOnline}
                  label={
                    !isOnline
                      ? 'Hors-ligne · Vos ajouts restent sauvegardés localement'
                      : driveLoading
                      ? 'Connexion en cours...'
                      : googleUser
                      ? 'Réautoriser Google Drive'
                      : 'Se connecter avec Google'
                  }
                />
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-neutral-900 border border-neutral-800">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {googleUser.photoURL ? (
                      <img
                        src={googleUser.photoURL}
                        alt={googleUser.displayName || 'Profil Google'}
                        className="w-8 h-8 rounded-full border border-neutral-700 shrink-0"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-sky-500/20 text-sky-300 flex items-center justify-center text-xs font-bold shrink-0">
                        {(googleUser.displayName || googleUser.email || 'G')[0].toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">
                        {googleUser.displayName || 'Utilisateur Google'}
                      </div>
                      <div className="text-[10px] text-neutral-400 truncate font-mono">
                        {googleUser.email}
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={handleGoogleLogout}
                    disabled={driveLoading}
                    className="px-2.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-[11px] font-semibold flex items-center gap-1 shrink-0"
                    title="Se déconnecter du compte Google"
                  >
                    <LogOut className="w-3 h-3" />
                    <span>Quitter</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-400 font-mono px-1">
                  <span>
                    {driveBackupMeta?.modifiedTime
                      ? `Drive : ${new Date(driveBackupMeta.modifiedTime).toLocaleString('fr-FR')}`
                      : offlineSync?.lastSyncedAt
                      ? `Synchro : ${new Date(offlineSync.lastSyncedAt).toLocaleString('fr-FR')}`
                      : 'Prêt pour la 1re synchronisation'}
                  </span>
                  {(offlineSync?.pendingCount || 0) > 0 && (
                    <span className="text-amber-300 font-bold">
                      {offlineSync?.pendingCount} modif(s) locale(s)
                    </span>
                  )}
                </div>

                {/* Direct Transfer Controls: Local -> Drive & Drive -> Local */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={requestDrivePush}
                    disabled={driveLoading || !isOnline}
                    className="p-2.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 disabled:opacity-45 border border-sky-500/40 text-sky-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-all min-h-[40px]"
                  >
                    <CloudUpload className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>Local → Drive</span>
                  </button>

                  <button
                    onClick={requestDrivePullMerge}
                    disabled={driveLoading || !driveBackupMeta || !isOnline}
                    className="p-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-45 border border-emerald-500/40 text-emerald-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-all min-h-[40px]"
                  >
                    <CloudDownload className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>Drive → Local</span>
                  </button>
                </div>

                {/* Browse/Import Tabs & Lyrics + Export to visible Accordia folder */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => {
                      setDriveBrowserMode('import');
                      setDriveBrowserOpen(true);
                    }}
                    disabled={driveLoading || !isOnline}
                    className="p-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-45 border border-amber-500/35 text-amber-200 text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all min-h-[38px]"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>Importer tabs / Docs</span>
                  </button>

                  <button
                    onClick={() => {
                      setDriveBrowserMode('export');
                      setDriveBrowserOpen(true);
                    }}
                    disabled={driveLoading || !isOnline}
                    className="p-2.5 rounded-xl bg-purple-500/15 hover:bg-purple-500/25 disabled:opacity-45 border border-purple-500/35 text-purple-200 text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all min-h-[38px]"
                  >
                    <CloudUpload className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                    <span>Exporter dossier</span>
                  </button>
                </div>

                {/* Smart Bidirectional Sync & Full Replace Restore */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={requestDriveSync}
                    disabled={driveLoading || !isOnline}
                    className="py-1.5 px-2.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 disabled:opacity-45 border border-neutral-700 text-neutral-200 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-all"
                  >
                    <RefreshCw className={`w-3 h-3 text-sky-400 shrink-0 ${driveLoading ? 'animate-spin' : ''}`} />
                    <span>Synchro bidirectionnelle</span>
                  </button>

                  <button
                    onClick={requestDriveRestore}
                    disabled={driveLoading || !driveBackupMeta || !isOnline}
                    className="py-1.5 px-2.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 disabled:opacity-45 border border-neutral-700 text-neutral-300 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-all"
                  >
                    <CloudDownload className="w-3 h-3 text-emerald-400 shrink-0" />
                    <span>Remplacer local</span>
                  </button>
                </div>

                {driveBackupMeta && (
                  <button
                    onClick={requestDriveDelete}
                    disabled={driveLoading || !isOnline}
                    className="w-full py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 disabled:opacity-45 border border-rose-500/25 text-rose-300 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-all"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Supprimer la sauvegarde du Drive</span>
                  </button>
                )}
              </div>
            )}

            {driveStatusMsg && (
              <div className="p-2 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 text-xs flex items-center gap-2">
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>{driveStatusMsg}</span>
              </div>
            )}

            {driveError && (
              <div className="p-2 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-300 text-xs">
                {driveError}
              </div>
            )}
          </div>

          {/* 2. MISE À JOUR DIRECTE (SANS RÉINSTALLATION SUR WINDOWS & ANDROID) */}
          <div className="p-3.5 rounded-2xl bg-neutral-950/90 border border-purple-500/25 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <RefreshCw className="w-4 h-4 text-purple-400 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-xs font-bold text-white uppercase font-mono tracking-wider truncate">
                    Mise à jour sans réinstaller
                  </h3>
                  <p className="text-[11px] text-neutral-400 truncate">
                    {platformFlags.isWindowsDesktop
                      ? 'Application Windows : mise à jour directe intégrée'
                      : platformFlags.isNativeAndroid
                      ? 'Android : mise à jour OTA directe'
                      : 'Vérifier la dernière version & téléchargements'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {platformFlags.isUsingOtaBundle && (
                  <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-mono">
                    OTA
                  </span>
                )}
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-300 border border-purple-500/30 font-mono">
                  v{installedVersion}
                </span>
              </div>
            </div>

            <button
              onClick={handleSingleUpdateAction}
              disabled={updateBusy || !isOnline}
              className={`w-full py-2 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all min-h-[40px] disabled:opacity-50 ${
                updateInfo?.hasUpdate
                  ? 'bg-sky-500 hover:bg-sky-400 text-neutral-950 shadow-md'
                  : 'bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/40 text-purple-200'
              }`}
            >
              {updateInfo?.hasUpdate ? (
                <Download className={`w-4 h-4 shrink-0 ${updateBusy ? 'animate-bounce' : ''}`} />
              ) : (
                <RefreshCw className={`w-4 h-4 shrink-0 ${updateBusy ? 'animate-spin' : ''}`} />
              )}
              <span>
                {updateBusy
                  ? platformFlags.isNativeAndroid || platformFlags.isWindowsDesktop
                    ? updateProgress?.stage === 'extracting'
                      ? 'Installation du paquet...'
                      : updateProgress?.stage === 'downloading'
                      ? `Téléchargement (${updateProgress.percent}%)...`
                      : 'Vérification & installation...'
                    : 'Vérification en cours...'
                  : updateInfo?.hasUpdate
                  ? platformFlags.isNativeAndroid || platformFlags.isWindowsDesktop
                    ? `Installer v${updateInfo.latestVersion} sans réinstaller`
                    : `Voir la mise à jour v${updateInfo.latestVersion}`
                  : 'Vérifier les mises à jour'}
              </span>
            </button>

            {updateBusy && updateProgress && (
              <div className="space-y-1">
                <div className="w-full h-1.5 bg-neutral-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-purple-500 to-sky-400 transition-all duration-150"
                    style={{ width: `${Math.max(5, updateProgress.percent)}%` }}
                  />
                </div>
                <div className="flex justify-between text-[10px] font-mono text-neutral-400">
                  <span>
                    {updateProgress.stage === 'extracting'
                      ? 'Extraction en cours...'
                      : updateProgress.stage === 'done'
                      ? 'Terminé'
                      : 'Téléchargement du paquet...'}
                  </span>
                  <span>{updateProgress.percent}%</span>
                </div>
              </div>
            )}

            {updateMessage && (
              <div className="p-2.5 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 text-xs flex items-start gap-2 leading-snug">
                <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{updateMessage}</span>
              </div>
            )}

            {updateError && (
              <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-300 text-xs leading-snug">
                {updateError}
              </div>
            )}

            {platformFlags.isUsingOtaBundle && (
              <button
                onClick={handleResetOtaBundle}
                disabled={updateBusy}
                className="w-full py-1.5 px-2.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-neutral-400 hover:text-neutral-200 text-[11px] font-medium transition-colors"
              >
                Revenir à la version intégrée d&apos;origine
              </button>
            )}

            {updateInfo?.hasUpdate && (showReleaseDownloads || !platformFlags.isNativeAndroid) && (
              <div className="p-2.5 rounded-xl bg-neutral-900/90 border border-neutral-800 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-neutral-300">
                  <span>Dernière version : v{updateInfo.latestVersion}</span>
                  {updateInfo.publishedAt && (
                    <span className="text-neutral-500">
                      {new Date(updateInfo.publishedAt).toLocaleDateString('fr-FR')}
                    </span>
                  )}
                </div>
                {!platformFlags.isNativeAndroid && !platformFlags.isWindowsDesktop && (
                  <button
                    onClick={handleForceWebReload}
                    disabled={updateBusy}
                    className="w-full py-1.5 px-2.5 rounded-lg bg-neutral-950 hover:bg-neutral-800 border border-neutral-700 text-neutral-300 text-[11px] font-medium flex items-center justify-center gap-1.5 transition-all"
                  >
                    <RefreshCw className="w-3 h-3 shrink-0" />
                    <span>Vider le cache et recharger la page web</span>
                  </button>
                )}
              </div>
            )}
          </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 lg:gap-4 items-start pt-3 border-t border-neutral-800/80">
          {/* A4 Pitch Calibration & Audio Preferences */}
          <div className="space-y-3.5 p-3.5 rounded-2xl bg-neutral-950/60 border border-neutral-800/80">
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold text-neutral-300">
                Calibrage Diapason de référence (La 4 / A4)
              </label>
              <span className="text-sm font-bold font-mono text-emerald-400">
                {settings.a4Frequency} Hz
              </span>
            </div>

            {/* A4 Slider */}
            <input
              type="range"
              min={415}
              max={466}
              step={1}
              value={settings.a4Frequency}
              onChange={(e) => onUpdateSettings({ a4Frequency: parseInt(e.target.value, 10) })}
              className="w-full accent-emerald-500 bg-neutral-950 h-2 rounded-lg cursor-pointer"
            />

            {/* Quick Presets */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2.5">
              {a4Presets.map(p => (
                <button
                  key={p.freq}
                  onClick={() => onUpdateSettings({ a4Frequency: p.freq })}
                  className={`p-2 rounded-xl border text-left transition-all min-h-[44px] ${
                    settings.a4Frequency === p.freq
                      ? 'bg-emerald-950/40 border-emerald-500/60 text-emerald-300'
                      : 'bg-neutral-950 border-neutral-800 text-neutral-400 hover:text-white'
                  }`}
                >
                  <span className="text-xs font-bold block">{p.label}</span>
                  <span className="text-[10px] text-neutral-500 block truncate">{p.desc}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Visual Display Mode */}
          <div>
            <label className="block text-xs font-semibold text-neutral-300 mb-2">
              Mode d'affichage principal
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => onUpdateSettings({ displayMode: 'needle' })}
                className={`p-3 rounded-xl border text-left transition-all min-h-[48px] ${
                  settings.displayMode === 'needle'
                    ? 'bg-neutral-800 border-neutral-600 text-white'
                    : 'bg-neutral-950 border-neutral-800 text-neutral-400'
                }`}
              >
                <span className="text-xs font-bold block">Cadran à aiguille</span>
                <span className="text-[10px] text-neutral-500">Précision analogique amortie</span>
              </button>
              <button
                onClick={() => onUpdateSettings({ displayMode: 'strobe' })}
                className={`p-3 rounded-xl border text-left transition-all min-h-[48px] ${
                  settings.displayMode === 'strobe'
                    ? 'bg-neutral-800 border-neutral-600 text-white'
                    : 'bg-neutral-950 border-neutral-800 text-neutral-400'
                }`}
              >
                <span className="text-xs font-bold block">Stroboscope Virtuel</span>
                <span className="text-[10px] text-neutral-500">Mire rotative haute sensibilité</span>
              </button>
            </div>
          </div>

          {/* Notation System */}
          <div>
            <label className="block text-xs font-semibold text-neutral-300 mb-2">
              Système de notation musicale
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => onUpdateSettings({ notation: 'solfege' })}
                className={`p-2.5 rounded-xl border text-left transition-all min-h-[44px] ${
                  settings.notation === 'solfege'
                    ? 'bg-neutral-800 border-neutral-600 text-white'
                    : 'bg-neutral-950 border-neutral-800 text-neutral-400'
                }`}
              >
                <span className="text-xs font-bold block">Solfège (Do, Ré, Mi...)</span>
                <span className="text-[10px] text-neutral-500">Tradition française / latine</span>
              </button>
              <button
                onClick={() => onUpdateSettings({ notation: 'international' })}
                className={`p-2.5 rounded-xl border text-left transition-all min-h-[44px] ${
                  settings.notation === 'international'
                    ? 'bg-neutral-800 border-neutral-600 text-white'
                    : 'bg-neutral-950 border-neutral-800 text-neutral-400'
                }`}
              >
                <span className="text-xs font-bold block">International (C, D, E...)</span>
                <span className="text-[10px] text-neutral-500">Standard anglo-saxon</span>
              </button>
            </div>
          </div>

          {/* Tuning Tolerance Threshold */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold text-neutral-300">
                Seuil de justesse (Tolérance en Cents)
              </label>
              <span className="text-xs font-mono text-emerald-400">
                ±{settings.toleranceCents} Cents
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[
                { val: 1, label: '±1 ¢', desc: 'Studio exigeant' },
                { val: 3, label: '±3 ¢', desc: 'Standard recommandé' },
                { val: 5, label: '±5 ¢', desc: 'Concert / Tolérant' }
              ].map(t => (
                <button
                  key={t.val}
                  onClick={() => onUpdateSettings({ toleranceCents: t.val })}
                  className={`p-2 rounded-xl border text-left transition-all min-h-[44px] ${
                    settings.toleranceCents === t.val
                      ? 'bg-neutral-800 border-neutral-600 text-white'
                      : 'bg-neutral-950 border-neutral-800 text-neutral-400'
                  }`}
                >
                  <span className="text-xs font-bold block">{t.label}</span>
                  <span className="text-[10px] text-neutral-500 block">{t.desc}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Microphone Sensitivity / Noise Gate */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold text-neutral-300">
                Sensibilité du microphone (Écoute continue)
              </label>
              <span className="text-xs font-mono text-emerald-400 font-bold">
                {Math.round(settings.sensitivity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.1}
              max={1.0}
              step={0.05}
              value={settings.sensitivity}
              onChange={(e) => onUpdateSettings({ sensitivity: parseFloat(e.target.value) })}
              className="w-full accent-emerald-500 bg-neutral-950 h-2 rounded-lg cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-neutral-500 mt-1 font-mono">
              <span>Filtre sélectif</span>
              <span>Ultra-sensible (résonance fine)</span>
            </div>
          </div>

          </div>

          {/* DATABASE & SYSTEM OPTIMIZATION SECTION */}
          <div className="p-3.5 rounded-2xl bg-neutral-950/60 border border-neutral-800/80">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-emerald-400" />
                <h3 className="text-xs font-bold text-white uppercase font-mono tracking-wider">
                  Base de Données & Moteur Audio
                </h3>
              </div>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 font-mono">
                IndexedDB v3 + Cache L1
              </span>
            </div>

            {/* Metrics Grid */}
            <div className="grid grid-cols-4 gap-2 p-3 rounded-2xl bg-neutral-950 border border-neutral-800 mb-3">
              <div>
                <span className="text-[10px] text-neutral-500 uppercase font-mono block">Sessions</span>
                <span className="text-base font-bold font-mono text-white">{dbStats.sessionCount}</span>
              </div>
              <div>
                <span className="text-[10px] text-neutral-500 uppercase font-mono block">Accordages</span>
                <span className="text-base font-bold font-mono text-white">{dbStats.customInstrumentCount}</span>
              </div>
              <div>
                <span className="text-[10px] text-neutral-500 uppercase font-mono block">Morceaux</span>
                <span className="text-base font-bold font-mono text-sky-400">{dbStats.songCount}</span>
              </div>
              <div>
                <span className="text-[10px] text-neutral-500 uppercase font-mono block">Stockage</span>
                <span className="text-base font-bold font-mono text-emerald-400">{dbStats.estimatedStorageKb} Ko</span>
              </div>
            </div>

            {optimizeMessage && (
              <div className="p-2.5 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 text-xs flex items-center gap-2 mb-3 animate-in fade-in">
                <Check className="w-4 h-4 shrink-0" />
                <span>{optimizeMessage}</span>
              </div>
            )}

            {/* Actions: Optimize, Backup & Restore */}
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={handleOptimizeDb}
                className="p-2.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 border border-neutral-800 hover:border-neutral-700 text-neutral-200 text-xs font-semibold flex items-center justify-center gap-2 transition-all min-h-[42px]"
              >
                <Zap className="w-3.5 h-3.5 text-amber-400" />
                <span>Compacter la Base</span>
              </button>

              <button
                onClick={handleExportBackup}
                className="p-2.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 border border-neutral-800 hover:border-neutral-700 text-neutral-200 text-xs font-semibold flex items-center justify-center gap-2 transition-all min-h-[42px]"
              >
                <Download className="w-3.5 h-3.5 text-sky-400" />
                <span>Sauvegarde JSON</span>
              </button>
            </div>

            <div className="mt-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json"
                onChange={handleImportBackup}
                className="hidden"
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                className="w-full p-2.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 border border-neutral-800 hover:border-neutral-700 text-neutral-400 hover:text-neutral-200 text-xs font-medium flex items-center justify-center gap-2 transition-all min-h-[40px]"
              >
                <Upload className="w-3.5 h-3.5 text-neutral-400" />
                <span>Restaurer une Sauvegarde JSON</span>
              </button>
            </div>
          </div>
          </div>
        </div>
      </div>

      {/* Explicit Confirmation Modal for Google Drive Sync/Restore/Delete */}
      {pendingConfirm && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
          <div className="bg-neutral-900 border border-neutral-700 rounded-2xl w-full max-w-sm p-5 shadow-2xl space-y-4">
            <div className="flex items-center gap-2.5 text-amber-400">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h4 className="text-sm font-bold text-white">{pendingConfirm.title}</h4>
            </div>
            <p className="text-xs text-neutral-300 leading-relaxed">
              {pendingConfirm.message}
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                onClick={() => setPendingConfirm(null)}
                className="px-3.5 py-2 rounded-xl bg-neutral-800 text-xs font-semibold text-neutral-300 hover:text-white"
              >
                Annuler
              </button>
              <button
                onClick={executePendingDriveAction}
                className={`px-4 py-2 rounded-xl text-xs font-bold ${
                  pendingConfirm.action === 'delete'
                    ? 'bg-rose-500 hover:bg-rose-600 text-white'
                    : 'bg-sky-500 hover:bg-sky-400 text-neutral-950'
                }`}
              >
                {pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Google Drive Tabs / Lyrics / JSON Browser Modal */}
      <GoogleDriveBrowserModal
        isOpen={driveBrowserOpen}
        onClose={() => setDriveBrowserOpen(false)}
        initialMode={driveBrowserMode}
        googleUser={googleUser}
        hasDriveToken={hasDriveToken}
        onGoogleAuthUpdated={onGoogleAuthUpdated}
        settings={settings}
        currentInstrumentId={currentInstrumentId}
        onSongsImported={() => {
          setDbStats(tunerDatabase.getStats());
          setDriveStatusMsg('Tabs / paroles importés depuis Google Drive et sauvegardés localement.');
        }}
      />
    </div>
  );
};
