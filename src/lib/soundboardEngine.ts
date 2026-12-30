export type SoundCategory =
  | 'memes'
  | 'gaming'
  | 'sfx'
  | 'anime'
  | 'voices'
  | 'music'
  | 'other';

export interface SoundPad {
  id: string;
  name: string;
  mp3: string;
  color: string;
  category: SoundCategory;
  searchKey: string;
  isCustom?: boolean;
  customUrl?: string;
}

export interface SoundCatalogResponse {
  total: number;
  categories: Record<SoundCategory, number>;
  sounds: Array<{
    id: string;
    name: string;
    mp3: string;
    color: string;
    category: SoundCategory;
  }>;
  updatedAt: number;
}

export interface SoundboardPrefs {
  volume: number; // 0..1.25
  muted: boolean;
  allowOverlap: boolean;
  playbackRate: number; // 0.5..2.0
  bassBoost: boolean;
  limiterEnabled: boolean;
}

export interface SoundboardStateSnapshot {
  activeSoundIds: Set<string>;
  loadingSoundIds: Set<string>;
  loopingSoundIds: Set<string>;
  activeVoiceCount: number;
  lastError: string | null;
}

const STORAGE_KEYS = {
  favorites: 'adamx.soundboard.favorites.v1',
  hotkeys: 'adamx.soundboard.hotkeys.v1',
  playCounts: 'adamx.soundboard.playCounts.v1',
  recent: 'adamx.soundboard.recent.v1',
  prefs: 'adamx.soundboard.prefs.v1',
} as const;

export const DEFAULT_SOUNDBOARD_PREFS: SoundboardPrefs = {
  volume: 0.9,
  muted: false,
  allowOverlap: true,
  playbackRate: 1.0,
  bassBoost: false,
  limiterEnabled: true,
};

export const HOTKEY_SLOTS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'] as const;

export function buildClipUrl(mp3Path: string, download = false, name?: string): string {
  const params = new URLSearchParams({ p: mp3Path });
  if (download) {
    params.set('download', '1');
    if (name) params.set('name', name);
  }
  return `/api/audio-kit/clip?${params.toString()}`;
}

export function loadSoundboardFavorites(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.favorites);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveSoundboardFavorites(ids: string[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.favorites, JSON.stringify(ids));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSoundboardHotkeys(): Record<string, string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.hotkeys);
    const parsed = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof k === 'string' && typeof v === 'string') {
        out[k.toLowerCase()] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveSoundboardHotkeys(map: Record<string, string>): void {
  try {
    localStorage.setItem(STORAGE_KEYS.hotkeys, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function loadSoundboardPlayCounts(): Record<string, number> {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.playCounts);
    const parsed = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof k === 'string' && typeof v === 'number' && Number.isFinite(v)) {
        out[k] = Math.max(0, Math.floor(v));
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveSoundboardPlayCounts(counts: Record<string, number>): void {
  try {
    localStorage.setItem(STORAGE_KEYS.playCounts, JSON.stringify(counts));
  } catch {
    // Ignore storage errors
  }
}

export function loadSoundboardRecent(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.recent);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((x) => typeof x === 'string').slice(0, 48)
      : [];
  } catch {
    return [];
  }
}

export function saveSoundboardRecent(ids: string[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.recent, JSON.stringify(ids.slice(0, 48)));
  } catch {
    // Ignore storage errors
  }
}

export function loadSoundboardPrefs(): SoundboardPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.prefs);
    if (!raw) return { ...DEFAULT_SOUNDBOARD_PREFS };
    const parsed = JSON.parse(raw) as Partial<SoundboardPrefs>;
    return {
      volume:
        typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? Math.max(0, Math.min(1.25, parsed.volume))
          : DEFAULT_SOUNDBOARD_PREFS.volume,
      muted: Boolean(parsed.muted),
      allowOverlap:
        typeof parsed.allowOverlap === 'boolean'
          ? parsed.allowOverlap
          : DEFAULT_SOUNDBOARD_PREFS.allowOverlap,
      playbackRate:
        typeof parsed.playbackRate === 'number' && Number.isFinite(parsed.playbackRate)
          ? Math.max(0.5, Math.min(2.0, parsed.playbackRate))
          : DEFAULT_SOUNDBOARD_PREFS.playbackRate,
      bassBoost: Boolean(parsed.bassBoost),
      limiterEnabled:
        typeof parsed.limiterEnabled === 'boolean'
          ? parsed.limiterEnabled
          : DEFAULT_SOUNDBOARD_PREFS.limiterEnabled,
    };
  } catch {
    return { ...DEFAULT_SOUNDBOARD_PREFS };
  }
}

