// Similarity between what the learner said (speech recognition) and the target.

/** Lowercase, strip punctuation/diacritic marks and collapse spaces. */
export function normalizeForCompare(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshtein(a: string, b: string): number {
  const A = [...a], B = [...b];
  if (!A.length) return B.length;
  if (!B.length) return A.length;
  let prev = Array.from({ length: B.length + 1 }, (_, i) => i);
  for (let i = 1; i <= A.length; i++) {
    const cur = [i];
    for (let j = 1; j <= B.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[B.length];
}

/** 0..100 — character-level similarity after normalisation (spaces ignored). */
export function similarity(said: string, target: string): number {
  const a = normalizeForCompare(said).replace(/ /g, '');
  const b = normalizeForCompare(target).replace(/ /g, '');
  if (!a && !b) return 100;
  const d = levenshtein(a, b);
  return Math.round((1 - d / Math.max([...a].length, [...b].length)) * 100);
}
