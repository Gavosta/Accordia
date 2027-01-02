import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  SongData, 
  SongLine, 
  parseSongText, 
  transposeSongText, 
  transposeChord,
  extractYouTubeVideoId
} from '../utils/songTabsParser';
import { tunerDatabase } from '../utils/tunerDatabase';
import { 
  getUltimateChartChord, 
  UltimateChordEntry,
  ALL_TONALITY_OPTIONS,
  normalizeTonalityId,
  shiftTonalityBySemitones,
  getShortestSemitoneShift,
  getAllPossibleChordsForKey,
  KeyChordItem
} from '../utils/ultimateChordChartData';
import { getGuitarVoicingsForChord, GuitarChordVoicing } from '../utils/guitarVoicingsDatabase';
import { ChordQuality } from '../utils/chordDatabase';
import { toneGenerator } from '../utils/audioToneGenerator';
import { NOTE_NAMES } from '../utils/temperaments';
import { NoteName, TunerSettings } from '../types/tuner';
import { PdfTabConverterModal } from './PdfTabConverterModal';
import { PdfChordDiagramMini } from './PdfChordDiagramMini';
import {
  AlignedChordsAboveLyrics,
  AlignedChordLine,
  InlineBracketedChordLine,
  isChordsLegendHeader
} from './AlignedChordSheetLine';
import { extractChordsFromText, guessSongKey, DetectedChordInfo } from '../utils/pdfTabExtractor';
import { GoogleUserProfile, uploadVideoFileToDriveFolder } from '../utils/googleDriveSync';
import { GoogleDriveBrowserModal, DriveBrowserMode } from './GoogleDriveBrowserModal';
import { 
  X, 
  Play, 
  Pause, 
  Plus, 
  Upload, 
  FileText, 
  Minus, 
  RotateCcw, 
  Trash2, 
  Check, 
  Volume2, 
  Music, 
  BookOpen, 
  ChevronRight,
  Database,
  Edit3,
  Copy,
  Download,
  Search,
  Sparkles,
  Save,
  AlertCircle,
  HelpCircle,
  RefreshCw,
  Layers,
  ChevronDown,
  ChevronUp,
  FolderGit2,
  FileCheck,
  SlidersHorizontal,
  Cloud,
  Video,
  ExternalLink,
  Link2
} from 'lucide-react';
import { 
  groupSongs, 
  findSongGroup, 
  detectVersionType, 
  extractCleanTitle, 
  computeSongGroupKey, 
  COMMON_VERSION_PRESETS, 
  SongGroup 
} from '../utils/songGrouping';

interface SongTabsSheetProps {
  isOpen: boolean;
  onClose: () => void;
  a4Frequency: number;
  googleUser?: GoogleUserProfile | null;
  hasDriveToken?: boolean;
  onGoogleAuthUpdated?: (user: GoogleUserProfile | null, hasToken: boolean) => void;
  settings?: TunerSettings;
  currentInstrumentId?: string;
}

const GUITAR_TUNING_MIDI = [40, 45, 50, 55, 59, 64];

const FLAT_TO_SHARP_NOTE: Record<string, NoteName> = {
  'C': 'C', 'B#': 'C',
  'C#': 'C#', 'Db': 'C#',
  'D': 'D',
  'D#': 'D#', 'Eb': 'D#',
  'E': 'E', 'Fb': 'E',
  'F': 'F', 'E#': 'F',
  'F#': 'F#', 'Gb': 'F#',
  'G': 'G',
  'G#': 'G#', 'Ab': 'G#',
  'A': 'A',
  'A#': 'A#', 'Bb': 'A#',
  'B': 'B', 'Cb': 'B'
};

function mapChartTypeToVoicingQuality(typeRaw: string): ChordQuality {
  const t = typeRaw.trim();
  if (t === 'Major' || t === 'maj' || t === '') return 'major';
  if (t === 'Minor' || t === 'm' || t === 'min') return 'minor';
  if (t === '7' || t === 'maj7' || t === 'm7' || t === 'sus4' || t === 'sus2' || t === 'dim' || t === 'm7b5' || t === 'aug' || t === '9' || t === 'add9' || t === '5' || t === '6' || t === 'm6') {
    return t as ChordQuality;
  }
  return 'major';
}

function formatFretsDisplay(frets: number[]): string {
  return frets.map(f => (f < 0 ? 'X' : String(f))).join(' ');
}

