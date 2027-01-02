import React, { useState, useRef, useEffect } from 'react';
import { 
  FileText, 
  Upload, 
  Sparkles, 
  X, 
  Download, 
  Copy, 
  Check, 
  Music, 
  Play, 
  Save, 
  RefreshCw, 
  AlertCircle,
  FileCheck,
  Edit3,
  Layers,
  ArrowRight,
  Volume2,
  ScanText,
  Video,
  Link2
} from 'lucide-react';
import { 
  extractTabsFromPdf, 
  extractTabsFromImage,
  ExtractedPdfResult, 
  DetectedChordInfo,
  PdfExtractionProgress
} from '../utils/pdfTabExtractor';
import { 
  COMMON_VERSION_PRESETS, 
  computeSongGroupKey, 
  detectVersionType 
} from '../utils/songGrouping';
import { PdfChordDiagramMini } from './PdfChordDiagramMini';
import {
  AlignedChordsAboveLyrics,
  AlignedChordLine,
  InlineBracketedChordLine,
  isChordsLegendHeader
} from './AlignedChordSheetLine';
import { toneGenerator } from '../utils/audioToneGenerator';
import { tunerDatabase } from '../utils/tunerDatabase';
import { SongData, parseSongText, extractYouTubeVideoId } from '../utils/songTabsParser';
import { NoteName } from '../types/tuner';
import { NOTE_NAMES } from '../utils/temperaments';

const GUITAR_TUNING_MIDI = [40, 45, 50, 55, 59, 64]; // E2, A2, D3, G3, B3, E4

interface PdfTabConverterModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSongSaved?: (song: SongData) => void;
  a4Frequency?: number;
  initialParentSong?: SongData | null;
  existingSongs?: SongData[];
  onAnalyzingChange?: (isAnalyzing: boolean, statusText?: string) => void;
}

