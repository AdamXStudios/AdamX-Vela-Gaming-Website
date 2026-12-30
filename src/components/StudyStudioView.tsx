import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calculator,
  Check,
  Copy,
  Download,
  FileText,
  GraduationCap,
  Plus,
  RotateCcw,
  Shuffle,
  Trash2,
} from 'lucide-react';

type StudyTab = 'calc' | 'flashcards' | 'grades' | 'notes';

interface Flashcard {
  id: string;
  front: string;
  back: string;
  mastered: boolean;
}

interface FlashcardDeck {
  id: string;
  title: string;
  subject: string;
  cards: Flashcard[];
}

interface StudyNote {
  id: string;
  title: string;
  body: string;
  updatedAt: number;
}

interface GpaCourse {
  id: string;
  name: string;
  credits: number;
  grade: string;
}

const DECKS_KEY = 'adamx_study_decks_v1';
const NOTES_KEY = 'adamx_study_notes_v1';
const COURSES_KEY = 'adamx_study_gpa_v1';

const GRADE_POINTS: Record<string, number> = {
  'A+': 4.0,
  A: 4.0,
  'A-': 3.7,
  'B+': 3.3,
  B: 3.0,
  'B-': 2.7,
  'C+': 2.3,
  C: 2.0,
  'C-': 1.7,
  'D+': 1.3,
  D: 1.0,
  F: 0.0,
};

const STARTER_DECKS: FlashcardDeck[] = [
  {
    id: 'deck-chem',
    title: 'Chemistry Essentials',
    subject: 'Science',
    cards: [
      {
        id: 'c1',
        front: 'What is Avogadro’s number?',
        back: '6.022 × 10²³ particles per mole.',
        mastered: false,
      },
      {
        id: 'c2',
        front: 'What is the ideal gas law formula?',
        back: 'PV = nRT (Pressure × Volume = moles × Gas Constant × Temperature in Kelvin).',
        mastered: false,
      },
      {
        id: 'c3',
        front: 'Difference between ionic and covalent bonds?',
        back: 'Ionic bonds transfer electrons (metal + nonmetal); covalent bonds share electrons (nonmetals).',
        mastered: false,
      },
      {
        id: 'c4',
        front: 'pH scale neutral, acidic, and basic ranges?',
        back: 'Acidic: < 7, Neutral: 7, Basic (alkaline): > 7.',
        mastered: false,
      },
    ],
  },
  {
    id: 'deck-algebra',
    title: 'Algebra & Geometry Formulas',
    subject: 'Math',
    cards: [
      {
        id: 'm1',
        front: 'Quadratic Formula',
        back: 'x = (-b ± √(b² - 4ac)) / (2a)',
        mastered: false,
      },
      {
        id: 'm2',
        front: 'Distance Formula between (x₁, y₁) and (x₂, y₂)',
        back: 'd = √((x₂ - x₁)² + (y₂ - y₁)²)',
        mastered: false,
      },
      {
        id: 'm3',
        front: 'Slope-Intercept Form',
        back: 'y = mx + b (m = slope, b = y-intercept)',
        mastered: false,
      },
    ],
  },
];

const STARTER_NOTES: StudyNote[] = [
  {
    id: 'note-1',
    title: 'Quick Class Notes',
    body: 'Use this scratchpad for homework outlines, formulas, or reading notes. Everything saves automatically to your browser.',
    updatedAt: Date.now(),
  },
];

const STARTER_COURSES: GpaCourse[] = [
  { id: 'g1', name: 'Math', credits: 1, grade: 'A' },
  { id: 'g2', name: 'Chemistry', credits: 1, grade: 'A-' },
  { id: 'g3', name: 'English', credits: 1, grade: 'B+' },
  { id: 'g4', name: 'History', credits: 1, grade: 'A' },
];

type UnitCategory = 'length' | 'mass' | 'temp' | 'speed' | 'data';

const UNIT_FACTORS: Record<
  Exclude<UnitCategory, 'temp'>,
  Record<string, { label: string; toBase: number }>
