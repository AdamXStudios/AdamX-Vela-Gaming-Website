export interface TrollSoundPreset {
  id: string;
  label: string;
  category: 'Classic' | 'Alerts' | 'Comedy' | 'System';
  durationLabel: string;
  description: string;
}

export const TROLL_SOUND_PRESETS: TrollSoundPreset[] = [
  {
    id: 'airhorn',
    label: 'MLG Airhorn',
    category: 'Classic',
    durationLabel: '1.1s',
    description: 'Tri-tone stadium horn blast',
  },
  {
    id: 'vine_boom',
    label: 'Dramatic Boom',
    category: 'Classic',
    durationLabel: '0.9s',
    description: 'Deep cinematic sub-bass drop',
  },
  {
    id: 'win_error',
    label: 'System Error',
    category: 'System',
    durationLabel: '0.5s',
    description: 'Classic desktop error chord',
  },
  {
    id: 'alarm_beep',
    label: 'Security Alert',
    category: 'Alerts',
    durationLabel: '1.0s',
    description: 'Urgent dual-tone alarm chime',
  },
  {
    id: 'sad_trombone',
    label: 'Sad Trombone',
    category: 'Comedy',
    durationLabel: '1.8s',
    description: 'Descending wah-wah-wah fail',
  },
  {
    id: 'rimshot',
    label: 'Comedy Rimshot',
    category: 'Comedy',
    durationLabel: '0.9s',
    description: 'Classic ba-dum-tss drum sting',
  },
  {
    id: 'notification_ping',
    label: 'Message Ping',
    category: 'Alerts',
    durationLabel: '0.4s',
    description: 'Bright two-note alert chime',
  },
  {
    id: 'power_down',
    label: 'Power Down',
    category: 'System',
    durationLabel: '1.1s',
    description: 'System shutdown pitch sweep',
  },
  {
    id: 'glitch_static',
    label: 'Signal Glitch',
    category: 'System',
    durationLabel: '0.5s',
    description: 'Short retro digital static burst',
  },
  {
    id: 'level_up',
    label: 'Achievement Chime',
    category: 'Classic',
    durationLabel: '0.8s',
    description: 'Upbeat retro unlock arpeggio',
  },
];

class TrollAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeNodes = new Set<AudioNode>();
  private volume = 0.7;
  private muted = false;
  private optedIn = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  setOptedIn(optedIn: boolean): void {
    this.optedIn = optedIn;
    if (!optedIn) {
      this.stopAll();
    }
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.volume,
        this.ctx.currentTime,
        0.015
      );
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.volume,
        this.ctx.currentTime,
        0.015
      );
    }
  }

  stopAll(): void {
    for (const node of Array.from(this.activeNodes)) {
      try {
        if ('stop' in node && typeof (node as AudioScheduledSourceNode).stop === 'function') {
          (node as AudioScheduledSourceNode).stop();
        }
        node.disconnect();
      } catch {
        // Ignore already stopped nodes
      }
    }
    this.activeNodes.clear();
  }

  private track(node: AudioScheduledSourceNode): void {
    this.activeNodes.add(node);
    node.onended = () => {
      this.activeNodes.delete(node);
      try {
        node.disconnect();
      } catch {
        // ignore
      }
    };
  }

  play(soundId: string): boolean {
    if (!this.optedIn || this.muted || this.volume <= 0) return false;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return false;

    const now = ctx.currentTime;
    const out = this.masterGain;

    switch (soundId) {
      case 'airhorn': {
        const freqs = [392, 493.88, 587.33];
        freqs.forEach((f) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(f * 0.94, now);
          osc.frequency.exponentialRampToValueAtTime(f, now + 0.05);
          osc.frequency.setValueAtTime(f, now + 0.85);
          osc.frequency.exponentialRampToValueAtTime(f * 0.92, now + 1.08);
          g.gain.setValueAtTime(0.001, now);
          g.gain.linearRampToValueAtTime(0.2, now + 0.03);
          g.gain.setValueAtTime(0.18, now + 0.85);
          g.gain.exponentialRampToValueAtTime(0.001, now + 1.1);
          osc.connect(g);
          g.connect(out);
          this.track(osc);
          osc.start(now);
          osc.stop(now + 1.12);
        });
        return true;
      }

      case 'vine_boom': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(140, now);
        osc.frequency.exponentialRampToValueAtTime(34, now + 0.8);
        g.gain.setValueAtTime(0.95, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.88);
        osc.connect(g);
        g.connect(out);
        this.track(osc);
        osc.start(now);
        osc.stop(now + 0.9);
        return true;
      }

      case 'win_error': {
        [196, 155.56].forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(f, now + idx * 0.01);
          g.gain.setValueAtTime(0.001, now);
          g.gain.linearRampToValueAtTime(0.32, now + 0.015);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
          osc.connect(g);
          g.connect(out);
          this.track(osc);
          osc.start(now);
          osc.stop(now + 0.48);
        });
        return true;
      }

      case 'alarm_beep': {
        for (let i = 0; i < 4; i++) {
          const t = now + i * 0.24;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'square';
          osc.frequency.setValueAtTime(i % 2 === 0 ? 880 : 660, t);
          g.gain.setValueAtTime(0.001, t);
          g.gain.linearRampToValueAtTime(0.18, t + 0.015);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
          osc.connect(g);
          g.connect(out);
          this.track(osc);
          osc.start(t);
          osc.stop(t + 0.21);
        }
        return true;
      }

      case 'sad_trombone': {
        const notes = [
          { f: 311.13, start: 0, dur: 0.36 },
          { f: 293.66, start: 0.38, dur: 0.36 },
          { f: 277.18, start: 0.76, dur: 0.36 },
          { f: 261.63, start: 1.14, dur: 0.65, bendTo: 235 },
        ];
        notes.forEach((n) => {
          const t = now + n.start;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(n.f, t);
          if (n.bendTo) {
            osc.frequency.exponentialRampToValueAtTime(n.bendTo, t + n.dur);
          }
          g.gain.setValueAtTime(0.001, t);
          g.gain.linearRampToValueAtTime(0.18, t + 0.04);
          g.gain.exponentialRampToValueAtTime(0.001, t + n.dur);
          osc.connect(g);
          g.connect(out);
          this.track(osc);
          osc.start(t);
          osc.stop(t + n.dur + 0.03);
        });
        return true;
      }

      case 'rimshot': {
        // Two quick tom hits + cymbal noise
        [
          { f: 185, t: 0, dur: 0.12 },
          { f: 140, t: 0.18, dur: 0.16 },
        ].forEach((hit) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(hit.f, now + hit.t);
          osc.frequency.exponentialRampToValueAtTime(65, now + hit.t + hit.dur);
          g.gain.setValueAtTime(0.45, now + hit.t);
          g.gain.exponentialRampToValueAtTime(0.001, now + hit.t + hit.dur);
          osc.connect(g);
          g.connect(out);
          this.track(osc);
          osc.start(now + hit.t);
          osc.stop(now + hit.t + hit.dur + 0.02);
        });
        // Hi-hat crash
        const bufferSize = Math.floor(ctx.sampleRate * 0.45);
        const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
          data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.14));
        }
        const noise = ctx.createBufferSource();
        noise.buffer = buffer;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 5000;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.28, now + 0.36);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.82);
        noise.connect(hp);
        hp.connect(g);
        g.connect(out);
        this.track(noise);
        noise.start(now + 0.36);
        return true;
      }

      case 'notification_ping': {
        [
          { f: 783.99, t: 0, dur: 0.16 },
          { f: 1046.5, t: 0.11, dur: 0.28 },
        ].forEach((n) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(n.f, now + n.t);
          g.gain.setValueAtTime(0.001, now + n.t);
          g.gain.linearRampToValueAtTime(0.28, now + n.t + 0.015);
          g.gain.exponentialRampToValueAtTime(0.001, now + n.t + n.dur);
          osc.connect(g);
          g.connect(out);
          this.track(osc);
          osc.start(now + n.t);
          osc.stop(now + n.t + n.dur + 0.02);
        });
        return true;
      }

      case 'power_down': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(620, now);
        osc.frequency.exponentialRampToValueAtTime(48, now + 1.0);
        g.gain.setValueAtTime(0.24, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
        osc.connect(g);
        g.connect(out);
        this.track(osc);
        osc.start(now);
        osc.stop(now + 1.08);
        return true;
      }

      case 'glitch_static': {
        const len = Math.floor(ctx.sampleRate * 0.42);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          const step = Math.floor(i / 28) % 3 === 0 ? 1 : 0.3;
          ch[i] = (Math.random() * 2 - 1) * step * 0.35;
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1800;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.32, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
        src.connect(bp);
        bp.connect(g);
        g.connect(out);
        this.track(src);
        src.start(now);
        return true;
      }

      case 'level_up': {
        const seq = [523.25, 659.25, 783.99, 1046.5];
        seq.forEach((f, idx) => {
          const t = now + idx * 0.1;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(f, t);
          g.gain.setValueAtTime(0.001, t);
          g.gain.linearRampToValueAtTime(0.26, t + 0.015);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
          osc.connect(g);
          g.connect(out);
          this.track(osc);
          osc.start(t);
          osc.stop(t + 0.28);
        });
        return true;
      }

      default:
        return false;
    }
  }
}

export const trollAudio = new TrollAudioEngine();
