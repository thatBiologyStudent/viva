import type { NumericAnswer } from '../../format/types';

/** `near`: probably a typo, but only the student can say so. "Hypotonic" is near "hypertonic". */
export type Verdict = 'right' | 'near' | 'wrong';

const GREEK: Record<string, string> = {
  α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'epsilon', ζ: 'zeta', η: 'eta', θ: 'theta', κ: 'kappa', λ: 'lambda',
  μ: 'mu', ν: 'nu', π: 'pi', ρ: 'rho', σ: 'sigma', τ: 'tau', φ: 'phi', χ: 'chi', ψ: 'psi', ω: 'omega',
};
const ARTICLES = /^(the|an?|der|die|das|den|dem|des|eine?[nmrs]?)\s+(?=\S)/;

function base(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‐‑‒–—−]/g, '-')
    .replace(/[α-ω]/g, (c) => GREEK[c] ?? c)
    .trim()
    .replace(ARTICLES, '');
}

/** What is left once capitals, accents, hyphens inside words, spaces and punctuation are ignored. */
function squash(s: string): string {
  return s
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    // Hyphens between word parts go; a trailing sign as in "Na+" or "Cl-" stays.
    .replace(/(?<=[\p{L}\p{N}])-(?=\s*[\p{L}\p{N}])/gu, '')
    .replace(/[^\p{L}\p{N}+\-%=<>/*^]/gu, '');
}

const umlauts = (s: string) => s.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue');

/** Both ways to write an umlaut without the key: "ue" and "u". */
function forms(s: string): [string, string] {
  const b = base(s);
  return [squash(umlauts(b)), squash(b)];
}

export function sameText(a: string, b: string): boolean {
  const [a1, a2] = forms(a);
  const [b1, b2] = forms(b);
  return a1 !== '' && (a1 === b1 || a2 === b2);
}

/** Edit distance where swapping two neighbours counts as one. */
export function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

const signs = (s: string) => s.replace(/[^\p{N}+\-%=<>/*^]/gu, '');

/** `others`: answers that belong elsewhere in the question; matching one of them is never a typo. */
export function matchText(given: string, accepted: string[], others: string[] = []): Verdict {
  if (!squash(base(given))) return 'wrong';
  if (accepted.some((a) => sameText(given, a))) return 'right';
  if (others.some((o) => sameText(given, o))) return 'wrong';
  const g = forms(given)[0];
  for (const a of accepted) {
    const f = forms(a)[0];
    const allowed = Math.min(3, Math.floor(f.length / 4));
    // A different number or sign is a different answer: "CD4" is not a typo of "CD8".
    if (allowed > 0 && signs(g) === signs(f) && distance(g, f) <= allowed) return 'near';
  }
  return 'wrong';
}

/** Every way the number could be meant: "1.250" is 1.25 or 1250. */
export function parseNumbers(input: string): { values: number[]; rest: string } | null {
  const s = input.normalize('NFKC').replace(/[−–]/g, '-').replace(/(\d)[\s'’](?=\d{3}(\D|$))/g, '$1').trim();
  const m = /^[^\d+\-.,]*([+-]?(?:\d[\d.,]*|[.,]\d+))(?:\s*(?:e([+-]?\d+)|[x×*·]\s*10\s*\^?\s*([+-]?\d+)))?/i.exec(s);
  if (!m) return null;
  const digits = m[1].replace(/[.,]+$/, '');
  const exp = Number(m[2] ?? m[3] ?? 0);
  const seps = digits.match(/[.,]/g) ?? [];
  const readings = new Set<string>();
  if (seps.length === 0) readings.add(digits);
  else if (new Set(seps).size === 2) {
    const last = Math.max(digits.lastIndexOf('.'), digits.lastIndexOf(','));
    readings.add(`${digits.slice(0, last).replace(/[.,]/g, '')}.${digits.slice(last + 1)}`);
  } else {
    if (seps.length === 1) readings.add(digits.replace(',', '.'));
    if (/^[+-]?\d{1,3}([.,]\d{3})+$/.test(digits)) readings.add(digits.replace(/[.,]/g, ''));
  }
  const values = [...readings].map((r) => Number(r) * 10 ** exp).filter(Number.isFinite);
  return values.length ? { values, rest: s.slice(m[0].length).trim() } : null;
}

export function matchNumber(given: string, answer: NumericAnswer): Verdict {
  const n = parseNumbers(given);
  if (!n) return 'wrong';
  const slack = (answer.tolerance ?? 0) + Math.abs(answer.value) * 1e-9;
  if (!n.values.some((v) => Math.abs(v - answer.value) <= slack)) return 'wrong';
  // Units are case-sensitive (mM is not MM). The app shows the unit, so leaving it out is fine.
  if (!answer.unit || !n.rest) return 'right';
  const unit = (s: string) => s.normalize('NFKC').replace(/μ/g, 'µ').replace(/[\s.]/g, '');
  return unit(n.rest) === unit(answer.unit) ? 'right' : 'near';
}