export const SongTabsSheet: React.FC<SongTabsSheetProps> = ({
  isOpen,
  onClose,
  a4Frequency,
  googleUser = null,
  hasDriveToken = false,
  onGoogleAuthUpdated,
  settings,
  currentInstrumentId = 'guitar-standard'
}) => {
  // Sync state with centralized IndexedDB storage
  const [songs, setSongs] = useState<SongData[]>(() => tunerDatabase.getSongs());
  const [activeSongId, setActiveSongId] = useState<string>(() => {
    const list = tunerDatabase.getSongs();
    try {
      const savedId = localStorage.getItem('accordeur_virtuose_active_song_id');
      if (savedId && list.some(s => s.id === savedId)) return savedId;
    } catch {}
    return list[0]?.id || '';
  });

  const [transposeOffset, setTransposeOffset] = useState<number>(0);
  const [transposeTabFrets, setTransposeTabFrets] = useState<boolean>(true);
  const [fontSize, setFontSize] = useState<'sm' | 'md' | 'lg'>('md');
  const [isAutoScrolling, setIsAutoScrolling] = useState<boolean>(false);
  const [autoScrollOnLoad, setAutoScrollOnLoad] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('accordeur_virtuose_autoscroll_onload');
      return saved !== 'false';
    } catch {
      return true;
    }
  });
  const [scrollSpeed, setScrollSpeed] = useState<number>(1.5); // 0.5 to 5.0

  // Key chords & frets panel state
  const [showKeyChordsPanel, setShowKeyChordsPanel] = useState<boolean>(true);
  const [keyChordsFilter, setKeyChordsFilter] = useState<'all' | 'diatonic' | 'extensions' | 'song'>('all');
  const [selectedVoicingChord, setSelectedVoicingChord] = useState<{ name: string; root: string; type: string } | null>(null);
  
  // Modals & Drawers
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [isPdfModalOpen, setIsPdfModalOpen] = useState<boolean>(false);
  const [isDriveModalOpen, setIsDriveModalOpen] = useState<boolean>(false);
  const [driveModalMode, setDriveModalMode] = useState<DriveBrowserMode>('import');
  const [parentSongForPdf, setParentSongForPdf] = useState<SongData | null>(null);
  const [isAnalyzingPdf, setIsAnalyzingPdf] = useState<boolean>(false);
  const [analyzingStatus, setAnalyzingStatus] = useState<string>('');
  const [recentlyImportedSong, setRecentlyImportedSong] = useState<SongData | null>(null);
  const [displayViewMode, setDisplayViewMode] = useState<'interactive' | 'fullText'>('interactive');
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');
  const [isSongListOpen, setIsSongListOpen] = useState<boolean>(false);
  const [deleteConfirmSongId, setDeleteConfirmSongId] = useState<string | null>(null);
  const [inspectedChord, setInspectedChord] = useState<string | null>(null);
  const [expandedGroupKeys, setExpandedGroupKeys] = useState<Record<string, boolean>>({});
  
  // Search in library drawer
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Status & Notification Toasts
  const [syncToast, setSyncToast] = useState<{ message: string; type: 'success' | 'info' } | null>(null);

  // Form state
  const [formId, setFormId] = useState<string>('');
  const [formTitle, setFormTitle] = useState('');
  const [formArtist, setFormArtist] = useState('');
  const [formKey, setFormKey] = useState('');
  const [formCapo, setFormCapo] = useState<number>(0);
  const [formRawText, setFormRawText] = useState('');
  const [formVersionType, setFormVersionType] = useState<string>('Accords & Paroles');
  const [formCustomVersion, setFormCustomVersion] = useState<string>('');
  const [formYoutubeUrl, setFormYoutubeUrl] = useState('');
  const [formDriveVideoFileId, setFormDriveVideoFileId] = useState<string | undefined>(undefined);
  const [formDriveVideoFileName, setFormDriveVideoFileName] = useState<string | undefined>(undefined);
  const [formDriveVideoWebViewLink, setFormDriveVideoWebViewLink] = useState<string | undefined>(undefined);
  const [isUploadingVideo, setIsUploadingVideo] = useState(false);
  const [videoUploadError, setVideoUploadError] = useState<string | null>(null);
  const [showVideoPlayer, setShowVideoPlayer] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const rafIdRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number | null>(null);
  const scrollAccumulatorRef = useRef<number>(0);

  // Persist autoScrollOnLoad preference
  useEffect(() => {
    try {
      localStorage.setItem('accordeur_virtuose_autoscroll_onload', String(autoScrollOnLoad));
    } catch {
      // Ignore storage errors
    }
  }, [autoScrollOnLoad]);

  // Persist active song selection across reloads
  useEffect(() => {
    try {
      if (activeSongId) {
        localStorage.setItem('accordeur_virtuose_active_song_id', activeSongId);
      } else {
        localStorage.removeItem('accordeur_virtuose_active_song_id');
      }
    } catch {}
  }, [activeSongId]);

  // Subscribe to real-time changes in tunerDatabase
  useEffect(() => {
    const unsubscribe = tunerDatabase.subscribe(() => {
      const updatedList = tunerDatabase.getSongs();
      setSongs([...updatedList]);
      setActiveSongId(prev =>
        updatedList.some(s => s.id === prev) ? prev : (updatedList[0]?.id || '')
      );
    });
    return unsubscribe;
  }, []);

  // Show temporary toast
  const triggerToast = (message: string, type: 'success' | 'info' = 'success') => {
    setSyncToast({ message, type });
    setTimeout(() => {
      setSyncToast(null);
    }, 3500);
  };

  const activeSong = useMemo(() => {
    return songs.find(s => s.id === activeSongId) || songs[0] || null;
  }, [songs, activeSongId]);

  // Transposed song text & parsed lines (chords + optional tab fret transposition)
  const transposedText = useMemo(() => {
    if (!activeSong) return '';
    return transposeSongText(activeSong.rawText, transposeOffset, { transposeTabFrets });
  }, [activeSong, transposeOffset, transposeTabFrets]);

  const parsedLines = useMemo(() => {
    return parseSongText(transposedText);
  }, [transposedText]);

  // Unique chords detected in the currently displayed song (with transposition)
  const detectedSongChords = useMemo(() => {
    return extractChordsFromText(transposedText);
  }, [transposedText]);

  // Determine base tonality & shifted tonality based on transposeOffset
  const baseSongKeyId = useMemo(() => {
    if (!activeSong) return 'C';
    const rawOriginalChords = extractChordsFromText(activeSong.rawText);
    const inferred = activeSong.key || guessSongKey(rawOriginalChords) || 'C';
    return normalizeTonalityId(inferred);
  }, [activeSong]);

  const currentTonality = useMemo(() => {
    return shiftTonalityBySemitones(baseSongKeyId, transposeOffset);
  }, [baseSongKeyId, transposeOffset]);

  const keyChordsData = useMemo(() => {
    return getAllPossibleChordsForKey(currentTonality.id);
  }, [currentTonality.id]);

  // Auto-activate smooth auto-scroll whenever sheet opens or active song changes
  useEffect(() => {
    if (!isOpen) {
      setIsAutoScrolling(false);
      return;
    }

    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
    scrollAccumulatorRef.current = 0;
    lastFrameTimeRef.current = null;

    if (activeSong?.scrollSpeed && activeSong.scrollSpeed >= 0.5 && activeSong.scrollSpeed <= 5) {
      setScrollSpeed(activeSong.scrollSpeed);
    }

    if (autoScrollOnLoad && activeSong?.rawText) {
      const timer = window.setTimeout(() => {
        setIsAutoScrolling(true);
      }, 280);
      return () => window.clearTimeout(timer);
    } else {
      setIsAutoScrolling(false);
    }
  }, [isOpen, activeSongId, autoScrollOnLoad]);

  // Smooth sub-pixel requestAnimationFrame auto-scroll loop
  useEffect(() => {
    if (!isAutoScrolling || !isOpen) {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      lastFrameTimeRef.current = null;
      return;
    }

    const step = (timestamp: number) => {
      const container = scrollContainerRef.current;
      if (!container) return;

      if (lastFrameTimeRef.current === null) {
        lastFrameTimeRef.current = timestamp;
      }

      const deltaSeconds = Math.min(0.1, (timestamp - lastFrameTimeRef.current) / 1000);
      lastFrameTimeRef.current = timestamp;

      // Speed 1 = ~18px/sec, Speed 2 = ~36px/sec, Speed 5 = ~90px/sec
      const pxDelta = scrollSpeed * 18 * deltaSeconds;
      scrollAccumulatorRef.current += pxDelta;

      if (scrollAccumulatorRef.current >= 1) {
        const wholePx = Math.floor(scrollAccumulatorRef.current);
        scrollAccumulatorRef.current -= wholePx;
        container.scrollTop += wholePx;

        // Auto-stop at the bottom of the partition
        if (container.scrollTop + container.clientHeight >= container.scrollHeight - 2) {
          setIsAutoScrolling(false);
          return;
        }
      }

      rafIdRef.current = requestAnimationFrame(step);
    };

    rafIdRef.current = requestAnimationFrame(step);

    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      lastFrameTimeRef.current = null;
    };
  }, [isAutoScrolling, isOpen, scrollSpeed]);

  // Play chord from frets array
  const handlePlayFrets = (frets: number[]) => {
    const pitches: { note: NoteName; octave: number }[] = [];
    frets.forEach((f, sIdx) => {
      if (f >= 0 && sIdx < GUITAR_TUNING_MIDI.length) {
        const midi = GUITAR_TUNING_MIDI[sIdx] + f;
        const noteIdx = midi % 12;
        const octave = Math.floor(midi / 12) - 1;
        pitches.push({ note: NOTE_NAMES[noteIdx], octave });
      }
    });
    if (pitches.length > 0) {
      toneGenerator.playChord(pitches, 'guitar', false, a4Frequency);
    }
  };

  // Play chord sound
  const handlePlayChord = (chordStr: string) => {
    setInspectedChord(chordStr);

    const match = chordStr.match(/^([A-G][b#]?)(.*)$/);
    if (!match) return;

    const root = match[1];
    let quality = match[2] || 'Major';
    if (quality === 'm' || quality === 'min') quality = 'Minor';
    if (quality === '+') quality = 'aug';

    const entry = getUltimateChartChord(root, quality);
    handlePlayFrets(entry.frets);
  };

  // Open modal in create mode
  const handleOpenCreateModal = () => {
    setModalMode('create');
    setFormId('');
    setFormTitle('');
    setFormArtist('');
    setFormKey('');
    setFormCapo(0);
    setFormRawText('');
    setFormVersionType('Accords & Paroles');
    setFormCustomVersion('');
    setFormYoutubeUrl('');
    setFormDriveVideoFileId(undefined);
    setFormDriveVideoFileName(undefined);
    setFormDriveVideoWebViewLink(undefined);
    setVideoUploadError(null);
    setIsModalOpen(true);
  };

  // Open modal in edit mode
  const handleOpenEditModal = () => {
    if (!activeSong) return;
    setModalMode('edit');
    setFormId(activeSong.id);
    setFormTitle(activeSong.title);
    setFormArtist(activeSong.artist);
    setFormKey(activeSong.key || '');
    setFormCapo(activeSong.capo || 0);
    setFormRawText(activeSong.rawText);
    setFormYoutubeUrl(activeSong.youtubeUrl || '');
    setFormDriveVideoFileId(activeSong.driveVideoFileId);
    setFormDriveVideoFileName(activeSong.driveVideoFileName);
    setFormDriveVideoWebViewLink(activeSong.driveVideoWebViewLink);
    setVideoUploadError(null);
    const existingType = activeSong.versionType || detectVersionType(activeSong.title);
    const isStandardPreset = COMMON_VERSION_PRESETS.some(p => p.id === existingType);
    if (isStandardPreset) {
      setFormVersionType(existingType);
      setFormCustomVersion('');
    } else {
      setFormVersionType('Autre');
      setFormCustomVersion(existingType);
    }
    setIsModalOpen(true);
  };

  // Open modal to add companion tab/version (Solo, Intro, etc.) to a specific song
  const handleOpenAddCompanionModal = (parentSong: SongData, defaultType: string = 'Solo') => {
    setModalMode('create');
    setFormId('');
    setFormTitle(extractCleanTitle(parentSong.title));
    setFormArtist(parentSong.artist);
    setFormKey(parentSong.key || '');
    setFormCapo(parentSong.capo || 0);
    setFormVersionType(defaultType);
    setFormCustomVersion('');
    setFormYoutubeUrl(parentSong.youtubeUrl || '');
    setFormDriveVideoFileId(parentSong.driveVideoFileId);
    setFormDriveVideoFileName(parentSong.driveVideoFileName);
    setFormDriveVideoWebViewLink(parentSong.driveVideoWebViewLink);
    setVideoUploadError(null);
    const sampleTab = defaultType === 'Solo' 
      ? `[Solo]\n# Solo de guitare pour ${parentSong.title}\n\ne|-------------------------------------------------|\nB|---12b14--12--10---------------------------------|\nG|------------------11--9--------------------------|\nD|-------------------------12--9-------------------|\nA|--------------------------------12--10-----------|\nE|-------------------------------------------------|`
      : defaultType === 'Intro'
      ? `[Intro / Riff]\n# Intro pour ${parentSong.title}\n\ne|-------------------------------------------------|\nB|-------------------------------------------------|\nG|--------0-----------0-----------0----------------|\nD|-----2-----2-----2-----2-----0-----0-------------|\nA|--3-----------2-----------1----------------------|\nE|--------------------------------------3----------|`
      : `[${defaultType}]\n# Tablature / ${defaultType}\n\n`;
    setFormRawText(sampleTab);
    setIsModalOpen(true);
  };

  // Upload a user-owned local video file directly to the visible "Accordia" folder on Google Drive
  const handleUploadLocalVideoToDrive = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setVideoUploadError(null);
    setIsUploadingVideo(true);
    try {
      const uploaded = await uploadVideoFileToDriveFolder(file, formTitle.trim() || undefined);
      setFormDriveVideoFileId(uploaded.id);
      setFormDriveVideoFileName(uploaded.name);
      setFormDriveVideoWebViewLink(uploaded.webViewLink);
      triggerToast(`Vidéo « ${uploaded.name} » sauvegardée dans votre dossier Google Drive « ${uploaded.folderName} » !`, 'success');
    } catch (err: unknown) {
      setVideoUploadError((err as Error)?.message || "Impossible d'envoyer la vidéo vers Google Drive.");
    } finally {
      setIsUploadingVideo(false);
    }
  };

  // Save song to IndexedDB and state
  const handleSaveSong = async () => {
    if (!formTitle.trim() || !formRawText.trim()) return;

    const isEdit = modalMode === 'edit' && formId;
    const effectiveVersion = formVersionType === 'Autre' && formCustomVersion.trim()
      ? formCustomVersion.trim()
      : (formVersionType || 'Accords & Paroles');

    const songPayload: Partial<SongData> & { title: string; rawText: string } = {
      ...(isEdit ? { id: formId } : {}),
      title: formTitle.trim(),
      artist: formArtist.trim() || 'Artiste Inconnu',
      key: formKey.trim() || undefined,
      capo: formCapo || 0,
      rawText: formRawText.trim(),
      scrollSpeed,
      isCustom: true,
      versionType: effectiveVersion,
      groupKey: computeSongGroupKey(formTitle, formArtist),
      youtubeUrl: formYoutubeUrl.trim() || undefined,
      driveVideoFileId: formDriveVideoFileId,
      driveVideoFileName: formDriveVideoFileName,
      driveVideoWebViewLink: formDriveVideoWebViewLink
    };

    try {
      const savedSong = await tunerDatabase.saveSong(songPayload);
      setSongs([...tunerDatabase.getSongs()]);
      setActiveSongId(savedSong.id);
      setTransposeOffset(0);
      setSelectedVoicingChord(null);
      setIsModalOpen(false);

      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
      }
      if (autoScrollOnLoad) {
        setTimeout(() => setIsAutoScrolling(true), 250);
      }

      triggerToast(
        isEdit
          ? `Modifications de « ${savedSong.title} » (${effectiveVersion}) enregistrées !`
          : `« ${savedSong.title} » (${effectiveVersion}) ajouté et sauvegardé !`,
        'success'
      );
    } catch {
      triggerToast('Impossible de sauvegarder ce morceau localement.', 'info');
    }
  };

  // Duplicate active song
  const handleDuplicateSong = async () => {
    if (!activeSong) return;

    const duplicated = await tunerDatabase.saveSong({
      title: `${activeSong.title} (Copie)`,
      artist: activeSong.artist,
      key: activeSong.key,
      capo: activeSong.capo,
      rawText: activeSong.rawText,
      scrollSpeed: activeSong.scrollSpeed || 2,
      youtubeUrl: activeSong.youtubeUrl,
      driveVideoFileId: activeSong.driveVideoFileId,
      driveVideoFileName: activeSong.driveVideoFileName,
      driveVideoWebViewLink: activeSong.driveVideoWebViewLink,
      isCustom: true
    });

    setSongs([...tunerDatabase.getSongs()]);
    setActiveSongId(duplicated.id);
    setTransposeOffset(0);
    triggerToast(`Copie de « ${activeSong.title} » enregistrée dans la base de données !`, 'success');
  };

  // Delete song permanently
  const handleDeleteSong = async (id: string) => {
    const songToDelete = songs.find(s => s.id === id);
    const title = songToDelete?.title || 'le morceau';

    try {
      await tunerDatabase.deleteSong(id);
      setDeleteConfirmSongId(null);

      // Update local state immediately from persisted cache
      const remaining = [...tunerDatabase.getSongs()];
      setSongs(remaining);
      if (recentlyImportedSong?.id === id) {
        setRecentlyImportedSong(null);
      }
      if (activeSongId === id) {
        setActiveSongId(remaining[0]?.id || '');
        setTransposeOffset(0);
        setSelectedVoicingChord(null);
        if (remaining.length === 0) {
          setIsAutoScrolling(false);
          try {
            localStorage.removeItem('accordeur_virtuose_active_song_id');
          } catch {}
        }
      }

      triggerToast(`« ${title} » a été supprimé définitivement.`, 'info');
    } catch {
      setDeleteConfirmSongId(null);
      triggerToast('Impossible de supprimer ce morceau.', 'info');
    }
  };

  // Export current song as text file (.txt)
  const handleExportCurrentSong = () => {
    if (!activeSong) return;
    const header = `# ${activeSong.title}\n# Artiste: ${activeSong.artist}\n# Tonalité: ${activeSong.key || 'N/C'}\n# Capodastre: ${activeSong.capo || 0}\n\n`;
    const fullText = header + activeSong.rawText;
    const blob = new Blob([fullText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeSong.title.replace(/\s+/g, '_')}_tab.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Handle file upload (.txt, .tab, .chopro)
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (content) {
        const filename = file.name.replace(/\.[^/.]+$/, '');
        setFormTitle(filename);
        setFormRawText(content);
      }
    };
    reader.readAsText(file);
  };

  // Filtered song list for the drawer & global search
  const filteredSongs = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return songs.filter(song => {
      return (
        !q ||
        song.title.toLowerCase().includes(q) ||
        song.artist.toLowerCase().includes(q) ||
        (song.versionType && song.versionType.toLowerCase().includes(q)) ||
        (song.tags && song.tags.some(t => t.toLowerCase().includes(q)))
      );
    });
  }, [songs, searchQuery]);

  // Group songs by canonical title & artist for neat tabs & version management
  const songGroups = useMemo(() => {
    return groupSongs(filteredSongs);
  }, [filteredSongs]);

  // Current active song group with all its companion versions (Solo, Intro, etc.)
  const currentSongGroup = useMemo(() => {
    if (!activeSong) return null;
    return findSongGroup(activeSong.id, songs);
  }, [activeSong, songs]);

  if (!isOpen) return null;

  return (
    <div className="fixed top-0 left-0 right-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom,0px))] sm:bottom-[calc(58px+env(safe-area-inset-bottom,0px))] z-40 flex flex-col bg-[#111113] text-white animate-in fade-in duration-150">
      {/* 1. TOP HEADER */}
      <header className="pt-safe-header px-3 sm:px-4 py-2 bg-[#18181b] border-b border-neutral-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
          {/* Song selector button */}
          <button
            onClick={() => setIsSongListOpen(prev => !prev)}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-neutral-900 hover:bg-neutral-850 border border-neutral-800 transition-colors min-w-0 max-w-[175px] sm:max-w-[260px]"
            title="Choisir un morceau"
          >
            <BookOpen className="w-4 h-4 text-sky-400 shrink-0" />
            <div className="text-left truncate">
              <span className="text-xs font-bold text-white block leading-tight truncate">
                {activeSong ? activeSong.title : 'Aucune tab'}
              </span>
              <span className="text-[10px] text-neutral-400 block leading-tight truncate">
                {activeSong ? activeSong.artist : 'Bibliothèque vide'}
              </span>
            </div>
            <span className="text-xs text-neutral-500 ml-1 shrink-0">▼</span>
          </button>

          {/* New / Import button */}
          <button
            onClick={handleOpenCreateModal}
            className="px-2.5 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40 text-xs font-bold flex items-center gap-1 transition-all shrink-0"
            title="Ajouter ou importer une nouvelle chanson"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Ajouter Tab</span>
          </button>

          {/* PDF Importer & Converter Button */}
          <button
            onClick={() => setIsPdfModalOpen(true)}
            className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 text-xs font-bold flex items-center gap-1 transition-all shrink-0 cursor-pointer shadow-sm"
            title="Importer un fichier PDF, convertir en TXT et afficher les accords"
          >
            <FileText className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Importer PDF</span>
          </button>

          {/* Google Drive Import / Export Button */}
          <button
            onClick={() => {
              setDriveModalMode('import');
              setIsDriveModalOpen(true);
            }}
            className="px-2.5 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/35 text-xs font-bold flex items-center gap-1 transition-all shrink-0 cursor-pointer shadow-sm"
            title="Importer depuis Google Drive ou envoyer vos tabs & paroles vers Drive"
          >
            <Cloud className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden sm:inline">Drive</span>
          </button>

          {/* Edit current song */}
          {activeSong && (
            <button
              onClick={handleOpenEditModal}
              className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-neutral-300 border border-neutral-800 text-xs font-medium flex items-center gap-1 transition-all shrink-0"
              title="Modifier le morceau actuel"
            >
              <Edit3 className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden md:inline">Modifier</span>
            </button>
          )}

          {/* Duplicate */}
          {activeSong && (
            <button
              onClick={handleDuplicateSong}
              className="hidden sm:flex items-center gap-1 p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-neutral-300 border border-neutral-800 text-xs font-medium transition-all shrink-0"
              title="Dupliquer ce morceau"
            >
              <Copy className="w-3.5 h-3.5 text-sky-400" />
              <span className="hidden lg:inline">Dupliquer</span>
            </button>
          )}

          {/* Global Search Bar */}
          <div className="relative order-last sm:order-none w-full sm:w-auto sm:min-w-[180px] md:min-w-[220px] sm:max-w-[280px]">
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (e.target.value.trim() && !isSongListOpen) {
                    setIsSongListOpen(true);
                  }
                }}
                placeholder="Rechercher titre, artiste, solo..."
                className="w-full pl-8 pr-7 py-1.5 sm:py-1 rounded-xl bg-neutral-900 border border-neutral-800 focus:border-sky-400 text-xs text-white placeholder-neutral-500 focus:outline-none transition-all shadow-inner"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 text-neutral-400 hover:text-white cursor-pointer"
                  title="Effacer la recherche"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {/* Visual Status Indicator: Analyzing / OCR... */}
          {isAnalyzingPdf && (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 text-xs font-semibold animate-pulse shadow-sm shrink-0">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-400" />
              <span className="truncate max-w-[180px] sm:max-w-[260px]">
                {analyzingStatus || 'Analyzing... (Analyse PDF)'}
              </span>
            </div>
          )}
        </div>

        {/* Database Sync Status Indicator & Close */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 self-start sm:self-auto">
          {/* Synchronized status badge */}
          <div 
            className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[11px] font-mono font-medium"
            title="Les morceaux et accords sont synchronisés et enregistrés de manière permanente dans IndexedDB v3"
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <Database className="w-3.5 h-3.5" />
            <span>Base Synchronisée ({songs.length})</span>
          </div>

          {/* Export text */}
          {activeSong && (
            <button
              onClick={handleExportCurrentSong}
              className="p-2 rounded-xl text-neutral-400 hover:text-white hover:bg-neutral-850 border border-transparent hover:border-neutral-800 transition-colors"
              title="Télécharger cette tab (.txt)"
            >
              <Download className="w-4 h-4" />
            </button>
          )}

          {/* Delete current song */}
          {activeSong && (
            <button
              onClick={() => setDeleteConfirmSongId(activeSong.id)}
              className="p-2 rounded-xl text-rose-400/80 hover:text-rose-400 hover:bg-rose-500/10 border border-transparent hover:border-rose-500/20 transition-colors"
              title="Supprimer ce morceau de la base de données"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Sync Notification Toast Banner */}
      {syncToast && (
        <div className={`px-4 py-2 border-b text-xs font-medium flex items-center justify-between transition-all animate-in slide-in-from-top-2 ${
          syncToast.type === 'success' 
            ? 'bg-emerald-950/80 border-emerald-800 text-emerald-200' 
            : 'bg-sky-950/80 border-sky-800 text-sky-200'
        }`}>
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{syncToast.message}</span>
          </div>
          <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-black/40 border border-white/10">
            IndexedDB Persisté
          </span>
        </div>
      )}

      {/* 2. TOOLBAR: TRANSPOSITION, KEY SELECTOR, AUTO-SCROLL, FONT */}
      {activeSong && (
      <div className="bg-[#141416] border-b border-neutral-800/80 px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
        {/* Transpose & Tonality Controls */}
        <div className="flex flex-wrap items-center gap-1.5 bg-neutral-900 px-2 py-1 rounded-xl border border-neutral-800">
          <label className="text-[11px] font-mono text-neutral-400 font-semibold uppercase">
            Tonalité :
          </label>
          <select
            value={currentTonality.id}
            onChange={(e) => {
              const targetKeyId = e.target.value;
              const diff = getShortestSemitoneShift(baseSongKeyId, targetKeyId);
              setTransposeOffset(diff);
              setSelectedVoicingChord(null);
            }}
            className="bg-neutral-950 border border-neutral-700 hover:border-sky-400 focus:border-sky-400 rounded-lg px-2 py-1 text-xs font-bold text-sky-300 focus:outline-none cursor-pointer"
            title="Choisir la tonalité cible (transpose automatiquement accords et tablatures)"
          >
            {ALL_TONALITY_OPTIONS.map(opt => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 pl-1 border-l border-neutral-800">
            <button
              onClick={() => setTransposeOffset(prev => prev - 1)}
              className="w-7 h-7 rounded-lg bg-neutral-800 hover:bg-neutral-700 active:scale-95 text-xs font-bold font-mono flex items-center justify-center text-neutral-300"
              title="Baisser d'un demi-ton (-1)"
            >
              -1
            </button>
            <span className={`text-xs font-mono font-bold px-1 ${transposeOffset !== 0 ? 'text-amber-400' : 'text-neutral-400'}`}>
              {transposeOffset > 0 ? `+${transposeOffset}` : transposeOffset}
            </span>
            <button
              onClick={() => setTransposeOffset(prev => prev + 1)}
              className="w-7 h-7 rounded-lg bg-neutral-800 hover:bg-neutral-700 active:scale-95 text-xs font-bold font-mono flex items-center justify-center text-neutral-300"
              title="Monter d'un demi-ton (+1)"
            >
              +1
            </button>
            {transposeOffset !== 0 && (
              <button
                onClick={() => setTransposeOffset(0)}
                className="text-[10px] text-neutral-400 hover:text-white p-1"
                title="Réinitialiser la tonalité d'origine"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            )}
          </div>

          <button
            onClick={() => setTransposeTabFrets(prev => !prev)}
            className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
              transposeTabFrets
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                : 'bg-neutral-950 text-neutral-500 border-neutral-800 hover:text-neutral-300'
            }`}
            title="Transposer aussi automatiquement les numéros de frettes dans les tablatures guitare"
          >
            Frettes Tab {transposeTabFrets ? 'ON' : 'OFF'}
          </button>
        </div>

        {/* Auto-Scroll Controller */}
        <div className="flex flex-wrap items-center gap-2 bg-neutral-900 px-2.5 py-1 rounded-xl border border-neutral-800">
          <button
            onClick={() => setIsAutoScrolling(prev => !prev)}
            className={`px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
              isAutoScrolling
                ? 'bg-rose-500 text-white shadow-md shadow-rose-500/20'
                : 'bg-emerald-500 text-neutral-950 shadow-sm'
            }`}
          >
            {isAutoScrolling ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            <span>{isAutoScrolling ? 'Pause' : 'Défilement'}</span>
          </button>

          <div className="flex items-center gap-1.5 text-[11px] font-mono text-neutral-400">
            <SlidersHorizontal className="w-3 h-3 text-sky-400 hidden sm:block" />
            <input
              type="range"
              min={0.5}
              max={5}
              step={0.25}
              value={scrollSpeed}
              onChange={(e) => setScrollSpeed(parseFloat(e.target.value))}
              className="w-20 sm:w-24 accent-sky-400 cursor-pointer"
              title={`Vitesse de défilement : ${scrollSpeed.toFixed(2)}×`}
            />
            <span className="text-sky-300 font-bold w-9 text-right">
              {scrollSpeed.toFixed(1)}×
            </span>
          </div>

          <div className="hidden lg:flex items-center gap-1">
            {[1, 2, 3, 4].map(s => (
              <button
                key={s}
                onClick={() => setScrollSpeed(s)}
                className={`w-5 h-5 rounded text-[10px] font-bold cursor-pointer ${
                  Math.abs(scrollSpeed - s) < 0.2 ? 'bg-sky-500 text-neutral-950' : 'text-neutral-500 hover:text-neutral-300'
                }`}
              >
                {s}
              </button>
            ))}
          </div>

          <button
            onClick={() => setAutoScrollOnLoad(prev => !prev)}
            className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold border transition-all cursor-pointer ${
              autoScrollOnLoad
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                : 'bg-neutral-950 text-neutral-500 border-neutral-800'
            }`}
            title="Activer automatiquement le défilement dès le chargement d'une tab ou d'un PDF"
          >
            Auto {autoScrollOnLoad ? '✓' : '✕'}
          </button>
        </div>

        {/* Font Size & Mobile Database Badge */}
        <div className="flex items-center gap-2">
          <div className="flex md:hidden items-center gap-1 text-[10px] font-mono text-emerald-400">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
            <span>DB ({songs.length})</span>
          </div>

          <div className="flex items-center gap-1 bg-neutral-900 p-0.5 rounded-xl border border-neutral-800 text-xs">
            {(['sm', 'md', 'lg'] as const).map(size => (
              <button
                key={size}
                onClick={() => setFontSize(size)}
                className={`px-2 py-0.5 rounded-lg text-xs font-bold ${
                  fontSize === size ? 'bg-neutral-800 text-white' : 'text-neutral-500'
                }`}
              >
                {size.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      </div>
      )}

      {/* 3. SONG LIST DRAWER (if open) */}
      {isSongListOpen && (
        <div className="bg-[#18181b] border-b border-neutral-800 p-4 space-y-3 shadow-2xl z-20 shrink-0 max-h-80 overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-neutral-800">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-neutral-300 font-mono flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-emerald-400" />
                Bibliothèque Synchronisée ({songs.length})
              </span>
              <span className="text-[10px] text-neutral-500">
                Sauvegardée automatiquement dans IndexedDB
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  setIsSongListOpen(false);
                  setIsPdfModalOpen(true);
                }}
                className="text-[11px] text-amber-300 hover:text-white px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 transition-colors flex items-center gap-1 font-semibold cursor-pointer"
                title="Importer un fichier PDF et convertir en tab"
              >
                <FileText className="w-3 h-3 text-amber-400" />
                <span>Importer PDF</span>
              </button>

              <button
                onClick={() => {
                  setIsSongListOpen(false);
                  setDriveModalMode('import');
                  setIsDriveModalOpen(true);
                }}
                className="text-[11px] text-sky-300 hover:text-white px-2 py-1 rounded-lg bg-sky-500/15 border border-sky-500/30 transition-colors flex items-center gap-1 font-semibold cursor-pointer"
                title="Importer ou envoyer des tabs / paroles avec Google Drive"
              >
                <Cloud className="w-3 h-3 text-sky-400" />
                <span>Google Drive</span>
              </button>

              <button
                onClick={() => setIsSongListOpen(false)}
                className="text-xs font-medium text-neutral-400 hover:text-white px-2 py-1"
              >
                Fermer ✕
              </button>
            </div>
          </div>

          {/* Search bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Rechercher par titre ou artiste..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-neutral-900 border border-neutral-800 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-sky-400"
              />
            </div>
          </div>

          {/* Song items grid (Grouped by song) */}
          {songGroups.length === 0 ? (
            <div className="py-6 text-center text-xs text-neutral-500">
              {songs.length === 0
                ? 'Aucun morceau enregistré. Ajoutez une tab, importez un PDF ou connectez Google Drive.'
                : 'Aucun morceau ne correspond à votre recherche.'}
            </div>
          ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
            {songGroups.map(group => {
              const isMultiVersion = group.versions.length > 1;
              const hasActiveSong = group.versions.some(v => v.id === activeSongId);
              const isExpanded = !!expandedGroupKeys[group.groupKey];

              if (!isMultiVersion) {
                // Single version song
                const song = group.versions[0];
                const isSelected = activeSongId === song.id;
                const vType = detectVersionType(song.title, song.versionType);
                const preset = COMMON_VERSION_PRESETS.find(p => p.id === vType);

                return (
                  <div
                    key={group.groupKey}
                    className={`p-2.5 rounded-2xl border transition-all flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                        : 'bg-neutral-900 border-neutral-800 text-neutral-300 hover:bg-neutral-850'
                    }`}
                  >
                    <button
                      onClick={() => {
                        setActiveSongId(song.id);
                        setTransposeOffset(0);
                        setIsSongListOpen(false);
                      }}
                      className="flex-1 text-left truncate min-w-0"
                    >
                      <div className="text-xs font-bold truncate leading-tight flex items-center gap-1.5">
                        <span className="truncate">{song.title}</span>
                        {song.isCustom && (
                          <span className="text-[9px] px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 font-normal shrink-0">
                            Perso
                          </span>
                        )}
                        {vType && vType !== 'Accords & Paroles' && (
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-normal shrink-0">
                            {preset?.icon} {preset?.short || vType}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-neutral-500 truncate mt-0.5">
                        {song.artist} {song.key ? `· ${song.key}` : ''}
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenAddCompanionModal(song, 'Solo');
                        }}
                        className="p-1 rounded text-neutral-500 hover:text-amber-400 hover:bg-neutral-800 transition-colors"
                        title="Ajouter un Solo ou Intro pour cette chanson"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      {isSelected && <Check className="w-4 h-4 text-sky-400 shrink-0" />}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteConfirmSongId(song.id);
                        }}
                        className="p-1 rounded text-neutral-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                        title="Supprimer de la base de données"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              }

              // Multi-version group (ex: Hotel California with Accords, Solo, Intro)
              return (
                <div
                  key={group.groupKey}
                  className={`p-3 rounded-2xl border transition-all space-y-2 ${
                    hasActiveSong
                      ? 'bg-gradient-to-b from-sky-500/10 to-neutral-900 border-sky-500/40 shadow-sm'
                      : 'bg-neutral-900 border-neutral-800 hover:border-neutral-750'
                  }`}
                >
                  {/* Group header */}
                  <div className="flex items-start justify-between gap-1.5">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-white truncate">
                          {group.baseTitle}
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-sky-500/20 text-sky-300 border border-sky-500/30 flex items-center gap-1 shrink-0">
                          <Layers className="w-2.5 h-2.5" />
                          <span>{group.versions.length} versions</span>
                        </span>
                      </div>
                      <div className="text-[10px] text-neutral-400 truncate mt-0.5">
                        {group.artist}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => handleOpenAddCompanionModal(group.versions[0], 'Solo')}
                        className="p-1 rounded-lg text-neutral-400 hover:text-amber-400 hover:bg-neutral-800 transition-colors"
                        title="Ajouter une autre version / solo pour ce morceau"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => {
                          setExpandedGroupKeys(prev => ({
                            ...prev,
                            [group.groupKey]: !prev[group.groupKey]
                          }));
                        }}
                        className="p-1 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors"
                        title={isExpanded ? "Replier la liste des versions" : "Déplier les versions détaillées"}
                      >
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  {/* Horizontal Sub-Tabs inside card for quick 1-click switching */}
                  <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-neutral-800/80">
                    {group.versions.map(ver => {
                      const isVerActive = ver.id === activeSongId;
                      const vType = detectVersionType(ver.title, ver.versionType);
                      const preset = COMMON_VERSION_PRESETS.find(p => p.id === vType);

                      return (
                        <button
                          key={ver.id}
                          onClick={() => {
                            setActiveSongId(ver.id);
                            setTransposeOffset(0);
                            setIsSongListOpen(false);
                          }}
                          className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-all flex items-center gap-1 cursor-pointer ${
                            isVerActive
                              ? 'bg-sky-500 text-neutral-950 shadow-sm font-black'
                              : 'bg-neutral-950 text-neutral-300 border border-neutral-800 hover:border-neutral-700 hover:text-white'
                          }`}
                          title={`Ouvrir la version ${ver.versionType || vType}`}
                        >
                          <span>{preset?.icon || '🎵'}</span>
                          <span>{ver.versionType || preset?.short || vType}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Detailed expandable list if expanded */}
                  {isExpanded && (
                    <div className="pt-2 border-t border-neutral-800/80 space-y-1.5 animate-in fade-in duration-150">
                      {group.versions.map(ver => {
                        const isVerActive = ver.id === activeSongId;
                        const vType = detectVersionType(ver.title, ver.versionType);
                        const preset = COMMON_VERSION_PRESETS.find(p => p.id === vType);

                        return (
                          <div
                            key={ver.id}
                            className={`p-1.5 rounded-xl border text-xs flex items-center justify-between gap-1.5 ${
                              isVerActive 
                                ? 'bg-sky-500/15 border-sky-400 text-sky-200' 
                                : 'bg-neutral-950/60 border-neutral-800/80 text-neutral-400 hover:text-neutral-200'
                            }`}
                          >
                            <button
                              onClick={() => {
                                setActiveSongId(ver.id);
                                setTransposeOffset(0);
                                setIsSongListOpen(false);
                              }}
                              className="flex-1 text-left truncate flex items-center gap-1.5"
                            >
                              <span>{preset?.icon || '🎵'}</span>
                              <span className="font-semibold text-[11px] truncate">{ver.title}</span>
                              {ver.key && <span className="text-[9px] font-mono text-neutral-500">[{ver.key}]</span>}
                            </button>

                            <div className="flex items-center gap-1 shrink-0">
                              {isVerActive && <Check className="w-3.5 h-3.5 text-sky-400" />}
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDeleteConfirmSongId(ver.id);
                                }}
                                className="p-1 rounded text-neutral-500 hover:text-rose-400 hover:bg-rose-500/10"
                                title="Supprimer cette version"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          )}
        </div>
      )}

      {/* 4. MAIN LYRICS & CHORDS DISPLAY AREA */}
      <div 
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto p-4 sm:p-8 scrollbar-thin select-text"
      >
        <div className={`max-w-5xl mx-auto space-y-0.5 font-mono leading-snug ${
          fontSize === 'sm' ? 'text-sm' : fontSize === 'lg' ? 'text-lg' : 'text-base'
        }`}>
          {/* Visual section for recently imported tabs */}
          {recentlyImportedSong && (
            <div className="mb-4 p-3.5 rounded-2xl bg-gradient-to-r from-emerald-950/70 via-neutral-900 to-sky-950/70 border border-emerald-500/40 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in slide-in-from-top-2">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
                  <FileCheck className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-black text-white uppercase tracking-wider">
                      Partition Importée du PDF / Imported Tabs
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-mono font-bold">
                      ✓ Synchronisé avec la base de données
                    </span>
                  </div>
                  <p className="text-xs text-neutral-300 mt-0.5">
                    <strong>{recentlyImportedSong.title}</strong> — {recentlyImportedSong.artist} • Version : <span className="text-amber-300 font-semibold">{recentlyImportedSong.versionType || 'Accords & Paroles'}</span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => {
                    setActiveSongId(recentlyImportedSong.id);
                    setTransposeOffset(0);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-neutral-950 text-xs font-bold transition-all shadow cursor-pointer"
                >
                  Ouvrir cette partition
                </button>
                <button
                  onClick={() => setRecentlyImportedSong(null)}
                  className="p-1 rounded-lg text-neutral-400 hover:text-white cursor-pointer"
                  title="Fermer cette notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Empty State when no songs exist */}
          {!activeSong ? (
            <div className="my-12 py-12 px-6 rounded-3xl bg-[#18181b] border border-neutral-800 text-center space-y-5 font-sans">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-sky-500/10 border border-sky-500/30 flex items-center justify-center">
                <BookOpen className="w-7 h-7 text-sky-400" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-xl font-black text-white">Aucune tablature ni paroles</h2>
              </div>
            </div>
          ) : (
          <>
          {/* Sub-tabs bar for Song Versions & Parts (Accords, Solo, Intro, etc.) */}
          {currentSongGroup && (
            <div className="mb-4 p-2 sm:p-2.5 rounded-2xl bg-[#18181b] border border-neutral-800 shadow-md">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-0.5 max-w-full">
                  <div className="flex items-center gap-1.5 pl-1 pr-2.5 text-[11px] font-bold text-neutral-400 shrink-0 border-r border-neutral-800 mr-0.5">
                    <Layers className="w-3.5 h-3.5 text-sky-400" />
                    <span>Onglets ({currentSongGroup.versions.length}) :</span>
                  </div>

                  {currentSongGroup.versions.map((ver) => {
                    const vType = detectVersionType(ver.title, ver.versionType);
                    const preset = COMMON_VERSION_PRESETS.find(p => p.id === vType);
                    const isActive = ver.id === activeSong.id;

                    return (
                      <button
                        key={ver.id}
                        onClick={() => {
                          setActiveSongId(ver.id);
                          setTransposeOffset(0);
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 cursor-pointer ${
                          isActive
                            ? 'bg-sky-500 text-neutral-950 shadow-md font-black ring-2 ring-sky-400/40'
                            : 'bg-neutral-900 text-neutral-300 border border-neutral-800 hover:border-neutral-700 hover:text-white hover:bg-neutral-850'
                        }`}
                        title={`Afficher la version ${ver.versionType || vType}`}
                      >
                        <span>{preset?.icon || '🎵'}</span>
                        <span>{ver.versionType || preset?.label || ver.title}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Quick Add Companion Actions */}
                <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                  <button
                    onClick={() => handleOpenAddCompanionModal(activeSong, 'Solo')}
                    className="px-2.5 py-1 rounded-xl bg-neutral-900 hover:bg-neutral-850 text-neutral-300 hover:text-white border border-neutral-800 text-[11px] font-semibold flex items-center gap-1 transition-all"
                    title="Ajouter une tablature Solo pour cette chanson"
                  >
                    <Plus className="w-3 h-3 text-amber-400" />
                    <span>+ Solo</span>
                  </button>

                  <button
                    onClick={() => handleOpenAddCompanionModal(activeSong, 'Intro')}
                    className="px-2.5 py-1 rounded-xl bg-neutral-900 hover:bg-neutral-850 text-neutral-300 hover:text-white border border-neutral-800 text-[11px] font-semibold flex items-center gap-1 transition-all"
                    title="Ajouter une tablature Intro / Riff pour cette chanson"
                  >
                    <Plus className="w-3 h-3 text-amber-400" />
                    <span>+ Intro</span>
                  </button>

                  <button
                    onClick={() => {
                      setParentSongForPdf(activeSong);
                      setIsPdfModalOpen(true);
                    }}
                    className="px-2.5 py-1 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-[11px] font-semibold flex items-center gap-1 transition-all"
                    title="Importer une partition PDF pour ce morceau"
                  >
                    <Sparkles className="w-3 h-3 text-sky-400" />
                    <span>+ PDF</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Song Title & Header */}
          <div className="mb-6 pb-4 border-b border-neutral-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-2xl sm:text-3xl font-black font-sans text-white tracking-tight">
                {activeSong.title}
              </h2>

              <div className="flex items-center gap-2">
                {/* View Mode Toggle */}
                <div className="flex items-center p-0.5 rounded-xl bg-neutral-900 border border-neutral-800 text-xs font-sans">
                  <button
                    onClick={() => setDisplayViewMode('interactive')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      displayViewMode === 'interactive'
                        ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40 shadow-sm'
                        : 'text-neutral-400 hover:text-white'
                    }`}
                    title="Affichage interactif avec accords cliquables"
                  >
                    🎸 Vue Interactive
                  </button>
                  <button
                    onClick={() => setDisplayViewMode('fullText')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      displayViewMode === 'fullText'
                        ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40 shadow-sm'
                        : 'text-neutral-400 hover:text-white'
                    }`}
                    title="Affichage du texte intégral et tablatures 100% au complet"
                  >
                    📄 Tout au complet
                  </button>
                </div>

                <button
                  onClick={handleOpenEditModal}
                  className="text-xs px-2.5 py-1 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-neutral-300 flex items-center gap-1 font-sans transition-colors"
                >
                  <Edit3 className="w-3 h-3 text-amber-400" />
                  <span>Modifier</span>
                </button>
              </div>
            </div>

            <div className="text-sm font-sans text-neutral-400 font-medium mt-1 flex flex-wrap items-center gap-3">
              <span>{activeSong.artist}</span>
              {activeSong.key && (
                <span className="text-xs bg-neutral-900 border border-neutral-800 px-2 py-0.5 rounded font-mono text-neutral-300">
                  Tonalité : {activeSong.key} {transposeOffset !== 0 ? `(${transposeOffset > 0 ? `+${transposeOffset}` : transposeOffset})` : ''}
                </span>
              )}
              {activeSong.capo ? (
                <span className="text-xs bg-amber-500/15 border border-amber-500/30 text-amber-300 px-2 py-0.5 rounded font-mono">
                  Capo : Frette {activeSong.capo}
                </span>
              ) : null}
              {activeSong.youtubeUrl && extractYouTubeVideoId(activeSong.youtubeUrl) && (
                <button
                  type="button"
                  onClick={() => setShowVideoPlayer(prev => !prev)}
                  className={`text-xs px-2.5 py-0.5 rounded-lg border flex items-center gap-1.5 font-sans font-semibold transition-all cursor-pointer ${
                    showVideoPlayer
                      ? 'bg-rose-500/25 border-rose-500/50 text-rose-200'
                      : 'bg-rose-500/15 hover:bg-rose-500/25 border-rose-500/35 text-rose-300'
                  }`}
                >
                  <Video className="w-3.5 h-3.5" />
                  <span>{showVideoPlayer ? 'Masquer la vidéo' : 'Vidéo YouTube'}</span>
                </button>
              )}
              {activeSong.driveVideoWebViewLink && (
                <a
                  href={activeSong.driveVideoWebViewLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs px-2.5 py-0.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 flex items-center gap-1.5 font-sans font-semibold transition-all"
                  title={activeSong.driveVideoFileName || 'Ouvrir la vidéo sur Google Drive'}
                >
                  <Cloud className="w-3.5 h-3.5" />
                  <span>Vidéo Drive</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>

            {showVideoPlayer && activeSong.youtubeUrl && (() => {
              const vidId = extractYouTubeVideoId(activeSong.youtubeUrl);
              if (!vidId) return null;
              return (
                <div className="mt-3 rounded-2xl overflow-hidden border border-rose-500/30 bg-black aspect-video max-w-2xl shadow-lg">
                  <iframe
                    src={`https://www.youtube-nocookie.com/embed/${vidId}`}
                    title={`YouTube - ${activeSong.title}`}
                    className="w-full h-full border-0"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                </div>
              );
            })()}

            <div className="text-xs font-sans text-neutral-500 mt-2 flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5 text-sky-400" />
              <span>Touchez n'importe quel accord surligné pour écouter sa sonorité guitare acoustique.</span>
            </div>

            {/* Interactive Chords Used Bar & Full Key Chords Explorer with Frets */}
            <div className="mt-3 pt-3 border-t border-neutral-800/80 space-y-3">
              {/* Header row for Key Chords Explorer */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  onClick={() => setShowKeyChordsPanel(prev => !prev)}
                  className="flex items-center gap-2 text-xs font-bold text-white hover:text-sky-300 transition-colors cursor-pointer"
                >
                  <Music className="w-4 h-4 text-sky-400" />
                  <span>
                    Accords en tonalité de <span className="text-amber-300">{currentTonality.label}</span> (avec diagrammes &amp; frettes)
                  </span>
                  {showKeyChordsPanel ? <ChevronUp className="w-3.5 h-3.5 text-neutral-400" /> : <ChevronDown className="w-3.5 h-3.5 text-neutral-400" />}
                </button>

                {showKeyChordsPanel && (
                  <div className="flex flex-wrap items-center gap-1 bg-neutral-900 p-0.5 rounded-xl border border-neutral-800">
                    {(
                      [
                        { id: 'all', label: `Tous (${keyChordsData.diatonic.length + keyChordsData.extensions.length})` },
                        { id: 'diatonic', label: `Base (${keyChordsData.diatonic.length})` },
                        { id: 'extensions', label: `Enrichis (${keyChordsData.extensions.length})` },
                        { id: 'song', label: `Morceau (${detectedSongChords.length})` }
                      ] as const
                    ).map(tab => (
                      <button
                        key={tab.id}
                        onClick={() => setKeyChordsFilter(tab.id)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                          keyChordsFilter === tab.id
                            ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                            : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Compact Quick Chords Row (always visible if chords detected) */}
              {detectedSongChords.length > 0 && !showKeyChordsPanel && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {detectedSongChords.map(c => (
                    <button
                      key={c.name}
                      onClick={() => handlePlayChord(c.name)}
                      className="group px-2 py-1 rounded-lg bg-neutral-900 hover:bg-sky-500/20 border border-neutral-800 hover:border-sky-500/40 text-xs font-mono font-bold text-sky-400 transition-all flex items-center gap-1.5 cursor-pointer shadow-sm active:scale-95"
                      title={`Écouter ${c.name} à la guitare (${c.count}× dans le morceau)`}
                    >
                      <span>{c.name}</span>
                      <span className="text-[10px] text-neutral-500 group-hover:text-sky-300 font-normal">
                        {c.count}×
                      </span>
                      <Volume2 className="w-3 h-3 text-neutral-500 group-hover:text-sky-400" />
                    </button>
                  ))}
                </div>
              )}

              {/* Expanded Visual Fret Diagrams Grid for Selected Key */}
              {showKeyChordsPanel && (
                <div className="p-3 rounded-2xl bg-[#0e0e12] border border-neutral-800/90 space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
                    {(keyChordsFilter === 'song'
                      ? detectedSongChords.map((c): { key: string; chord: DetectedChordInfo; degree?: string; role?: string; frets: number[] } => ({
                          key: `song-${c.name}`,
                          chord: c,
                          role: `${c.count}× dans le morceau`,
                          frets: c.voicing?.frets || [-1, -1, -1, -1, -1, -1]
                        }))
                      : (keyChordsFilter === 'diatonic'
                          ? keyChordsData.diatonic
                          : keyChordsFilter === 'extensions'
                          ? keyChordsData.extensions
                          : [...keyChordsData.diatonic, ...keyChordsData.extensions]
                        ).map((item: KeyChordItem) => {
                          const matchCount = detectedSongChords.find(d => d.name === item.entry.symbol)?.count || 0;
                          return {
                            key: `key-${item.degree}-${item.entry.symbol}`,
                            chord: {
                              name: item.entry.symbol,
                              count: matchCount || 1,
                              root: item.entry.key,
                              type: item.entry.type,
                              voicing: item.entry
                            } as DetectedChordInfo,
                            degree: item.degree,
                            role: item.role,
                            frets: item.entry.frets
                          };
                        })
                    ).map(card => {
                      const isSelectedCard = selectedVoicingChord?.name === card.chord.name;
                      return (
                        <div
                          key={card.key}
                          className="flex flex-col items-center bg-neutral-950/70 rounded-2xl p-1.5 border border-neutral-800/70 hover:border-sky-500/40 transition-all"
                        >
                          {card.degree && (
                            <div className="w-full flex items-center justify-between px-1 mb-0.5 text-[10px] font-mono">
                              <span className="font-black text-amber-400">{card.degree}</span>
                              <span className="text-neutral-500 truncate max-w-[80px]" title={card.role}>
                                {card.role}
                              </span>
                            </div>
                          )}

                          <div className="w-full">
                            <PdfChordDiagramMini
                              chord={card.chord}
                              onPlay={(name) => handlePlayChord(name)}
                              isSelected={isSelectedCard}
                              onSelect={() => {
                                if (isSelectedCard) {
                                  setSelectedVoicingChord(null);
                                } else {
                                  setSelectedVoicingChord({
                                    name: card.chord.name,
                                    root: card.chord.root,
                                    type: card.chord.type
                                  });
                                }
                              }}
                            />
                          </div>

                          <div className="w-full mt-1 px-1 flex items-center justify-between gap-1 text-[10px] font-mono">
                            <span className="text-neutral-300 font-semibold truncate" title="Frettes (Mi La Ré Sol Si mi)">
                              Fr: {formatFretsDisplay(card.frets)}
                            </span>
                            <button
                              onClick={() =>
                                setSelectedVoicingChord(
                                  isSelectedCard
                                    ? null
                                    : { name: card.chord.name, root: card.chord.root, type: card.chord.type }
                                )
                              }
                              className="text-sky-400 hover:text-sky-300 font-bold shrink-0 cursor-pointer"
                              title="Afficher toutes les positions et frettes sur le manche"
                            >
                              {isSelectedCard ? '▲' : '+Frettes'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* All Neck Positions / Frets Drawer for Selected Chord */}
                  {selectedVoicingChord && (() => {
                    const mappedRoot = FLAT_TO_SHARP_NOTE[selectedVoicingChord.root] || 'C';
                    const mappedQuality = mapChartTypeToVoicingQuality(selectedVoicingChord.type);
                    const allVoicings: GuitarChordVoicing[] = getGuitarVoicingsForChord(mappedRoot, mappedQuality);

                    return (
                      <div className="mt-2 p-3 rounded-xl bg-sky-950/20 border border-sky-500/35 space-y-2.5 animate-in fade-in duration-150">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-xs font-bold text-sky-300 flex items-center gap-2">
                            <span>🎸 Toutes les positions &amp; frettes pour <span className="text-white font-mono">{selectedVoicingChord.name}</span></span>
                            <span className="text-[10px] text-neutral-400 font-mono">({allVoicings.length} positions)</span>
                          </div>
                          <button
                            onClick={() => setSelectedVoicingChord(null)}
                            className="text-xs text-neutral-400 hover:text-white px-2 py-0.5 cursor-pointer"
                          >
                            Fermer ✕
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                          {allVoicings.map((v) => (
                            <button
                              key={v.id}
                              onClick={() => handlePlayFrets(v.frets)}
                              className="text-left p-2.5 rounded-xl bg-neutral-900/90 hover:bg-neutral-800 border border-neutral-800 hover:border-sky-400/50 transition-all cursor-pointer group"
                            >
                              <div className="flex items-center justify-between gap-1 mb-1">
                                <span className="text-[11px] font-bold text-amber-300">
                                  Case {v.baseFret} ({v.fretLabel})
                                </span>
                                <Volume2 className="w-3.5 h-3.5 text-neutral-500 group-hover:text-sky-400" />
                              </div>
                              <div className="text-xs font-mono font-black text-sky-300 tracking-wider">
                                E A D G B e : {formatFretsDisplay(v.frets)}
                              </div>
                              {v.name && (
                                <div className="text-[10px] text-neutral-400 mt-0.5 truncate">
                                  {v.name}
                                </div>
                              )}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          </div>

          {/* Lines */}
          {displayViewMode === 'fullText' ? (
            <div className="p-4 sm:p-6 rounded-2xl bg-[#0e0e11] border border-neutral-800 font-mono text-xs sm:text-sm leading-snug whitespace-pre overflow-x-auto select-text shadow-inner">
              {transposedText.split('\n').map((rawLine, idx) => {
                const trimmed = rawLine.trim();
                const isTab = trimmed.includes('---') || trimmed.includes('|--') || /^[eEaAdDgGbB]\|/.test(trimmed);
                const isHeader = /^\[.*\]$/.test(trimmed) || trimmed.startsWith('#');
                const isChord = !isTab && !isHeader && /^[A-G][b#]?(?:m|maj|min|dim|aug|sus[24]?|add[0-9]|maj7|m7|min7|m6|6|7|9|11|13|dim7|°|\+)?(?:\/[A-G][b#]?)?(?:\s+[A-G][b#]?(?:m|maj|min|dim|aug|sus[24]?|add[0-9]|maj7|m7|min7|m6|6|7|9|11|13|dim7|°|\+)?(?:\/[A-G][b#]?)?)*$/.test(trimmed);

                return (
                  <div 
                    key={idx} 
                    className={
                      isHeader 
                        ? 'text-amber-400 font-bold' 
                        : isChord 
                        ? 'text-sky-400 font-bold' 
                        : isTab 
                        ? 'text-amber-300 font-semibold' 
                        : 'text-neutral-200'
                    }
                  >
                    {rawLine || ' '}
                  </div>
                );
              })}
            </div>
          ) : (
            parsedLines.map((line, lIdx) => {
              if (line.type === 'empty') {
                return <div key={lIdx} className="h-3" />;
              }

              if (line.type === 'section-header') {
                return (
                  <div key={lIdx} className="pt-3 pb-1">
                    <span className="text-xs font-sans font-black uppercase tracking-wider text-amber-400 bg-amber-500/10 px-2.5 py-1 rounded-lg border border-amber-500/30 inline-flex items-center gap-1.5 shadow-sm">
                      <Music className="w-3 h-3 text-amber-400" />
                      <span>{line.content}</span>
                    </span>
                  </div>
                );
              }

              // GUITAR TABLATURE BLOCK (Zero wrapping, pristine tablature font)
              if (line.type === 'tab-block' && line.tabLines) {
                return (
                  <div key={lIdx} className="my-3 p-3 sm:p-4 rounded-2xl bg-[#0c0c0f] border border-amber-500/35 shadow-lg relative group">
                    <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-neutral-800/80">
                      <span className="text-[11px] font-bold text-amber-400 flex items-center gap-1.5 uppercase font-mono tracking-wider">
                        🎸 Tablature Guitare ({line.tabLines.filter(Boolean).length} cordes)
                      </span>
                      <span className="text-[10px] text-neutral-500 font-mono">
                        Défilement horizontal ⟷
                      </span>
                    </div>
                    <div className="overflow-x-auto scrollbar-thin select-all font-mono text-xs sm:text-sm text-amber-300 font-semibold leading-relaxed whitespace-pre">
                      {line.tabLines.join('\n')}
                    </div>
                  </div>
                );
              }

              // CHORDS DIRECTLY ABOVE LYRICS (exact monospace column alignment matching PDF)
              if (line.type === 'chords-above-lyrics') {
                return (
                  <AlignedChordsAboveLyrics
                    key={lIdx}
                    chords={line.chords}
                    chordLine={line.chordLine}
                    lyricLine={line.lyricLine}
                    onPlayChord={handlePlayChord}
                  />
                );
              }

              // STANDALONE CHORDS LINE (visual chord diagrams directly under CHORDS header, otherwise aligned monospace line)
              if (line.type === 'chord-line') {
                let prevNonEmpty: SongLine | null = null;
                for (let k = lIdx - 1; k >= 0; k--) {
                  if (parsedLines[k].type !== 'empty') {
                    prevNonEmpty = parsedLines[k];
                    break;
                  }
                }
                const showDiagrams = isChordsLegendHeader(prevNonEmpty);
                return (
                  <AlignedChordLine
                    key={lIdx}
                    chords={line.chords}
                    chordLine={line.chordLine}
                    onPlayChord={handlePlayChord}
                    showDiagrams={showDiagrams}
                  />
                );
              }

              // INLINE BRACKETED CHORDS AND LYRICS
              if (line.type === 'chords-and-lyrics') {
                return (
                  <InlineBracketedChordLine
                    key={lIdx}
                    items={line.items}
                    onPlayChord={handlePlayChord}
                  />
                );
              }

              // Normal plain text or lyric line
              return (
                <div key={lIdx} className="text-neutral-200 font-mono whitespace-pre-wrap leading-snug">
                  {line.content}
                </div>
              );
            })
          )}
          </>
          )}
        </div>
      </div>

      {/* 5. MODAL: AJOUTER / MODIFIER UN MORCEAU */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
          <div className="bg-[#18181b] border border-neutral-800 rounded-3xl w-full max-w-xl p-5 shadow-2xl flex flex-col max-h-[92vh]">
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
              <div className="flex items-center gap-2">
                <Database className="w-5 h-5 text-emerald-400" />
                <h3 className="font-bold text-white text-base">
                  {modalMode === 'edit' ? 'Modifier le morceau' : 'Ajouter / Importer une Chanson'}
                </h3>
              </div>
              <button 
                onClick={() => setIsModalOpen(false)} 
                className="w-8 h-8 rounded-full flex items-center justify-center text-neutral-400 hover:text-white hover:bg-neutral-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3.5 py-4 flex-1 overflow-y-auto">
              {/* Database sync reminder */}
              <div className="p-2.5 rounded-xl bg-emerald-950/40 border border-emerald-500/30 text-[11px] text-emerald-300 flex items-center gap-2 font-mono">
                <Database className="w-4 h-4 shrink-0 text-emerald-400" />
                <span>
                  Ce morceau sera sauvegardé et synchronisé dans votre base de données permanente (IndexedDB v3).
                </span>
              </div>

              {/* Title & Artist */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-neutral-300 block mb-1">
                    Titre du morceau *
                  </label>
                  <input
                    type="text"
                    placeholder="ex: Hotel California"
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-sm text-white focus:outline-none focus:border-sky-400"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-neutral-300 block mb-1">
                    Artiste ou Groupe
                  </label>
                  <input
                    type="text"
                    placeholder="ex: Eagles"
                    value={formArtist}
                    onChange={(e) => setFormArtist(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-sm text-white focus:outline-none focus:border-sky-400"
                  />
                </div>
              </div>

              {/* Key & Capo */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-neutral-300 block mb-1">
                    Tonalité (optionnel)
                  </label>
                  <input
                    type="text"
                    placeholder="ex: Bm, Em, C, G"
                    value={formKey}
                    onChange={(e) => setFormKey(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-sm text-white focus:outline-none focus:border-sky-400"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-neutral-300 block mb-1">
                    Capodastre (Frette)
                  </label>
                  <select
                    value={formCapo}
                    onChange={(e) => setFormCapo(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-sm text-white focus:outline-none focus:border-sky-400"
                  >
                    <option value={0}>Aucun capo (Standard)</option>
                    {[1, 2, 3, 4, 5, 6, 7].map(c => (
                      <option key={c} value={c}>Capo {c}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Version / Partie selector */}
              <div className="p-3 rounded-xl bg-neutral-900 border border-neutral-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-neutral-300 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-amber-400" />
                    <span>Partie / Version de la tablature :</span>
                  </label>
                  <span className="text-[10px] text-neutral-500 font-normal">
                    (Regroupe les versions d'un même morceau sous un onglet unique)
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {COMMON_VERSION_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setFormVersionType(p.id)}
                      className={`px-2.5 py-1 rounded-xl text-xs font-semibold flex items-center gap-1 transition-all ${
                        formVersionType === p.id
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50 shadow-sm'
                          : 'bg-neutral-950 text-neutral-400 border border-neutral-800 hover:text-neutral-200'
                      }`}
                    >
                      <span>{p.icon}</span>
                      <span>{p.label}</span>
                    </button>
                  ))}
                </div>

                {formVersionType === 'Autre' && (
                  <div className="pt-1">
                    <input
                      type="text"
                      placeholder="Nom personnalisé (ex: Solo fin, Pont acoustique...)"
                      value={formCustomVersion}
                      onChange={(e) => setFormCustomVersion(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl bg-neutral-950 border border-neutral-800 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-sky-400"
                    />
                  </div>
                )}
              </div>

              {/* Lyrics with chords */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
                  <label className="text-xs font-semibold text-neutral-300 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-sky-400" />
                    <span>Paroles et accords [Am] [C] [G] [D] *</span>
                  </label>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsModalOpen(false);
                        setIsPdfModalOpen(true);
                      }}
                      className="text-xs text-amber-400 hover:text-amber-300 cursor-pointer flex items-center gap-1 bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded-lg transition-all"
                      title="Convertir un PDF en tabs et paroles TXT avec détection des accords"
                    >
                      <Sparkles className="w-3 h-3 text-amber-400" />
                      <span>Importer PDF (Auto)</span>
                    </button>

                    <label className="text-xs text-sky-400 hover:text-sky-300 cursor-pointer flex items-center gap-1">
                      <Upload className="w-3 h-3" />
                      <span>.txt / .tab</span>
                      <input type="file" accept=".txt,.tab,.chopro" onChange={handleFileUpload} className="hidden" />
                    </label>
                  </div>
                </div>

                <div className="text-[11px] text-neutral-500 mb-2">
                  Conseil : Placez les accords entre crochets au-dessus ou dans les paroles, ex : <code className="text-sky-400">[G] Welcome to the [D] hotel</code>
                </div>

                <textarea
                  rows={9}
                  placeholder="[Intro]&#10;[Bm] [F#7] [A] [E]&#10;&#10;[Couplet 1]&#10;[Bm] On a dark desert highway, [F#7] cool wind in my hair&#10;[A] Warm smell of colitas, [E] rising up through the air"
                  value={formRawText}
                  onChange={(e) => setFormRawText(e.target.value)}
                  className="w-full p-3 rounded-xl bg-neutral-900 border border-neutral-800 text-xs font-mono text-white placeholder-neutral-600 focus:outline-none focus:border-sky-400 leading-relaxed"
                />
              </div>

              {/* YouTube URL & Drive Video Storage */}
              <div className="p-3 rounded-xl bg-neutral-900 border border-neutral-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-neutral-300 flex items-center gap-1.5">
                    <Video className="w-3.5 h-3.5 text-rose-400" />
                    <span>Vidéo YouTube / Fichier vidéo Drive (optionnel)</span>
                  </label>
                  {formYoutubeUrl && extractYouTubeVideoId(formYoutubeUrl) && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-mono">
                      ✓ Lien valide
                    </span>
                  )}
                </div>

                <div className="relative">
                  <Link2 className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="url"
                    placeholder="https://www.youtube.com/watch?v=..."
                    value={formYoutubeUrl}
                    onChange={(e) => setFormYoutubeUrl(e.target.value)}
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-rose-400"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 text-xs font-semibold cursor-pointer transition-colors">
                    {isUploadingVideo ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Cloud className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isUploadingVideo
                        ? 'Envoi vers Google Drive...'
                        : formDriveVideoFileName
                        ? 'Remplacer la vidéo Drive'
                        : 'Importer une vidéo (.mp4/.webm) vers Drive'}
                    </span>
                    <input
                      type="file"
                      accept="video/mp4,video/webm,video/quicktime,video/*"
                      onChange={handleUploadLocalVideoToDrive}
                      disabled={isUploadingVideo}
                      className="hidden"
                    />
                  </label>

                  {formDriveVideoFileName && (
                    <div className="flex items-center gap-1.5 text-[11px] text-emerald-300 font-mono truncate max-w-[260px]">
                      <Check className="w-3 h-3 shrink-0" />
                      <span className="truncate">{formDriveVideoFileName}</span>
                    </div>
                  )}
                </div>

                {videoUploadError && (
                  <p className="text-[11px] text-rose-300">{videoUploadError}</p>
                )}

                <p className="text-[10px] text-neutral-500 leading-snug">
                  Le lien YouTube est synchronisé avec Google Drive et s&apos;ouvre dans le lecteur intégré. Le téléchargement direct depuis YouTube n&apos;est pas pris en charge ; pour conserver une copie vidéo dans votre dossier Drive « Accordia », importez votre propre fichier vidéo ci-dessus.
                </p>
              </div>
            </div>

            <div className="pt-3 border-t border-neutral-800 flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono text-neutral-500 hidden sm:inline">
                Sauvegarde instantanée ACID
              </span>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-neutral-400 hover:text-white transition-colors"
                >
                  Annuler
                </button>
                <button
                  onClick={handleSaveSong}
                  disabled={!formTitle.trim() || !formRawText.trim()}
                  className="px-5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-neutral-950 text-xs font-bold transition-all shadow-md flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{modalMode === 'edit' ? 'Enregistrer les modifications' : 'Synchroniser & Sauvegarder'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 6. MODAL CONFIRMATION SUPPRESSION */}
      {deleteConfirmSongId && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
          <div className="bg-[#18181b] border border-neutral-800 rounded-3xl w-full max-w-sm p-5 shadow-2xl">
            <div className="flex items-center gap-3 mb-3 text-rose-400">
              <div className="w-10 h-10 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5 text-rose-400" />
              </div>
              <div>
                <h4 className="font-bold text-white text-sm">Supprimer de la base ?</h4>
                <p className="text-xs text-neutral-400">Cette action est irréversible.</p>
              </div>
            </div>

            <p className="text-xs text-neutral-300 mb-4 leading-relaxed">
              Êtes-vous sûr de vouloir supprimer ce morceau de la base de données ?
            </p>

            <div className="flex justify-end gap-2">
              <button
                onClick={() => setDeleteConfirmSongId(null)}
                className="px-3.5 py-1.5 rounded-xl text-xs font-medium text-neutral-400 hover:text-white"
              >
                Annuler
              </button>
              <button
                onClick={() => handleDeleteSong(deleteConfirmSongId)}
                className="px-4 py-1.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold shadow-md transition-all"
              >
                Supprimer
              </button>
            </div>
          </div>
        </div>
      )}
      {/* 7. MODAL CONVERTISSEUR PDF TABS & ANALYSE D'ACCORDS */}
      <PdfTabConverterModal
        isOpen={isPdfModalOpen}
        onClose={() => {
          setIsPdfModalOpen(false);
          setParentSongForPdf(null);
        }}
        onAnalyzingChange={(analyzing, statusText) => {
          setIsAnalyzingPdf(analyzing);
          setAnalyzingStatus(statusText || '');
        }}
        onSongSaved={(newSong) => {
          setActiveSongId(newSong.id);
          setRecentlyImportedSong(newSong);
          setTransposeOffset(0);
          setSelectedVoicingChord(null);
          if (scrollContainerRef.current) {
            scrollContainerRef.current.scrollTop = 0;
          }
          if (autoScrollOnLoad) {
            setTimeout(() => setIsAutoScrolling(true), 250);
          }
          triggerToast(`Morceau « ${newSong.title} » (${newSong.versionType || 'Tab'}) importé et synchronisé avec la base !`, 'success');
        }}
        a4Frequency={a4Frequency}
        initialParentSong={parentSongForPdf}
        existingSongs={songs}
      />

      {/* 8. MODAL GOOGLE DRIVE (IMPORT / EXPORT TABS & PAROLES) */}
      <GoogleDriveBrowserModal
        isOpen={isDriveModalOpen}
        onClose={() => setIsDriveModalOpen(false)}
        initialMode={driveModalMode}
        googleUser={googleUser}
        hasDriveToken={hasDriveToken}
        onGoogleAuthUpdated={onGoogleAuthUpdated}
        activeSong={activeSong}
        settings={settings}
        currentInstrumentId={currentInstrumentId}
        onSongsImported={(imported) => {
          if (imported.length > 0) {
            const first = imported[0];
            setActiveSongId(first.id);
            setRecentlyImportedSong(first);
            setTransposeOffset(0);
            setSelectedVoicingChord(null);
            if (scrollContainerRef.current) {
              scrollContainerRef.current.scrollTop = 0;
            }
            triggerToast(
              `${imported.length} tab(s)/paroles importé(s) depuis Google Drive et sauvegardé(s) en local !`,
              'success'
            );
          }
        }}
      />
    </div>
  );
};
