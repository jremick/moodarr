import type { ViewingIntent } from "./viewingIntent";
import type { AvailabilityGroup, MediaType, SearchFilters } from "../../shared/types";
import { parseMediaConstraints } from "../../shared/runtime";
import { createQueryCueMatcher } from "./queryCuePolarity";
import { hasRequestAttemptIntent, requestAttemptDirective } from "../../shared/requestAttemptIntent";

export interface RecommendationIntent {
  viewingIntent?: ViewingIntent;
  query: string;
  guardrailQuery?: string;
  terms: string[];
  softGenres: string[];
  moods: string[];
  referenceTitle?: string;
  hardFilters: SearchFilters;
  wantsBetter: boolean;
  wantsRequestOptions: boolean;
  wantsRequestAttempt: boolean;
}

const genreTerms: Record<string, string> = {
  action: "Action",
  adventure: "Adventure",
  animated: "Animation",
  animation: "Animation",
  comedy: "Comedy",
  funny: "Comedy",
  "feel-good": "Comedy",
  feelgood: "Comedy",
  documentary: "Documentary",
  drama: "Drama",
  family: "Family",
  fantasy: "Fantasy",
  horror: "Horror",
  anime: "Animation",
  mystery: "Mystery",
  crime: "Crime",
  music: "Music",
  musical: "Music",
  romance: "Romance",
  romantic: "Romance",
  sport: "Sports",
  sports: "Sports",
  "sci-fi": "Science Fiction",
  scifi: "Science Fiction",
  thriller: "Thriller"
};

const negatedGenrePatterns: Array<{ genre: string; patterns: RegExp[]; terms: string[] }> = [
  negatedGenre("Action", ["action"]),
  negatedGenre("Adventure", ["adventure"]),
  {
    genre: "Animation",
    patterns: [
      /\b(?:not|no|without)\s+(?:animated|animation|cartoons?|anime)\b/,
      /\b(?:not|no|without)\s+(?:kids?|children|childlike|babyish)\s+(?:or|and)\s+(?:animated|animation|cartoons?|anime)\b/,
      /\bnon[-\s]?animated\b/,
      /\blive[-\s]?action\b/
    ],
    terms: ["animated", "animation", "cartoon", "cartoons", "anime"]
  },
  negatedGenre("Comedy", ["comedy", "funny", "jokes?"]),
  {
    genre: "Documentary",
    patterns: [/\b(?:not|no|without|less)\s+(?:a\s+|an\s+)?(?:actual\s+|real\s+|concert\s+|music\s+|live\s+|performance\s+|feature\s+)?documentar(?:y|ies)\b/],
    terms: ["documentary", "documentaries"]
  },
  negatedGenre("Drama", ["drama"]),
  {
    genre: "Family",
    patterns: [
      /\b(?:not|no|without|less)\s+(?:a\s+|an\s+)?(?:family|kids?|children)\b/,
      /\b(?:not|no|without)\s+(?:kids?|children|childlike|babyish)\s+(?:or|and)\s+(?:animated|animation|cartoons?|anime)\b/
    ],
    terms: ["family", "kids", "children"]
  },
  negatedGenre("Fantasy", ["fantasy"]),
  {
    genre: "Horror",
    patterns: [
      /\b(?:not|no|without|less)\s+(?:horror|scary|gory|gore)\b/,
      /\bnot\s+too\s+(?:dark|scary|horror)\b/,
      /\bnot\s+dark\b/
    ],
    terms: ["horror", "scary", "gore"]
  },
  negatedGenre("Mystery", ["mystery"]),
  {
    genre: "Crime",
    patterns: [/\b(?:not|no|without|less)\s+(?:true\s+crime|crime|murder|serial\s+killer)\b/],
    terms: ["true", "crime", "murder", "serial", "killer"]
  },
  negatedGenre("Romance", ["romance", "romantic"]),
  negatedGenre("Science Fiction", ["sci-fi", "scifi", "science fiction"]),
  negatedGenre("Thriller", ["thriller"])
];

