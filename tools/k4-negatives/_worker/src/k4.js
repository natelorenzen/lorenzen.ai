// Shared K4 constants and helpers (the worker entry may only export handlers).

// The K4 ciphertext and Sanborn's published clues (1-indexed positions).
export const K4 = "OBKRUOXOGHULBSOLIFBBWFLRVQQPRNGKSSOTWTQSJQSSEKZZWATJKLUDIAWINFBNYPVTTMZFPKWGDKZXTJCDIGKUHUAUEKCAR";
export const CLUES = [
  { at: 22, word: "EASTNORTHEAST" },
  { at: 64, word: "BERLINCLOCK" },
];

export const normalizePlaintext = (raw) => String(raw ?? "").toUpperCase().replace(/[^A-Z]/g, "");

export function clueCheck(plain) {
  return CLUES.map((c) => ({ ...c, ok: plain.slice(c.at - 1, c.at - 1 + c.word.length) === c.word }));
}

export function hamming(a, b) {
  if (a.length !== b.length) return null;
  let d = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++;
  return d;
}
