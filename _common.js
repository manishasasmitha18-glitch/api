const NAMED_ENTITIES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0",
};

export function decodeHtml(text = "") {
  return String(text).replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (match, entity) => {
    if (entity[0] === "#") {
      const hex = entity[1].toLowerCase() === "x";
      const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

export function parseJson(text, fallback = {}) {
  if (text && typeof text === "object") return text;
  try { return JSON.parse(String(text).trim()); } catch { return fallback; }
}

// Extract an object/array after a marker without using a greedy regex.
export function extractBalancedJson(text, marker) {
  const source = String(text || "");
  const start = source.indexOf(marker);
  if (start < 0) return null;
  const open = source.slice(start + marker.length).search(/[\[{]/);
  if (open < 0) return null;
  const begin = start + marker.length + open;
  const opener = source[begin];
  const closer = opener === "{" ? "}" : "]";
  let depth = 0;
  let quote = null;
  let escaped = false;
  for (let i = begin; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === opener) depth += 1;
    else if (ch === closer && --depth === 0) return source.slice(begin, i + 1);
  }
  return null;
}

export function absoluteUrl(value, base) {
  if (!value || typeof value !== "string") return null;
  try { return new URL(value, base).toString(); } catch { return value; }
}

export function first(...values) {
  return values.find((value) => value !== undefined && value !== null && String(value).trim() !== "") ?? null;
}

export function isoToTime(duration = "") {
  const match = String(duration).match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i);
  if (!match) return String(duration || "");
  const total = Math.round(Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function parseDuration(value) {
  if (value == null) return null;
  if (/^PT/i.test(String(value))) return isoToTime(value);
  return String(value).trim() || null;
}

export function uniqueByUrl(items = []) {
  return [...new Map(items.filter((item) => item?.url).map((item) => [item.url, item])).values()];
}

export function decodeTxxxBase64(value) {
  const normalized = String(value).replace(/[\u0405\u0406\u0408\u0410\u0412\u0415\u041a\u041c\u041d\u041e\u0420\u0421\u0425,.~]/g, (ch) => ({
    "Ѕ": "S", "І": "I", "Ј": "J", "А": "A", "В": "B", "Е": "E", "К": "K", "М": "M", "Н": "H", "О": "O", "Р": "P", "С": "C", "Х": "X", ",": "/", ".": "+", "~": "=",
  }[ch]));
  return Buffer.from(normalized, "base64").toString("utf8");
}
