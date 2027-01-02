import React from 'react';
import { ChordTokenPosition } from '../utils/songTabsParser';
import { resolveChordVoicing } from '../utils/pdfTabExtractor';
import { PdfChordDiagramMini } from './PdfChordDiagramMini';

type LineSegment =
  | { kind: 'text'; value: string }
  | { kind: 'chord'; value: string; key: string };

/**
 * Slice a chord line into alternating plain-text and clickable chord segments,
 * preserving EVERY space and non-chord token (e.g. "x2", "(2x)", "|", "/", "N.C.")
 * at its exact original character column.
 */
function segmentChordLine(chordLine: string, chords: ChordTokenPosition[]): LineSegment[] {
  if (!chordLine) {
    // Fallback if only chord positions were supplied
    const segs: LineSegment[] = [];
    let cursor = 0;
    chords.forEach((c, idx) => {
      const gap = Math.max(0, c.index - cursor);
      if (gap > 0) segs.push({ kind: 'text', value: ' '.repeat(gap) });
      segs.push({ kind: 'chord', value: c.chord, key: `${c.chord}-${c.index}-${idx}` });
      cursor = c.index + c.chord.length;
    });
    return segs;
  }

  if (chords.length === 0) {
    return [{ kind: 'text', value: chordLine }];
  }

  const sorted = [...chords].sort((a, b) => a.index - b.index);
  const segs: LineSegment[] = [];
  let cursor = 0;

  sorted.forEach((c, idx) => {
    if (c.index < cursor) return;
    if (c.index > cursor) {
      segs.push({ kind: 'text', value: chordLine.slice(cursor, c.index) });
    }
    segs.push({ kind: 'chord', value: c.chord, key: `${c.chord}-${c.index}-${idx}` });
    cursor = c.index + c.chord.length;
  });

  if (cursor < chordLine.length) {
    segs.push({ kind: 'text', value: chordLine.slice(cursor) });
  }

  return segs;
}

const CHORD_BUTTON_CLASS =
  'font-mono font-bold text-sky-400 hover:text-sky-200 hover:bg-sky-500/20 rounded-sm p-0 m-0 border-0 bg-transparent text-[inherit] leading-[inherit] tracking-[inherit] transition-colors cursor-pointer active:scale-95 inline align-baseline';

function renderChordSegments(
  chordLine: string,
  chords: ChordTokenPosition[],
  onPlayChord: (chord: string) => void
) {
  const segments = segmentChordLine(chordLine, chords);
  return segments.map((seg, idx) =>
    seg.kind === 'chord' ? (
      <button
        key={seg.key}
        type="button"
        onClick={() => onPlayChord(seg.value)}
        className={CHORD_BUTTON_CLASS}
        title={`Écouter ${seg.value} à la guitare`}
      >
        {seg.value}
      </button>
    ) : (
      <span key={`txt-${idx}`} className="text-neutral-300">
        {seg.value}
      </span>
    )
  );
}

interface AlignedChordsAboveLyricsProps {
  chords?: ChordTokenPosition[];
  chordLine?: string;
  lyricLine?: string;
  onPlayChord: (chord: string) => void;
  compact?: boolean;
}

export const AlignedChordsAboveLyrics: React.FC<AlignedChordsAboveLyricsProps> = ({
  chords = [],
  chordLine = '',
  lyricLine = '',
  onPlayChord,
  compact = false
}) => {
  return (
    <div className={`overflow-x-auto no-scrollbar ${compact ? 'mt-1 mb-0.5' : 'mt-1.5 mb-0.5'}`}>
      <div className="inline-block font-mono align-top leading-[1.3em]">
        {/* Exact character-grid aligned clickable chords row */}
        <div className="whitespace-pre select-none leading-[1.25em]">
          {renderChordSegments(chordLine, chords, onPlayChord)}
        </div>

        {/* Exact aligned lyrics row */}
        <div className="whitespace-pre text-neutral-100 leading-[1.35em] select-text">
          {lyricLine}
        </div>
      </div>
    </div>
  );
};

interface AlignedChordLineProps {
  chords?: ChordTokenPosition[];
  chordLine?: string;
  onPlayChord: (chord: string) => void;
  showDiagrams?: boolean;
}

export const AlignedChordLine: React.FC<AlignedChordLineProps> = ({
  chords = [],
  chordLine = '',
  onPlayChord,
  showDiagrams = false
}) => {
  if (showDiagrams && chords.length > 0) {
    const uniqueNames: string[] = [];
    const seen = new Set<string>();
    for (const c of chords) {
      if (!seen.has(c.chord)) {
        seen.add(c.chord);
        uniqueNames.push(c.chord);
      }
    }

    return (
      <div className="my-2 flex flex-wrap gap-2">
        {uniqueNames.map((name) => {
          const voicing = resolveChordVoicing(name);
          return (
            <PdfChordDiagramMini
              key={name}
              chord={{
                name,
                count: 1,
                root: voicing.root,
                type: voicing.type,
                voicing: voicing.entry,
                bassNote: voicing.bassNote
              }}
              onPlay={onPlayChord}
              onSelect={onPlayChord}
            />
          );
        })}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto no-scrollbar py-0.5">
      <div className="whitespace-pre font-mono leading-[1.35em]">
        {renderChordSegments(chordLine, chords, onPlayChord)}
      </div>
    </div>
  );
};

interface InlineBracketedChordLineProps {
  items?: { chord?: string; text: string }[];
  onPlayChord: (chord: string) => void;
}

export const InlineBracketedChordLine: React.FC<InlineBracketedChordLineProps> = ({
  items = [],
  onPlayChord
}) => {
  return (
    <div className="flex flex-wrap items-end gap-x-0 gap-y-0.5 my-1 font-mono">
      {items.map((item, iIdx) => (
        <span key={iIdx} className="inline-flex flex-col items-start leading-none">
          {item.chord ? (
            <button
              type="button"
              onClick={() => onPlayChord(item.chord!)}
              className={`${CHORD_BUTTON_CLASS} mb-0.5`}
              title={`Écouter ${item.chord} à la guitare`}
            >
              {item.chord}
            </button>
          ) : (
            <span className="h-[1.2em] mb-0.5" />
          )}
          <span className="text-neutral-100 whitespace-pre leading-[1.35em]">
            {item.text || (item.chord ? ' ' : '')}
          </span>
        </span>
      ))}
    </div>
  );
};

/**
 * Helper to detect if a chord line is the chord-diagram legend right under a "CHORDS" / "ACCORDS" heading
 */
export function isChordsLegendHeader(prevLine?: { type: string; content?: string } | null): boolean {
  if (!prevLine || prevLine.type !== 'lyrics-only') return false;
  return /^(chords|accords)\s*:?$/i.test((prevLine.content || '').trim());
}
