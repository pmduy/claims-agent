// Text helpers for Vietnamese retrieval: fold diacritics, tokenise into syllables + bigrams,
// normalise numbers ("20.000.000" → "20000000"), split sentences, char n-grams.
export const fold = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();

// Function words that carry no topic. Kept out of unigrams only; bigrams keep phrases like "thoi gian cho".
const STOP = new Set("la co cua va cho duoc khong trong nhung cac mot nay khi thi de voi tu den nao gi toi ban se da neu hay ve o nhu theo tai bi phai cung con lai ra vao do nhieu bao lau sao the minh chung ta ai dau moi lan".split(" "));

const numbersIn = (s) => (String(s).match(/\d{1,3}(?:[.,]\d{3})+|\d+/g) ?? []).map((n) => n.replace(/[.,]/g, ""));
export { numbersIn };

/** Syllable tokens after folding; numbers normalised. */
// "2,5 triệu" / "500 nghìn" → plain number, so a question in words matches the "2.500.000 đồng" in the text
const unitNumbers = (t) => t.replace(/(\d+)(?:[.,](\d+))?\s*(trieu|nghin|ngan)\b/g, (_, a, b = "", u) => String(Math.round(Number(`${a}.${b || 0}`) * (u === "trieu" ? 1e6 : 1e3))));

export function words(s) {
  const t = unitNumbers(fold(s).replace(/(\d)[.,](?=\d{3}\b)/g, "$1"));
  return t.split(/[^a-z0-9]+/).filter(Boolean);
}

/** Unigrams (no stopwords, len ≥ 2 or digits) + bigrams (unless both are stopwords). */
export function terms(s) {
  const w = words(s);
  const out = [];
  for (let i = 0; i < w.length; i++) {
    if (!STOP.has(w[i]) && (w[i].length > 1 || /\d/.test(w[i]))) out.push(w[i]);
    if (i + 1 < w.length && !(STOP.has(w[i]) && STOP.has(w[i + 1]))) out.push(`${w[i]}_${w[i + 1]}`);
  }
  return out;
}

export const contentWords = (s) => words(s).filter((x) => !STOP.has(x) && (x.length > 1 || /\d/.test(x)));
/** Topic words only (no numbers): what the abstain gate checks the retrieved chunk for. */
export const topicWords = (s) => contentWords(s).filter((x) => !/\d/.test(x) && !UNIT.has(x));
const UNIT = new Set(["dong", "vnd", "ngay", "thang", "nam", "gio"]);

/** Character 3- and 4-grams of the folded text (word-padded): robust to typos and missing diacritics. */
export function charGrams(s) {
  const out = [];
  for (const w of words(s)) {
    const p = ` ${w} `;
    for (const n of [3, 4]) for (let i = 0; i + n <= p.length; i++) out.push(p.slice(i, i + n));
  }
  return out;
}

export function sentences(s) {
  return String(s).replace(/(^|\n)- /g, "$1").split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter((x) => x.length > 8);
}

export const slug = (s) => fold(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
export const squash = (s) => fold(s).replace(/[^a-z0-9]+/g, " ").trim();
