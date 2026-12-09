import { AudioEngine } from '../audio/audioEngine';
import { audioParamsFromSettings } from '../audio/params';
import { stringMidis } from '../audio/notes';
import { DEFAULT_SETTINGS, KEY_ORDER } from '../config/constants';
import { DemoDirector, DEMO_STEPS } from '../demo/demoDirector';
import { GestureEngine, configFromSensitivity } from '../gestures/gestureEngine';
import { computeLayout } from '../gestures/stringGeometry';
import { CameraError, CameraManager } from '../tracking/camera';
import { HandAssociator, type TrackedHand } from '../tracking/handAssociator';
import { handFromNormalized } from '../tracking/handModel';
import { HandTracker } from '../tracking/handTracker';
import type { GestureEvent, Hand, InstrumentId, Pt, Settings, StageSize, StringLayout } from '../types';
import { StageRenderer } from '../visuals/renderer';
import { clamp, dist } from '../utils/math';

export type CameraStatus = 'off' | 'requesting' | 'loading-model' | 'live' | 'denied' | 'no-camera' | 'error';
export type Mode = 'idle' | 'camera' | 'demo';

export interface Snapshot {
  mode: Mode;
  camera: CameraStatus;
  cameraMessage: string;
  audio: 'off' | 'ready' | 'blocked';
  hands: number;
  fps: number;
  inferMs: number;
  voices: number;
  gesture: string;
  instrumentActive: boolean;
  notes: { note: string; id: number }[];
  lastPluck: { string: number; id: number } | null;
  demo: { step: number; label: string; detail: string; progress: number; paused: boolean; finished: boolean } | null;
  calibrating: number | null;
  devices: { id: string; label: string }[];
}

export interface ControllerCallbacks {
  onSnapshot: (s: Snapshot) => void;
  onCalibrated: (speed: number | null) => void;
  onInstrumentCue: (id: InstrumentId) => void;
}

const INFER_INTERVAL = { high: 1000 / 30, balanced: 1000 / 24, low: 1000 / 15 } as const;

/** Wires camera → tracking → gestures → audio + visuals. Lives outside React; React only reads snapshots. */
export class InstrumentController {
  readonly audio = new AudioEngine();
  private renderer = new StageRenderer();
  private gesture = new GestureEngine();
  private associator = new HandAssociator();
  private tracker = new HandTracker();
  private camera = new CameraManager();
  private director: DemoDirector;
  private settings: Settings = { ...DEFAULT_SETTINGS };
  private midis: number[] = [];
  private ctx: CanvasRenderingContext2D;
  private stage: StageSize = { w: 640, h: 360 };
  private raf = 0;
  private lastFrame = 0;
  private lastInfer = 0;
  private tracked: TrackedHand[] = [];
  private mode: Mode = 'idle';
  private cam: CameraStatus = 'off';
  private camMsg = '';
  private anchorsFrac: [Pt, Pt] = [
    { x: 0.16, y: 0.5 },
    { x: 0.84, y: 0.5 },
  ];
  private dragging = new Map<number, 0 | 1>();
  private pointers = new Map<number, Pt>();
  private notes: { note: string; id: number }[] = [];
  private lastPluck: Snapshot['lastPluck'] = null;
  private idSeq = 1;
  private fpsFrames = 0;
  private fpsT = 0;
  private fps = 0;
  private inferMs = 0;
  private lastEmit = 0;
  private dirty = true;
  private calibUntil = 0;
  private devices: Snapshot['devices'] = [];
  private performance = false;
  private disposed = false;
  private ro: ResizeObserver;
  private cleanups: (() => void)[] = [];

  constructor(
    private canvas: HTMLCanvasElement,
    private video: HTMLVideoElement,
    private cb: ControllerCallbacks,
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.director = new DemoDirector((c) => this.cb.onInstrumentCue(c.instrument));
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize();
    this.bindEvents();
    this.applySettings(this.settings);
    this.raf = requestAnimationFrame(this.frame);
    if (new URLSearchParams(location.search).has('debug')) {
      (window as unknown as { __AIRSTRINGS__: unknown }).__AIRSTRINGS__ = { controller: this, debug: () => this.debugInfo() };
    }
  }

