import React, { useState, useEffect, useCallback } from 'react';
import {
  Cloud,
  CloudDownload,
  CloudUpload,
  Search,
  X,
  FileText,
  FileJson,
  FileType,
  Folder,
  Check,
  RefreshCw,
  AlertTriangle,
  ExternalLink,
  HardDrive
} from 'lucide-react';
import { GoogleSignInButton } from './GoogleSignInButton';
import {
  GoogleUserProfile,
  DriveUserFile,
  DriveAuthError,
  signInWithGoogleDrive,
  autoRestoreFromDriveOnLogin,
  getCachedDriveToken,
  listUserDriveFiles,
  importDriveFileIntoLocal,
  exportSongToDriveFolder,
  exportLibraryJsonToDriveFolder,
  pushLocalToDriveFull
} from '../utils/googleDriveSync';
import { SongData } from '../utils/songTabsParser';
import { TunerSettings } from '../types/tuner';
import { tunerDatabase } from '../utils/tunerDatabase';

export type DriveBrowserMode = 'import' | 'export';

interface GoogleDriveBrowserModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: DriveBrowserMode;
  googleUser: GoogleUserProfile | null;
  hasDriveToken: boolean;
  onGoogleAuthUpdated?: (user: GoogleUserProfile | null, hasToken: boolean) => void;
  activeSong?: SongData | null;
  settings?: TunerSettings;
  currentInstrumentId?: string;
  onSongsImported?: (songs: SongData[]) => void;
}

type FilterId = 'all' | 'accordia' | 'tabs' | 'pdf' | 'json';

type PendingExportConfirm =
  | { type: 'song'; title: string; message: string }
  | { type: 'library-json'; title: string; message: string }
  | { type: 'full-push'; title: string; message: string };