> = {
  length: {
    m: { label: 'Meters (m)', toBase: 1 },
    km: { label: 'Kilometers (km)', toBase: 1000 },
    cm: { label: 'Centimeters (cm)', toBase: 0.01 },
    in: { label: 'Inches (in)', toBase: 0.0254 },
    ft: { label: 'Feet (ft)', toBase: 0.3048 },
    mi: { label: 'Miles (mi)', toBase: 1609.344 },
  },
  mass: {
    kg: { label: 'Kilograms (kg)', toBase: 1 },
    g: { label: 'Grams (g)', toBase: 0.001 },
    lb: { label: 'Pounds (lb)', toBase: 0.45359237 },
    oz: { label: 'Ounces (oz)', toBase: 0.02834952 },
  },
  speed: {
    mps: { label: 'm/s', toBase: 1 },
    kph: { label: 'km/h', toBase: 1 / 3.6 },
    mph: { label: 'mph', toBase: 0.44704 },
    knots: { label: 'knots', toBase: 0.514444 },
  },
  data: {
    b: { label: 'Bytes (B)', toBase: 1 },
    kb: { label: 'Kilobytes (KB)', toBase: 1024 },
    mb: { label: 'Megabytes (MB)', toBase: 1024 ** 2 },
    gb: { label: 'Gigabytes (GB)', toBase: 1024 ** 3 },
  },
};

function safeEvaluateMath(expr: string): string {
  const cleaned = expr
    .trim()
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/\^/g, '**')
    .replace(/\bpi\b/gi, 'Math.PI')
    .replace(/\be\b/g, 'Math.E')
    .replace(/\b(sin|cos|tan|sqrt|abs|log|ln|floor|ceil|round)\b/gi, (m) => {
      const low = m.toLowerCase();
      if (low === 'log') return 'Math.log10';
      if (low === 'ln') return 'Math.log';
      return `Math.${low}`;
    });

  // Strict allowlist check: only math tokens, numbers, operators, parentheses, spaces
  const stripped = cleaned.replace(
    /Math\.(PI|E|sin|cos|tan|sqrt|abs|log10|log|floor|ceil|round)/g,
    '',
  );
  if (!/^[0-9+\-*/().,%\s]*$/.test(stripped) || !cleaned) {
    return 'Invalid expression';
  }
  try {
    const fn = new Function(`"use strict"; return (${cleaned});`);
    const result = fn();
    if (typeof result !== 'number' || !Number.isFinite(result)) {
      return 'Undefined';
    }
    return Number(result.toPrecision(12)).toString();
  } catch {
    return 'Syntax error';
  }
}

