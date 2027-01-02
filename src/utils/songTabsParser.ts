import { NoteName } from '../types/tuner';
import { NOTE_NAMES } from './temperaments';

export interface ChordTokenPosition {
  chord: string;
  index: number;
}

export interface SongLine {
  type: 
    | 'chords-and-lyrics'     // Inline bracketed chords e.g. [G]Mama [D]take
    | 'chords-above-lyrics'   // Chords line positioned directly above lyric line
    | 'chord-line'            // Standalone chords e.g. G   D   Em   C
    | 'tab-block'             // Guitar tablature block e.g. e|---0---| B|---1---|
    | 'lyrics-only'           // Plain text or lyrics
    | 'section-header'        // [Verse 1], [Chorus], [Solo], # --- Page ---
    | 'empty';
  content?: string;
  items?: { chord?: string; text: string }[];
  chordLine?: string;
  lyricLine?: string;
  chords?: ChordTokenPosition[];
  tabLines?: string[];
}

export interface SongData {
  id: string;
  title: string;
  artist: string;
  rawText: string;
  capo?: number;
  key?: string;
  scrollSpeed?: number;
  updatedAt?: number;
  createdAt?: number;
  isCustom?: boolean;
  tags?: string[];
  versionType?: string; // e.g. "Accords & Paroles", "Solo", "Intro", "Fingerstyle", "Rythmique", "Autre"
  groupKey?: string;    // Identifier uniting multiple versions/parts of the same song
  youtubeUrl?: string;  // Linked YouTube video URL (synced with Google Drive)
  driveVideoFileId?: string;
  driveVideoFileName?: string;
  driveVideoWebViewLink?: string;
}

/**
 * Safely extract an 11-character YouTube video ID from standard YouTube URLs
 */
export function extractYouTubeVideoId(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = parsed.hostname.replace(/^www\.|^m\./, '').toLowerCase();

    let candidate: string | null = null;
    if (host === 'youtu.be') {
      candidate = parsed.pathname.split('/').filter(Boolean)[0] || null;
    } else if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
      if (parsed.pathname === '/watch') {
        candidate = parsed.searchParams.get('v');
      } else {
        const match = parsed.pathname.match(/^\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{11})/);
        candidate = match ? match[1] : null;
      }
    }

    return candidate && /^[A-Za-z0-9_-]{11}$/.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

export const CHORD_REGEX = /^[A-G][b#]?(?:m|maj|min|dim|aug|sus[24]?|add[0-9]|maj7|m7|min7|m6|6|7|9|11|13|dim7|°|\+)?(?:\/[A-G][b#]?)?$/;

/**
 * Checks if a string line is a guitar tablature line (e.g. e|---0---2---|, |--, fret notation)
 */
export function isTabLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  // Tab string names: e|, B|, G|, D|, A|, E|
  if (/^[eEaAdDgGbB]\s*\|/.test(trimmed)) return true;
  // Standard tab boundaries or dash series
  if (trimmed.includes('---') || trimmed.includes('|--') || trimmed.includes('--|') || /\|\s*-{2,}/.test(trimmed)) return true;
  // Fret numbers and dashes representation
  if (/^[0-9\s\|\-hpbr\/\\]{6,}$/.test(trimmed) && (trimmed.includes('-') || trimmed.includes('|'))) return true;
  return false;
}

/**
 * Checks if a text line is predominantly made of chord symbols
 */
export function isChordLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (isTabLine(line)) return false;
  if (/^\[.*\]$/.test(trimmed)) return false;
  if (trimmed.startsWith('#')) return false;

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return false;

  let chordCount = 0;
  for (const token of tokens) {
    const cleanToken = token.replace(/^[\[\(\{]+/, '').replace(/[\]\)\},.:]+$/, '');
    if (CHORD_REGEX.test(cleanToken)) {
      chordCount++;
    }
  }

  // If at least 50% of tokens are valid chords (or all tokens if 1 or 2 tokens)
  return tokens.length <= 2 ? chordCount > 0 : (chordCount / tokens.length >= 0.5);
}