function formatFileSize(sizeStr?: string): string {
  const bytes = Number(sizeStr);
  if (!bytes || Number.isNaN(bytes)) return '';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

export const GoogleDriveBrowserModal: React.FC<GoogleDriveBrowserModalProps> = ({
  isOpen,
  onClose,
  initialMode = 'import',
  googleUser,
  hasDriveToken,
  onGoogleAuthUpdated,
  activeSong = null,
  settings,
  currentInstrumentId = 'guitar-standard',
  onSongsImported
}) => {
  const [mode, setMode] = useState<DriveBrowserMode>(initialMode);
  const [filter, setFilter] = useState<FilterId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [files, setFiles] = useState<DriveUserFile[]>([]);
  const [accordiaFolderLink, setAccordiaFolderLink] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [pendingExport, setPendingExport] = useState<PendingExportConfirm | null>(null);

  const isAuthenticated = Boolean(googleUser && (hasDriveToken || getCachedDriveToken()) && !needsReauth);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setStatusMessage(null);
      setErrorMessage(null);
      setPendingExport(null);
      setSelectedIds(new Set());
      if (getCachedDriveToken()) {
        setNeedsReauth(false);
      }
    }
  }, [isOpen, initialMode]);

  const fetchFiles = useCallback(
    async (queryOverride?: string, filterOverride?: FilterId) => {
      const token = getCachedDriveToken();
      if (!token) return;
      setIsLoadingFiles(true);
      setErrorMessage(null);
      try {
        const res = await listUserDriveFiles({
          query: queryOverride ?? searchQuery,
          filter: filterOverride ?? filter,
          tokenOverride: token
        });
        setFiles(res.files);
        setAccordiaFolderLink(res.accordiaFolder?.webViewLink || null);
      } catch (err: unknown) {
        if (err instanceof DriveAuthError) {
          setNeedsReauth(true);
          onGoogleAuthUpdated?.(googleUser, false);
        }
        setErrorMessage((err as Error)?.message || 'Impossible de lister vos fichiers Google Drive.');
      } finally {
        setIsLoadingFiles(false);
      }
    },
    [searchQuery, filter, googleUser, onGoogleAuthUpdated]
  );

  useEffect(() => {
    if (!isOpen || mode !== 'import' || !isAuthenticated) return;
    const timer = window.setTimeout(() => {
      fetchFiles(searchQuery, filter);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [isOpen, mode, isAuthenticated, filter, searchQuery, fetchFiles]);

  if (!isOpen) return null;

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await signInWithGoogleDrive();
      setNeedsReauth(false);
      onGoogleAuthUpdated?.(res.user, true);
      if (settings) {
        try {
          const autoRes = await autoRestoreFromDriveOnLogin(
            settings,
            currentInstrumentId || 'guitar-standard',
            res.accessToken
          );
          if (autoRes.restored && autoRes.result) {
            onSongsImported?.(autoRes.result.mergedPayload.songs || []);
            setStatusMessage(
              `Sauvegarde restaurée automatiquement : ${autoRes.result.songsCount} tab(s), ${autoRes.result.recordingsCount} enregistrement(s), ${autoRes.result.instrumentsCount} accordage(s).`
            );
          }
        } catch {
          // Non-blocking: continue browsing Drive even if no appData backup exists yet
        }
      }
      if (mode === 'import') {
        await fetchFiles(searchQuery, filter);
      }
    } catch (err: unknown) {
      setErrorMessage((err as Error)?.message || 'Échec de connexion avec Google.');
    } finally {
      setIsSigningIn(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleImportFiles = async (targets: DriveUserFile[]) => {
    if (targets.length === 0) return;
    setIsProcessing(true);
    setErrorMessage(null);
    setStatusMessage(null);
    const allImportedSongs: SongData[] = [];
    let sessionsCount = 0;
    let instrumentsCount = 0;

    try {
      for (const file of targets) {
        const res = await importDriveFileIntoLocal(file);
        allImportedSongs.push(...res.songsImported);
        sessionsCount += res.sessionsImported;
        instrumentsCount += res.instrumentsImported;
      }

      setSelectedIds(new Set());
      const parts: string[] = [];
      if (allImportedSongs.length > 0) parts.push(`${allImportedSongs.length} tab(s)/paroles`);
      if (instrumentsCount > 0) parts.push(`${instrumentsCount} accordage(s)`);
      if (sessionsCount > 0) parts.push(`${sessionsCount} session(s)`);
      setStatusMessage(
        `Importation réussie depuis Google Drive : ${parts.join(', ') || 'données mises à jour'}.`
      );
      onSongsImported?.(allImportedSongs);
    } catch (err: unknown) {
      if (err instanceof DriveAuthError) {
        setNeedsReauth(true);
        onGoogleAuthUpdated?.(googleUser, false);
      }
      setErrorMessage((err as Error)?.message || "Erreur lors de l'importation depuis Google Drive.");
    } finally {
      setIsProcessing(false);
    }
  };

  const executeConfirmedExport = async () => {
    if (!pendingExport) return;
    const action = pendingExport;
    setPendingExport(null);
    setIsProcessing(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      if (action.type === 'song' && activeSong) {
        const res = await exportSongToDriveFolder(activeSong);
        if (res.folderLink) setAccordiaFolderLink(res.folderLink);
        setStatusMessage(
          `« ${res.file.name} » a été envoyé dans votre dossier Google Drive « ${res.folderName} ».`
        );
      } else if (action.type === 'library-json') {
        const res = await exportLibraryJsonToDriveFolder();
        if (res.folderLink) setAccordiaFolderLink(res.folderLink);
        setStatusMessage(
          `Bibliothèque (${res.songsCount} morceaux + accordages & sessions) envoyée dans le dossier « ${res.folderName} » (${res.file.name}).`
        );
      } else if (action.type === 'full-push' && settings) {
        const res = await pushLocalToDriveFull(settings, currentInstrumentId);
        setStatusMessage(
          `Transfert Local → Drive terminé : ${res.songsCount} tab(s)/paroles, ${res.recordingsCount} enregistrement(s), ${res.instrumentsCount} accordage(s), ${res.sessionsCount} session(s).`
        );
      }
    } catch (err: unknown) {
      if (err instanceof DriveAuthError) {
        setNeedsReauth(true);
        onGoogleAuthUpdated?.(googleUser, false);
      }
      setErrorMessage((err as Error)?.message || "Erreur lors de l'envoi vers Google Drive.");
    } finally {
      setIsProcessing(false);
    }
  };

  const renderFileIcon = (iconType: DriveUserFile['iconType']) => {
    if (iconType === 'pdf') return <FileType className="w-4 h-4 text-rose-400 shrink-0" />;
    if (iconType === 'json') return <FileJson className="w-4 h-4 text-amber-400 shrink-0" />;
    if (iconType === 'doc') return <FileText className="w-4 h-4 text-sky-400 shrink-0" />;
    return <FileText className="w-4 h-4 text-emerald-400 shrink-0" />;
  };

  const filterChips: Array<{ id: FilterId; label: string }> = [
    { id: 'all', label: 'Tous (Accordia)' },
    { id: 'accordia', label: 'Dossier Accordia' },
    { id: 'tabs', label: 'Tabs / Texte' },
    { id: 'pdf', label: 'PDF' },
    { id: 'json', label: 'JSON' }
  ];

  const dbStats = tunerDatabase.getStats();

  return (
    <div className="fixed inset-0 z-[70] flex flex-col justify-end sm:justify-center items-center bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="bg-neutral-900 border-t sm:border border-neutral-800 rounded-t-3xl sm:rounded-3xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden pb-safe">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-neutral-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-sky-500/15 border border-sky-500/35 flex items-center justify-center text-sky-400 shrink-0">
              <Cloud className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-white truncate">
                Google Drive · Tabs &amp; Paroles
              </h2>
              <p className="text-[11px] text-neutral-400 truncate">
                Sauvegarde et accès limités au dossier « Accordia » et à vos fichiers créés par l&apos;app
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-neutral-400 hover:text-white hover:bg-neutral-800 shrink-0"
            title="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="px-4 sm:px-5 pt-3 pb-2 shrink-0">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-neutral-950 border border-neutral-800">
            <button
              onClick={() => {
                setMode('import');
                setErrorMessage(null);
                setStatusMessage(null);
              }}
              className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                mode === 'import'
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                  : 'text-neutral-400 hover:text-neutral-200 border border-transparent'
              }`}
            >
              <CloudDownload className="w-3.5 h-3.5" />
              <span>Importer (Drive → Local)</span>
            </button>
            <button
              onClick={() => {
                setMode('export');
                setErrorMessage(null);
                setStatusMessage(null);
              }}
              className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                mode === 'export'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-neutral-400 hover:text-neutral-200 border border-transparent'
              }`}
            >
              <CloudUpload className="w-3.5 h-3.5" />
              <span>Envoyer (Local → Drive)</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-3 space-y-3">
          {!isAuthenticated ? (
            <div className="p-6 rounded-2xl bg-neutral-950 border border-neutral-800 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400 mx-auto">
                <Cloud className="w-6 h-6" />
              </div>
              <div className="space-y-1.5 max-w-md mx-auto">
                <h3 className="text-sm font-bold text-white">
                  {googleUser
                    ? 'Reconnectez-vous à Google Drive'
                    : 'Connectez votre compte Google'}
                </h3>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  La connexion permet de sauvegarder vos tablatures, paroles, accordages et réglages dans votre espace privé Google Drive et votre dossier « Accordia », sans accéder au reste de vos fichiers Drive.
                </p>
              </div>
              <div className="max-w-xs mx-auto">
                <GoogleSignInButton
                  onClick={handleSignIn}
                  disabled={isSigningIn}
                  label={
                    isSigningIn
                      ? 'Connexion en cours...'
                      : googleUser
                      ? 'Réautoriser Google Drive'
                      : 'Se connecter avec Google'
                  }
                />
              </div>
              {errorMessage && (
                <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-300 text-xs text-left">
                  {errorMessage}
                </div>
              )}
            </div>
          ) : mode === 'import' ? (
            <>
              {/* Search & Refresh */}
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Rechercher une tab, paroles, PDF ou sauvegarde JSON..."
                    className="w-full pl-8 pr-8 py-2 rounded-xl bg-neutral-950 border border-neutral-800 focus:border-sky-400 text-xs text-white placeholder-neutral-500 focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <button
                  onClick={() => fetchFiles(searchQuery, filter)}
                  disabled={isLoadingFiles}
                  className="p-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 border border-neutral-800 text-neutral-300 disabled:opacity-50"
                  title="Actualiser la liste"
                >
                  <RefreshCw className={`w-4 h-4 ${isLoadingFiles ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {/* Filters */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {filterChips.map((chip) => (
                  <button
                    key={chip.id}
                    onClick={() => setFilter(chip.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap border transition-all ${
                      filter === chip.id
                        ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                        : 'bg-neutral-950 text-neutral-400 border-neutral-800 hover:text-white'
                    }`}
                  >
                    {chip.id === 'accordia' && <Folder className="w-3 h-3 inline mr-1 -mt-0.5" />}
                    {chip.label}
                  </button>
                ))}
              </div>

              {/* Status / Error */}
              {statusMessage && (
                <div className="p-2.5 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 text-xs flex items-center gap-2">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>{statusMessage}</span>
                </div>
              )}
              {errorMessage && (
                <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-300 text-xs">
                  {errorMessage}
                </div>
              )}

              {/* Files List */}
              {isLoadingFiles ? (
                <div className="space-y-2 py-2">
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="h-14 rounded-xl bg-neutral-950 border border-neutral-800 animate-pulse"
                    />
                  ))}
                </div>
              ) : files.length === 0 ? (
                <div className="p-6 rounded-2xl bg-neutral-950 border border-neutral-800 text-center space-y-2">
                  <Folder className="w-7 h-7 text-neutral-600 mx-auto" />
                  <p className="text-xs font-semibold text-neutral-300">
                    Aucun fichier compatible trouvé
                  </p>
                  <p className="text-[11px] text-neutral-500">
                    {filter === 'accordia'
                      ? 'Le dossier « Accordia » est vide ou pas encore créé. Utilisez l\'onglet « Envoyer » pour y transférer vos tablatures.'
                      : 'Seuls les fichiers créés par Accordia sont visibles ici. Pour importer un fichier externe (.txt, .pdf), utilisez « Ajouter Tab » ou « Importer PDF ».'}
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {files.map((file) => {
                    const checked = selectedIds.has(file.id);
                    return (
                      <div
                        key={file.id}
                        className={`flex items-center justify-between gap-2.5 p-2.5 rounded-xl border transition-all ${
                          checked
                            ? 'bg-sky-500/10 border-sky-500/40'
                            : 'bg-neutral-950 border-neutral-800 hover:border-neutral-700'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleSelect(file.id)}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                        >
                          <div
                            className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                              checked
                                ? 'bg-sky-500 border-sky-400 text-neutral-950'
                                : 'border-neutral-600 bg-neutral-900'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </div>
                          {renderFileIcon(file.iconType)}
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-white truncate">
                              {file.name}
                            </div>
                            <div className="text-[10px] text-neutral-500 font-mono flex items-center gap-2">
                              <span>
                                {file.iconType === 'doc'
                                  ? 'Google Doc'
                                  : file.iconType === 'pdf'
                                  ? 'PDF'
                                  : file.iconType === 'json'
                                  ? 'JSON'
                                  : 'Tab / Texte'}
                              </span>
                              {file.size && <span>{formatFileSize(file.size)}</span>}
                              {file.modifiedTime && (
                                <span>
                                  {new Date(file.modifiedTime).toLocaleDateString('fr-FR')}
                                </span>
                              )}
                            </div>
                          </div>
                        </button>

                        <button
                          onClick={() => handleImportFiles([file])}
                          disabled={isProcessing}
                          className="px-2.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 text-[11px] font-bold flex items-center gap-1 shrink-0 disabled:opacity-50"
                        >
                          <CloudDownload className="w-3 h-3" />
                          <span>Importer</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Bulk import bar */}
              {selectedIds.size > 0 && (
                <div className="sticky bottom-0 pt-2">
                  <button
                    onClick={() =>
                      handleImportFiles(files.filter((f) => selectedIds.has(f.id)))
                    }
                    disabled={isProcessing}
                    className="w-full py-2.5 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-neutral-950 text-xs font-bold flex items-center justify-center gap-2 shadow-lg disabled:opacity-50"
                  >
                    <CloudDownload className={`w-4 h-4 ${isProcessing ? 'animate-bounce' : ''}`} />
                    <span>
                      {isProcessing
                        ? 'Importation en cours...'
                        : `Importer ${selectedIds.size} fichier(s) sélectionné(s) en local`}
                    </span>
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-3">
              {statusMessage && (
                <div className="p-2.5 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 text-xs flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{statusMessage}</span>
                  </div>
                  {accordiaFolderLink && (
                    <a
                      href={accordiaFolderLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sky-300 hover:text-white flex items-center gap-1 text-[11px] font-semibold shrink-0"
                    >
                      <span>Ouvrir</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              )}
              {errorMessage && (
                <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-300 text-xs">
                  {errorMessage}
                </div>
              )}

              {/* Option 1: Export active song */}
              {activeSong && (
                <div className="p-3.5 rounded-2xl bg-neutral-950 border border-neutral-800 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Envoyer le morceau actuel (.txt)</span>
                      </h3>
                      <p className="text-[11px] text-neutral-400 mt-0.5 truncate">
                        {activeSong.title} — {activeSong.artist}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() =>
                      setPendingExport({
                        type: 'song',
                        title: 'Envoyer cette tab sur Google Drive ?',
                        message: `Le fichier « ${activeSong.title}.txt » sera créé ou mis à jour dans le dossier « Accordia » de votre Google Drive.`
                      })
                    }
                    disabled={isProcessing}
                    className="w-full py-2 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-200 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <CloudUpload className="w-3.5 h-3.5" />
                    <span>Envoyer vers le dossier « Accordia »</span>
                  </button>
                </div>
              )}

              {/* Option 2: Export all songs/library JSON to visible Drive folder */}
              <div className="p-3.5 rounded-2xl bg-neutral-950 border border-neutral-800 space-y-2.5">
                <div>
                  <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
                    <FileJson className="w-3.5 h-3.5 text-amber-400" />
                    <span>Exporter toute la bibliothèque dans « Accordia » (.json)</span>
                  </h3>
                  <p className="text-[11px] text-neutral-400 mt-0.5">
                    {dbStats.songCount} tabs/paroles, {dbStats.customInstrumentCount} accordage(s) personnalisé(s) et {dbStats.sessionCount} session(s) dans un fichier visible et portable sur votre Drive.
                  </p>
                </div>
                <button
                  onClick={() =>
                    setPendingExport({
                      type: 'library-json',
                      title: 'Exporter la bibliothèque vers Google Drive ?',
                      message: `Un fichier JSON contenant vos ${dbStats.songCount} tabs/paroles, ${dbStats.customInstrumentCount} accordage(s) et ${dbStats.sessionCount} session(s) sera enregistré dans le dossier « Accordia » de votre Google Drive.`
                    })
                  }
                  disabled={isProcessing}
                  className="w-full py-2 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <CloudUpload className="w-3.5 h-3.5" />
                  <span>Exporter la bibliothèque (.json)</span>
                </button>
              </div>

              {/* Option 3: Full Local -> Drive backup (appDataFolder) */}
              {settings && (
                <div className="p-3.5 rounded-2xl bg-neutral-950 border border-sky-500/25 space-y-2.5">
                  <div>
                    <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
                      <HardDrive className="w-3.5 h-3.5 text-sky-400" />
                      <span>Sauvegarde complète Local → Drive (privée)</span>
                    </h3>
                    <p className="text-[11px] text-neutral-400 mt-0.5">
                      Transfère toutes vos données locales (tabs, paroles, accordages, sessions, enregistrements audio et réglages) vers votre sauvegarde privée Google Drive pour restauration ultérieure sur n&apos;importe quel appareil.
                    </p>
                  </div>
                  <button
                    onClick={() =>
                      setPendingExport({
                        type: 'full-push',
                        title: 'Transférer Local → Google Drive ?',
                        message: `Cette action va remplacer la sauvegarde privée sur votre Google Drive par vos données locales actuelles (${dbStats.songCount} tabs/paroles, ${dbStats.customInstrumentCount} accordage(s), ${dbStats.sessionCount} session(s), enregistrements audio et réglages).`
                      })
                    }
                    disabled={isProcessing}
                    className="w-full py-2 px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-200 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <CloudUpload className={`w-3.5 h-3.5 ${isProcessing ? 'animate-bounce' : ''}`} />
                    <span>{isProcessing ? 'Transfert en cours...' : 'Tout transférer vers Drive'}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Explicit Confirmation Modal */}
      {pendingExport && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
          <div className="bg-neutral-900 border border-neutral-700 rounded-2xl w-full max-w-sm p-5 shadow-2xl space-y-4">
            <div className="flex items-center gap-2.5 text-amber-400">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h4 className="text-sm font-bold text-white">{pendingExport.title}</h4>
            </div>
            <p className="text-xs text-neutral-300 leading-relaxed">{pendingExport.message}</p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                onClick={() => setPendingExport(null)}
                className="px-3.5 py-2 rounded-xl bg-neutral-800 text-xs font-semibold text-neutral-300 hover:text-white"
              >
                Annuler
              </button>
              <button
                onClick={executeConfirmedExport}
                className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-neutral-950 text-xs font-bold"
              >
                Confirmer l&apos;envoi
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
