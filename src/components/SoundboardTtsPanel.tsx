import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Pause,
  Play,
  RotateCcw,
  Square,
  Volume2,
  X,
} from 'lucide-react';

interface SoundboardTtsPanelProps {
  onClose: () => void;
}

interface TtsPreset {
  label: string;
  rate: number;
  pitch: number;
}

const VOICE_PRESETS: TtsPreset[] = [
  { label: 'Normal', rate: 1.0, pitch: 1.0 },
  { label: 'Chipmunk', rate: 1.35, pitch: 1.85 },
  { label: 'Deep', rate: 0.85, pitch: 0.35 },
  { label: 'Fast', rate: 1.8, pitch: 1.05 },
  { label: 'Slowed', rate: 0.6, pitch: 0.75 },
];

export function SoundboardTtsPanel({ onClose }: SoundboardTtsPanelProps) {
  const isSupported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined';

  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [langFilter, setLangFilter] = useState<string>('all');
  const [selectedVoiceUri, setSelectedVoiceUri] = useState<string>('');
  const [text, setText] = useState<string>('');
  const [volume, setVolume] = useState<number>(1.0);
  const [rate, setRate] = useState<number>(1.0);
  const [pitch, setPitch] = useState<number>(1.0);

  const [status, setStatus] = useState<'idle' | 'speaking' | 'paused'>('idle');
  const [currentWord, setCurrentWord] = useState<string>('');
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    if (!isSupported) return;

    const loadVoices = () => {
      const list = window.speechSynthesis.getVoices();
      if (list.length > 0) {
        setVoices(list);
        setSelectedVoiceUri((prev) => {
          if (prev && list.some((v) => v.voiceURI === prev)) return prev;
          const enDefault =
            list.find((v) => v.default && v.lang.toLowerCase().startsWith('en')) ||
            list.find((v) => v.lang.toLowerCase().startsWith('en')) ||
            list[0];
          return enDefault ? enDefault.voiceURI : '';
        });
      }
    };

    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, [isSupported]);

  const languages = useMemo(() => {
    const set = new Set<string>();
    for (const v of voices) {
      if (v.lang) set.add(v.lang);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [voices]);

  const filteredVoices = useMemo(() => {
    if (langFilter === 'all') return voices;
    return voices.filter((v) => v.lang === langFilter);
  }, [voices, langFilter]);

  // Keep selected voice valid when language filter changes
  useEffect(() => {
    if (filteredVoices.length === 0) return;
    if (!filteredVoices.some((v) => v.voiceURI === selectedVoiceUri)) {
      setSelectedVoiceUri(filteredVoices[0].voiceURI);
    }
  }, [filteredVoices, selectedVoiceUri]);

  const handleStop = () => {
    if (!isSupported) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore cancel errors
    }
    utteranceRef.current = null;
    setStatus('idle');
    setCurrentWord('');
  };

  const handleSpeak = () => {
    if (!isSupported) return;
    const content = text.trim();
    if (!content) return;

    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }

    const utterance = new SpeechSynthesisUtterance(content);
    const chosen = voices.find((v) => v.voiceURI === selectedVoiceUri);
    if (chosen) utterance.voice = chosen;
    utterance.volume = volume;
    utterance.rate = rate;
    utterance.pitch = pitch;

    utterance.onstart = () => {
      setStatus('speaking');
    };
    utterance.onpause = () => {
      setStatus('paused');
    };
    utterance.onresume = () => {
      setStatus('speaking');
    };
    utterance.onend = () => {
      setStatus('idle');
      setCurrentWord('');
      utteranceRef.current = null;
    };
    utterance.onerror = () => {
      setStatus('idle');
      setCurrentWord('');
      utteranceRef.current = null;
    };
    utterance.onboundary = (event) => {
      if (typeof event.charIndex !== 'number') return;
      const tail = content.slice(event.charIndex);
      const match = tail.match(/^(\S+)/);
      if (match?.[1]) {
        setCurrentWord(match[1]);
      }
    };

    utteranceRef.current = utterance;
    setStatus('speaking');
    window.speechSynthesis.speak(utterance);
  };

  const handlePause = () => {
    if (!isSupported || status !== 'speaking') return;
    try {
      window.speechSynthesis.pause();
      setStatus('paused');
    } catch {
      // Ignore
    }
  };

  const handleResume = () => {
    if (!isSupported || status !== 'paused') return;
    try {
      window.speechSynthesis.resume();
      setStatus('speaking');
    } catch {
      // Ignore
    }
  };

  const handleReset = () => {
    handleStop();
    setVolume(1.0);
    setRate(1.0);
    setPitch(1.0);
    setLangFilter('all');
  };

  return (
    <section
      aria-label="Text to Speech Studio"
      className="border-b border-zinc-200 dark:border-zinc-800/80 bg-[#F8F9FB] dark:bg-[#10141D] px-4 sm:px-6 py-4 shrink-0"
    >
      <div className="max-w-7xl mx-auto space-y-3">
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Volume2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
              Text-to-Speech Studio
            </h2>
            {status !== 'idle' && (
              <span className="text-xs font-mono text-emerald-700 dark:text-emerald-400 truncate">
                · {status === 'paused' ? 'Paused' : 'Speaking'}
                {currentWord ? `: “${currentWord}”` : ''}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Text-to-Speech panel"
            className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-zinc-200/70 dark:hover:bg-zinc-800/70 transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!isSupported ? (
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            Speech synthesis is not supported in this browser.
          </p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            {/* Input & Action Row */}
            <div className="lg:col-span-6 space-y-2.5">
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    handleSpeak();
                  }
                }}
                rows={3}
                placeholder="Type anything to speak aloud... (Ctrl+Enter to speak)"
                className="w-full rounded-lg bg-white dark:bg-[#141821] border border-zinc-200 dark:border-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 resize-none"
              />

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleSpeak}
                  disabled={!text.trim()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>Speak</span>
                </button>

                {status === 'speaking' ? (
                  <button
                    type="button"
                    onClick={handlePause}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-[#141821] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Pause className="h-3.5 w-3.5" />
                    <span>Pause</span>
                  </button>
                ) : status === 'paused' ? (
                  <button
                    type="button"
                    onClick={handleResume}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-[#141821] border border-emerald-500/50 text-emerald-700 dark:text-emerald-300 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Resume</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={handleStop}
                  disabled={status === 'idle'}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-[#141821] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:text-rose-600 dark:hover:text-rose-400 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
                >
                  <Square className="h-3 w-3 fill-current" />
                  <span>Stop</span>
                </button>

                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60 transition-colors whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset</span>
                </button>

                <span className="hidden sm:inline text-zinc-300 dark:text-zinc-700 mx-0.5">|</span>

                {/* Voice Presets */}
                {VOICE_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setRate(preset.rate);
                      setPitch(preset.pitch);
                    }}
                    className="px-2 py-1 rounded-md text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/70 dark:hover:bg-zinc-800/70 transition-colors whitespace-nowrap shrink-0"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Voice Selectors & Sliders */}
            <div className="lg:col-span-6 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    Language
                  </span>
                  <select
                    value={langFilter}
                    onChange={(e) => setLangFilter(e.target.value)}
                    className="w-full rounded-lg bg-white dark:bg-[#141821] border border-zinc-200 dark:border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                  >
                    <option value="all">All Languages ({voices.length})</option>
                    {languages.map((lang) => (
                      <option key={lang} value={lang}>
                        {lang}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    Voice
                  </span>
                  <select
                    value={selectedVoiceUri}
                    onChange={(e) => setSelectedVoiceUri(e.target.value)}
                    className="w-full rounded-lg bg-white dark:bg-[#141821] border border-zinc-200 dark:border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                  >
                    {filteredVoices.length === 0 ? (
                      <option value="">System Default</option>
                    ) : (
                      filteredVoices.map((v) => (
                        <option key={v.voiceURI} value={v.voiceURI}>
                          {v.name} ({v.lang})
                        </option>
                      ))
                    )}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-3 gap-3 pt-0.5">
                <label className="block space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-500 dark:text-zinc-400">Volume</span>
                    <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                      {Math.round(volume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={volume}
                    onChange={(e) => setVolume(Number(e.target.value))}
                    className="w-full accent-emerald-600 h-1.5 cursor-pointer"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-500 dark:text-zinc-400">Speed</span>
                    <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                      {rate.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2}
                    step={0.05}
                    value={rate}
                    onChange={(e) => setRate(Number(e.target.value))}
                    className="w-full accent-emerald-600 h-1.5 cursor-pointer"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-500 dark:text-zinc-400">Pitch</span>
                    <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                      {pitch.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={2}
                    step={0.05}
                    value={pitch}
                    onChange={(e) => setPitch(Number(e.target.value))}
                    className="w-full accent-emerald-600 h-1.5 cursor-pointer"
                  />
                </label>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