const moodTerms = new Set([
  "calm",
  "calming",
  "cozy",
  "feel-good",
  "feelgood",
  "funny",
  "gentle",
  "light",
  "spooky",
  "upbeat",
  "warm",
  "weird",
  "witty",
  "short",
  "clever",
  "comfort",
  "easy",
  "quick",
  "quiet",
  "background",
  "low-commitment",
  "dark",
  "intense",
  "suspenseful",
  "tense",
  "tonight"
]);

const simpleQueryFillers = new Set([
  "a",
  "an",
  "the",
  "some",
  "something",
  "to",
  "for",
  "watch",
  "watching",
  "tonight",
  "movie",
  "movies",
  "film",
  "films",
  "show",
  "shows",
  "series",
  "tv",
  "and",
  "or",
  "with"
]);

// These mood words also imply a runtime or attention constraint the model often
// adds and the deterministic parser does not. Keep them on the model path.
const simpleQueryExcludedMoods = new Set(["quick", "quiet", "short", "easy", "long", "low-commitment", "background"]);

export function isSimpleRecommendationQuery(query: string) {
  const normalized = query.toLowerCase().replace(/[’‘]/g, "'").replace(/,/g, " ").replace(/\s+/g, " ").trim();
  if (!normalized || normalized.length > 48) return false;
  if (/[^a-z0-9\s'-]/.test(normalized)) return false;
  const tokens = normalized.split(" ").filter(Boolean);
  if (tokens.length === 0 || tokens.length > 5) return false;
  return tokens.every((token) => {
    if (simpleQueryExcludedMoods.has(token)) return false;
    return simpleQueryFillers.has(token) || Boolean(genreTerms[token]) || moodTerms.has(token);
  });
}

const stopWords = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "like",
  "but",
  "not",
  "no",
  "without",
  "less",
  "under",
  "hours",
  "hour",
  "movie",
  "film",
  "show",
  "series",
  "tonight",
  "something",
  "start",
  "watch",
  "available",
  "request",
  "recommendations"
]);

export function parseRecommendationIntent(query: string): RecommendationIntent {
  const segments = query.split(/\bfollow-up refinement:\s*/i);
  const intent = parseSingleRecommendationIntent(query);
  if (segments.length === 1) return intent;

  let hardFilters: SearchFilters = {};
  for (const segment of segments) {
    const parsed = parseSingleRecommendationIntent(segment, hardFilters.mediaTypes).hardFilters;
    const normalized = segment.toLowerCase();
    const clearGenres = /\b(?:any|no|clear)\s+(?:genre|style)\b/.test(normalized);
    hardFilters = {
      ...hardFilters,
      ...parsed,
      excludedGenres: unique([
        ...(clearGenres ? [] : hardFilters.excludedGenres ?? []),
        ...(parsed.excludedGenres ?? [])
      ])
    };
    // A marked refinement replaces only the facet it explicitly changes.
    // Undefined own properties preserve an explicit clear through AI merging.
    if ("minRuntimeMinutes" in parsed || "maxRuntimeMinutes" in parsed) {
      hardFilters.minRuntimeMinutes = parsed.minRuntimeMinutes;
      hardFilters.maxRuntimeMinutes = parsed.maxRuntimeMinutes;
    }
    if (parsed.minYear !== undefined || parsed.maxYear !== undefined || /\b(?:any|clear|all)\s+(?:release\s+)?years?\b/.test(normalized)) {
      hardFilters.minYear = parsed.minYear;
      hardFilters.maxYear = parsed.maxYear;
    }
    if (clearGenres) hardFilters.genres = undefined;
    if (/\b(?:any availability|all availability|include everything|clear availability|plex \+ seerr|plex and seerr|include seerr)\b/.test(normalized)) {
      hardFilters.availability = undefined;
    } else if (!parsed.availability && requestAttemptDirective(segment) === "non_attempt" && hardFilters.availability?.includes("unavailable")) {
      hardFilters.availability = undefined;
    }
  }

  // Retired genre exclusions must not survive in the scorer's text guardrails.
  // Other negative language remains intact rather than being guessed away.
  const activeExcludedGenres = new Set(hardFilters.excludedGenres);
  let guardrailQuery = query;
  for (const entry of negatedGenrePatterns) {
    if (activeExcludedGenres.has(entry.genre)) continue;
    for (const pattern of entry.patterns) {
      guardrailQuery = guardrailQuery.replace(new RegExp(pattern.source, "gi"), " ");
    }
  }
  return { ...intent, hardFilters, ...(guardrailQuery !== query ? { guardrailQuery } : {}) };
}