export function saveSoundboardPrefs(prefs: SoundboardPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEYS.prefs, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

interface ActiveVoice {
  id: number;
  soundId: string;
  loop: boolean;
  stop: () => void;
  setRate: (rate: number) => void;
}

const MAX_DECODED_BUFFERS = 96;
const MAX_CONCURRENT_PREFETCHES = 3;

class ZeroLatencySoundboardEngine {
  private ctx: AudioContext | null = null;
  private bassNode: BiquadFilterNode | null = null;
  private compressorNode: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private freqBins: Uint8Array<ArrayBuffer> | null = null;

  private bufferCache = new Map<string, AudioBuffer>();
  private inFlightLoads = new Map<string, Promise<AudioBuffer>>();
  private activePrefetches = 0;

  private voices = new Map<number, ActiveVoice>();
  private nextVoiceId = 1;
  private loadingIds = new Set<string>();
  private lastError: string | null = null;

  private prefs: SoundboardPrefs = loadSoundboardPrefs();
  private listeners = new Set<(snap: SoundboardStateSnapshot) => void>();

  private ensureAudioGraph(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });

      this.bassNode = this.ctx.createBiquadFilter();
      this.bassNode.type = 'lowshelf';
      this.bassNode.frequency.value = 115;

      this.compressorNode = this.ctx.createDynamicsCompressor();
      this.compressorNode.threshold.value = -12;
      this.compressorNode.knee.value = 18;
      this.compressorNode.ratio.value = 8;
      this.compressorNode.attack.value = 0.003;
      this.compressorNode.release.value = 0.14;

      this.masterGain = this.ctx.createGain();

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 64;
      this.analyser.smoothingTimeConstant = 0.72;
      this.freqBins = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

      // Wire chain: voices -> bassNode -> compressorNode -> masterGain -> analyser -> destination
      this.bassNode.connect(this.compressorNode);
      this.compressorNode.connect(this.masterGain);
      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      this.applyGraphParams();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    return this.ctx;
  }

  private applyGraphParams(): void {
    if (!this.ctx || !this.bassNode || !this.compressorNode || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const targetGain = this.prefs.muted ? 0 : this.prefs.volume;
    this.masterGain.gain.setTargetAtTime(targetGain, now, 0.012);
    this.bassNode.gain.setTargetAtTime(this.prefs.bassBoost ? 9.5 : 0, now, 0.015);
    this.compressorNode.ratio.setTargetAtTime(this.prefs.limiterEnabled ? 10 : 1.05, now, 0.015);
    this.compressorNode.threshold.setTargetAtTime(
      this.prefs.limiterEnabled ? -12 : -1,
      now,
      0.015
    );
  }

  public updatePrefs(next: SoundboardPrefs): void {
    this.prefs = { ...next };
    saveSoundboardPrefs(this.prefs);
    this.applyGraphParams();

    // Update live playbackRate on active voices
    for (const voice of this.voices.values()) {
      voice.setRate(this.prefs.playbackRate);
    }
  }

  public getPrefs(): SoundboardPrefs {
    return { ...this.prefs };
  }

  public subscribe(listener: (snap: SoundboardStateSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSnapshot(): SoundboardStateSnapshot {
    const activeSoundIds = new Set<string>();
    const loopingSoundIds = new Set<string>();
    for (const v of this.voices.values()) {
      activeSoundIds.add(v.soundId);
      if (v.loop) loopingSoundIds.add(v.soundId);
    }
    return {
      activeSoundIds,
      loadingSoundIds: new Set(this.loadingIds),
      loopingSoundIds,
      activeVoiceCount: this.voices.size,
      lastError: this.lastError,
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  private touchBufferCache(id: string, buffer: AudioBuffer): void {
    this.bufferCache.delete(id);
    this.bufferCache.set(id, buffer);
    while (this.bufferCache.size > MAX_DECODED_BUFFERS) {
      const oldest = this.bufferCache.keys().next().value;
      if (!oldest) break;
      this.bufferCache.delete(oldest);
    }
  }

  private getAudioFetchUrl(pad: SoundPad): string {
    if (pad.isCustom && pad.customUrl) return pad.customUrl;
    return buildClipUrl(pad.mp3, false);
  }

  private async decodePadBuffer(pad: SoundPad): Promise<AudioBuffer> {
    const cached = this.bufferCache.get(pad.id);
    if (cached) {
      this.touchBufferCache(pad.id, cached);
      return cached;
    }

    const existing = this.inFlightLoads.get(pad.id);
    if (existing) return existing;

    const ctx = this.ensureAudioGraph();
    const url = this.getAudioFetchUrl(pad);

    const task = (async () => {
      const resp = await fetch(url, { cache: 'force-cache' });
      if (!resp.ok) {
        throw new Error(`Audio HTTP ${resp.status}`);
      }
      const rawBuf = await resp.arrayBuffer();
      const decoded = await ctx.decodeAudioData(rawBuf.slice(0));
      this.touchBufferCache(pad.id, decoded);
      return decoded;
    })().finally(() => {
      this.inFlightLoads.delete(pad.id);
    });

    this.inFlightLoads.set(pad.id, task);
    return task;
  }

  /**
   * Warm & decode a pad on pointer hover/focus so clicking plays in <5ms.
   */
  public prefetch(pad: SoundPad): void {
    if (this.bufferCache.has(pad.id) || this.inFlightLoads.has(pad.id)) return;
    if (this.activePrefetches >= MAX_CONCURRENT_PREFETCHES) return;
    if (!this.ctx) {
      // Avoid triggering AudioContext autoplay warning before first user gesture;
      // simply warm the browser HTTP cache via fetch!
      this.activePrefetches += 1;
      void fetch(this.getAudioFetchUrl(pad), { cache: 'force-cache' })
        .catch(() => {})
        .finally(() => {
          this.activePrefetches = Math.max(0, this.activePrefetches - 1);
        });
      return;
    }

    this.activePrefetches += 1;
    void this.decodePadBuffer(pad)
      .catch(() => {})
      .finally(() => {
        this.activePrefetches = Math.max(0, this.activePrefetches - 1);
      });
  }

  public isCachedInMemory(soundId: string): boolean {
    return this.bufferCache.has(soundId);
  }

  public getCachedBufferCount(): number {
    return this.bufferCache.size;
  }

  public async registerCustomFile(file: File): Promise<SoundPad> {
    const id = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const customUrl = URL.createObjectURL(file);
    const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Custom Clip';
    const pad: SoundPad = {
      id,
      name: cleanName.slice(0, 80),
      mp3: `/media/sounds/${id}.mp3`,
      color: '#10b981',
      category: 'other',
      searchKey: `${cleanName.toLowerCase()} custom`,
      isCustom: true,
      customUrl,
    };

    try {
      const ctx = this.ensureAudioGraph();
      const rawBuf = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(rawBuf.slice(0));
      this.touchBufferCache(pad.id, decoded);
    } catch {
      // Fallback HTMLAudio will still play blob URL if needed
    }
    return pad;
  }

  public stopSound(soundId: string): void {
    let changed = false;
    for (const [vid, voice] of Array.from(this.voices.entries())) {
      if (voice.soundId === soundId) {
        voice.stop();
        this.voices.delete(vid);
        changed = true;
      }
    }
    if (changed) this.emit();
  }

  public stopAll(): void {
    const hadVoices = this.voices.size > 0;
    for (const voice of Array.from(this.voices.values())) {
      voice.stop();
    }
    this.voices.clear();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore TTS cancel issues
      }
    }
    if (hadVoices) this.emit();
  }

  public async play(pad: SoundPad, options?: { loop?: boolean }): Promise<void> {
    const loop = Boolean(options?.loop);
    this.lastError = null;

    // If loop requested and already looping this exact sound, toggle it off
    if (loop) {
      let stoppedLoop = false;
      for (const [vid, voice] of Array.from(this.voices.entries())) {
        if (voice.soundId === pad.id && voice.loop) {
          voice.stop();
          this.voices.delete(vid);
          stoppedLoop = true;
        }
      }
      if (stoppedLoop) {
        this.emit();
        return;
      }
    }

    if (!this.prefs.allowOverlap) {
      for (const voice of Array.from(this.voices.values())) {
        voice.stop();
      }
      this.voices.clear();
    }

    const ctx = this.ensureAudioGraph();
    const isWarm = this.bufferCache.has(pad.id);
    if (!isWarm) {
      this.loadingIds.add(pad.id);
      this.emit();
    }

    try {
      const buffer = await this.decodePadBuffer(pad);
      this.loadingIds.delete(pad.id);

      // Re-check overlap if another sound started while we were loading
      if (!this.prefs.allowOverlap && this.voices.size > 0) {
        for (const voice of Array.from(this.voices.values())) {
          voice.stop();
        }
        this.voices.clear();
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = loop;
      source.playbackRate.value = this.prefs.playbackRate;

      const voiceGain = ctx.createGain();
      voiceGain.gain.value = 1;

      source.connect(voiceGain);
      voiceGain.connect(this.bassNode!);

      const voiceId = this.nextVoiceId++;
      let stopped = false;

      const cleanup = () => {
        if (stopped) return;
        stopped = true;
        this.voices.delete(voiceId);
        try {
          source.disconnect();
          voiceGain.disconnect();
        } catch {
          // Ignore disconnect races
        }
        this.emit();
      };

      const stop = () => {
        if (stopped) return;
        stopped = true;
        this.voices.delete(voiceId);
        try {
          const now = ctx.currentTime;
          voiceGain.gain.cancelScheduledValues(now);
          voiceGain.gain.setValueAtTime(voiceGain.gain.value, now);
          voiceGain.gain.linearRampToValueAtTime(0.0001, now + 0.015);
          source.stop(now + 0.018);
        } catch {
          try {
            source.stop();
          } catch {
            // Already stopped
          }
        }
      };

      source.onended = cleanup;

      this.voices.set(voiceId, {
        id: voiceId,
        soundId: pad.id,
        loop,
        stop,
        setRate: (rate) => {
          try {
            source.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.015);
          } catch {
            source.playbackRate.value = rate;
          }
        },
      });

      source.start(0);
      this.emit();
    } catch {
      this.loadingIds.delete(pad.id);
      // Graceful HTMLAudio fallback for any unusual MP3 encoding
      this.playFallbackHtmlAudio(pad, loop);
    }
  }

  private playFallbackHtmlAudio(pad: SoundPad, loop: boolean): void {
    try {
      const audio = new Audio(this.getAudioFetchUrl(pad));
      audio.volume = this.prefs.muted ? 0 : Math.min(1, this.prefs.volume);
      audio.playbackRate = this.prefs.playbackRate;
      audio.loop = loop;

      const voiceId = this.nextVoiceId++;
      let stopped = false;

      const cleanup = () => {
        if (stopped) return;
        stopped = true;
        this.voices.delete(voiceId);
        this.emit();
      };

      const stop = () => {
        if (stopped) return;
        stopped = true;
        this.voices.delete(voiceId);
        try {
          audio.pause();
          audio.currentTime = 0;
        } catch {
          // Ignore
        }
      };

      audio.addEventListener('ended', cleanup, { once: true });
      audio.addEventListener(
        'error',
        () => {
          this.lastError = `Could not play "${pad.name}"`;
          cleanup();
        },
        { once: true }
      );

      this.voices.set(voiceId, {
        id: voiceId,
        soundId: pad.id,
        loop,
        stop,
        setRate: (rate) => {
          audio.playbackRate = rate;
        },
      });

      void audio.play().catch(() => {
        this.lastError = `Could not play "${pad.name}"`;
        cleanup();
      });
      this.emit();
    } catch {
      this.lastError = `Could not play "${pad.name}"`;
      this.emit();
    }
  }

  /**
   * Reads real-time frequency energy levels (8 normalized bars, 0..1) from the Web Audio AnalyserNode.
   * Returns all zeros immediately if no audio is playing.
   */
  public readVisualizerBars(barCount = 8): number[] {
    if (!this.analyser || !this.freqBins || this.voices.size === 0) {
      return new Array<number>(barCount).fill(0);
    }
    this.analyser.getByteFrequencyData(this.freqBins);
    const binsPerBar = Math.max(1, Math.floor(this.freqBins.length / barCount));
    const bars: number[] = [];
    for (let i = 0; i < barCount; i++) {
      let sum = 0;
      const start = i * binsPerBar;
      for (let j = 0; j < binsPerBar && start + j < this.freqBins.length; j++) {
        sum += this.freqBins[start + j];
      }
      bars.push(Math.min(1, sum / (binsPerBar * 235)));
    }
    return bars;
  }
}

export const soundboardEngine = new ZeroLatencySoundboardEngine();
