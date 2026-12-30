import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Maximize2,
  Minimize2,
  Play,
  Square,
  Terminal as TerminalIcon,
  Trash2,
} from 'lucide-react';

interface TerminalLine {
  id: string;
  text: string;
  tone: 'cmd' | 'info' | 'success' | 'warn' | 'purple';
}

const SCRIPT_PRESETS: Array<{
  id: string;
  label: string;
  command: string;
  output: Array<{ text: string; tone: TerminalLine['tone'] }>;
}> = [
  {
    id: 'scan',
    label: 'Network Scan',
    command: 'scan --subnet 10.42.0.0/24 --stealth',
    output: [
      { text: '[SIM] Initializing fictional packet scanner v9.4...', tone: 'purple' },
      { text: 'Probing 254 virtual nodes on simulated loopback...', tone: 'info' },
      { text: '  10.42.0.1   -> ROUTER_CORE       [OPEN: 22, 80, 443]', tone: 'success' },
      { text: '  10.42.0.18  -> ARCADE_MAINFRAME  [LATENCY: 2ms]', tone: 'success' },
      { text: '  10.42.0.99  -> COFFEE_MACHINE    [STATUS: BREWING]', tone: 'warn' },
      { text: 'Scan complete. 3 fictional targets discovered (100% simulated).', tone: 'purple' },
    ],
  },
  {
    id: 'decrypt',
    label: 'Vault Decrypt',
    command: 'decrypt --target cipher_vault.enc --threads 16',
    output: [
      { text: '[SIM] Loading quantum-rubber-duck cipher engine...', tone: 'purple' },
      { text: 'Phase 1/3: Rotating hexadecimal matrix  [####------] 42%', tone: 'info' },
      { text: 'Phase 2/3: Bypassing rainbow tables     [########--] 86%', tone: 'info' },
      { text: 'Phase 3/3: Checksum verified            [##########] 100%', tone: 'success' },
      { text: 'DECRYPTED PAYLOAD: "NEVER_GONNA_GIVE_YOU_UP_2026"', tone: 'warn' },
    ],
  },
  {
    id: 'override',
    label: 'Firewall Override',
    command: 'override --protocol hyper-tunnel --mode theater',
    output: [
      { text: '[SIM] Negotiating fictional TLS 9.0 handshake...', tone: 'purple' },
      { text: 'Injecting harmless movie-style hex frames: 0xDEADBEEF 0xCAFEBABE', tone: 'info' },
      { text: 'Rerouting through orbital satellite proxy #7...', tone: 'info' },
      { text: 'ACCESS GRANTED (Simulated Hollywood Hacker Mode Active).', tone: 'success' },
    ],
  },
  {
    id: 'trace',
    label: 'Satellite Trace',
    command: 'trace --node galaxy-relay-04 --hops 6',
    output: [
      { text: 'Hop 1: 192.0.2.10   (Local Classroom Desk)    1.2 ms', tone: 'info' },
      { text: 'Hop 2: 198.51.100.4 (Cloud Relay Alpha)       6.8 ms', tone: 'info' },
      { text: 'Hop 3: 203.0.113.77 (Deep Purple Node)       14.1 ms', tone: 'purple' },
      { text: 'Trace locked on fictional coordinates: 37.7749 N, 122.4194 W.', tone: 'success' },
    ],
  },
];

const AUTO_FEED_LINES: Array<{ text: string; tone: TerminalLine['tone'] }> = [
  { text: 'root@adamx-sim:~$ sync --quantum-bus --verbose', tone: 'cmd' },
  { text: '[OK] Multiplexing 128 virtual channels across obsidian mesh', tone: 'success' },
  { text: '[INFO] Compiling fictional telemetry packets: 0x7F 0xA9 0x3C 0x01', tone: 'info' },
  { text: '[WARN] Excessive coolness detected in current browser tab', tone: 'warn' },
  { text: '[SIM] Rotating purple glassmorphism shaders at 120 FPS', tone: 'purple' },
  { text: '[OK] All simulated subsystems nominal. Type "help" or "clear".', tone: 'success' },
];

interface TrollTerminalProps {
  resetNonce: number;
}