function parseSingleRecommendationIntent(query: string, inheritedMediaTypes?: MediaType[]): RecommendationIntent {
  const normalized = query.toLowerCase();
  const wantsRequestAttempt = hasRequestAttemptIntent(query);
  const excludedGenres = extractExcludedGenres(normalized);
  const excludedTerms = new Set(negatedGenrePatterns.filter((entry) => excludedGenres.includes(entry.genre)).flatMap((entry) => entry.terms));
  const excludedFeatureTerms = extractNegatedFeatureTerms(normalized);
  if (normalized.includes("quiet") && !createQueryCueMatcher(normalized).has(/\bquiet\b/i)) excludedFeatureTerms.add("quiet");
  const terms = tokenize(query).filter((term) => !excludedTerms.has(term) && !excludedFeatureTerms.has(term));
  const hardFilters: SearchFilters = {};
  const { mediaTypes, runtime, clearRuntime } = parseMediaConstraints(normalized, inheritedMediaTypes);
  if (mediaTypes) hardFilters.mediaTypes = mediaTypes;
  if (runtime) Object.assign(hardFilters, runtime);
  if (clearRuntime) {
    hardFilters.minRuntimeMinutes = undefined;
    hardFilters.maxRuntimeMinutes = undefined;
  }
  if (excludedGenres.length) hardFilters.excludedGenres = excludedGenres;
  const availability: AvailabilityGroup[] = wantsRequestAttempt
    ? ["not_in_plex_requestable", "unavailable"]
    : extractAvailabilityGroups(normalized);
  if (availability.length) hardFilters.availability = availability;
  const yearRange = extractYearRange(normalized);
  if (yearRange) Object.assign(hardFilters, yearRange);

  return {
    query,
    terms,
    softGenres: [...new Set(terms.flatMap((term) => genreTerms[term] ?? []))].filter((genre) => !excludedGenres.includes(genre)),
    moods: terms.filter((term) => moodTerms.has(term)),
    referenceTitle: extractReferenceTitle(query),
    hardFilters,
    wantsBetter: /\bbetter\b/.test(normalized),
    wantsRequestOptions:
      /\b(request|requestable|don't have|dont have|not in plex|unavailable)\b/.test(normalized) &&
      !/\b(?:no|not|without)\s+requestable\b/.test(normalized),
    wantsRequestAttempt
  };
}

export function mergeHardFilters(intentFilters: SearchFilters, explicitFilters: SearchFilters): SearchFilters {
  const excludedGenres = unique([...(intentFilters.excludedGenres ?? []), ...(explicitFilters.excludedGenres ?? [])]);
  return {
    ...intentFilters,
    ...explicitFilters,
    mediaTypes: explicitFilters.mediaTypes?.length ? explicitFilters.mediaTypes : intentFilters.mediaTypes,
    genres: explicitFilters.genres?.length ? explicitFilters.genres : undefined,
    excludedGenres: excludedGenres.length ? excludedGenres : undefined,
    availability: explicitFilters.availability?.length ? explicitFilters.availability : intentFilters.availability,
    requestStatus: explicitFilters.requestStatus?.length ? explicitFilters.requestStatus : intentFilters.requestStatus
  };
}

export function applyExplicitRequestAttemptScope(intent: RecommendationIntent, filters: SearchFilters): RecommendationIntent {
  if (!filters.availability?.includes("unavailable")) return intent;
  return {
    ...intent,
    wantsRequestAttempt: true,
    wantsRequestOptions: true
  };
}

export function tokenize(value: string) {
  return [
    ...new Set(
      value
        .toLowerCase()
        .split(/[^a-z0-9-]+/)
        .filter((term) => term.length > 2 && !stopWords.has(term))
    )
  ];
}

export function extractReferenceTitle(query: string) {
  const references = /\blike\s+(.+?)(?=[.;,\n]|\s+that\b|\s+(?:less|more)\s+like\b|\s+(?:but|under|for|with)\b|$)/gi;
  for (const match of query.matchAll(references)) {
    // The scorer rewards similarities to a reference. A "less like" example
    // belongs only in the negative feedback list.
    if (/\b(?:less|not|nothing|never|don['’]?t|doesn['’]?t|isn['’]?t)\s+$/i.test(query.slice(0, match.index))) continue;
    const title = match[1].replace(/\s+and\s+.+$/i, "").trim();
    if (title) return title;
  }
  return undefined;
}

function extractExcludedGenres(normalized: string) {
  const genres = negatedGenrePatterns.filter((entry) => entry.patterns.some((pattern) => pattern.test(normalized))).map((entry) => entry.genre);
  const trueCrimeIsDocumentaryContext =
    /\b(?:documentary|documentaries|doc|docs|nonfiction|non-fiction)\b/.test(normalized) &&
    /\b(?:not|no|without|less)\s+(?:true\s+crime|murder|serial\s+killer)\b/.test(normalized);
  const legalContext = /\b(?:legal|courtroom|court|trial|lawyer|attorney|judge|jury)\b/.test(normalized);
  return unique(
    genres.filter((genre) => {
      if (genre !== "Crime") return true;
      if (trueCrimeIsDocumentaryContext) return true;
      if (legalContext && /\b(?:not|no|without|less)\s+(?:true\s+crime)\b/.test(normalized)) return false;
      return true;
    })
  );
}

function extractAvailabilityGroups(normalized: string): AvailabilityGroup[] {
  const negatesLocalAvailability = /\bnot\s+(?:already\s+)?(?:available|in\s+plex)\b/.test(normalized);
  if (/\bavailable\s+now\b/.test(normalized) && /\b(?:request|requestable)\b/.test(normalized) && /\b(?:if|when)\b/.test(normalized)) {
    return ["available_in_plex", "not_in_plex_requestable"];
  }
  if (/\b(?:request|requestable)\b/.test(normalized) && /\b(?:not\s+already\s+available|not\s+already\s+in\s+plex|not\s+available|not\s+in\s+plex)\b/.test(normalized)) {
    return ["not_in_plex_requestable"];
  }
  if (/\b(?:can\s+request|request\s+now|requestable\s+now|request\s+it\s+now)\b/.test(normalized)) {
    return ["not_in_plex_requestable"];
  }
  if (
    /\b(?:plex\s+only|only\s+in\s+plex|already\s+in\s+plex|already\s+available|available\s+already|available\s+in\s+plex|available\s+now|available\s+locally|locally\s+available|in\s+plex)\b/.test(
      normalized
    ) &&
    !negatesLocalAvailability
  ) {
    return ["available_in_plex"];
  }
  if (/\b(?:only|just|exclusively)\s+(?:requestable|unavailable|not\s+in\s+plex)\b/.test(normalized)) {
    return ["not_in_plex_requestable"];
  }
  if (/\b(?:request|requestable)\b/.test(normalized) && /\b(?:if|when)\b.*\bnot\s+in\s+plex\b/.test(normalized)) {
    return ["available_in_plex", "not_in_plex_requestable"];
  }
  if (
    /\brequestable\b/.test(normalized) &&
    !/\b(?:no\s+requestable|not\s+requestable|options?|fallback|available\s+now|already\s+available|in\s+plex)\b/.test(normalized)
  ) {
    return ["not_in_plex_requestable"];
  }
  return [];
}

// A single inclusive release window cannot represent excluded years. Ignore
// that occurrence without discarding a separate, positive release constraint.
function isReleaseYearContext(prefix: string) {
  const context = prefix.trimEnd().replace(/\b(?:in|from|during|around|between)(?:\s+the)?$/, "").trimEnd();
  if (/\b(?:set|(?:takes?|taking)\s+place)$/.test(context)) return false;
  const qualifier = context.replace(/\b(?:released|made|produced|premiered)$/, "").trimEnd();
  return !/\b(?:no|not|never|nothing|without|avoid|exclude|excluding|except)(?:\s+(?:anything|movies?|films?|shows?|series|releases?))?$/.test(qualifier);
}

function extractYearRange(normalized: string): Pick<SearchFilters, "minYear" | "maxYear"> | undefined {
  const range: Pick<SearchFilters, "minYear" | "maxYear"> = {};
  const atLeast = (year: number) => range.minYear = Math.max(range.minYear ?? year, year);
  const atMost = (year: number) => range.maxYear = Math.min(range.maxYear ?? year, year);
  const dates = (pattern: RegExp) => [...normalized.matchAll(pattern)].filter((match) => isReleaseYearContext(normalized.slice(0, match.index)));
  if (dates(/\b(?:90s|1990s|nineties)\b/g).length) {
    atLeast(1990);
    atMost(1999);
  } else if (dates(/\b(?:80s|1980s|eighties)\b/g).length) {
    atLeast(1980);
    atMost(1989);
  }
  const currentYear = new Date().getFullYear();
  if (dates(/\b(?:recent|last\s+few\s+years)\b/g).length) atLeast(currentYear - 5);
  // A bare year can be part of a title or a story setting. Require explicit
  // release wording, a bounded interval or an unambiguous comparison.
  for (const exact of dates(/\breleased\s+in\s+((?:19|20)\d{2})\b/g)) {
    const suffix = normalized.slice(exact.index + exact[0].length);
    if (/^\s*(?:[-–—+]|(?:to|through|onwards?)\b|(?:or|and)\s+(?:newer|later|older|earlier|\d{4})\b)/.test(suffix)) continue;
    atLeast(Number(exact[1]));
    atMost(Number(exact[1]));
  }
  for (const span of dates(/\b(between\s+)?((?:19|20)\d{2})\s*(-|–|—|to|through|and)\s*((?:19|20)\d{2})\b/g)) {
    if (span[3] === "and" && !span[1]) continue;
    atLeast(Number(span[2]));
    atMost(Number(span[4]));
  }
  for (const newer of dates(/\b((?:19|20)\d{2})(?:\s+(?:(?:or|and)\s+(?:newer|later)|onwards?)\b|\+(?!\w))/g)) {
    atLeast(Number(newer[1]));
  }
  for (const older of dates(/\b((?:19|20)\d{2})\s+(?:or|and)\s+(?:older|earlier)\b/g)) {
    atMost(Number(older[1]));
  }
  for (const since of dates(/\b(since|after)\s+((?:19|20)\d{2})\b/g)) {
    atLeast(Number(since[2]) + (since[1] === "after" ? 1 : 0));
  }
  for (const before of dates(/\b(?:before|pre[-\s]?)\s*((?:19|20)\d{2})\b/g)) {
    atMost(Number(before[1]) - 1);
  }
  return Object.keys(range).length ? range : undefined;
}

function extractNegatedFeatureTerms(normalized: string) {
  const terms = new Set<string>();
  const add = (...values: string[]) => values.forEach((value) => terms.add(value));
  const hasNegated = (pattern: string) =>
    new RegExp(`\\b(?:not|no|without|less|nothing|isn'?t|isnt)\\s+(?:too\\s+|a\\s+|an\\s+)?(?:(?:${pattern})|[a-z0-9-]+\\s+(?:or|and)\\s+(?:${pattern}))\\b`).test(
      normalized
    );

  if (hasNegated("cute|saccharine|sweet")) add("cute", "saccharine", "sweet", "sugary", "adorable");
  if (hasNegated("sentimental|cheesy|cheese|inspirational|formulaic")) add("sentimental", "cheesy", "cheese", "inspirational", "formulaic");
  if (hasNegated("weddings?")) add("wedding", "weddings");
  if (hasNegated("nostalgic|nostalgia")) add("nostalgic", "nostalgia");
  if (hasNegated("scary|horror|gore|violent|violence")) add("scary", "horror", "gore", "violent", "violence");
  if (hasNegated("gory")) add("gore", "gory");
  if (hasNegated("r[-\\s]?rated|rated\\s+r")) add("r-rated", "rated r");
  if (hasNegated("true\\s+crime|crime|murder|serial\\s+killer|grim")) add("true crime", "crime", "murder", "serial killer", "grim");
  if (hasNegated("concert\\s+(?:doc|documentar(?:y|ies))|concert|live|performance\\s+special|special|docs?|documentar(?:y|ies)")) {
    add("concert", "live", "performance special", "special", "doc", "documentary");
  }
  if (hasNegated("sex|sexual|nudity|drugs|adult")) add("sex", "sexual", "nudity", "drugs", "adult");
  if (hasNegated("subtitles?|subtitled|foreign[-\\s]?language")) add("subtitles", "subtitled", "foreign language");
  if (hasNegated("teen\\s+beach|teens?|teen")) add("teen", "teen beach", "teen film", "teen sitcom", "high school", "coming of age");
  if (hasNegated("kids?|children")) add("kids", "children");
  if (hasNegated("childish|childlike|babyish")) add("childish", "childlike", "babyish", "cute", "adorable");
  if (hasNegated("dense|homework")) add("dense", "homework", "attention heavy", "meditative");
  if (hasNegated("loud")) add("loud", "battle", "battles", "explosions", "spectacle");
  if (hasNegated("intense|intensity")) add("intense", "intensity");
  if (hasNegated("surreal|alienating|exhausting")) add("surreal", "alienating", "exhausting");
  if (hasNegated("bleak|depressing|miserable")) add("bleak", "depressing", "miserable");
  if (hasNegated("comedy|funny|jokes?|silly")) add("comedy", "funny", "jokes", "silly");
  if (hasNegated("action|battles?|explosions?|spectacle")) add("action", "battle", "battles", "explosions", "spectacle");
  if (hasNegated("slow[-\\s]?burn|slow")) add("slow", "burn");
  if (hasNegated("romance|romantic")) add("romance", "romantic");
  if (hasNegated("(?:another\\s+)?sitcoms?|comedy\\s+series")) add("sitcom", "comedy television");
  if (hasNegated("politics|political")) add("politics", "political");
  if (hasNegated("war|military|battle")) add("war", "military", "battle");
  if (hasNegated("illness|sickness|cancer|hospital")) add("illness", "sickness", "cancer", "hospital");
  if (hasNegated("death|dying|grief|dead")) add("death", "dying", "grief", "dead");
  return terms;
}

function negatedGenre(genre: string, terms: string[]) {
  const termPattern = terms.join("|");
  return {
    genre,
    patterns: [new RegExp(`\\b(?:not|no|without|less)\\s+(?:${termPattern})\\b`), new RegExp(`\\bnot\\s+too\\s+(?:${termPattern})\\b`)],
    terms: terms.map((term) => term.replace(/[?]/g, ""))
  };
}

function unique(values: string[]) {
  return [...new Set(values.filter(Boolean))];
}

/** Correct only provably degree-derived genre exclusions in the signed-intent
 * arm. UI-supplied exclusions and every unrelated hard constraint are retained.
 */
export function relaxDegreeGenreFilters(query: string, filters: SearchFilters, explicit: SearchFilters): SearchFilters {
  if (!filters.excludedGenres?.length) return filters;
  const normalized = query.toLowerCase();
  const explicitGenres = new Set((explicit.excludedGenres ?? []).map((genre) => genre.toLowerCase()));
  const excludedGenres = filters.excludedGenres.filter((genre) => {
    if (explicitGenres.has(genre.toLowerCase())) return true;
    const entry = negatedGenrePatterns.find((value) => value.genre === genre);
    const matches = entry?.patterns.flatMap((pattern) => [...normalized.matchAll(new RegExp(pattern.source, "gi"))]) ?? [];
    // No matching parser evidence is not permission to relax a resolved filter.
    return !matches.length || matches.some((match) => !/\b(?:less|not\s+(?:too|very|overly|excessively))\b/i.test(match[0]));
  });
  return { ...filters, excludedGenres: excludedGenres.length ? excludedGenres : undefined };
}