  // ---------- public API ----------
  applySettings(s: Settings) {
    this.settings = s;
    this.midis = stringMidis(s.stringCount, s.scale, s.octave);
    this.audio.setInstrument(s.instrument);
    this.audio.setParams(audioParamsFromSettings(s));
    this.gesture.setConfig(configFromSensitivity(s.gestureSensitivity, s.calibratedSpeed));
    const minCutoff = 0.6 + 2.4 * s.trackingSensitivity;
    this.associator.setSmoothing(minCutoff);
    this.tracker.setSensitivity(s.trackingSensitivity);
    this.dirty = true;
  }

  setPerformance(on: boolean) {
    this.performance = on;
    this.resize();
  }

  async ensureAudio(): Promise<boolean> {
    const ok = await this.audio.init();
    this.audio.setInstrument(this.settings.instrument);
    this.audio.setParams(audioParamsFromSettings(this.settings));
    this.dirty = true;
    return ok;
  }

  async startCamera() {
    this.exitDemo();
    if (this.cam === 'live' || this.cam === 'requesting' || this.cam === 'loading-model') return;
    this.cam = 'requesting';
    this.camMsg = '';
    this.dirty = true;
    try {
      await this.camera.start(this.video, this.settings.cameraId);
      this.devices = await this.camera.listDevices();
      this.cam = 'loading-model';
      this.dirty = true;
      await this.tracker.load(this.settings.trackingSensitivity);
      this.tracker.resetFrameClock();
      this.associator.reset();
      this.tracked = [];
      this.mode = 'camera';
      this.cam = 'live';
    } catch (e) {
      this.camera.stop(this.video);
      if (e instanceof CameraError) {
        this.cam = e.kind === 'denied' ? 'denied' : e.kind === 'no-camera' ? 'no-camera' : 'error';
        this.camMsg = e.message;
      } else {
        this.cam = 'error';
        this.camMsg = `Hand-tracking model could not be loaded (${e instanceof Error ? e.message : 'unknown'}). Put hand_landmarker.task into public/models (see README) or check your connection. Demo, mouse and keyboard still work.`;
      }
      if (this.mode === 'camera') this.mode = 'idle';
    }
    this.dirty = true;
  }

  stopCamera() {
    this.camera.stop(this.video);
    this.tracked = [];
    this.associator.reset();
    this.gesture.update([], performance.now(), this.stage, this.midis, 0);
    this.audio.panic();
    this.cam = 'off';
    this.camMsg = '';
    if (this.mode === 'camera') this.mode = 'idle';
    this.dirty = true;
  }

  startDemo() {
    if (this.cam !== 'off') this.stopCamera();
    this.mode = 'demo';
    this.director.restart();
    this.dirty = true;
  }
  pauseDemo(paused: boolean) {
    this.director.paused = paused;
    this.dirty = true;
  }
  restartDemo() {
    this.mode = 'demo';
    this.director.restart();
    this.dirty = true;
  }
  exitDemo() {
    if (this.mode === 'demo') {
      this.mode = 'idle';
      this.audio.panic();
      this.gesture.update([], performance.now(), this.stage, this.midis, 0);
      this.dirty = true;
    }
  }

  calibrate(seconds = 8) {
    this.gesture.startCalibration();
    this.calibUntil = performance.now() + seconds * 1000;
    this.dirty = true;
  }

  /** Keyboard / on-screen key / API pluck of string `i`. */
  async pluckString(i: number, intensity = 0.85) {
    if (i < 0 || i >= this.midis.length) return;
    if (!this.audio.ready) await this.ensureAudio();
    const layout = this.currentLayout();
    const s = layout.strings[i];
    const at = { x: (s.p0.x + s.p1.x) / 2, y: (s.p0.y + s.p1.y) / 2 };
    this.onPluck(i, intensity, at, layout);
  }