export function extractChordTokenPositions(chordLine: string): ChordTokenPosition[] {
  const chordSrc = '[A-G][b#]?(?:m|maj|min|dim|aug|sus[24]?|add[0-9]|maj7|m7|min7|m6|6|7|9|11|13|dim7|°|\\+)?(?:\\/[A-G][b#]?)?';
  const regex = new RegExp(`(?:^|[\\s(\\[])(${chordSrc})(?=$|[\\s,.)\\]])`, 'g');
  const positions: ChordTokenPosition[] = [];
  let m: RegExpExecArray | null;
  while ((m = regex.exec(chordLine)) !== null) {
    const chord = m[1];
    const offset = m[0].indexOf(chord);
    positions.push({ chord, index: m.index + offset });
  }
  return positions;
}

// Transpose a single chord string (e.g. "G" -> "A", "Am7" -> "Bm7", "F#/Bb" -> "G/B")
export function transposeChord(chord: string, semitones: number): string {
  if (!chord || semitones === 0) return chord;

  const transposeNote = (note: string): string => {
    let clean = note.toUpperCase();
    if (clean === 'DB') clean = 'C#';
    if (clean === 'EB') clean = 'D#';
    if (clean === 'GB') clean = 'F#';
    if (clean === 'AB') clean = 'G#';
    if (clean === 'BB') clean = 'A#';

    const idx = NOTE_NAMES.indexOf(clean as NoteName);
    if (idx === -1) return note;

    const newIdx = (idx + semitones + 120) % 12;
    return NOTE_NAMES[newIdx];
  };

  return chord.replace(/([A-G][b#]?)/g, (match) => {
    return transposeNote(match);
  });
}

/**
 * Transpose guitar tablature fret numbers by semitones while preserving tab dashes & column alignment.
 * e.g. e|---3---2---0---| (+2) -> e|---5---4---2---|
 */
export function transposeTabLine(line: string, semitones: number): string {
  if (semitones === 0 || !isTabLine(line)) return line;

  const pipeIdx = line.indexOf('|');
  const prefix = pipeIdx >= 0 ? line.slice(0, pipeIdx + 1) : '';
  const body = pipeIdx >= 0 ? line.slice(pipeIdx + 1) : line;

  // Replace fret numbers (1-2 digits) while adjusting adjacent dashes to keep spacing consistent
  const shiftedBody = body.replace(/(\d{1,2})(-?)/g, (_match, numStr: string, trailingDash: string) => {
    const origFret = parseInt(numStr, 10);
    if (Number.isNaN(origFret) || origFret > 24) return `${numStr}${trailingDash}`;

    let nextFret = origFret + semitones;
    while (nextFret < 0) nextFret += 12;
    while (nextFret > 24) nextFret -= 12;

    const nextStr = String(nextFret);
    if (nextStr.length > numStr.length && trailingDash === '-') {
      // Absorb one trailing dash to preserve column width
      return nextStr;
    }
    if (nextStr.length < numStr.length) {
      // Restore one dash to preserve column width
      return `${nextStr}-${trailingDash}`;
    }
    return `${nextStr}${trailingDash}`;
  });

  return `${prefix}${shiftedBody}`;
}

// Transpose entire song raw text (bracketed chords [G], plain chord lines, and optionally tablature frets)
export function transposeSongText(
  rawText: string,
  semitones: number,
  options?: { transposeTabFrets?: boolean }
): string {
  if (semitones === 0) return rawText;

  const transposeTabs = options?.transposeTabFrets ?? true;
  const lines = rawText.split('\n');
  const transposedLines: string[] = [];

  for (const line of lines) {
    // 0. If line is a guitar tablature line
    if (isTabLine(line)) {
      transposedLines.push(transposeTabs ? transposeTabLine(line, semitones) : line);
      continue;
    }

    // 1. If line contains bracketed chords e.g. [G] or [Am7]
    if (/\[[A-G][b#]?[^\]]*\]/.test(line)) {
      const transLine = line.replace(/\[([A-G][b#]?[^\]]*)\]/g, (_, chord) => {
        return `[${transposeChord(chord, semitones)}]`;
      });
      transposedLines.push(transLine);
      continue;
    }

    // 2. If line is a plain chord line e.g. "G         D         Em"
    if (isChordLine(line)) {
      const transLine = line.replace(/\b([A-G][b#]?(?:m|maj|min|dim|aug|sus[24]?|add[0-9]|maj7|m7|min7|m6|6|7|9|11|13|dim7|°|\+)?(?:\/[A-G][b#]?)?)\b/g, (c) => {
        return transposeChord(c, semitones);
      });
      transposedLines.push(transLine);
      continue;
    }

    transposedLines.push(line);
  }

  return transposedLines.join('\n');
}

// Parse raw song text into structured lines for interactive display
export function parseSongText(rawText: string): SongLine[] {
  const rawLines = rawText.split('\n');
  const parsedLines: SongLine[] = [];

  let i = 0;
  while (i < rawLines.length) {
    const line = rawLines[i];
    const trimmed = line.trim();

    // 1. Empty line
    if (!trimmed) {
      parsedLines.push({ type: 'empty' });
      i++;
      continue;
    }

    // 2. Section headers like [Verse 1], [Chorus], [Intro], [Solo], # --- Page 1 ---
    if (/^\[(Verse|Chorus|Intro|Bridge|Outro|Couplet|Refrain|Solo|Pont|Page|Riff)[^\]]*\]$/i.test(trimmed) || /^#\s*---\s*Page/i.test(trimmed)) {
      parsedLines.push({
        type: 'section-header',
        content: trimmed.replace(/^[\[#\s\-]+|[\]#\s\-]+$/g, '').trim()
      });
      i++;
      continue;
    }

    // 3. Tablature block detection (accumulate consecutive tab lines into a single tab-block)
    if (isTabLine(line)) {
      const tabLines: string[] = [];
      while (i < rawLines.length && (isTabLine(rawLines[i]) || (!rawLines[i].trim() && i + 1 < rawLines.length && isTabLine(rawLines[i + 1])))) {
        if (!rawLines[i].trim()) {
          // preserve blank line only if next line is also tab
          tabLines.push('');
        } else {
          tabLines.push(rawLines[i]);
        }
        i++;
      }
      parsedLines.push({
        type: 'tab-block',
        tabLines
      });
      continue;
    }

    // 4. Bracketed chords inside lyrics e.g. "Mama [G]take this [D]badge off of [Am]me"
    if (/\[[A-G][b#]?[^\]]*\]/.test(line)) {
      const parts: { chord?: string; text: string }[] = [];
      const regex = /\[([A-G][b#]?[^\]]*)\]([^\[]*)/g;
      let match: RegExpExecArray | null;

      const firstBracket = line.indexOf('[');
      if (firstBracket > 0) {
        parts.push({ text: line.substring(0, firstBracket) });
        regex.lastIndex = firstBracket;
      }

      while ((match = regex.exec(line)) !== null) {
        const chord = match[1];
        const text = match[2];
        parts.push({ chord, text });
      }

      parsedLines.push({
        type: 'chords-and-lyrics',
        items: parts
      });
      i++;
      continue;
    }

    // 5. Standard Chord Line detection (e.g. "G         D         Em        C")
    if (isChordLine(line)) {
      const nextLine = i + 1 < rawLines.length ? rawLines[i + 1] : null;
      const chords = extractChordTokenPositions(line);

      // Keep the chord legend list under "CHORDS" / "ACCORDS" as a standalone chord-line
      let prevNonEmpty: SongLine | null = null;
      for (let k = parsedLines.length - 1; k >= 0; k--) {
        if (parsedLines[k].type !== 'empty') {
          prevNonEmpty = parsedLines[k];
          break;
        }
      }
      const followsChordsHeader =
        prevNonEmpty?.type === 'lyrics-only' &&
        /^(chords|accords)\s*:?$/i.test((prevNonEmpty.content || '').trim());

      // If next line is a lyrics line (not tab, not header, not chord line, not empty, not CAPO)
      const isNextCapoOrMeta = nextLine ? /^(capo|tuning|accordage|difficulty|key|tonalit[ée])\b/i.test(nextLine.trim()) : false;
      if (
        !followsChordsHeader &&
        nextLine && 
        nextLine.trim().length > 0 && 
        !isTabLine(nextLine) && 
        !isChordLine(nextLine) && 
        !isNextCapoOrMeta &&
        !nextLine.trim().startsWith('[') && 
        !nextLine.trim().startsWith('#')
      ) {
        parsedLines.push({
          type: 'chords-above-lyrics',
          chordLine: line,
          lyricLine: nextLine,
          chords
        });
        i += 2;
        continue;
      }

      // Standalone chord line (e.g. CHORDS legend or Intro chord progression)
      parsedLines.push({
        type: 'chord-line',
        chordLine: line,
        chords
      });
      i++;
      continue;
    }

    // 6. Standard lyrics or commentary line
    parsedLines.push({
      type: 'lyrics-only',
      content: line
    });
    i++;
  }

  return parsedLines;
}

export const PRELOADED_SONGS: SongData[] = [];

