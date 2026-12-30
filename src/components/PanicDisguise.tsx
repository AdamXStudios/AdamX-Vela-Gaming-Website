import { useState } from 'react';
import type { FormEvent } from 'react';
import type { PanicDisguisePreset } from '../types';

interface PanicDisguiseProps {
  panicKey: string;
  preset?: PanicDisguisePreset;
  onExit: () => void;
}

// Safe recursive-descent math expression evaluator (no eval / new Function)
function evaluateMathExpression(raw: string): string {
  const input = raw.replace(/\s+/g, '').toLowerCase();
  if (!input) return '';
  let pos = 0;

  function peek(): string {
    return input[pos] || '';
  }

  function parseExpression(): number {
    let val = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = input[pos++];
      const rhs = parseTerm();
      val = op === '+' ? val + rhs : val - rhs;
    }
    return val;
  }

  function parseTerm(): number {
    let val = parsePower();
    while (peek() === '*' || peek() === '/') {
      const op = input[pos++];
      const rhs = parsePower();
      val = op === '*' ? val * rhs : val / rhs;
    }
    return val;
  }

  function parsePower(): number {
    let base = parseUnary();
    if (peek() === '^') {
      pos++;
      const exp = parsePower();
      base = Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number {
    if (peek() === '-') {
      pos++;
      return -parseUnary();
    }
    if (peek() === '+') {
      pos++;
      return parseUnary();
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    if (peek() === '(') {
      pos++;
      const val = parseExpression();
      if (peek() !== ')') throw new Error('Unclosed parenthesis');
      pos++;
      return val;
    }

    // Named constants & functions
    const identMatch = input.slice(pos).match(/^[a-z]+/);
    if (identMatch) {
      const ident = identMatch[0];
      pos += ident.length;
      if (ident === 'pi') return Math.PI;
      if (ident === 'e') return Math.E;
      if (peek() === '(') {
        pos++;
        const arg = parseExpression();
        if (peek() !== ')') throw new Error('Unclosed function call');
        pos++;
        if (ident === 'sin') return Math.sin(arg);
        if (ident === 'cos') return Math.cos(arg);
        if (ident === 'tan') return Math.tan(arg);
        if (ident === 'sqrt') return Math.sqrt(arg);
        if (ident === 'abs') return Math.abs(arg);
        if (ident === 'log') return Math.log10(arg);
        if (ident === 'ln') return Math.log(arg);
      }
      throw new Error(`Unknown identifier: ${ident}`);
    }

    const numMatch = input.slice(pos).match(/^\d+(\.\d+)?/);
    if (!numMatch) throw new Error('Expected number');
    pos += numMatch[0].length;
    return Number(numMatch[0]);
  }

  try {
    const result = parseExpression();
    if (pos !== input.length || !Number.isFinite(result)) {
      return 'Invalid expression';
    }
    return Number(result.toPrecision(10)).toString();
  } catch {
    return 'Invalid expression';
  }
}

const STUDY_CARDS = [
  {
    term: 'Mitochondrial Matrix',
    def: 'Innermost compartment where the citric acid (Krebs) cycle generates NADH and FADH₂ for oxidative phosphorylation.',
  },
  {
    term: 'Osmotic Potential (Ψs)',
    def: 'Calculated as -iCRT; adding solute lowers water potential and drives water movement across semipermeable membranes.',
  },
  {
    term: 'Allosteric Inhibition',
    def: 'Regulatory molecule binds at a site distinct from the active site, stabilizing the inactive enzyme conformation.',
  },
  {
    term: 'Okazaki Fragments',
    def: 'Short DNA segments synthesized discontinuously on the lagging strand in the 5′ → 3′ direction, joined by DNA ligase.',
  },
];

const ATOMIC_MASS: Record<string, number> = {
  H: 1.008, He: 4.0026, Li: 6.94, Be: 9.0122, B: 10.81, C: 12.011,
  N: 14.007, O: 15.999, F: 18.998, Ne: 20.18, Na: 22.99, Mg: 24.305,
  Al: 26.982, Si: 28.085, P: 30.974, S: 32.06, Cl: 35.45, Ar: 39.948,
  K: 39.098, Ca: 40.078, Ti: 47.867, Cr: 51.996, Mn: 54.938, Fe: 55.845,
  Co: 58.933, Ni: 58.693, Cu: 63.546, Zn: 65.38, Br: 79.904, Ag: 107.868,
  Sn: 118.71, I: 126.904, Ba: 137.327, Pt: 195.084, Au: 196.967, Hg: 200.592,
  Pb: 207.2,
};

interface ElementRefInfo {
  z: number;
  symbol: string;
  name: string;
  mass: string;
  config: string;
  oxidation: string;
  family: string;
}

const LAB_ELEMENTS: ElementRefInfo[] = [
  { z: 1, symbol: 'H', name: 'Hydrogen', mass: '1.008', config: '1s¹', oxidation: '+1, -1', family: 'Reactive nonmetal' },
  { z: 6, symbol: 'C', name: 'Carbon', mass: '12.011', config: '[He] 2s² 2p²', oxidation: '+4, +2, -4', family: 'Reactive nonmetal' },
  { z: 7, symbol: 'N', name: 'Nitrogen', mass: '14.007', config: '[He] 2s² 2p³', oxidation: '-3, +3, +5', family: 'Reactive nonmetal' },
  { z: 8, symbol: 'O', name: 'Oxygen', mass: '15.999', config: '[He] 2s² 2p⁴', oxidation: '-2', family: 'Reactive nonmetal' },
  { z: 9, symbol: 'F', name: 'Fluorine', mass: '18.998', config: '[He] 2s² 2p⁵', oxidation: '-1', family: 'Halogen' },
  { z: 11, symbol: 'Na', name: 'Sodium', mass: '22.990', config: '[Ne] 3s¹', oxidation: '+1', family: 'Alkali metal' },
  { z: 12, symbol: 'Mg', name: 'Magnesium', mass: '24.305', config: '[Ne] 3s²', oxidation: '+2', family: 'Alkaline earth' },
  { z: 13, symbol: 'Al', name: 'Aluminum', mass: '26.982', config: '[Ne] 3s² 3p¹', oxidation: '+3', family: 'Post-transition metal' },
  { z: 15, symbol: 'P', name: 'Phosphorus', mass: '30.974', config: '[Ne] 3s² 3p³', oxidation: '-3, +3, +5', family: 'Reactive nonmetal' },
  { z: 16, symbol: 'S', name: 'Sulfur', mass: '32.06', config: '[Ne] 3s² 3p⁴', oxidation: '-2, +4, +6', family: 'Reactive nonmetal' },
  { z: 17, symbol: 'Cl', name: 'Chlorine', mass: '35.45', config: '[Ne] 3s² 3p⁵', oxidation: '-1, +1, +5', family: 'Halogen' },
  { z: 19, symbol: 'K', name: 'Potassium', mass: '39.098', config: '[Ar] 4s¹', oxidation: '+1', family: 'Alkali metal' },
  { z: 20, symbol: 'Ca', name: 'Calcium', mass: '40.078', config: '[Ar] 4s²', oxidation: '+2', family: 'Alkaline earth' },
  { z: 26, symbol: 'Fe', name: 'Iron', mass: '55.845', config: '[Ar] 3d⁶ 4s²', oxidation: '+2, +3', family: 'Transition metal' },
  { z: 29, symbol: 'Cu', name: 'Copper', mass: '63.546', config: '[Ar] 3d¹⁰ 4s¹', oxidation: '+1, +2', family: 'Transition metal' },
  { z: 47, symbol: 'Ag', name: 'Silver', mass: '107.868', config: '[Kr] 4d¹⁰ 5s¹', oxidation: '+1', family: 'Transition metal' },
];

const QUICK_FORMULAS = ['H2O', 'NaCl', 'H2SO4', 'C6H12O6', 'Ca(OH)2', 'CH3COOH'];

function computeMolarMass(rawFormula: string): {
  ok: boolean;
  molarMass: number;
  breakdown: Array<{ symbol: string; count: number; percent: number }>;
  error?: string;
} {
  const formula = rawFormula.replace(/\s+/g, '');
  if (!formula) return { ok: false, molarMass: 0, breakdown: [], error: 'Enter a chemical formula' };
  let idx = 0;

  function parseGroup(): Record<string, number> {
    const counts: Record<string, number> = {};
    while (idx < formula.length) {
      const ch = formula[idx];
      if (ch === ')' || ch === ']') break;
      if (ch === '(' || ch === '[') {
        const closeChar = ch === '(' ? ')' : ']';
        idx++;
        const inner = parseGroup();
        if (formula[idx] !== closeChar) throw new Error('Unclosed group');
        idx++;
        const numMatch = formula.slice(idx).match(/^\d+/);
        const mult = numMatch ? Number(numMatch[0]) : 1;
        if (numMatch) idx += numMatch[0].length;
        for (const [sym, cnt] of Object.entries(inner)) {
          counts[sym] = (counts[sym] || 0) + cnt * mult;
        }
        continue;
      }
      const elMatch = formula.slice(idx).match(/^([A-Z][a-z]?)(\d*)/);
      if (!elMatch) throw new Error(`Unexpected symbol at "${formula.slice(idx)}"`);
      const sym = elMatch[1];
      if (!(sym in ATOMIC_MASS)) throw new Error(`Unknown element: ${sym}`);
      const mult = elMatch[2] ? Number(elMatch[2]) : 1;
      idx += elMatch[0].length;
      counts[sym] = (counts[sym] || 0) + mult;
    }
    return counts;
  }

  try {
    const counts = parseGroup();
    if (idx !== formula.length) throw new Error('Unexpected closing parenthesis');
    let total = 0;
    for (const [sym, cnt] of Object.entries(counts)) {
      total += ATOMIC_MASS[sym] * cnt;
    }
    if (total <= 0) throw new Error('Empty formula');
    const breakdown = Object.entries(counts).map(([symbol, count]) => ({
      symbol,
      count,
      percent: ((ATOMIC_MASS[symbol] * count) / total) * 100,
    }));
    return { ok: true, molarMass: total, breakdown };
  } catch (err) {
    return {
      ok: false,
      molarMass: 0,
      breakdown: [],
      error: err instanceof Error ? err.message : 'Invalid formula',
    };
  }
}

export function PanicDisguise({
  panicKey,
  preset = 'math',
  onExit,
}: PanicDisguiseProps) {
  const [expression, setExpression] = useState('sqrt(144) + 3^2 * 4');
  const [history, setHistory] = useState<Array<{ expr: string; result: string }>>([
    { expr: 'sin(pi / 6) + cos(pi / 3)', result: '1' },
    { expr: '(24.5 * 9.81) / 2', result: '120.1725' },
  ]);
  const [notes, setNotes] = useState(
    'Unit 4 — Linear Transformations & Eigenvalues\n\n1. A scalar λ is an eigenvalue of an n×n matrix A if there exists a non-zero vector v such that Av = λv.\n2. Characteristic polynomial: det(A - λI) = 0.\n3. Verify trace(A) = sum of eigenvalues and det(A) = product of eigenvalues.\n\nHomework problems: Section 4.3 (#4, #9, #15, #22) due Friday.'
  );
  const [docTitle, setDocTitle] = useState('Industrial Revolution — Primary Source Analysis');
  const [docBody, setDocBody] = useState(
    'Introduction\n\nBetween 1760 and 1840, mechanized textile production and steam power reshaped regional labor patterns across Britain and Western Europe. While factory output rose dramatically, parliamentary committee transcripts from the 1830s reveal growing debate over working hours, urban housing density, and apprenticeship protections.\n\nKey Evidence\n\n1. Cotton spinning efficiency increased rapidly following the adoption of water-frame mills along northern rivers.\n2. Urban railway corridors compressed domestic shipping times, connecting coal fields directly to manufacturing hubs.\n3. Municipal reforms in the mid-nineteenth century gradually introduced sanitation standards and public schooling.\n\nConclusion\n\nEvaluating both production ledgers and worker testimonies demonstrates that industrial growth produced rapid material expansion alongside sustained social reform movements.'
  );
  const [revealedCardIdx, setRevealedCardIdx] = useState<number>(0);

  // Chemistry disguise interactive state
  const [chemFormula, setChemFormula] = useState('CH3COOH');
  const [chemHistory, setChemHistory] = useState<Array<{ formula: string; mass: string }>>([
    { formula: 'H2SO4', mass: '98.078 g/mol' },
    { formula: 'C6H12O6', mass: '180.156 g/mol' },
    { formula: 'Ca(OH)2', mass: '74.092 g/mol' },
  ]);
  const [sampleGrams, setSampleGrams] = useState('12.5');
  const [solutionLiters, setSolutionLiters] = useState('0.250');
  const [selectedElement, setSelectedElement] = useState<ElementRefInfo>(LAB_ELEMENTS[1]);
  const [chemNotes, setChemNotes] = useState(
    'Lab 6 — Acid-Base Titration of Acetic Acid (0.100 M NaOH)\n\nBalanced Equation:\nCH₃COOH(aq) + NaOH(aq) → CH₃COONa(aq) + H₂O(l)   (1:1 molar ratio)\n\nBurette Readings (25.00 mL analyte, phenolphthalein indicator):\n• Trial 1: Initial 0.40 mL → Final 21.35 mL  |  ΔV = 20.95 mL\n• Trial 2: Initial 1.10 mL → Final 21.95 mL  |  ΔV = 20.85 mL\n• Trial 3: Initial 0.85 mL → Final 21.75 mL  |  ΔV = 20.90 mL\n• Mean volume of NaOH delivered = 20.90 mL (0.02090 L)\n\nStoichiometry Summary:\nn(NaOH) = 0.100 mol/L × 0.02090 L = 2.09 × 10⁻³ mol\nM(CH₃COOH) = 2.09 × 10⁻³ mol / 0.02500 L = 0.0836 M\n\nHomework: Chapter 8 Stoichiometry (#12, #17, #24, #31) — submit lab table before Friday.'
  );

  const handleCompute = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = expression.trim();
    if (!trimmed) return;
    const result = evaluateMathExpression(trimmed);
    setHistory((prev) => [{ expr: trimmed, result }, ...prev.slice(0, 12)]);
  };

  const handleComputeFormula = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = chemFormula.trim();
    if (!trimmed) return;
    const parsed = computeMolarMass(trimmed);
    const label = parsed.ok ? `${parsed.molarMass.toFixed(3)} g/mol` : parsed.error || 'Invalid';
    setChemHistory((prev) => [{ formula: trimmed, mass: label }, ...prev.slice(0, 8)]);
  };

  if (preset === 'chemistry') {
    const activeMass = computeMolarMass(chemFormula);
    const gramsVal = Number.parseFloat(sampleGrams);
    const litersVal = Number.parseFloat(solutionLiters);
    const molesVal =
      activeMass.ok && Number.isFinite(gramsVal) && gramsVal >= 0 && activeMass.molarMass > 0
        ? gramsVal / activeMass.molarMass
        : null;
    const molarityVal =
      molesVal !== null && Number.isFinite(litersVal) && litersVal > 0
        ? molesVal / litersVal
        : null;

    return (
      <div className="fixed inset-0 z-[100] flex flex-col bg-[#F8FAFC] text-slate-900">
        {/* Clean Academic Top Bar */}
        <header className="h-14 px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-6 shrink-0">
          <div className="flex items-center gap-5 min-w-0">
            <span className="font-display font-bold text-slate-900 text-base whitespace-nowrap shrink-0">
              ChemLab Notes
            </span>
            <span className="hidden sm:inline text-xs text-slate-500 truncate">
              CHEM 101 · Stoichiometry, Solutions &amp; Periodic Trends
            </span>
          </div>
          <button
            type="button"
            onClick={onExit}
            title={`Press ${panicKey} to return`}
            className="text-xs text-slate-400 hover:text-slate-700 px-2.5 py-1.5 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            Return ({panicKey})
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-6 md:p-8">
          <div className="mx-auto max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Zone: Molar Mass & Solution Concentration Calculator */}
            <section className="lg:col-span-5 rounded-xl bg-white border border-slate-200 p-5 flex flex-col gap-5">
              <div>
                <h1 className="font-display text-base font-semibold text-slate-900">
                  Molar Mass &amp; Solution Calculator
                </h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  Enter any chemical formula with element counts or parentheses (e.g. Ca(OH)2, H2SO4).
                </p>
              </div>

              <form onSubmit={handleComputeFormula} className="flex gap-2">
                <input
                  type="text"
                  value={chemFormula}
                  onChange={(e) => setChemFormula(e.target.value)}
                  aria-label="Chemical formula"
                  placeholder="e.g. C6H12O6"
                  className="flex-1 h-10 px-3 rounded-lg font-mono text-sm bg-slate-50 border border-slate-200 text-slate-900 focus:outline-none focus:border-teal-600"
                />
                <button
                  type="submit"
                  className="h-10 px-4 rounded-lg text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white transition-colors whitespace-nowrap shrink-0"
                >
                  Log Mass
                </button>
              </form>

              <div className="flex flex-wrap gap-1.5">
                {QUICK_FORMULAS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setChemFormula(f)}
                    className={`px-2.5 py-1.5 rounded-md font-mono text-xs border transition-colors ${
                      chemFormula.trim() === f
                        ? 'bg-teal-50 border-teal-500 text-teal-900 font-semibold'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>

              {/* Live Formula Breakdown */}
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500">Molar Mass</span>
                  <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                    {activeMass.ok ? `${activeMass.molarMass.toFixed(3)} g/mol` : activeMass.error}
                  </span>
                </div>
                {activeMass.ok && activeMass.breakdown.length > 0 && (
                  <div className="border-t border-slate-200 pt-2.5 grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {activeMass.breakdown.map((row) => (
                      <div key={row.symbol} className="text-xs font-mono tabular-nums text-slate-700">
                        <span className="font-semibold text-slate-900">{row.symbol}</span>
                        <span className="text-slate-400">×{row.count}</span>
                        <span className="text-slate-500"> · {row.percent.toFixed(1)}%</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Solution Molarity Helper */}
              <div className="border-t border-slate-200 pt-4 space-y-3">
                <div className="text-xs font-semibold text-slate-700">
                  Molarity &amp; Stoichiometry (M = n / V)
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="block text-[11px] text-slate-500">Sample Mass (g)</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={sampleGrams}
                      onChange={(e) => setSampleGrams(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg font-mono text-xs tabular-nums bg-slate-50 border border-slate-200 text-slate-900 focus:outline-none focus:border-teal-600"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] text-slate-500">Solution Volume (L)</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0.001"
                      value={solutionLiters}
                      onChange={(e) => setSolutionLiters(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg font-mono text-xs tabular-nums bg-slate-50 border border-slate-200 text-slate-900 focus:outline-none focus:border-teal-600"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2.5 text-xs font-mono tabular-nums">
                  <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                    <span className="text-slate-500">Moles (n)</span>
                    <span className="font-semibold text-slate-900">
                      {molesVal !== null ? `${molesVal.toFixed(4)} mol` : '—'}
                    </span>
                  </div>
                  <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                    <span className="text-slate-500">Molarity</span>
                    <span className="font-semibold text-teal-800">
                      {molarityVal !== null ? `${molarityVal.toFixed(3)} M` : '—'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Calculation Log */}
              <div className="border-t border-slate-200 pt-3 space-y-2">
                <div className="text-xs font-medium text-slate-500">Recent Formulas</div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {chemHistory.map((row, idx) => (
                    <div
                      key={`${row.formula}-${idx}`}
                      className="flex items-center justify-between gap-3 px-3 py-1.5 rounded-lg bg-slate-50 text-xs font-mono"
                    >
                      <span className="text-slate-700 font-semibold truncate">{row.formula}</span>
                      <span className="text-slate-600 tabular-nums shrink-0">{row.mass}</span>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* Right Zone: Interactive Periodic Reference & Lab Report Notebook */}
            <div className="lg:col-span-7 flex flex-col gap-6">
              {/* Periodic Reference */}
              <section className="rounded-xl bg-white border border-slate-200 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Quick Periodic Reference
                  </h2>
                  <span className="text-xs text-slate-500 font-mono tabular-nums">
                    {selectedElement.z} · {selectedElement.name} ({selectedElement.mass} u)
                  </span>
                </div>

                <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
                  {LAB_ELEMENTS.map((el) => {
                    const active = selectedElement.symbol === el.symbol;
                    return (
                      <button
                        key={el.symbol}
                        type="button"
                        onClick={() => setSelectedElement(el)}
                        className={`p-2 rounded-lg border text-left transition-colors ${
                          active
                            ? 'bg-teal-700 border-teal-700 text-white'
                            : 'bg-slate-50 border-slate-200 text-slate-800 hover:border-slate-300'
                        }`}
                      >
                        <div
                          className={`text-[10px] font-mono tabular-nums leading-none ${
                            active ? 'text-teal-100' : 'text-slate-400'
                          }`}
                        >
                          {el.z}
                        </div>
                        <div className="font-display text-sm font-bold leading-tight mt-0.5">
                          {el.symbol}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pt-2 border-t border-slate-200 text-xs text-slate-600">
                  <span>
                    <strong className="text-slate-900 font-semibold">{selectedElement.name}</strong> ({selectedElement.family})
                  </span>
                  <span className="font-mono tabular-nums">
                    Config: {selectedElement.config}
                  </span>
                  <span className="font-mono tabular-nums">
                    Oxidation: {selectedElement.oxidation}
                  </span>
                </div>
              </section>

              {/* Editable Lab Report Notes */}
              <section className="rounded-xl bg-white border border-slate-200 p-5 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Lab Report &amp; Stoichiometry Notes
                  </h2>
                  <span className="text-xs text-slate-400">Auto-saved locally</span>
                </div>
                <textarea
                  value={chemNotes}
                  onChange={(e) => setChemNotes(e.target.value)}
                  rows={14}
                  aria-label="Chemistry lab notes"
                  className="w-full p-4 rounded-lg text-sm leading-relaxed bg-slate-50 border border-slate-200 text-slate-800 focus:outline-none focus:border-teal-600 resize-none"
                />
              </section>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (preset === 'docs') {
    const wordCount = docBody.trim() ? docBody.trim().split(/\s+/).length : 0;
    return (
      <div className="fixed inset-0 z-[100] flex flex-col bg-[#F1F3F4] text-slate-900">
        <header className="h-14 px-5 bg-white border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="h-8 w-8 rounded-md bg-blue-600 text-white font-display font-bold text-sm flex items-center justify-center shrink-0">
              D
            </span>
            <div className="min-w-0">
              <input
                type="text"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                aria-label="Document title"
                className="font-display text-sm font-semibold text-slate-900 bg-transparent focus:outline-none truncate w-full max-w-md"
              />
              <div className="text-[11px] text-slate-500">
                Saved to Drive · {wordCount} words
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onExit}
            title={`Press ${panicKey} to return`}
            className="text-xs text-slate-400 hover:text-slate-700 px-2.5 py-1.5 rounded-md hover:bg-slate-100 transition-colors shrink-0"
          >
            Return ({panicKey})
          </button>
        </header>

        <div className="flex-1 overflow-y-auto py-8 px-4">
          <div className="mx-auto max-w-3xl min-h-[760px] bg-white border border-slate-200 shadow-xs rounded-sm px-10 sm:px-16 py-12">
            <textarea
              value={docBody}
              onChange={(e) => setDocBody(e.target.value)}
              rows={24}
              aria-label="Essay editor"
              className="w-full h-full min-h-[640px] text-[15px] leading-7 text-slate-800 bg-transparent focus:outline-none resize-none"
            />
          </div>
        </div>
      </div>
    );
  }

  if (preset === 'study') {
    return (
      <div className="fixed inset-0 z-[100] flex flex-col bg-[#F8FAFC] text-slate-900">
        <header className="h-14 px-6 bg-white border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-6">
            <span className="font-display font-bold text-slate-900 text-base">
              BioReview Notes
            </span>
            <span className="hidden sm:inline text-xs text-slate-500">
              Unit 3 · Cellular Energetics &amp; Molecular Genetics
            </span>
          </div>
          <button
            type="button"
            onClick={onExit}
            title={`Press ${panicKey} to return`}
            className="text-xs text-slate-400 hover:text-slate-700 px-2.5 py-1.5 rounded-md hover:bg-slate-100 transition-colors"
          >
            Return ({panicKey})
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-6 md:p-10">
          <div className="mx-auto max-w-4xl space-y-6">
            <div className="rounded-xl bg-white border border-slate-200 p-6 space-y-3">
              <h1 className="font-display text-lg font-bold text-slate-900">
                Chapter 7 Study Checklist
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                Click any key concept below to review definitions ahead of Friday’s quiz. Focus on enzyme regulation, membrane gradients, and replication fidelity.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {STUDY_CARDS.map((card, idx) => {
                const open = revealedCardIdx === idx;
                return (
                  <button
                    key={card.term}
                    type="button"
                    onClick={() => setRevealedCardIdx(idx)}
                    className={`rounded-xl border p-5 text-left transition-colors ${
                      open
                        ? 'bg-white border-emerald-500 shadow-xs'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="font-display text-sm font-semibold text-slate-900">
                      {card.term}
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600">
                      {card.def}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-[#F8FAFC] text-slate-900">
      {/* Clean Academic Top Bar */}
      <header className="h-14 px-6 bg-white border-b border-slate-200 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-6">
          <span className="font-display font-bold text-slate-900 text-base">
            MathNotes Studio
          </span>
          <span className="hidden sm:inline text-xs text-slate-500">
            MATH 204 · Linear Algebra & Differential Equations
          </span>
        </div>
        <button
          type="button"
          onClick={onExit}
          title={`Press ${panicKey} to return`}
          className="text-xs text-slate-400 hover:text-slate-700 px-2.5 py-1.5 rounded-md hover:bg-slate-100 transition-colors"
        >
          Return ({panicKey})
        </button>
      </header>

      <div className="flex-1 overflow-y-auto p-6 md:p-10">
        <div className="mx-auto max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Scientific Expression Calculator */}
          <section className="lg:col-span-5 rounded-xl bg-white border border-slate-200 p-5 flex flex-col gap-4">
            <div>
              <h1 className="font-display text-base font-semibold text-slate-900">
                Expression Calculator
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Supports +, -, *, /, ^, sqrt(), sin(), cos(), log(), pi, e
              </p>
            </div>

            <form onSubmit={handleCompute} className="flex gap-2">
              <input
                type="text"
                value={expression}
                onChange={(e) => setExpression(e.target.value)}
                aria-label="Mathematical expression"
                className="flex-1 h-10 px-3 rounded-lg font-mono text-sm bg-slate-50 border border-slate-200 text-slate-900 focus:outline-none focus:border-emerald-600"
              />
              <button
                type="submit"
                className="h-10 px-4 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white transition-colors whitespace-nowrap"
              >
                Evaluate
              </button>
            </form>

            <div className="grid grid-cols-4 gap-1.5">
              {['7', '8', '9', '/', '4', '5', '6', '*', '1', '2', '3', '-', '0', '.', '(', ')'].map(
                (token) => (
                  <button
                    key={token}
                    type="button"
                    onClick={() => setExpression((prev) => `${prev}${token}`)}
                    className="h-9 rounded-md font-mono text-sm bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-800 transition-colors"
                  >
                    {token}
                  </button>
                )
              )}
            </div>

            <div className="border-t border-slate-200 pt-3 space-y-2 flex-1">
              <div className="text-xs font-medium text-slate-500">
                Evaluation Tape
              </div>
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {history.map((row, idx) => (
                  <div
                    key={`${row.expr}-${idx}`}
                    className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-slate-50 text-xs font-mono"
                  >
                    <span className="text-slate-600 truncate">{row.expr}</span>
                    <span className="font-semibold text-slate-900 tabular-nums shrink-0">
                      = {row.result}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Right: Study Notes Scratchpad */}
          <section className="lg:col-span-7 rounded-xl bg-white border border-slate-200 p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Lecture Notes
              </h2>
              <span className="text-xs text-slate-400">Auto-saved locally</span>
            </div>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={16}
              aria-label="Lecture notes"
              className="w-full flex-1 p-4 rounded-lg text-sm leading-relaxed bg-slate-50 border border-slate-200 text-slate-800 focus:outline-none focus:border-emerald-600 resize-none"
            />
          </section>
        </div>
      </div>
    </div>
  );
}