  destroy() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.cleanups.forEach((c) => c());
    this.camera.stop(this.video);
    this.tracker.close();
    void this.audio.dispose();
  }

  // ---------- internals ----------
  private debugInfo() {
    return { plucks: this.audio.pluckCount, audio: this.audio.state, mode: this.mode, camera: this.cam, demoTime: this.director.time, active: this.gesture.active, voices: this.audio.activeVoices, strings: this.midis.length };
  }

  private resize() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, this.settings.quality === 'low' ? 1 : 2);
    const w = Math.max(10, Math.floor(r.width));
    const h = Math.max(10, Math.floor(r.height));
    this.stage = { w, h };
    if (this.canvas.width !== Math.floor(w * dpr) || this.canvas.height !== Math.floor(h * dpr)) {
      this.canvas.width = Math.floor(w * dpr);
      this.canvas.height = Math.floor(h * dpr);
    }
    this.ctx.setTransform(this.canvas.width / w, 0, 0, this.canvas.height / h, 0, 0);
  }

  private pointerLayout(): StringLayout {
    const [a, b] = this.anchorsFrac.map((p) => ({ x: p.x * this.stage.w, y: p.y * this.stage.h })) as [Pt, Pt];
    return computeLayout(a, b, this.stage, this.midis, this.settings.tuningCents);
  }
  private currentLayout(): StringLayout {
    return this.gesture.layout ?? this.pointerLayout();
  }

  private onPluck(i: number, intensity: number, at: Pt, layout: StringLayout) {
    const s = layout.strings[i];
    if (!s) return;
    this.audio.pluck(i, s.freq, intensity);
    this.renderer.pluck(i, intensity, at, s.note, layout.strings.length, this.settings.quality, this.settings.visualEffects);
    this.notes = [...this.notes.slice(-5), { note: s.note, id: this.idSeq++ }];
    this.lastPluck = { string: i, id: this.idSeq++ };
    this.dirty = true;
  }

  private handle(events: GestureEvent[], layout: StringLayout) {
    for (const e of events) {
      if (e.type === 'pluck') this.onPluck(e.string, e.intensity, e.at, layout);
      else if (e.type === 'bend') {
        this.audio.bend(e.string, e.semitones);
        this.renderer.setBend(e.string, e.amount * 90);
      } else if (e.type === 'bendEnd') {
        this.audio.bend(e.string, 0);
        this.renderer.setBend(e.string, 0);
      } else if (e.type === 'create') {
        this.renderer.flashNow();
        this.dirty = true;
      } else if (e.type === 'release') this.dirty = true;
    }
  }

  private frame = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(100, now - (this.lastFrame || now));
    this.lastFrame = now;
    if (document.hidden) return;
    const s = this.settings;

    let hands: Hand[] = [];
    if (this.mode === 'demo') {
      this.director.advance(dt);
      hands = this.director.hands(this.stage, this.midis.length);
      if (this.director.finished) this.dirty = true;
    } else if (this.mode === 'camera' && this.cam === 'live') {
      if (now - this.lastInfer >= INFER_INTERVAL[s.quality]) {
        const t0 = performance.now();
        try {
          const raw = this.tracker.detect(this.video, now);
          if (raw) {
            this.tracked = this.associator.update(raw, now);
            this.inferMs = this.inferMs * 0.8 + (performance.now() - t0) * 0.2;
          }
        } catch {
          /* a dropped frame is fine */
        }
        this.lastInfer = now;
      }
      const vw = this.video.videoWidth || 640;
      const vh = this.video.videoHeight || 480;
      hands = this.tracked.map((t) => handFromNormalized(t.id, t.landmarks, t.stale, vw, vh, this.stage, s.mirror));
    }

    let layout: StringLayout | null = null;
    let live = false;
    let gestureStatus = this.gesture.status;
    if (this.mode !== 'idle') {
      const out = this.gesture.update(hands, now, this.stage, this.midis, s.tuningCents);
      gestureStatus = out.status;
      if (out.layout) {
        layout = out.layout;
        live = true;
        this.handle(out.events, layout);
      } else this.handle(out.events, this.pointerLayout());
    }
    if (!layout) layout = this.pointerLayout();

    if (this.calibUntil && now > this.calibUntil) {
      this.calibUntil = 0;
      this.cb.onCalibrated(this.gesture.finishCalibration());
      this.dirty = true;
    }

    const pointerMode = !live;
    const camLive = this.mode === 'camera' && this.cam === 'live';
    let spectrum: Uint8Array<ArrayBuffer> | null = null;
    if (this.performance) {
      const an = this.audio.getAnalyser();
      if (an) {
        spectrum = new Uint8Array(an.frequencyBinCount);
        an.getByteFrequencyData(spectrum);
      }
    }
    let hint = '';
    if (camLive && !live && hands.length < 2) hint = 'Show both hands, then spread them apart';
    else if (this.mode === 'idle' && this.cam === 'off') hint = 'Drag the handles, swipe across the strings or press A S D F G H J K';

    this.renderer.render(this.ctx, {
      stage: this.stage,
      time: now,
      dt,
      layout,
      layoutLive: live || this.mode === 'idle' || this.mode === 'demo',
      hands,
      showLandmarks: s.showLandmarks,
      video: camLive && s.showPreview ? { el: this.video, mirror: s.mirror } : null,
      demo: this.mode === 'demo',
      finale: this.mode === 'demo' && this.director.finale,
      pointers: [...this.pointers.values()],
      handles: pointerMode && !(this.mode === 'demo') ? [layout.a, layout.b] : null,
      grabs: this.gesture.grabs,
      quality: s.quality,
      effects: s.visualEffects,
      performance: this.performance,
      spectrum,
      hint,
    });

    this.fpsFrames++;
    if (now - this.fpsT >= 1000) {
      this.fps = (this.fpsFrames * 1000) / (now - this.fpsT);
      this.fpsFrames = 0;
      this.fpsT = now;
    }
    if (this.dirty || now - this.lastEmit > 250) {
      this.lastEmit = now;
      this.dirty = false;
      this.emit(hands.filter((h) => !h.stale).length, gestureStatus, now);
    }
  };

  private emit(hands: number, gesture: string, now: number) {
    const demo = this.mode === 'demo' ? DEMO_STEPS[this.director.stepIndex] : null;
    this.cb.onSnapshot({
      mode: this.mode,
      camera: this.cam,
      cameraMessage: this.camMsg,
      audio: this.audio.ready ? 'ready' : this.audio.state === 'uninitialised' ? 'off' : 'blocked',
      hands,
      fps: Math.round(this.fps),
      inferMs: Math.round(this.inferMs),
      voices: this.audio.activeVoices,
      gesture,
      instrumentActive: this.gesture.active,
      notes: this.notes,
      lastPluck: this.lastPluck,
      demo: demo ? { step: this.director.stepIndex, label: demo.label, detail: demo.detail, progress: this.director.progress, paused: this.director.paused, finished: this.director.finished } : null,
      calibrating: this.calibUntil ? Math.max(0, Math.ceil((this.calibUntil - now) / 1000)) : null,
      devices: this.devices,
    });
  }

  private stagePoint(e: PointerEvent): Pt {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private bindEvents() {
    const c = this.canvas;
    const down = (e: PointerEvent) => {
      void this.ensureAudio();
      const p = this.stagePoint(e);
      this.pointers.set(e.pointerId, p);
      if (!this.gesture.active && this.mode !== 'demo') {
        const L = this.pointerLayout();
        const hit = [L.a, L.b].findIndex((a) => dist(a, p) < 30);
        if (hit >= 0) {
          this.dragging.set(e.pointerId, hit as 0 | 1);
          c.setPointerCapture(e.pointerId);
        }
      }
    };
    const move = (e: PointerEvent) => {
      const p = this.stagePoint(e);
      this.pointers.set(e.pointerId, p);
      const drag = this.dragging.get(e.pointerId);
      if (drag !== undefined) {
        this.anchorsFrac[drag] = { x: clamp(p.x / this.stage.w, 0.03, 0.97), y: clamp(p.y / this.stage.h, 0.08, 0.92) };
        return;
      }
      if (this.gesture.active || this.mode === 'demo') return;
      const layout = this.pointerLayout();
      this.handle(this.gesture.pointer(`p${e.pointerId}`, p, e.timeStamp, this.stage, layout), layout);
    };
    const up = (e: PointerEvent) => {
      this.dragging.delete(e.pointerId);
      this.pointers.delete(e.pointerId);
      this.gesture.pointer(`p${e.pointerId}`, null, e.timeStamp, this.stage, this.pointerLayout());
    };
    c.addEventListener('pointerdown', down);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', up);

    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
      const idx = KEY_ORDER.indexOf(e.key.toLowerCase());
      if (idx >= 0 && idx < this.midis.length) {
        e.preventDefault();
        void this.pluckString(idx, 0.85);
      }
    };
    window.addEventListener('keydown', key);
    const unlock = () => {
      if (!this.audio.ready) void this.ensureAudio();
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    const release = () => this.camera.stop(this.video);
    window.addEventListener('pagehide', release);
    window.addEventListener('beforeunload', release);
    this.cleanups.push(
      () => c.removeEventListener('pointerdown', down),
      () => c.removeEventListener('pointermove', move),
      () => c.removeEventListener('pointerup', up),
      () => c.removeEventListener('pointercancel', up),
      () => c.removeEventListener('pointerleave', up),
      () => window.removeEventListener('keydown', key),
      () => window.removeEventListener('pointerdown', unlock),
      () => window.removeEventListener('keydown', unlock),
      () => window.removeEventListener('pagehide', release),
      () => window.removeEventListener('beforeunload', release),
    );
  }
}
