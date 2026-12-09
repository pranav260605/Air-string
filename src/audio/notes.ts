import { SCALES } from '../config/constants';
import type { ScaleId } from '../types';

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** MIDI note number -> "C4" style name (middle C = C4 = MIDI 60). */
export function midiToName(midi: number): string {
  const m = Math.round(midi);
  return `${NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
}

/** MIDI note -> frequency in Hz, with optional detune in cents (A4 = 440 Hz). */
export function midiToFreq(midi: number, cents = 0): number {
  return 440 * Math.pow(2, (midi - 69 + cents / 100) / 12);
}

/** MIDI note for a string, walking up the chosen scale from C4 (+octave offset). */
export function scaleNote(stringIndex: number, scale: ScaleId, octave = 0): number {
  const iv = SCALES[scale].intervals;
  const len = iv.length;
  const oct = Math.floor(stringIndex / len);
  const degree = ((stringIndex % len) + len) % len;
  return 60 + 12 * octave + 12 * oct + iv[degree];
}

export function stringMidis(count: number, scale: ScaleId, octave = 0): number[] {
  return Array.from({ length: count }, (_, i) => scaleNote(i, scale, octave));
}
