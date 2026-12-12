import type { MediaType, SearchFilters } from "./types";
import { maskQuotedTitles, parseMediaTypeIntent } from "./mediaTypeIntent";

export interface RuntimeRange {
  minRuntimeMinutes?: number;
  maxRuntimeMinutes?: number;
}

const numberWords: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  "twenty-five": 25,
  thirty: 30,
  forty: 40,
  fifty: 50,
  ninety: 90
};

const amountPattern = "(\\d+(?:\\.\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|twenty-five|thirty|forty|fifty|ninety)";
const unitPattern = "(hours?|hrs?|hr|h|minutes?|mins?|min|m)";
const compoundDuration = new RegExp(`\\b${amountPattern}\\s*(?:hours?|hrs?|h)\\s*(?:and\\s+)?${amountPattern}\\s*(?:minutes?|mins?|m)\\b`, "g");

/** A runtime alone defaults to movies only when no format was already chosen. */
export function parseMediaConstraints(prompt: string, inheritedMediaTypes?: MediaType[]) {
  const { mediaTypes, mentionsTv } = parseMediaTypeIntent(prompt);
  const scope = mediaTypes ?? inheritedMediaTypes;
  const runtime = extractRuntimeRange(prompt, scope);
  const defaultMovie = runtime && !scope?.length && !mentionsTv;
  return {
    mediaTypes: defaultMovie ? ["movie" as const] : mediaTypes,
    runtime,
    clearRuntime: !runtime && /\b(?:any|no|clear)\s+runtime\b/i.test(maskQuotedTitles(prompt))
  };
}

export function extractRuntimeRange(input: string, mediaTypes?: MediaType[]): RuntimeRange | undefined {
  const normalized = normalizeRuntimeText(input);
  const range = explicitRuntimeRange(normalized);
  if (range) return range;

  if (mediaTypes?.includes("tv")) {
    if (/\b(?:quick|lunch)\b/.test(normalized) && /\b(?:tv|episodes?|shows?)\b/.test(normalized)) {
      return { maxRuntimeMinutes: 35 };
    }
    if (/\b(?:one\s+episode|short\s+episodes?|episodes?\s+before\s+bed|bedtime\s+tv)\b/.test(normalized)) {
      return { maxRuntimeMinutes: 45 };
    }
    if (/\bshort\b.*\b(?:comedy|sitcom)\b.*\bseries\b|\bshort\b.*\bseries\b.*\b(?:comedy|sitcom)\b/.test(normalized)) {
      return { maxRuntimeMinutes: 45 };
    }
    if (/\b(?:complete\s+short\s+series|short\s+complete\s+series)\b/.test(normalized)) {
      return { maxRuntimeMinutes: 45 };
    }
    if (/\bshort\b/.test(normalized) && /\b(?:tv|series|shows?|miniseries|mini-series)\b/.test(normalized)) {
      return { maxRuntimeMinutes: 75 };
    }
    if (/\bshort\b/.test(normalized)) return { maxRuntimeMinutes: 600 };
  }
  if (/\bshort\b/.test(normalized)) return { maxRuntimeMinutes: 95 };
  return undefined;
}

export function extractExplicitRuntimeRange(input: string): RuntimeRange | undefined {
  return explicitRuntimeRange(normalizeRuntimeText(input));
}

const maxInclusive = ["no more than", "no longer than", "not more than", "not longer than", "at most", "maximum", "max", "within", "up to"];
const minInclusive = ["no less than", "no shorter than", "not less than", "not shorter than", "minimum", "min", "at least"];
const maxStrict = ["less than", "shorter than", "under", "below"];
const minStrict = ["more than", "longer than", "over", "above"];
const boundPrefixes = [...maxInclusive, ...minInclusive, ...maxStrict, ...minStrict];
const boundPattern = new RegExp(`\\b(${boundPrefixes.join("|")})\\s+${amountPattern}\\s*${unitPattern}\\b`, "g");
const trailingBoundPattern = new RegExp(`\\b${amountPattern}\\s*${unitPattern}\\s+(maximum|max|or less|or under|or shorter|tops?|minimum|min|or more|or over|or longer)\\b`, "g");