export function TrollTerminal({ resetNonce }: TrollTerminalProps) {
  const [lines, setLines] = useState<TerminalLine[]>([
    {
      id: 'boot-1',
      text: 'adamx Simulated Hacker Console v4.2 — 100% Fictional Prank Environment',
      tone: 'purple',
    },
    {
      id: 'boot-2',
      text: 'Click a preset command above or type "help", "scan", "decrypt", "override", or "clear".',
      tone: 'info',
    },
  ]);
  const [typingLine, setTypingLine] = useState<{
    text: string;
    tone: TerminalLine['tone'];
  } | null>(null);
  const [inputValue, setInputValue] = useState('');
  const [autoStream, setAutoStream] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  const queueRef = useRef<Array<{ text: string; tone: TerminalLine['tone'] }>>([]);
  const isTypingRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const autoIdxRef = useRef(0);

  const clearQueue = () => {
    queueRef.current = [];
    isTypingRef.current = false;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setTypingLine(null);
  };

  const pumpQueue = () => {
    if (isTypingRef.current) return;
    const next = queueRef.current.shift();
    if (!next) return;

    isTypingRef.current = true;
    let charIdx = 0;

    const step = () => {
      charIdx += next.text.length > 55 ? 3 : 2;
      if (charIdx >= next.text.length) {
        setTypingLine(null);
        setLines((prev) => [
          ...prev.slice(-140),
          {
            id: `ln-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            text: next.text,
            tone: next.tone,
          },
        ]);
        isTypingRef.current = false;
        timerRef.current = window.setTimeout(pumpQueue, 85);
        return;
      }
      setTypingLine({ text: next.text.slice(0, charIdx), tone: next.tone });
      timerRef.current = window.setTimeout(step, 18);
    };

    step();
  };

  const enqueueLines = (items: Array<{ text: string; tone: TerminalLine['tone'] }>) => {
    queueRef.current.push(...items);
    pumpQueue();
  };

  const handleClear = () => {
    clearQueue();
    setAutoStream(false);
    setLines([]);
  };

  // Respond to Master RESET ALL
  useEffect(() => {
    if (resetNonce === 0) return;
    clearQueue();
    setAutoStream(false);
    setFullscreen(false);
    setInputValue('');
    setLines([
      {
        id: `reset-${resetNonce}`,
        text: 'Terminal cleared by Master Reset. Ready for simulated commands.',
        tone: 'purple',
      },
    ]);
  }, [resetNonce]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  // Auto-stream fictional lines when toggled on
  useEffect(() => {
    if (!autoStream) return;
    const interval = window.setInterval(() => {
      if (queueRef.current.length < 3) {
        const entry = AUTO_FEED_LINES[autoIdxRef.current % AUTO_FEED_LINES.length];
        autoIdxRef.current += 1;
        enqueueLines([entry]);
      }
    }, 1100);
    return () => window.clearInterval(interval);
  }, [autoStream]);

  // Auto-scroll to bottom
  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [lines, typingLine]);

  // Exit fullscreen on Escape
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen]);

  const runPreset = (presetId: string) => {
    const preset = SCRIPT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    enqueueLines([
      { text: `root@adamx-sim:~$ ${preset.command}`, tone: 'cmd' },
      ...preset.output,
    ]);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const raw = inputValue.trim();
    if (!raw) return;
    setInputValue('');

    const lower = raw.toLowerCase();
    if (lower === 'clear' || lower === 'cls') {
      handleClear();
      return;
    }
    if (lower === 'help') {
      enqueueLines([
        { text: `root@adamx-sim:~$ ${raw}`, tone: 'cmd' },
        {
          text: 'Available fictional commands: scan, decrypt, override, trace, whoami, clear',
          tone: 'purple',
        },
      ]);
      return;
    }
    if (lower === 'whoami') {
      enqueueLines([
        { text: `root@adamx-sim:~$ ${raw}`, tone: 'cmd' },
        { text: 'phantom-operator (Simulated Prank Console)', tone: 'success' },
      ]);
      return;
    }
    const matchedPreset = SCRIPT_PRESETS.find((p) => lower.startsWith(p.id));
    if (matchedPreset) {
      runPreset(matchedPreset.id);
      return;
    }
    enqueueLines([
      { text: `root@adamx-sim:~$ ${raw}`, tone: 'cmd' },
      {
        text: `[SIM] Executing fictional module "${raw}"...`,
        tone: 'purple',
      },
      {
        text: '[OK] Simulated response completed in 14ms (no real system action taken).',
        tone: 'success',
      },
    ]);
  };

  const toneClass = (tone: TerminalLine['tone']): string => {
    switch (tone) {
      case 'cmd':
        return 'text-white font-semibold';
      case 'success':
        return 'text-emerald-400';
      case 'warn':
        return 'text-amber-300';
      case 'purple':
        return 'text-purple-300';
      default:
        return 'text-zinc-300';
    }
  };

  const terminalShell = (
    <div
      className={`flex flex-col rounded-2xl bg-[#07050D] border border-purple-500/30 shadow-2xl overflow-hidden ${
        fullscreen ? 'h-full w-full' : 'h-[430px]'
      }`}
    >
      {/* Terminal Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#120C21] border-b border-purple-500/20 shrink-0">
        <div className="flex items-center gap-2 text-xs font-mono text-purple-200">
          <TerminalIcon className="h-3.5 w-3.5 text-purple-400 shrink-0" />
          <span>adamx-sim://hacker-console</span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAutoStream((v) => !v)}
            className={`adamx-btn inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium border whitespace-nowrap ${
              autoStream
                ? 'bg-purple-600 border-purple-400/50 text-white'
                : 'bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10'
            }`}
          >
            {autoStream ? (
              <Square className="h-3 w-3" />
            ) : (
              <Play className="h-3 w-3" />
            )}
            <span>{autoStream ? 'Stop Stream' : 'Auto Stream'}</span>
          </button>

          <button
            type="button"
            onClick={handleClear}
            className="adamx-btn inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-white/5 hover:bg-rose-500/20 border border-white/10 hover:border-rose-400/40 text-zinc-300 hover:text-rose-200 whitespace-nowrap"
          >
            <Trash2 className="h-3 w-3" />
            <span>Clear Terminal</span>
          </button>

          <button
            type="button"
            onClick={() => setFullscreen((v) => !v)}
            aria-label={fullscreen ? 'Exit terminal fullscreen' : 'Expand terminal fullscreen'}
            className="adamx-btn p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 hover:text-white"
          >
            {fullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Preset Command Strip */}
      <div className="no-scrollbar flex items-center gap-1.5 px-4 py-2 bg-[#0B0716] border-b border-purple-500/15 overflow-x-auto shrink-0">
        <span className="text-[11px] font-mono text-zinc-500 whitespace-nowrap shrink-0 mr-1">
          Presets:
        </span>
        {SCRIPT_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => runPreset(preset.id)}
            className="adamx-btn px-2.5 py-1 rounded-md text-[11px] font-mono bg-purple-500/12 hover:bg-purple-500/25 border border-purple-500/25 text-purple-200 whitespace-nowrap shrink-0"
          >
            {preset.label}
          </button>
        ))}
      </div>

      {/* Output Stream */}
      <div
        ref={scrollRef}
        className="flex-1 min-h-0 overflow-y-auto px-4 py-3 font-mono text-xs leading-relaxed space-y-1.5"
      >
        {lines.length === 0 && !typingLine ? (
          <div className="text-zinc-500">
            Terminal cleared. Click a preset or type a fictional command below.
          </div>
        ) : (
          <>
            {lines.map((line) => (
              <div key={line.id} className={`${toneClass(line.tone)} break-words`}>
                {line.text}
              </div>
            ))}
            {typingLine && (
              <div className={`${toneClass(typingLine.tone)} break-words`}>
                {typingLine.text}
                <span className="inline-block w-2 h-3.5 ml-0.5 align-middle bg-purple-400" />
              </div>
            )}
          </>
        )}
      </div>

      {/* Interactive Input Row */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 px-4 py-2.5 bg-[#0D0819] border-t border-purple-500/20 shrink-0"
      >
        <span className="font-mono text-xs text-purple-400 shrink-0">
          root@adamx-sim:~$
        </span>
        <input
          type="text"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          placeholder="Type a fictional command (e.g. scan, decrypt, clear)..."
          className="flex-1 min-w-0 bg-transparent font-mono text-xs text-white placeholder:text-zinc-500 focus:outline-none"
        />
        <button
          type="submit"
          className="adamx-btn px-3 py-1 rounded-md text-[11px] font-mono font-semibold bg-purple-600 hover:bg-purple-500 text-white whitespace-nowrap shrink-0"
        >
          Run
        </button>
      </form>
    </div>
  );

  if (fullscreen) {
    return (
      <div className="fixed inset-0 z-[135] p-4 sm:p-6 bg-black/90 backdrop-blur-md">
        {terminalShell}
      </div>
    );
  }

  return terminalShell;
}
