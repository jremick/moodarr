import { describeRuntimeRange, parseMediaConstraints } from "../shared/runtime";
import { requestAttemptDirective } from "../shared/requestAttemptIntent";
import { maxSearchResultLimit as sharedMaxSearchResultLimit } from "../shared/types";
import type { SearchFilters, WatchContext, WatchContextSource } from "../shared/types";
import { inferWatchContext } from "../shared/watchContext";

export const maxSearchQueryLength = 2000;
export const maxSearchResultLimit = sharedMaxSearchResultLimit;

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
  fifteen: 15,
  twenty: 20,
  "twenty-five": 25,
  thirty: 30,
  forty: 40,
  fifty: 50
};

type AvailabilityScope = "plex" | "plex-seerr" | "verified-requestable";

export interface ChatCriteria {
  query: string;
  filters: SearchFilters;
  resultLimit: number;
  watchContext: WatchContext;
  /**
   * "explicit" when watchContext is the For Me / Together mode the user picked; "inferred" when it was read
   * from wording (this prompt or an earlier one). Omitted means explicit, as for other API callers.
   */
  watchContextSource?: WatchContextSource;
  applied: string[];
}

export function deriveChatCriteria(
  prompt: string,
  currentFilters: SearchFilters,
  currentLimit: number,
  currentContext: WatchContext,
  currentContextPicked = false
): ChatCriteria {
  const normalized = normalizeText(prompt);
  const filters: SearchFilters = {
    ...currentFilters,
    mediaTypes: currentFilters.mediaTypes ? [...currentFilters.mediaTypes] : undefined,
    genres: currentFilters.genres ? [...currentFilters.genres] : undefined,
    excludedGenres: currentFilters.excludedGenres ? [...currentFilters.excludedGenres] : undefined,
    availability: currentFilters.availability ? [...currentFilters.availability] : undefined,
    requestStatus: currentFilters.requestStatus ? [...currentFilters.requestStatus] : undefined
  };
  const applied: string[] = [];
  let resultLimit = currentLimit;
  let watchContext = currentContext;
  let watchContextSource: WatchContextSource = currentContextPicked ? "explicit" : "inferred";
  const requestAttempt = requestAttemptDirective(prompt);

  // Saved conversations replay the same sequence of refinements as live chat.
  let formatLabel: string | undefined;
  let runtimeLabel: string | undefined;
  for (const segment of normalized.split(/\bfollow-up refinement:\s*/i)) {
    const { mediaTypes, runtime, clearRuntime } = parseMediaConstraints(segment, filters.mediaTypes);
    if (mediaTypes) {
      filters.mediaTypes = mediaTypes;
      formatLabel = mediaTypes.length === 2 ? "movies and TV" : mediaTypes[0] === "movie" ? "movies" : "TV series";
    }
    if (runtime || clearRuntime) {
      delete filters.minRuntimeMinutes;
      delete filters.maxRuntimeMinutes;
      if (runtime) Object.assign(filters, runtime);
      runtimeLabel = runtime ? describeRuntimeRange(runtime) : "any runtime";
    }
  }
  if (formatLabel) applied.push(formatLabel);
  if (runtimeLabel) applied.push(runtimeLabel);

  const availability = extractAvailability(normalized);
  if (requestAttempt === "attempt") {
    filters.availability = ["not_in_plex_requestable", "unavailable"];
    applied.push("verified and unchecked request options");
  } else if (availability === "plex") {
    filters.availability = ["available_in_plex"];
    applied.push("in Plex");
  } else if (availability === "verified-requestable") {
    filters.availability = ["not_in_plex_requestable"];
    applied.push("verified requestable options");
  } else if (availability === "plex-seerr") {
    delete filters.availability;
    applied.push("Plex and Seerr states");
  } else if (/\b(any availability|all availability|include everything|clear availability)\b/.test(normalized)) {
    delete filters.availability;
    applied.push("Plex and Seerr states");
  } else if (requestAttempt === "non_attempt" && filters.availability?.includes("unavailable")) {
    delete filters.availability;
    applied.push("no unchecked request attempts");
  }

  if (/\b(any genre|no genre|clear genre|any style|no style|clear style)\b/.test(normalized)) {
    delete filters.genres;
    delete filters.excludedGenres;
    applied.push("any style");
  }

  const excludedGenres = extractExcludedGenres(normalized);
  if (excludedGenres.length) {
    filters.excludedGenres = [...new Set([...(filters.excludedGenres ?? []), ...excludedGenres])];
    filters.genres = filters.genres?.filter((genre) => !filters.excludedGenres?.some((excluded) => excluded.toLowerCase() === genre.toLowerCase()));
    applied.push(`not ${excludedGenres.map((genre) => genre.toLowerCase()).join(", ")}`);
  }

  const limit = extractResultLimit(normalized);
  if (limit) {
    resultLimit = limit;
    applied.push(`${limit} results`);
  }

  const context = extractWatchContext(normalized);
  // A picked mode always wins, so wording is applied only when nothing is picked.
  if (context && !currentContextPicked) {
    watchContextSource = "inferred";
    watchContext = context;
    applied.push(context === "group" ? "watching together" : "for me");
  }

  return { query: prompt, filters, resultLimit, watchContext, watchContextSource, applied };
}