function explicitRuntimeRange(normalized: string): RuntimeRange | undefined {
  const range: RuntimeRange = {};
  // Both SQL and the scorer take inclusive integer bounds. Convert at the
  // language boundary, rounding only after interpreting the comparison.
  const atLeast = (minutes: number) => range.minRuntimeMinutes = Math.max(range.minRuntimeMinutes ?? 1, Math.ceil(minutes));
  const atMost = (minutes: number) => range.maxRuntimeMinutes = Math.min(range.maxRuntimeMinutes ?? Infinity, Math.floor(minutes));
  for (const matched of matchRuntimeRanges(normalized)) {
    if (matched.minRuntimeMinutes) atLeast(matched.minRuntimeMinutes);
    if (matched.maxRuntimeMinutes) atMost(matched.maxRuntimeMinutes);
  }
  // Consume the entire expression so "no longer than" is a single upper bound.
  for (const match of normalized.matchAll(boundPattern)) {
    const minutes = parseRuntimeAmount(match[2], match[3]);
    if (!minutes) continue;
    if (maxStrict.includes(match[1])) atMost(Math.ceil(minutes) - 1);
    else if (minStrict.includes(match[1])) atLeast(Math.floor(minutes) + 1);
    else if (maxInclusive.includes(match[1])) atMost(minutes);
    else atLeast(minutes);
  }
  for (const match of normalized.matchAll(trailingBoundPattern)) {
    const minutes = parseRuntimeAmount(match[1], match[2]);
    if (!minutes) continue;
    if (/^(?:minimum|min|or more|or over|or longer)$/.test(match[3])) atLeast(minutes);
    else atMost(minutes);
  }
  // The API accepts positive minutes only. A cap below one minute has no
  // eligible whole-minute duration, represented by an empty intersection.
  if (range.maxRuntimeMinutes === 0) return { minRuntimeMinutes: 2, maxRuntimeMinutes: 1 };
  // Keep an impossible intersection intact; eligibility must return no match.
  return Object.keys(range).length ? range : undefined;
}

export function applyRuntimeRange(filters: SearchFilters, range: RuntimeRange) {
  const next = { ...filters };
  delete next.minRuntimeMinutes;
  delete next.maxRuntimeMinutes;
  if (range.minRuntimeMinutes) next.minRuntimeMinutes = range.minRuntimeMinutes;
  if (range.maxRuntimeMinutes) next.maxRuntimeMinutes = range.maxRuntimeMinutes;
  return next;
}

export function clearRuntimeRange(filters: SearchFilters) {
  const next = { ...filters };
  delete next.minRuntimeMinutes;
  delete next.maxRuntimeMinutes;
  return next;
}

export function describeRuntimeRange(filters: RuntimeRange) {
  const min = filters.minRuntimeMinutes;
  const max = filters.maxRuntimeMinutes;
  if (min && max && min > max) return "no matching duration";
  if (min && max) return `${min}-${max} min`;
  if (max) return `${max} min max`;
  if (min) return `at least ${min} min`;
  return "any length";
}

function matchRuntimeRanges(normalized: string): RuntimeRange[] {
  const rangePattern = new RegExp(`\\b(?:between|from)?\\s*${amountPattern}\\s*${unitPattern}?\\s*(?:-|to|and)\\s*${amountPattern}\\s*${unitPattern}\\b`, "g");
  return [...normalized.matchAll(rangePattern)].flatMap((match) => {
    const first = parseRuntimeAmount(match[1], match[2] || match[4]);
    const second = parseRuntimeAmount(match[3], match[4]);
    return first && second ? [{ minRuntimeMinutes: Math.min(first, second), maxRuntimeMinutes: Math.max(first, second) }] : [];
  });
}

function parseRuntimeAmount(amount: string | undefined, unit: string | undefined) {
  if (!amount || !unit) return undefined;
  const numeric = Number(amount);
  const value = Number.isFinite(numeric) ? numeric : numberWords[amount];
  if (!value) return undefined;
  return unit.startsWith("h") ? value * 60 : value;
}

function normalizeRuntimeText(value: string) {
  return maskQuotedTitles(value)
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\bfeel good\b/g, "feel-good")
    .replace(/\btwo hours?\b/g, "2 hours")
    .replace(/\b(?:one|an) hour\b/g, "1 hour")
    .replace(/\btwenty five\b/g, "twenty-five")
    .replace(/\b(hours?) and a half\b/g, "$1 30 minutes")
    .replace(compoundDuration, (span, hours: string, minutes: string, index: number, text: string) => {
      // "Between one hour and 90 minutes" is a range, not a single duration.
      if (/\bbetween\s+$/.test(text.slice(0, index))) return span;
      const whole = parseRuntimeAmount(hours, "h");
      const extra = parseRuntimeAmount(minutes, "m");
      return whole && extra ? `${whole + extra} minutes` : span;
    });
}