export function StudyStudioView() {
  const [tab, setTab] = useState<StudyTab>('calc');

  // 1. Scientific Calculator + Unit Converter
  const [expr, setExpr] = useState('(14.5 * 8) + sqrt(144)');
  const [calcHistory, setCalcHistory] = useState<Array<{ expr: string; result: string }>>([]);
  const [unitCat, setUnitCat] = useState<UnitCategory>('length');
  const [unitVal, setUnitVal] = useState('10');
  const [unitFrom, setUnitFrom] = useState('mi');
  const [unitTo, setUnitTo] = useState('km');

  // 2. Flashcards
  const [decks, setDecks] = useState<FlashcardDeck[]>(() => {
    try {
      const raw = window.localStorage.getItem(DECKS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as FlashcardDeck[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Ignore
    }
    return STARTER_DECKS;
  });
  const [activeDeckId, setActiveDeckId] = useState<string>(() => decks[0]?.id || 'deck-chem');
  const [cardIndex, setCardIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [newFront, setNewFront] = useState('');
  const [newBack, setNewBack] = useState('');
  const [newDeckTitle, setNewDeckTitle] = useState('');

  // 3. Grade & GPA Calculator
  const [currentGrade, setCurrentGrade] = useState('87.5');
  const [targetGrade, setTargetGrade] = useState('90');
  const [finalWeight, setFinalWeight] = useState('20');
  const [courses, setCourses] = useState<GpaCourse[]>(() => {
    try {
      const raw = window.localStorage.getItem(COURSES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as GpaCourse[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Ignore
    }
    return STARTER_COURSES;
  });
  const [newCourseName, setNewCourseName] = useState('');
  const [newCourseCredits, setNewCourseCredits] = useState('1');
  const [newCourseGrade, setNewCourseGrade] = useState('A');

  // 4. Focus Scratchpad
  const [notes, setNotes] = useState<StudyNote[]>(() => {
    try {
      const raw = window.localStorage.getItem(NOTES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as StudyNote[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Ignore
    }
    return STARTER_NOTES;
  });
  const [activeNoteId, setActiveNoteId] = useState<string>(() => notes[0]?.id || 'note-1');
  const [copiedNote, setCopiedNote] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(DECKS_KEY, JSON.stringify(decks));
    } catch {
      // Ignore
    }
  }, [decks]);

  useEffect(() => {
    try {
      window.localStorage.setItem(NOTES_KEY, JSON.stringify(notes));
    } catch {
      // Ignore
    }
  }, [notes]);

  useEffect(() => {
    try {
      window.localStorage.setItem(COURSES_KEY, JSON.stringify(courses));
    } catch {
      // Ignore
    }
  }, [courses]);

  // Unit conversion calculation
  const convertedUnit = useMemo(() => {
    const n = Number(unitVal);
    if (!Number.isFinite(n)) return '—';
    if (unitCat === 'temp') {
      let celsius = n;
      if (unitFrom === 'F') celsius = ((n - 32) * 5) / 9;
      else if (unitFrom === 'K') celsius = n - 273.15;
      let out = celsius;
      if (unitTo === 'F') out = (celsius * 9) / 5 + 32;
      else if (unitTo === 'K') out = celsius + 273.15;
      return Number(out.toFixed(4)).toString();
    }
    const map = UNIT_FACTORS[unitCat];
    const fromDef = map[unitFrom];
    const toDef = map[unitTo];
    if (!fromDef || !toDef) return '—';
    const base = n * fromDef.toBase;
    return Number((base / toDef.toBase).toPrecision(8)).toString();
  }, [unitCat, unitVal, unitFrom, unitTo]);

  const activeDeck = useMemo(
    () => decks.find((d) => d.id === activeDeckId) || decks[0],
    [decks, activeDeckId],
  );
  const safeCardIdx =
    activeDeck && activeDeck.cards.length > 0
      ? Math.min(cardIndex, activeDeck.cards.length - 1)
      : 0;
  const activeCard = activeDeck?.cards[safeCardIdx] || null;

  // Keyboard navigation in Flashcards tab
  useEffect(() => {
    if (tab !== 'flashcards') return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setFlipped((v) => !v);
      } else if (e.key === 'ArrowRight' && activeDeck && activeDeck.cards.length > 0) {
        setFlipped(false);
        setCardIndex((i) => (i + 1) % activeDeck.cards.length);
      } else if (e.key === 'ArrowLeft' && activeDeck && activeDeck.cards.length > 0) {
        setFlipped(false);
        setCardIndex((i) => (i - 1 + activeDeck.cards.length) % activeDeck.cards.length);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab, activeDeck]);

  // Final exam target grade solver
  const neededOnFinal = useMemo(() => {
    const cur = Number(currentGrade);
    const tgt = Number(targetGrade);
    const wt = Number(finalWeight);
    if (!Number.isFinite(cur) || !Number.isFinite(tgt) || !Number.isFinite(wt) || wt <= 0 || wt >= 100) {
      return null;
    }
    const w = wt / 100;
    return (tgt - cur * (1 - w)) / w;
  }, [currentGrade, targetGrade, finalWeight]);

  // GPA computation
  const gpaSummary = useMemo(() => {
    let totalCredits = 0;
    let totalPts = 0;
    for (const c of courses) {
      const cr = Math.max(0, Number(c.credits) || 0);
      const pts = GRADE_POINTS[c.grade] ?? 0;
      totalCredits += cr;
      totalPts += cr * pts;
    }
    return {
      gpa: totalCredits > 0 ? (totalPts / totalCredits).toFixed(2) : '0.00',
      credits: totalCredits,
    };
  }, [courses]);

  const activeNote = useMemo(
    () => notes.find((n) => n.id === activeNoteId) || notes[0],
    [notes, activeNoteId],
  );

  const liveCalcResult = useMemo(() => safeEvaluateMath(expr), [expr]);

  return (
    <div className="h-full overflow-y-auto bg-[#F6F7F9] dark:bg-[#07090D]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
        {/* Header */}
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-zinc-200/80 dark:border-white/[0.07]">
          <div>
            <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <span>Workspace</span>
              <span aria-hidden="true">/</span>
              <span>Offline-ready local storage</span>
            </div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-zinc-950 dark:text-white">
              Study Studio
            </h1>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              Scientific calculator, unit converter, interactive flashcard decks, final exam solver, GPA planner, and class scratchpad.
            </p>
          </div>
        </header>

        {/* Tab Bar */}
        <nav
          role="tablist"
          aria-label="Study Studio tools"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017]"
        >
          {(
            [
              { id: 'calc', label: 'Calculator & Units', icon: Calculator },
              { id: 'flashcards', label: 'Flashcards', icon: BookOpen },
              { id: 'grades', label: 'Grade & GPA', icon: GraduationCap },
              { id: 'notes', label: 'Scratchpad', icon: FileText },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* TAB 1: Scientific Calculator + Unit Converter */}
        {tab === 'calc' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-4">
              <div>
                <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                  Scientific Expression Calculator
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Supports sin, cos, tan, sqrt, log, ln, abs, pi, e, and ^ powers.
                </p>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const res = safeEvaluateMath(expr);
                  if (res !== 'Invalid expression' && res !== 'Syntax error') {
                    setCalcHistory((prev) => [{ expr, result: res }, ...prev].slice(0, 12));
                  }
                }}
                className="space-y-3"
              >
                <input
                  type="text"
                  value={expr}
                  onChange={(e) => setExpr(e.target.value)}
                  placeholder="e.g. sqrt(225) + 4^3"
                  spellCheck={false}
                  className="w-full h-11 px-3.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#07090D] text-sm font-mono text-zinc-950 dark:text-white focus:outline-none focus:border-blue-500"
                />

                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#080A0F] border border-zinc-200/70 dark:border-white/[0.06]">
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">Result</span>
                  <span className="text-lg font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
                    {liveCalcResult}
                  </span>
                </div>

                <div className="grid grid-cols-5 gap-1.5">
                  {['7', '8', '9', '/', 'sqrt(', '4', '5', '6', '*', '^', '1', '2', '3', '-', 'pi', '0', '.', '(', ')', '+'].map(
                    (tok) => (
                      <button
                        key={tok}
                        type="button"
                        onClick={() => setExpr((prev) => `${prev}${tok}`)}
                        className="h-9 rounded-md border border-zinc-200 dark:border-white/[0.09] bg-zinc-50/80 dark:bg-white/[0.03] hover:border-blue-500/40 text-xs font-mono font-semibold text-zinc-800 dark:text-zinc-100 cursor-pointer"
                      >
                        {tok}
                      </button>
                    ),
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    className="flex-1 h-9 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Save to Tape
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpr('')}
                    className="h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] text-xs font-medium text-zinc-700 dark:text-zinc-300 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </form>

              {calcHistory.length > 0 && (
                <div className="pt-3 border-t border-zinc-200/70 dark:border-white/[0.06] space-y-1.5">
                  <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                    Tape History
                  </div>
                  {calcHistory.map((row, idx) => (
                    <button
                      key={`${row.expr}-${idx}`}
                      type="button"
                      onClick={() => setExpr(row.result)}
                      className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md hover:bg-zinc-100 dark:hover:bg-white/[0.04] text-xs font-mono cursor-pointer"
                    >
                      <span className="text-zinc-500 dark:text-zinc-400 truncate">
                        {row.expr}
                      </span>
                      <span className="font-semibold tabular-nums text-zinc-900 dark:text-zinc-100 shrink-0">
                        = {row.result}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Unit Converter */}
            <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-4">
              <div>
                <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                  Instant Unit Converter
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Convert length, mass, temperature, speed, and digital storage cleanly.
                </p>
              </div>

              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { id: 'length', label: 'Length', f: 'mi', t: 'km' },
                    { id: 'mass', label: 'Mass', f: 'lb', t: 'kg' },
                    { id: 'temp', label: 'Temp', f: 'F', t: 'C' },
                    { id: 'speed', label: 'Speed', f: 'mph', t: 'kph' },
                    { id: 'data', label: 'Data', f: 'gb', t: 'mb' },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setUnitCat(cat.id);
                      setUnitFrom(cat.f);
                      setUnitTo(cat.t);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                      unitCat === cat.id
                        ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                        : 'border border-zinc-200 dark:border-white/[0.09] text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Value
                  </label>
                  <input
                    type="number"
                    value={unitVal}
                    onChange={(e) => setUnitVal(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#07090D] text-sm font-mono tabular-nums text-zinc-950 dark:text-white focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                      From
                    </label>
                    <select
                      value={unitFrom}
                      onChange={(e) => setUnitFrom(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#07090D] text-xs text-zinc-900 dark:text-zinc-100"
                    >
                      {unitCat === 'temp' ? (
                        <>
                          <option value="C">Celsius (°C)</option>
                          <option value="F">Fahrenheit (°F)</option>
                          <option value="K">Kelvin (K)</option>
                        </>
                      ) : (
                        Object.entries(UNIT_FACTORS[unitCat]).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v.label}
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                      To
                    </label>
                    <select
                      value={unitTo}
                      onChange={(e) => setUnitTo(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#07090D] text-xs text-zinc-900 dark:text-zinc-100"
                    >
                      {unitCat === 'temp' ? (
                        <>
                          <option value="C">Celsius (°C)</option>
                          <option value="F">Fahrenheit (°F)</option>
                          <option value="K">Kelvin (K)</option>
                        </>
                      ) : (
                        Object.entries(UNIT_FACTORS[unitCat]).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v.label}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                </div>

                <div className="p-4 rounded-lg border border-zinc-200/80 dark:border-white/[0.07] bg-zinc-50 dark:bg-[#080A0F] flex items-baseline justify-between gap-2">
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">Converted</span>
                  <span className="text-xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                    {convertedUnit}
                  </span>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: Flashcards */}
        {tab === 'flashcards' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Deck List */}
            <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-4 space-y-3">
              <h2 className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                Your Decks ({decks.length})
              </h2>
              <div className="space-y-1.5">
                {decks.map((d) => {
                  const mastered = d.cards.filter((c) => c.mastered).length;
                  const active = d.id === activeDeck?.id;
                  return (
                    <div
                      key={d.id}
                      onClick={() => {
                        setActiveDeckId(d.id);
                        setCardIndex(0);
                        setFlipped(false);
                      }}
                      className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        active
                          ? 'border-blue-500/50 bg-blue-500/[0.07] dark:bg-blue-500/[0.12]'
                          : 'border-zinc-200/70 dark:border-white/[0.06] hover:bg-zinc-50 dark:hover:bg-white/[0.03]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {d.title}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                          {mastered}/{d.cards.length} mastered
                        </div>
                      </div>
                      {decks.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDecks((prev) => prev.filter((x) => x.id !== d.id));
                          }}
                          className="p-1 text-zinc-400 hover:text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const title = newDeckTitle.trim().slice(0, 48);
                  if (!title) return;
                  const nextDeck: FlashcardDeck = {
                    id: `deck_${Date.now().toString(36)}`,
                    title,
                    subject: 'Custom',
                    cards: [],
                  };
                  setDecks((prev) => [...prev, nextDeck]);
                  setActiveDeckId(nextDeck.id);
                  setCardIndex(0);
                  setNewDeckTitle('');
                }}
                className="flex gap-1.5 pt-2 border-t border-zinc-200/70 dark:border-white/[0.06]"
              >
                <input
                  type="text"
                  value={newDeckTitle}
                  onChange={(e) => setNewDeckTitle(e.target.value)}
                  placeholder="New deck name…"
                  className="flex-1 h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#07090D] text-xs text-zinc-900 dark:text-zinc-100"
                />
                <button
                  type="submit"
                  className="h-8 px-2.5 rounded-md bg-blue-600 text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </form>
            </section>

            {/* Study Stage + Add Card */}
            <section className="lg:col-span-2 rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                    {activeDeck?.title || 'Flashcards'}
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Click the card or press Space to flip · Use arrow keys to switch cards
                  </p>
                </div>
                {activeDeck && activeDeck.cards.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setDecks((prev) =>
                        prev.map((d) =>
                          d.id === activeDeck.id
                            ? {
                                ...d,
                                cards: [...d.cards].sort(() => Math.random() - 0.5),
                              }
                            : d,
                        ),
                      );
                      setCardIndex(0);
                      setFlipped(false);
                    }}
                    className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] text-xs font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    <span>Shuffle</span>
                  </button>
                )}
              </div>

              {activeCard ? (
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => setFlipped((v) => !v)}
                    className="w-full min-h-[190px] p-6 rounded-xl border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#080A0F] hover:border-blue-500/40 transition-colors flex flex-col items-center justify-center text-center gap-2 cursor-pointer"
                  >
                    <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                      {flipped ? 'Answer' : 'Question'} · Card {safeCardIdx + 1} of{' '}
                      {activeDeck.cards.length}
                    </span>
                    <div className="text-base sm:text-lg font-semibold text-zinc-950 dark:text-white max-w-lg">
                      {flipped ? activeCard.back : activeCard.front}
                    </div>
                  </button>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setFlipped(false);
                          setCardIndex(
                            (safeCardIdx - 1 + activeDeck.cards.length) %
                              activeDeck.cards.length,
                          );
                        }}
                        className="h-8 px-3 rounded-md border border-zinc-200 dark:border-white/[0.1] text-xs font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        <span>Prev</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFlipped(false);
                          setCardIndex((safeCardIdx + 1) % activeDeck.cards.length);
                        }}
                        className="h-8 px-3 rounded-md border border-zinc-200 dark:border-white/[0.1] text-xs font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>Next</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setDecks((prev) =>
                            prev.map((d) =>
                              d.id === activeDeck.id
                                ? {
                                    ...d,
                                    cards: d.cards.map((c) =>
                                      c.id === activeCard.id
                                        ? { ...c, mastered: !c.mastered }
                                        : c,
                                    ),
                                  }
                                : d,
                            ),
                          );
                        }}
                        className={`h-8 px-3 rounded-md border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                          activeCard.mastered
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                            : 'border-zinc-200 dark:border-white/[0.1] text-zinc-700 dark:text-zinc-200'
                        }`}
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>{activeCard.mastered ? 'Mastered' : 'Mark Mastered'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDecks((prev) =>
                            prev.map((d) =>
                              d.id === activeDeck.id
                                ? {
                                    ...d,
                                    cards: d.cards.filter((c) => c.id !== activeCard.id),
                                  }
                                : d,
                            ),
                          );
                          setCardIndex(0);
                          setFlipped(false);
                        }}
                        className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] text-zinc-500 hover:text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-8 text-center text-xs text-zinc-500 dark:text-zinc-400 border border-dashed border-zinc-300 dark:border-white/[0.1] rounded-xl">
                  This deck has no cards yet. Add your first card below.
                </div>
              )}

              {/* Add Card Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!activeDeck || !newFront.trim() || !newBack.trim()) return;
                  const card: Flashcard = {
                    id: `card_${Date.now().toString(36)}`,
                    front: newFront.trim().slice(0, 240),
                    back: newBack.trim().slice(0, 400),
                    mastered: false,
                  };
                  setDecks((prev) =>
                    prev.map((d) =>
                      d.id === activeDeck.id ? { ...d, cards: [...d.cards, card] } : d,
                    ),
                  );
                  setNewFront('');
                  setNewBack('');
                }}
                className="pt-3 border-t border-zinc-200/70 dark:border-white/[0.06] grid grid-cols-1 sm:grid-cols-2 gap-2.5"
              >
                <input
                  type="text"
                  value={newFront}
                  onChange={(e) => setNewFront(e.target.value)}
                  placeholder="Front (term or question)"
                  className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#07090D] text-xs text-zinc-900 dark:text-zinc-100"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newBack}
                    onChange={(e) => setNewBack(e.target.value)}
                    placeholder="Back (definition or answer)"
                    className="flex-1 h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#07090D] text-xs text-zinc-900 dark:text-zinc-100"
                  />
                  <button
                    type="submit"
                    className="h-9 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    Add Card
                  </button>
                </div>
              </form>
            </section>
          </div>
        )}

        {/* TAB 3: Final Exam Grade & GPA Planner */}
        {tab === 'grades' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-4">
              <div>
                <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                  Final Exam Score Solver
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Find out the exact score you need on your final exam to hit your target grade.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Current (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={currentGrade}
                    onChange={(e) => setCurrentGrade(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#07090D] text-xs font-mono tabular-nums text-zinc-950 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Target (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={targetGrade}
                    onChange={(e) => setTargetGrade(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#07090D] text-xs font-mono tabular-nums text-zinc-950 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Final Weight (%)
                  </label>
                  <input
                    type="number"
                    step="1"
                    value={finalWeight}
                    onChange={(e) => setFinalWeight(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#07090D] text-xs font-mono tabular-nums text-zinc-950 dark:text-white"
                  />
                </div>
              </div>

              <div className="p-4 rounded-lg border border-zinc-200/80 dark:border-white/[0.07] bg-zinc-50 dark:bg-[#080A0F] space-y-1">
                <div className="text-xs text-zinc-500 dark:text-zinc-400">
                  Required Final Exam Score
                </div>
                <div
                  className={`text-2xl font-bold font-mono tabular-nums ${
                    neededOnFinal === null
                      ? 'text-zinc-400'
                      : neededOnFinal > 100
                        ? 'text-rose-600 dark:text-rose-400'
                        : neededOnFinal <= 80
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {neededOnFinal === null ? '—' : `${neededOnFinal.toFixed(1)}%`}
                </div>
                {neededOnFinal !== null && (
                  <p className="text-xs text-zinc-600 dark:text-zinc-400">
                    {neededOnFinal > 100
                      ? 'Above 100% — would require extra credit to reach that target.'
                      : neededOnFinal <= 0
                        ? 'You have already secured your target grade.'
                        : 'Achievable with focused review.'}
                  </p>
                )}
              </div>
            </section>

            {/* GPA Calculator */}
            <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-4">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                    Semester GPA Calculator
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    4.0 unweighted scale · {gpaSummary.credits} total credits
                  </p>
                </div>
                <div className="text-2xl font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
                  {gpaSummary.gpa}
                </div>
              </div>

              <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06] border border-zinc-200/80 dark:border-white/[0.07] rounded-lg overflow-hidden">
                {courses.map((c) => (
                  <div
                    key={c.id}
                    className="px-3 py-2 flex items-center justify-between gap-2 text-xs bg-zinc-50/60 dark:bg-[#080A0F]"
                  >
                    <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate flex-1">
                      {c.name}
                    </span>
                    <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                      {c.credits} cr
                    </span>
                    <select
                      value={c.grade}
                      onChange={(e) =>
                        setCourses((prev) =>
                          prev.map((x) =>
                            x.id === c.id ? { ...x, grade: e.target.value } : x,
                          ),
                        )
                      }
                      className="h-7 px-2 rounded border border-zinc-200 dark:border-white/[0.1] bg-white dark:bg-[#0D1017] text-xs font-mono"
                    >
                      {Object.keys(GRADE_POINTS).map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        setCourses((prev) => prev.filter((x) => x.id !== c.id))
                      }
                      className="p-1 text-zinc-400 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = newCourseName.trim().slice(0, 40);
                  if (!name) return;
                  setCourses((prev) => [
                    ...prev,
                    {
                      id: `c_${Date.now().toString(36)}`,
                      name,
                      credits: Math.max(0.5, Number(newCourseCredits) || 1),
                      grade: newCourseGrade,
                    },
                  ]);
                  setNewCourseName('');
                }}
                className="flex flex-wrap gap-2"
              >
                <input
                  type="text"
                  value={newCourseName}
                  onChange={(e) => setNewCourseName(e.target.value)}
                  placeholder="Course name"
                  className="flex-1 min-w-[120px] h-9 px-3 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#07090D] text-xs text-zinc-900 dark:text-zinc-100"
                />
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  value={newCourseCredits}
                  onChange={(e) => setNewCourseCredits(e.target.value)}
                  className="w-16 h-9 px-2 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#07090D] text-xs font-mono"
                />
                <select
                  value={newCourseGrade}
                  onChange={(e) => setNewCourseGrade(e.target.value)}
                  className="h-9 px-2 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#07090D] text-xs font-mono"
                >
                  {Object.keys(GRADE_POINTS).map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="h-9 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Add
                </button>
              </form>
            </section>
          </div>
        )}

        {/* TAB 4: Focus Scratchpad */}
        {tab === 'notes' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <section className="rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                  Notes ({notes.length})
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    const n: StudyNote = {
                      id: `note_${Date.now().toString(36)}`,
                      title: `Note ${notes.length + 1}`,
                      body: '',
                      updatedAt: Date.now(),
                    };
                    setNotes((prev) => [n, ...prev]);
                    setActiveNoteId(n.id);
                  }}
                  className="h-7 px-2.5 rounded-md bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  <span>New</span>
                </button>
              </div>

              <div className="space-y-1.5">
                {notes.map((n) => (
                  <div
                    key={n.id}
                    onClick={() => setActiveNoteId(n.id)}
                    className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 cursor-pointer ${
                      n.id === activeNote?.id
                        ? 'border-blue-500/50 bg-blue-500/[0.07] dark:bg-blue-500/[0.12]'
                        : 'border-zinc-200/70 dark:border-white/[0.06] hover:bg-zinc-50 dark:hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {n.title || 'Untitled'}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                        {n.body.trim() ? `${n.body.trim().split(/\s+/).length} words` : 'Empty'}
                      </div>
                    </div>
                    {notes.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setNotes((prev) => prev.filter((x) => x.id !== n.id));
                        }}
                        className="p-1 text-zinc-400 hover:text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>

            {activeNote && (
              <section className="lg:col-span-2 rounded-xl border border-zinc-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0D1017] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="text"
                    value={activeNote.title}
                    onChange={(e) =>
                      setNotes((prev) =>
                        prev.map((n) =>
                          n.id === activeNote.id
                            ? { ...n, title: e.target.value, updatedAt: Date.now() }
                            : n,
                        ),
                      )
                    }
                    className="flex-1 min-w-[160px] bg-transparent text-base font-bold text-zinc-950 dark:text-white focus:outline-none"
                    placeholder="Note title…"
                  />
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(activeNote.body);
                          setCopiedNote(true);
                          window.setTimeout(() => setCopiedNote(false), 1800);
                        } catch {
                          // Ignore
                        }
                      }}
                      className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] text-xs font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedNote ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{copiedNote ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const blob = new Blob(
                          [`# ${activeNote.title}\n\n${activeNote.body}\n`],
                          { type: 'text/markdown;charset=utf-8' },
                        );
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `${(activeNote.title || 'study-note').replace(/[^a-z0-9_-]+/gi, '-').toLowerCase()}.md`;
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                      className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-white/[0.1] text-xs font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Export .md</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setNotes((prev) =>
                          prev.map((n) =>
                            n.id === activeNote.id
                              ? { ...n, body: '', updatedAt: Date.now() }
                              : n,
                          ),
                        )
                      }
                      title="Clear note text"
                      className="h-8 px-2 rounded-md border border-zinc-200 dark:border-white/[0.1] text-zinc-500 hover:text-rose-500 cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <textarea
                  rows={12}
                  value={activeNote.body}
                  onChange={(e) =>
                    setNotes((prev) =>
                      prev.map((n) =>
                        n.id === activeNote.id
                          ? { ...n, body: e.target.value, updatedAt: Date.now() }
                          : n,
                      ),
                    )
                  }
                  placeholder="Write formulas, study guides, or class notes…"
                  className="w-full p-3.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#07090D] text-sm text-zinc-900 dark:text-zinc-100 leading-relaxed focus:outline-none focus:border-blue-500 resize-y"
                />

                <div className="flex items-center justify-between text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                  <span>
                    {activeNote.body.trim()
                      ? `${activeNote.body.trim().split(/\s+/).length} words`
                      : '0 words'}{' '}
                    · {activeNote.body.length} chars
                  </span>
                  <span>Saved locally</span>
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