/**
 * The watch-context fields for /api/search. A picked mode is sent as explicit and always wins.
 * A context read from wording is sent as inferred, so the server's catalogue-title guard can still
 * keep a bare title such as "Date Night" personal.
 */
export function searchWatchContextFields(criteria: Pick<ChatCriteria, "watchContext" | "watchContextSource">) {
  return {
    watchContext: criteria.watchContext,
    watchContextSource: criteria.watchContextSource ?? ("explicit" as const)
  };
}

/**
 * The mode to show after a search. A picked mode never flips. An inferred one follows the context the
 * server applied, which may be personal for a bare catalogue title.
 */
export function settledWatchContext(
  criteria: Pick<ChatCriteria, "watchContext" | "watchContextSource">,
  appliedContext: WatchContext
): { watchContext: WatchContext; picked: boolean } {
  if ((criteria.watchContextSource ?? "explicit") === "explicit") return { watchContext: criteria.watchContext, picked: true };
  return { watchContext: appliedContext, picked: false };
}

// An omitted filter allows the server to infer it again from the original sentence.
// Use the same clear directives as a typed refinement when a viewer removes a bound.
export function withClearedControls(query: string, previous: SearchFilters, next: SearchFilters) {
  const clears: string[] = [];
  if ((previous.maxRuntimeMinutes && !next.maxRuntimeMinutes) || (previous.minRuntimeMinutes && !next.minRuntimeMinutes)) {
    clears.push("any runtime");
  }
  if (previous.mediaTypes?.length === 1 && !next.mediaTypes?.length) clears.push("movies and TV");
  if (previous.availability?.length && !next.availability?.length) clears.push("any availability");
  if (previous.excludedGenres?.length && !next.excludedGenres?.length) clears.push("any genre");
  return clears.length ? buildConversationQuery(clears.join(", "), query) : query;
}

export function buildConversationQuery(prompt: string, previousQuery: string) {
  const trimmedPrompt = prompt.trim();
  const trimmedPrevious = previousQuery.trim();
  if (trimmedPrompt.length >= maxSearchQueryLength) return trimmedPrompt.slice(0, maxSearchQueryLength);
  if (!trimmedPrevious) return trimmedPrompt;
  const suffix = `\nFollow-up refinement: ${trimmedPrompt}`;
  const previousBudget = maxSearchQueryLength - suffix.length;
  if (previousBudget <= 0) return trimmedPrompt.slice(0, maxSearchQueryLength);
  return `${trimmedPrevious.slice(0, previousBudget)}${suffix}`;
}

function extractAvailability(normalized: string): AvailabilityScope | undefined {
  if (
    !/\b(?:no|not|without)\s+(?:any\s+)?requestable\b/.test(normalized) &&
    (/\b(?:verified|known)\b.{0,40}\b(?:requestable|requests?|titles?|options?)\b/.test(normalized) || /\b(?:requestable|can request)\b/.test(normalized))
  ) return "verified-requestable";
  if (/\b(plex \+ seerr|plex and seerr|include seerr|requestable|can request|request options|don't have|dont have|not in plex|unavailable)\b/.test(normalized)) return "plex-seerr";
  if (/\b(in plex|on plex|available in plex|plex only|we have|already have|local library)\b/.test(normalized)) return "plex";
  return undefined;
}

function extractResultLimit(normalized: string) {
  const digitMatch =
    normalized.match(/\b(?:find|show|give me|return|get|top|list)\s+(\d{1,3})\b/) ??
    normalized.match(/\b(\d{1,3})\s+(?:movies?|films?|shows?|series|options|results|recommendations|picks)\b/);
  if (digitMatch) return clampResultLimit(Number(digitMatch[1]));

  const wordMatch =
    normalized.match(/\b(?:find|show|give me|return|get|top|list)\s+([a-z]+(?:-[a-z]+)?)\b/) ??
    normalized.match(/\b([a-z]+(?:-[a-z]+)?)\s+(?:movies?|films?|shows?|series|options|results|recommendations|picks)\b/);
  if (wordMatch) return clampResultLimit(parseNumber(wordMatch[1]));
  return undefined;
}

function extractWatchContext(normalized: string): WatchContext | undefined {
  return inferWatchContext(normalized);
}

function extractExcludedGenres(normalized: string) {
  const genres: string[] = [];
  if (/\b(?:not|no|without)\s+(?:animated|animation|cartoons?|anime)\b/.test(normalized) || /\bnon[-\s]?animated\b/.test(normalized) || /\blive[-\s]?action\b/.test(normalized)) {
    genres.push("Animation");
  }
  return genres;
}

function parseNumber(value: string | undefined) {
  if (!value) return undefined;
  const numeric = Number(value);
  if (Number.isFinite(numeric)) return numeric;
  return numberWords[value];
}

function clampResultLimit(value: number | undefined) {
  if (!value || !Number.isFinite(value)) return undefined;
  return Math.max(1, Math.min(maxSearchResultLimit, Math.round(value)));
}

function normalizeText(value: string) {
  return value
    .toLowerCase()
    .replace(/\bfeel good\b/g, "feel-good")
    .replace(/\bscience fiction\b/g, "science-fiction")
    .replace(/\brom com\b/g, "rom-com")
    .replace(/\btwo hours?\b/g, "2 hours")
    .replace(/\btwenty five\b/g, "twenty-five");
}
