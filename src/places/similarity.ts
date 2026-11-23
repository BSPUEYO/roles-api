/**
 * RN-03 — "similar name" criterion (documented in docs/decisions.md).
 *
 * Two names are similar when, after normalization:
 *   1. they are equal; or
 *   2. every token of one name appears in the other (e.g. "Ibirapuera" × "Parque Ibirapuera"); or
 *   3. their Levenshtein similarity is >= SIMILARITY_THRESHOLD (typos, e.g. "Ibirapuera" × "Ibirapeura").
 *
 * Normalization: Unicode NFD + strip diacritics, lower case, non-alphanumeric → space,
 * remove Portuguese/English stop words (de, da, do, the, …), collapse whitespace.
 * The functions are pure and deterministic (scope §1.4).
 */
export const SIMILARITY_THRESHOLD = 0.8;

const STOP_WORDS = new Set([
  'a',
  'o',
  'as',
  'os',
  'e',
  'de',
  'da',
  'do',
  'das',
  'dos',
  'em',
  'na',
  'no',
  'nas',
  'nos',
  'the',
  'of',
  'and',
]);

export function normalizeName(name: string): string {
  const tokens = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter((token) => token.length > 0);
  const meaningful = tokens.filter((token) => !STOP_WORDS.has(token));
  // A name made only of stop words keeps them instead of becoming an empty string.
  return (meaningful.length > 0 ? meaningful : tokens).join(' ');
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(current[j - 1]! + 1, previous[j]! + 1, previous[j - 1]! + cost);
    }
    previous = current;
  }
  return previous[b.length]!;
}

/** 1 = identical, 0 = completely different. */
export function similarityRatio(a: string, b: string): number {
  const longest = Math.max(a.length, b.length);
  if (longest === 0) return 1;
  return 1 - levenshtein(a, b) / longest;
}

function containsAllTokens(container: string, contained: string): boolean {
  const tokens = new Set(container.split(' '));
  return contained.split(' ').every((token) => tokens.has(token));
}

/** Compares two names that were already passed through `normalizeName`. */
export function areNormalizedNamesSimilar(a: string, b: string): boolean {
  if (a === b) return true;
  if (containsAllTokens(a, b) || containsAllTokens(b, a)) return true;
  return similarityRatio(a, b) >= SIMILARITY_THRESHOLD;
}

export function areNamesSimilar(a: string, b: string): boolean {
  return areNormalizedNamesSimilar(normalizeName(a), normalizeName(b));
}
