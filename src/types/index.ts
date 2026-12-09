export interface Pt {
  x: number;
  y: number;
}

export type InstrumentId = 'acoustic' | 'electric' | 'harp' | 'classical' | 'ambient' | 'digital';
export type ScaleId = 'chromatic' | 'major' | 'minor' | 'pentatonic' | 'blues';
export type Quality = 'high' | 'balanced' | 'low';
export type StringCount = 4 | 6 | 8 | 12;

export interface Settings {
  instrument: InstrumentId;
  volume: number;
  stringVolume: number;
  muted: boolean;
  tuningCents: number;
  octave: number;
  scale: ScaleId;
  reverb: number;
  echo: number;
  decay: number;
  brightness: number;
  sustain: number;
  stringCount: StringCount;
  trackingSensitivity: number;
  gestureSensitivity: number;
  calibratedSpeed: number | null;
  mirror: boolean;
  showLandmarks: boolean;
  showPreview: boolean;
  visualEffects: boolean;
  quality: Quality;
  cameraId: string;
}

/** A tracked hand expressed in stage (canvas CSS pixel) coordinates. */
export interface Hand {
  id: number;
  /** 21 MediaPipe landmarks (or synthesized demo landmarks). */
  landmarks: Pt[];
  palm: Pt;
  /** thumb, index, middle, ring, little fingertips */
  tips: [Pt, Pt, Pt, Pt, Pt];
  /** thumb-index distance divided by palm size; small = pinching */
  pinch: number;
  /** true while the hand is being held through a short tracking dropout */
  stale: boolean;
  simulated: boolean;
}

export interface StageSize {
  w: number;
  h: number;
}

export interface StringLine {
  index: number;
  p0: Pt;
  p1: Pt;
  midi: number;
  note: string;
  freq: number;
}

export interface StringLayout {
  strings: StringLine[];
  a: Pt;
  b: Pt;
  span: number;
  normal: Pt;
  height: number;
}

export type GestureEvent =
  | { type: 'create' }
  | { type: 'release' }
  | { type: 'pluck'; string: number; intensity: number; at: Pt; source: string }
  | { type: 'bend'; string: number; semitones: number; amount: number }
  | { type: 'bendEnd'; string: number };