export const PdfTabConverterModal: React.FC<PdfTabConverterModalProps> = ({
  isOpen,
  onClose,
  onSongSaved,
  a4Frequency = 440,
  initialParentSong = null,
  existingSongs = [],
  onAnalyzingChange
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [ocrProgress, setOcrProgress] = useState<PdfExtractionProgress | null>(null);
  const [forceOcrMode, setForceOcrMode] = useState(false);
  const [lastUploadedFile, setLastUploadedFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ExtractedPdfResult | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  
  // Active view tab: 'preview' (default!), 'text', or 'chords'
  const [activeViewTab, setActiveViewTab] = useState<'preview' | 'text' | 'chords'>('preview');

  // Format choice: 'original' (100% full text) | 'bracket' | 'standard'
  const [formatMode, setFormatMode] = useState<'original' | 'bracket' | 'standard'>('original');

  // Editable fields after extraction
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [key, setKey] = useState('');
  const [capo, setCapo] = useState<number>(0);
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [convertedText, setConvertedText] = useState('');

  // Version grouping state
  const [versionType, setVersionType] = useState<string>('Accords & Paroles');
  const [customVersionName, setCustomVersionName] = useState<string>('');
  const [targetSongId, setTargetSongId] = useState<string>(initialParentSong?.id || '');

  // Selected chord for text highlighting
  const [selectedChordHighlight, setSelectedChordHighlight] = useState<string | null>(null);

  // Copy feedback
  const [copied, setCopied] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Synchronize when initialParentSong changes
  useEffect(() => {
    if (initialParentSong) {
      setTargetSongId(initialParentSong.id);
      setTitle(initialParentSong.title);
      setArtist(initialParentSong.artist);
      setKey(initialParentSong.key || '');
      setCapo(initialParentSong.capo || 0);
      setVersionType('Solo');
    }
  }, [initialParentSong]);

  if (!isOpen) return null;

  // Play a single chord sound
  const handlePlayChord = (chordName: string) => {
    const chordInfo = result?.detectedChords.find(c => c.name === chordName);
    const voicing = chordInfo?.voicing;
    if (!voicing) return;

    const pitches: { note: NoteName; octave: number }[] = [];
    voicing.frets.forEach((f, sIdx) => {
      if (f >= 0) {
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

  // Play progression of all detected chords
  const handlePlayAllChords = async () => {
    if (!result || result.detectedChords.length === 0) return;

    for (let i = 0; i < result.detectedChords.length; i++) {
      const c = result.detectedChords[i];
      handlePlayChord(c.name);
      await new Promise(r => setTimeout(r, 650));
    }
  };

  // Process File (PDF with automatic/forced OCR fallback, or Image via OCR)
  const handleProcessFile = async (file: File, forceOcrOverride?: boolean) => {
    const lowerName = file.name.toLowerCase();
    const isPdf = lowerName.endsWith('.pdf');
    const isImage = /\.(png|jpe?g|webp|bmp)$/.test(lowerName);

    if (!isPdf && !isImage) {
      setError('Veuillez sélectionner un fichier .PDF ou une image (.PNG, .JPG) valide.');
      return;
    }

    const shouldForceOcr = forceOcrOverride ?? forceOcrMode;
    setLastUploadedFile(file);
    setIsProcessing(true);
    setOcrProgress({
      stage: isImage || shouldForceOcr ? 'ocr' : 'pdf',
      page: 1,
      totalPages: 1,
      percent: 5,
      message: isImage ? 'Initialisation OCR image...' : 'Lecture du PDF...'
    });
    onAnalyzingChange?.(true, isImage ? 'Analyse OCR...' : 'Analyse PDF...');
    setError(null);
    setUploadedFileName(file.name);

    try {
      const onProgress = (prog: PdfExtractionProgress) => {
        setOcrProgress(prog);
        onAnalyzingChange?.(true, prog.message);
      };

      const extracted = isImage
        ? await extractTabsFromImage(file, { onProgress })
        : await extractTabsFromPdf(file, undefined, { forceOcr: shouldForceOcr, onProgress });

      setResult(extracted);
      if (!initialParentSong) {
        setTitle(extracted.title);
        setArtist(extracted.artist);
        setKey(extracted.key || '');
        setCapo(extracted.capo || 0);
        const detected = detectVersionType(extracted.title);
        setVersionType(detected);
      }
      
      const fullText = formatMode === 'original'
        ? (extracted.rawTextOriginal || extracted.rawTextStandard)
        : formatMode === 'bracket'
        ? extracted.rawTextBracketed
        : extracted.rawTextStandard;

      setConvertedText(fullText);
      setSelectedChordHighlight(null);
      setActiveViewTab('preview'); // Ensure preview of chords, lyrics & tabs is displayed immediately!
    } catch (err: unknown) {
      console.error('Erreur extraction PDF/OCR:', err);
      setError('Impossible de lire automatiquement le texte de ce document. Utilisez le bouton ci-dessous pour saisir ou coller directement vos accords et importer la partition sans blocage.');
    } finally {
      setIsProcessing(false);
      setOcrProgress(null);
      onAnalyzingChange?.(false);
    }
  };

  // Fallback for manual entry or non-standard PDFs
  const handleManualEntryFallback = () => {
    const cleanName = uploadedFileName ? uploadedFileName.replace(/\.[^/.]+$/, '') : 'Partition Importée';
    const initialT = [
      `# ${cleanName}`,
      '# Artiste: Artiste Inconnu',
      '# Tonalité: G',
      '',
      '[Intro]',
      '[G]  [D]  [Em]  [C]',
      '',
      '[Couplet 1]',
      '[G] Tapez ou collez vos paroles ici [D]',
      '[Em] Vos accords sont modifiables en direct [C]',
      '',
      '[Refrain]',
      '[G] [D] [Em] [C]'
    ].join('\n');

    setResult({
      title: cleanName,
      artist: 'Artiste Inconnu',
      key: 'G',
      capo: 0,
      pageCount: 1,
      rawTextOriginal: initialT,
      rawTextBracketed: initialT,
      rawTextStandard: initialT,
      detectedChords: [],
      isScannedOrImageOnly: true
    });
    setTitle(cleanName);
    setArtist('Artiste Inconnu');
    setKey('G');
    setCapo(0);
    setConvertedText(initialT);
    setError(null);
    setActiveViewTab('text');
  };

  // Create and test with synthetic sample tab PDF
  const handleLoadSamplePdf = async () => {
    setIsProcessing(true);
    setError(null);
    setUploadedFileName('Hotel_California_Sample.pdf');

    try {
      // Build a clean PDF 1.4 binary array with tabs and chords
      const sampleText = `%PDF-1.4
1 0 obj
<< /Type /Catalog /Pages 2 0 R >>
endobj
2 0 obj
<< /Type /Pages /Kids [3 0 R] /Count 1 >>
endobj
3 0 obj
<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>
endobj
4 0 obj
<< /Length 780 >>
stream
BT
/F1 16 Tf
50 740 Td
(Hotel California - Eagles) Tj
0 -24 Td
/F1 11 Tf
(Tonalite: Bm  |  Capo: 2eme frette) Tj
0 -30 Td
(Bm              F#7) Tj
0 -16 Td
(On a dark desert highway, cool wind in my hair) Tj
0 -22 Td
(A               E) Tj
0 -16 Td
(Warm smell of colitas, rising up through the air) Tj
0 -22 Td
(G               D) Tj
0 -16 Td
(Up ahead in the distance, I saw a shimmering light) Tj
0 -22 Td
(Em              F#7) Tj
0 -16 Td
(My head grew heavy and my sight grew dim, I had to stop for the night) Tj
0 -32 Td
(Refrain :) Tj
0 -20 Td
(G               D) Tj
0 -16 Td
(Welcome to the Hotel California) Tj
0 -22 Td
(F#7             Bm) Tj
0 -16 Td
(Such a lovely place, such a lovely face) Tj
0 -22 Td
(G               D) Tj
0 -16 Td
(Plenty of room at the Hotel California) Tj
0 -22 Td
(Em              F#7) Tj
0 -16 Td
(Any time of year, you can find it here) Tj
ET
endstream
endobj
5 0 obj
<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>
endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
0000000244 00000 n 
0000001077 00000 n 
trailer
<< /Size 6 /Root 1 0 R >>
startxref
1156
%%EOF`;

      const encoder = new TextEncoder();
      const pdfBytes = encoder.encode(sampleText);
      const extracted = await extractTabsFromPdf(pdfBytes.buffer, 'Hotel California');

      setResult(extracted);
      setTitle('Hotel California');
      setArtist('Eagles');
      setKey('Bm');
      setCapo(2);
      setConvertedText(formatMode === 'bracket' ? extracted.rawTextBracketed : extracted.rawTextStandard);
      setSelectedChordHighlight(null);
      setActiveViewTab('preview');
    } catch (err) {
      console.error(err);
      setError('Erreur lors du chargement de l\'exemple.');
    } finally {
      setIsProcessing(false);
    }
  };

  // Switch format mode
  const handleToggleFormat = (mode: 'original' | 'bracket' | 'standard') => {
    setFormatMode(mode);
    if (result) {
      if (mode === 'original') {
        setConvertedText(result.rawTextOriginal || result.rawTextStandard);
      } else if (mode === 'bracket') {
        setConvertedText(result.rawTextBracketed);
      } else {
        setConvertedText(result.rawTextStandard);
      }
    }
  };

  // Copy to clipboard
  const handleCopyText = async () => {
    if (!convertedText) return;
    await navigator.clipboard.writeText(convertedText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Download converted txt
  const handleDownloadTxt = () => {
    if (!convertedText) return;
    const header = `# ${title || 'Morceau'}\n# Artiste: ${artist || 'Inconnu'}\n# Tonalité: ${key || 'N/C'}\n# Capo: ${capo || 0}\n\n`;
    const blob = new Blob([header + convertedText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(title || 'song').replace(/\s+/g, '_')}_tab.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Save to database & open
  const handleSaveAndPlay = async () => {
    if (!title.trim() || !convertedText.trim()) return;

    const effectiveVersion = versionType === 'Autre' && customVersionName.trim() 
      ? customVersionName.trim() 
      : (versionType || 'Accords & Paroles');
      
    const parentSong = existingSongs.find(s => s.id === targetSongId);
    const effectiveGroupKey = parentSong
      ? (parentSong.groupKey || computeSongGroupKey(parentSong.title, parentSong.artist))
      : computeSongGroupKey(title, artist);

    const newSong = await tunerDatabase.saveSong({
      title: title.trim(),
      artist: artist.trim() || (parentSong?.artist || 'Artiste Inconnu'),
      key: key.trim() || undefined,
      capo: capo || 0,
      youtubeUrl: youtubeUrl.trim() || undefined,
      rawText: convertedText.trim(),
      scrollSpeed: 2,
      isCustom: true,
      versionType: effectiveVersion,
      groupKey: effectiveGroupKey
    });

    if (onSongSaved) {
      onSongSaved(newSong);
    }

    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md animate-in fade-in">
      <div className="bg-[#18181b] border border-neutral-800 rounded-3xl w-full max-w-4xl max-h-[96vh] shadow-2xl flex flex-col overflow-hidden">
        
        {/* 1. Header */}
        <div className="h-16 px-4 sm:px-6 border-b border-neutral-800 flex items-center justify-between shrink-0 bg-neutral-900/60">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-white text-base sm:text-lg flex items-center gap-2">
                Convertisseur PDF Tabs & Accords
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 font-mono hidden sm:inline">
                  PDF ➔ TXT + Accords + Import
                </span>
              </h3>
              <p className="text-xs text-neutral-400 hidden sm:block">
                Importez votre partition PDF, vérifiez le texte et les accords, puis enregistrez-la dans votre carnet.
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full flex items-center justify-center text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 2. Main Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-4">
          
          {/* Hidden File Input */}
          <input
            type="file"
            ref={fileInputRef}
            accept=".pdf,application/pdf,.png,.jpg,.jpeg,.webp,image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleProcessFile(file);
            }}
          />

          {/* Live OCR / PDF Progress Banner */}
          {isProcessing && ocrProgress && (
            <div className="p-3.5 rounded-2xl bg-sky-950/50 border border-sky-500/40 space-y-2 animate-in fade-in">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-sky-300 flex items-center gap-2">
                  <ScanText className="w-4 h-4 text-amber-400 animate-pulse" />
                  <span>{ocrProgress.message}</span>
                </span>
                <span className="font-mono font-bold text-sky-300">
                  {ocrProgress.percent}%
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-neutral-900 overflow-hidden border border-neutral-800">
                <div 
                  className="h-full bg-gradient-to-r from-sky-500 to-amber-400 transition-all duration-200"
                  style={{ width: `${Math.max(6, ocrProgress.percent)}%` }}
                />
              </div>
            </div>
          )}

          {/* If NO result yet: Show Primary Dropzone */}
          {!result && (
            <div
              onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) handleProcessFile(file);
              }}
              className={`rounded-3xl border-2 border-dashed p-7 transition-all text-center flex flex-col items-center justify-center gap-3.5 ${
                isDragging 
                  ? 'border-sky-400 bg-sky-950/20 scale-[0.99]' 
                  : 'border-neutral-800 hover:border-neutral-700 bg-neutral-900/40'
              }`}
            >
              <div className="w-14 h-14 rounded-2xl bg-neutral-900 border border-neutral-800 flex items-center justify-center text-sky-400 shadow-inner">
                {isProcessing ? (
                  <RefreshCw className="w-7 h-7 animate-spin text-sky-400" />
                ) : (
                  <Upload className="w-7 h-7 text-sky-400" />
                )}
              </div>

              <div>
                <p className="text-sm sm:text-base font-bold text-white">
                  {isProcessing
                    ? (ocrProgress?.message || 'Extraction PDF & OCR en cours...')
                    : 'Glissez votre partition PDF ou photo ici, ou cliquez pour parcourir'}
                </p>
                <p className="text-xs text-neutral-400 mt-1 max-w-lg mx-auto">
                  Extraction automatique des paroles, accords et tablatures. Si le PDF est scanné ou en image, le moteur <strong className="text-amber-300">OCR intégré</strong> lit automatiquement toute la partition.
                </p>
              </div>

              {/* Force OCR option toggle */}
              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-neutral-900/90 border border-neutral-800 text-xs text-neutral-300 cursor-pointer select-none hover:border-amber-500/40 transition-colors">
                <input
                  type="checkbox"
                  checked={forceOcrMode}
                  onChange={(e) => setForceOcrMode(e.target.checked)}
                  className="rounded border-neutral-700 bg-neutral-950 text-amber-400 focus:ring-0"
                />
                <ScanText className="w-3.5 h-3.5 text-amber-400" />
                <span>Forcer la reconnaissance OCR (recommandé pour PDF scannés / tablatures en image)</span>
              </label>

              <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isProcessing}
                  className="px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-neutral-950 text-xs font-bold transition-all shadow-md flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>Sélectionner PDF / Image (OCR)</span>
                </button>

                <button
                  type="button"
                  onClick={handleLoadSamplePdf}
                  disabled={isProcessing}
                  className="px-4 py-2.5 rounded-xl bg-neutral-850 hover:bg-neutral-800 text-neutral-200 border border-neutral-750 text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  <span>Tester avec l'exemple PDF (Hotel California)</span>
                </button>
              </div>

              {error && (
                <div className="mt-3 p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex flex-col sm:flex-row items-center justify-between gap-3 text-left w-full max-w-xl">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                    <span>{error}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleManualEntryFallback}
                    className="px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-500/30 text-xs font-semibold shrink-0 cursor-pointer flex items-center gap-1"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Saisir manuellement</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* If Result IS Available: Compact File Badge Banner */}
          {result && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-neutral-900 border border-neutral-800">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                  <FileCheck className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white truncate flex items-center gap-1.5 flex-wrap">
                    <span className="truncate">{uploadedFileName || result.title}</span>
                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-neutral-800 text-neutral-400 font-mono shrink-0">
                      {result.pageCount} page{result.pageCount > 1 ? 's' : ''}
                    </span>
                    {result.ocrUsed && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 font-mono font-bold shrink-0 flex items-center gap-1">
                        <ScanText className="w-3 h-3" />
                        OCR Actif{result.ocrConfidence ? ` (${result.ocrConfidence}%)` : ''}
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] text-emerald-400 font-medium">
                    ✓ Document analysé • {result.detectedChords.length} accord{result.detectedChords.length > 1 ? 's' : ''} détecté{result.detectedChords.length > 1 ? 's' : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                {lastUploadedFile && lastUploadedFile.name.toLowerCase().endsWith('.pdf') && (
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => handleProcessFile(lastUploadedFile, true)}
                    className="px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                    title="Re-scanner ce PDF avec le moteur OCR haute précision"
                  >
                    <ScanText className="w-3.5 h-3.5 text-amber-400" />
                    <span>Re-scanner via OCR</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-750 border border-neutral-700 text-neutral-300 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                  title="Choisir un autre fichier PDF ou image"
                >
                  <Upload className="w-3.5 h-3.5 text-sky-400" />
                  <span>Remplacer le fichier</span>
                </button>
              </div>
            </div>
          )}

          {/* Scanned/Image Warning if OCR still found very little text */}
          {result?.isScannedOrImageOnly && (
            <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                <strong>Peu de texte reconnu par l'OCR :</strong> La qualité de l'image ou de la numérisation est très faible. Un modèle éditable a été préparé ci-dessous pour vous permettre de compléter ou coller vos accords.
              </span>
            </div>
          )}

          {/* 3. Results Section (Metadata + Content Tabs) */}
          {result && (
            <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-200">
              
              {/* Metadata Inputs Strip */}
              <div className="p-4 rounded-2xl bg-neutral-900 border border-neutral-800 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-neutral-800/80">
                  <div>
                    <h4 className="text-xs font-bold text-neutral-200 uppercase tracking-wider flex items-center gap-1.5">
                      <span>Informations du morceau</span>
                    </h4>
                    <p className="text-[11px] text-neutral-400">
                      Vérifiez le titre et l'artiste avant de l'enregistrer dans votre bibliothèque.
                    </p>
                  </div>

                  {/* HIGH-VISIBILITY IMPORT BUTTON IN METADATA STRIP */}
                  <button
                    type="button"
                    onClick={handleSaveAndPlay}
                    disabled={!title.trim() || !convertedText.trim()}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-sky-400 hover:from-sky-400 hover:to-sky-300 text-neutral-950 text-xs font-bold shadow-md shadow-sky-500/20 flex items-center gap-2 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                  >
                    <Save className="w-4 h-4" />
                    <span>📥 Importer dans la bibliothèque</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                  <div className="sm:col-span-2">
                    <label className="text-[11px] font-semibold text-neutral-400 block mb-1">
                      Titre du morceau *
                    </label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Titre de la chanson"
                      className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-sm text-white focus:outline-none focus:border-sky-400"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-semibold text-neutral-400 block mb-1">
                      Artiste
                    </label>
                    <input
                      type="text"
                      value={artist}
                      onChange={(e) => setArtist(e.target.value)}
                      placeholder="Artiste ou groupe"
                      className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-sm text-white focus:outline-none focus:border-sky-400"
                    />
                  </div>

                  <div className="flex gap-2">
                    <div className="w-1/2">
                      <label className="text-[11px] font-semibold text-neutral-400 block mb-1">
                        Tonalité
                      </label>
                      <input
                        type="text"
                        value={key}
                        onChange={(e) => setKey(e.target.value)}
                        placeholder="ex: G, Am"
                        className="w-full px-2.5 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-sm text-white focus:outline-none focus:border-sky-400 font-mono"
                      />
                    </div>
                    <div className="w-1/2">
                      <label className="text-[11px] font-semibold text-neutral-400 block mb-1">
                        Capo
                      </label>
                      <select
                        value={capo}
                        onChange={(e) => setCapo(Number(e.target.value))}
                        className="w-full px-2 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-sm text-white focus:outline-none focus:border-sky-400"
                      >
                        <option value={0}>0</option>
                        {[1, 2, 3, 4, 5, 6, 7].map(c => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* Optional YouTube URL */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-semibold text-neutral-400 flex items-center gap-1.5">
                      <Video className="w-3.5 h-3.5 text-rose-400" />
                      <span>Lien vidéo YouTube (optionnel — synchronisé avec Drive)</span>
                    </label>
                    {youtubeUrl && extractYouTubeVideoId(youtubeUrl) && (
                      <span className="text-[10px] text-emerald-300 font-mono">✓ Lien valide</span>
                    )}
                  </div>
                  <div className="relative">
                    <Link2 className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="url"
                      value={youtubeUrl}
                      onChange={(e) => setYoutubeUrl(e.target.value)}
                      placeholder="https://www.youtube.com/watch?v=..."
                      className="w-full pl-8 pr-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-rose-400"
                    />
                  </div>
                </div>

                {/* Version & Grouping Strip */}
                <div className="pt-2 border-t border-neutral-800/80 space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <label className="text-[11px] font-semibold text-neutral-300 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-amber-400" />
                      <span>Version / Partie :</span>
                      <span className="text-[10px] text-neutral-500 font-normal">
                        (Regroupe les solos, intros ou accords sous le même morceau)
                      </span>
                    </label>

                    {existingSongs.length > 0 && (
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="text-[11px] text-neutral-400">Lier au morceau :</span>
                        <select
                          value={targetSongId}
                          onChange={(e) => {
                            const sid = e.target.value;
                            setTargetSongId(sid);
                            const matched = existingSongs.find(s => s.id === sid);
                            if (matched) {
                              setTitle(matched.title);
                              setArtist(matched.artist);
                              if (matched.key && !key) setKey(matched.key);
                              if (matched.capo !== undefined) setCapo(matched.capo);
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg bg-neutral-950 border border-neutral-750 text-xs text-sky-300 focus:outline-none focus:border-sky-400 max-w-[220px] truncate"
                        >
                          <option value="">(Nouveau morceau autonome)</option>
                          {existingSongs.map(s => (
                            <option key={s.id} value={s.id}>
                              {s.title} — {s.artist}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Version Presets Pills */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {COMMON_VERSION_PRESETS.map(p => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setVersionType(p.id)}
                        className={`px-2.5 py-1 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                          versionType === p.id
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50 shadow-sm'
                            : 'bg-neutral-950 text-neutral-400 border border-neutral-800 hover:text-neutral-200'
                        }`}
                      >
                        <span>{p.icon}</span>
                        <span>{p.label}</span>
                      </button>
                    ))}
                  </div>

                  {versionType === 'Autre' && (
                    <div className="pt-1">
                      <input
                        type="text"
                        placeholder="Nom personnalisé de la version (ex: Solo fin, Pont acoustique...)"
                        value={customVersionName}
                        onChange={(e) => setCustomVersionName(e.target.value)}
                        className="w-full sm:w-80 px-3 py-1.5 rounded-xl bg-neutral-950 border border-neutral-800 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-sky-400"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* VIEW MODE NAVIGATION (TABS): APERÇU DIRECT vs ÉDITEUR TXT vs ACCORDS DU PDF */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 p-2 rounded-2xl bg-neutral-900/90 border border-neutral-800">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setActiveViewTab('preview')}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                      activeViewTab === 'preview'
                        ? 'bg-sky-500 text-neutral-950 shadow-md shadow-sky-500/20'
                        : 'bg-neutral-950 text-neutral-300 hover:text-white border border-neutral-800'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    <span>📄 Partition & Tabs (Aperçu direct)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveViewTab('text')}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                      activeViewTab === 'text'
                        ? 'bg-sky-500 text-neutral-950 shadow-md shadow-sky-500/20'
                        : 'bg-neutral-950 text-neutral-300 hover:text-white border border-neutral-800'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>📝 Éditeur TXT & Tablatures</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                      activeViewTab === 'text' ? 'bg-neutral-950/20 text-neutral-900' : 'bg-neutral-800 text-neutral-400'
                    }`}>
                      {convertedText ? convertedText.split('\n').length : 0} lig.
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveViewTab('chords')}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                      activeViewTab === 'chords'
                        ? 'bg-sky-500 text-neutral-950 shadow-md shadow-sky-500/20'
                        : 'bg-neutral-950 text-neutral-300 hover:text-white border border-neutral-800'
                    }`}
                  >
                    <Music className="w-3.5 h-3.5" />
                    <span>🎸 Accords du PDF</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                      activeViewTab === 'chords' ? 'bg-neutral-950/20 text-neutral-900' : 'bg-neutral-800 text-neutral-400'
                    }`}>
                      {result.detectedChords.length}
                    </span>
                  </button>
                </div>

                {/* Quick text tools: format toggle & copy/download */}
                <div className="flex items-center gap-1.5 ml-auto">
                  <div className="p-0.5 rounded-lg bg-neutral-950 border border-neutral-800 flex items-center text-xs">
                    <button
                      type="button"
                      onClick={() => handleToggleFormat('original')}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                        formatMode === 'original' 
                          ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30' 
                          : 'text-neutral-400 hover:text-white'
                      }`}
                      title="Afficher le texte intégral du PDF (100% des pages et tablatures)"
                    >
                      📄 Tout au complet
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleFormat('bracket')}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                        formatMode === 'bracket' 
                          ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30' 
                          : 'text-neutral-400 hover:text-white'
                      }`}
                      title="Format paroles avec accords entre crochets ex: [G] Lyrics"
                    >
                      Crochets [Am]
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleFormat('standard')}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                        formatMode === 'standard' 
                          ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30' 
                          : 'text-neutral-400 hover:text-white'
                      }`}
                      title="Format accords au-dessus des paroles"
                    >
                      Lignes Séparées
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleCopyText}
                    className="px-2.5 py-1.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 border border-neutral-800 text-neutral-300 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                    title="Copier le texte dans le presse-papier"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span className="hidden sm:inline">{copied ? 'Copié !' : 'Copier'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadTxt}
                    className="px-2.5 py-1.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 border border-neutral-800 text-neutral-300 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                    title="Télécharger le fichier .txt"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">.txt</span>
                  </button>
                </div>
              </div>

              {/* TAB 0: APERÇU DIRECT LIVE PARTITION & TABS */}
              {activeViewTab === 'preview' && (
                <div className="p-4 sm:p-5 rounded-3xl bg-neutral-900 border border-neutral-800 space-y-4 animate-in fade-in">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-neutral-800 text-xs">
                    <div>
                      <p className="text-white font-bold text-sm flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-amber-400" />
                        <span>Aperçu en direct de votre partition extraite du PDF</span>
                      </p>
                      <p className="text-[11px] text-neutral-400 mt-0.5">
                        {result.pageCount} page{result.pageCount > 1 ? 's' : ''} au complet • {result.detectedChords.length} accord{result.detectedChords.length > 1 ? 's' : ''} reconnus • Tablatures détectées
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveViewTab('text')}
                        className="px-3 py-1.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 border border-neutral-800 text-neutral-300 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-amber-400" />
                        <span>Modifier le texte</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleSaveAndPlay}
                        disabled={!title.trim() || !convertedText.trim()}
                        className="px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-sky-400 hover:from-sky-400 hover:to-sky-300 text-neutral-950 text-xs font-bold transition-all shadow-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Save className="w-4 h-4" />
                        <span>📥 Importer maintenant</span>
                      </button>
                    </div>
                  </div>

                  {/* Rendered Live Sheet Area */}
                  <div className="p-4 sm:p-6 rounded-2xl bg-[#0c0c0f] border border-neutral-800/90 max-h-[460px] overflow-y-auto space-y-0.5 select-text font-mono text-xs sm:text-sm leading-snug">
                    {(() => {
                      const previewLines = parseSongText(convertedText);
                      return previewLines.map((line, lIdx) => {
                        if (line.type === 'empty') {
                          return <div key={lIdx} className="h-3" />;
                        }

                        if (line.type === 'section-header') {
                          return (
                            <div key={lIdx} className="pt-3 pb-1">
                              <span className="text-xs font-sans font-bold uppercase tracking-wider text-amber-400 bg-amber-500/10 px-2.5 py-1 rounded-lg border border-amber-500/30 inline-flex items-center gap-1.5">
                                <Music className="w-3 h-3 text-amber-400" />
                                <span>{line.content}</span>
                              </span>
                            </div>
                          );
                        }

                        if (line.type === 'tab-block' && line.tabLines) {
                          return (
                            <div key={lIdx} className="my-2.5 p-3 rounded-2xl bg-[#131317] border border-amber-500/30">
                              <div className="text-[10px] uppercase font-bold text-amber-400 mb-1.5 font-mono">
                                🎸 Tablature Guitare ({line.tabLines.filter(Boolean).length} cordes)
                              </div>
                              <div className="overflow-x-auto whitespace-pre font-mono text-xs sm:text-sm text-amber-300 font-semibold leading-relaxed">
                                {line.tabLines.join('\n')}
                              </div>
                            </div>
                          );
                        }

                        if (line.type === 'chords-above-lyrics') {
                          return (
                            <AlignedChordsAboveLyrics
                              key={lIdx}
                              chords={line.chords}
                              chordLine={line.chordLine}
                              lyricLine={line.lyricLine}
                              onPlayChord={handlePlayChord}
                              compact
                            />
                          );
                        }

                        if (line.type === 'chord-line') {
                          let prevNonEmpty = null;
                          for (let k = lIdx - 1; k >= 0; k--) {
                            if (previewLines[k].type !== 'empty') {
                              prevNonEmpty = previewLines[k];
                              break;
                            }
                          }
                          return (
                            <AlignedChordLine
                              key={lIdx}
                              chords={line.chords}
                              chordLine={line.chordLine}
                              onPlayChord={handlePlayChord}
                              showDiagrams={isChordsLegendHeader(prevNonEmpty)}
                            />
                          );
                        }

                        if (line.type === 'chords-and-lyrics') {
                          return (
                            <InlineBracketedChordLine
                              key={lIdx}
                              items={line.items}
                              onPlayChord={handlePlayChord}
                            />
                          );
                        }

                        return (
                          <div key={lIdx} className="text-neutral-200 font-mono whitespace-pre-wrap leading-snug">
                            {line.content}
                          </div>
                        );
                      });
                    })()}
                  </div>

                  {/* Direct bottom import action bar */}
                  <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-neutral-800">
                    <div className="text-[11px] text-neutral-400">
                      💡 Tout le document PDF a été analysé. Cliquez sur le bouton ci-contre pour l'importer dans votre bibliothèque locale.
                    </div>

                    <button
                      type="button"
                      onClick={handleSaveAndPlay}
                      disabled={!title.trim() || !convertedText.trim()}
                      className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 to-sky-400 hover:from-sky-400 hover:to-sky-300 text-neutral-950 text-xs font-bold transition-all shadow-lg shadow-sky-500/25 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <Save className="w-4 h-4" />
                      <span>Valider & Importer cette partition</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 1: TEXTE & TABLATURES TXT */}
              {activeViewTab === 'text' && (
                <div className="p-4 rounded-3xl bg-neutral-900 border border-neutral-800 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <p className="text-neutral-300 font-semibold flex items-center gap-2">
                      <span>Éditeur de Tablature & Paroles TXT :</span>
                      <span className="text-[11px] text-neutral-400 font-normal">
                        (Vous pouvez éditer directement ce texte avant de l'enregistrer)
                      </span>
                    </p>
                    {result.detectedKeySuggestion && (
                      <span className="text-neutral-400 font-mono text-[11px]">
                        Tonalité estimée : <strong className="text-sky-400">{result.detectedKeySuggestion}</strong>
                      </span>
                    )}
                  </div>

                  {selectedChordHighlight && (
                    <div className="p-2 rounded-xl bg-sky-950/40 border border-sky-500/30 text-sky-300 text-xs flex items-center justify-between">
                      <span>
                        Filtre actif : accord <strong>[{selectedChordHighlight}]</strong>
                      </span>
                      <button
                        onClick={() => setSelectedChordHighlight(null)}
                        className="text-neutral-400 hover:text-white text-[11px]"
                      >
                        Effacer
                      </button>
                    </div>
                  )}

                  {/* Main Textarea */}
                  <textarea
                    rows={12}
                    value={convertedText}
                    onChange={(e) => setConvertedText(e.target.value)}
                    placeholder="Saisissez ou collez vos accords et paroles ici..."
                    className="w-full p-3.5 rounded-2xl bg-neutral-950 border border-neutral-800 text-xs sm:text-sm font-mono text-neutral-200 placeholder-neutral-600 focus:outline-none focus:border-sky-400 leading-relaxed shadow-inner"
                  />

                  {/* Direct bottom import action bar */}
                  <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-[11px] text-neutral-400">
                      💡 Cliquez sur <span className="text-sky-300 font-semibold">« Valider & Importer cette partition »</span> pour l'enregistrer dans votre base de données locale.
                    </div>

                    <button
                      type="button"
                      onClick={handleSaveAndPlay}
                      disabled={!title.trim() || !convertedText.trim()}
                      className="px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-neutral-950 text-xs font-bold transition-all shadow-lg shadow-sky-500/25 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <Save className="w-4 h-4" />
                      <span>Valider & Importer cette partition</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 2: ACCORDS DU PDF & DIAGRAMMES INTERACTIFS */}
              {activeViewTab === 'chords' && (
                <div className="p-4 rounded-3xl bg-neutral-900 border border-neutral-800 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-neutral-800">
                    <div>
                      <h4 className="text-sm font-bold text-white flex items-center gap-2">
                        Accords Utilisés dans le PDF
                        <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-400 border border-sky-500/20">
                          {result.detectedChords.length} accord{result.detectedChords.length > 1 ? 's' : ''}
                        </span>
                      </h4>
                      <p className="text-[11px] text-neutral-400">
                        Cliquez sur un accord pour entendre son son de guitare et le repérer dans la partition.
                      </p>
                    </div>

                    {result.detectedChords.length > 0 && (
                      <button
                        type="button"
                        onClick={handlePlayAllChords}
                        className="px-3.5 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
                      >
                        <Play className="w-3.5 h-3.5 fill-sky-300" />
                        <span>Écouter la progression</span>
                      </button>
                    )}
                  </div>

                  {result.detectedChords.length === 0 ? (
                    <div className="p-8 text-center text-neutral-400 text-xs bg-neutral-950/50 rounded-2xl border border-neutral-800">
                      <Music className="w-8 h-8 text-neutral-600 mx-auto mb-2" />
                      <p>Aucun accord standard de guitare (C, D, Em, etc.) n'a été automatiquement repéré dans le texte brut.</p>
                      <p className="text-neutral-500 mt-1">Vous pouvez basculer sur l'onglet « Texte & Tablatures TXT » pour ajouter vos accords entre crochets ex: [G] ou [Am].</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
                      {result.detectedChords.map((chord) => (
                        <PdfChordDiagramMini
                          key={chord.name}
                          chord={chord}
                          isSelected={selectedChordHighlight === chord.name}
                          onPlay={handlePlayChord}
                          onSelect={(name) => {
                            setSelectedChordHighlight(prev => prev === name ? null : name);
                            setActiveViewTab('text');
                          }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}

            </div>
          )}

        </div>

        {/* 4. Sticky Footer Actions */}
        <div className="h-16 px-4 sm:px-6 border-t border-neutral-800 flex items-center justify-between shrink-0 bg-neutral-900/70">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-neutral-400 hover:text-white transition-colors cursor-pointer"
          >
            Fermer
          </button>

          <div className="flex items-center gap-2">
            {result && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadTxt}
                  className="px-3.5 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-750 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Exporter .txt</span>
                </button>

                <button
                  type="button"
                  onClick={handleSaveAndPlay}
                  disabled={!title.trim() || !convertedText.trim()}
                  className="px-5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-neutral-950 text-xs font-bold transition-all shadow-md shadow-sky-500/20 flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  <span>Enregistrer & Ouvrir dans l'Application</span>
                </button>
              </>
            )}
          </div>
        </div>

      </div>
    </div>
  );
};
