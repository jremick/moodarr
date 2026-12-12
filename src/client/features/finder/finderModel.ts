import { describeRuntimeRange } from "../../../shared/runtime";
import type { AdminCapability } from "../../AdminAccessGate";
import type {
  AuthSessionResponse,
  AvailabilityGroup,
  ConfigStatusResponse,
  ItemSummary,
  RefinementOption,
  SearchFilters,
  SearchRequest,
  WatchContext
} from "../../../shared/types";

export type AvailabilityScope = "plex" | "plex-seerr" | "verified-requestable" | "request-attempts";

const knownAvailabilityGroups: AvailabilityGroup[] = [
  "available_in_plex",
  "not_in_plex_requestable",
  "already_requested",
  "partially_available"
];

// The old unscoped key has no reliable owner. Never read, move or overwrite it.
const savedQueryStoragePrefix = "moodarr.savedQueries.v2.";
const maxSavedQueries = 12;

export type VoiceState = "idle" | "listening" | "unsupported";
export type RecommendationFeedback = "up" | "maybe" | "down";
export type DisplayMode = "compact" | "comfortable" | "list";
export type SearchProgressKind = "search" | "refinement";

export interface SearchProgressState {
  id: string;
  kind: SearchProgressKind;
  catalogTotal: number;
  resultLimit: number;
  requestedLimit: number;
  startedAt: number;
}

const feedbackMoodTerms = [
  "low commitment",
  "feel good",
  "cozy",
  "dark",
  "weird",
  "light",
  "funny",
  "comfort",
  "gentle",
  "warm",
  "tense",
  "intense",
  "clever",
  "romantic",
  "magical",
  "bleak",
  "whimsical"
];

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  kind?: "criteria" | "search";
  refinementOptions?: RefinementOption[];
}

export interface SavedQuery {
  id: string;
  query: string;
  createdAt: string;
}

export interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { results: ArrayLike<{ 0?: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

export function describeAppliedCriteria(filters: SearchFilters, watchContext: WatchContext) {
  const scopes: Record<AvailabilityScope, string> = { plex: "Plex only", "plex-seerr": "", "verified-requestable": "Verified requestable", "request-attempts": "Verified + unchecked" };
  const { minYear, maxYear } = filters;
  return [
    watchContext === "group" ? "Together" : undefined,
    filters.mediaTypes?.length === 1 ? (filters.mediaTypes[0] === "movie" ? "Movies" : "Series") : "Movies & series",
    filters.genres?.join(", "),
    filters.excludedGenres?.length ? `Exclude ${filters.excludedGenres.join(", ")}` : undefined,
    minYear && maxYear ? (minYear === maxYear ? minYear : `${minYear}–${maxYear}`) : minYear ? `From ${minYear}` : maxYear ? `Through ${maxYear}` : undefined,
    filters.contentRating,
    filters.minRuntimeMinutes || filters.maxRuntimeMinutes ? describeRuntimeRange(filters) : undefined,
    scopes[availabilityScopeFromFilters(filters)]
  ].filter(Boolean).join(" · ");
}

export function describeChangedCriteria(
  change: {
    filters?: SearchFilters;
    resultLimit?: number;
    watchContext?: WatchContext;
    showRatedItems?: boolean;
  },
  watchContext: WatchContext
) {
  const parts: string[] = [];
  if (change.watchContext) parts.push(watchContext === "group" ? "a better together mode" : "a more personal mode");
  if (change.resultLimit !== undefined) parts.push("the new result count");
  if (change.filters) {
    parts.push("the updated filters");
  }
  return parts;
}

export function posterMeta(item: ItemSummary) {
  const parts = [];
  if (item.year) parts.push(String(item.year));
  parts.push(item.runtimeMinutes ? `${item.runtimeMinutes} min` : "Runtime unknown");
  return parts.join(", ");
}

export function cleanFitExplanation(item: ItemSummary) {
  const titlePrefix = new RegExp(`^${escapeRegExp(item.title)}\\s*(?:-|:|is\\s+|fits\\s+because\\s+|fits\\s+|works\\s+because\\s+|works\\s+)`, "i");
  const explanation = item.matchExplanation
    .trim()
    .replace(titlePrefix, "")
    .replace(/\bThis looks like a good fit\b/gi, "This looks well matched")
    .replace(/\bgood fit because(?: of)?\b/gi, "strong match for")
    .replace(/\ba good fit\b/gi, "a strong match")
    .replace(/\s*\bIt is already available in Plex(?:\.|$)\s*/gi, " ")
    .replace(/\s*\b(?:Not in Plex yet, but it appears requestable|It is requestable, not currently available in Plex)(?:\.|$)\s*/gi, " ")
    .trim();
  return explanation.charAt(0).toUpperCase() + explanation.slice(1);
}

export function formatItemDescription(item: ItemSummary) {
  return item.summary?.trim() || "No synopsis available.";
}

export function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function trailerUrl(item: ItemSummary) {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${item.title} ${item.year ?? ""} trailer`)}`;
}

export function requestActionKind(item: ItemSummary): "verified" | "attempt" | undefined {
  if (item.plex?.available || item.catalogIdentityAmbiguous) return undefined;
  if (item.seerr?.requestable) return "verified";
  if (item.availabilityGroup === "unavailable" && item.requestAttempt?.available && item.requestAttempt.seerrAvailabilityChecked === false) return "attempt";
  return undefined;
}

export function displayedPickLabel(index: number) {
  const rank = displayedResultRank(index);
  return rank === 1 ? "Top pick" : `#${rank} pick`;
}

export function displayedPickAccessibilityLabel(index: number) {
  return `Ranked ${displayedResultRank(index)} in the recommendations`;
}

function displayedResultRank(index: number) {
  return (Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0) + 1;
}

export function filterFeedbackItems(items: ItemSummary[], feedbackByItem: Record<string, RecommendationFeedback>, showRatedItems: boolean) {
  if (showRatedItems) return items;
  const hiddenItemIds = new Set(
    Object.entries(feedbackByItem)
      .filter(([, feedback]) => feedback === "down" || feedback === "up")
      .map(([itemId]) => itemId)
  );
  if (hiddenItemIds.size === 0) return items;
  return items.filter((item) => !hiddenItemIds.has(item.id));
}

export function visibleResultsFromPool(items: ItemSummary[], feedbackByItem: Record<string, RecommendationFeedback>, showRatedItems: boolean, limit: number) {
  return filterFeedbackItems(items, feedbackByItem, showRatedItems).slice(0, limit);
}

export function markRequestCreated(items: ItemSummary[], itemId: string, requestStatus?: string | number) {
  const normalizedStatus = typeof requestStatus === "string"
    ? requestStatus.trim() || "requested"
    : typeof requestStatus === "number" && Number.isFinite(requestStatus)
      ? String(requestStatus)
      : "requested";
  return items.map((item) =>
    item.id === itemId
      ? {
          ...item,
          availabilityGroup: "already_requested" as const,
          availabilityExplanation: `Not found in Plex. Seerr request status is ${normalizedStatus}.`,
          requestAttempt: undefined,
          matchExplanation: item.matchExplanation.replace(
            /Not in Plex yet, but it appears requestable\./gi,
            "A request is now active in Seerr."
          ),
          seerr: {
            ...item.seerr,
            status: "requested" as const,
            requestStatus: normalizedStatus,
            requestable: false
          }
        }
      : item
  );
}

export function hiddenFeedbackCount(feedbackByItem: Record<string, RecommendationFeedback>, showRatedItems: boolean) {
  return showRatedItems ? 0 : Object.values(feedbackByItem).filter((feedback) => feedback === "down" || feedback === "up").length;
}

export function extractFeedbackMoodTerm(query: string) {
  const normalized = query
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!normalized) return undefined;
  return feedbackMoodTerms.find((term) => normalized.includes(term));
}

export function buildFeedbackContext(feedbackByItem: Record<string, RecommendationFeedback>, preferredExampleByItem: Record<string, boolean>, showRatedItems: boolean): NonNullable<SearchRequest["feedbackContext"]> {
  const preferredExampleItemIds = Object.entries(preferredExampleByItem)
    .filter(([, selected]) => selected)
    .map(([itemId]) => itemId);
  const moreLikeItemIds = Object.entries(feedbackByItem)
    .filter(([, feedback]) => feedback === "up")
    .map(([itemId]) => itemId);
  const maybeItemIds = Object.entries(feedbackByItem)
    .filter(([, feedback]) => feedback === "maybe")
    .map(([itemId]) => itemId);
  const lessLikeItemIds = Object.entries(feedbackByItem)
    .filter(([, feedback]) => feedback === "down")
    .map(([itemId]) => itemId);
  const hiddenItemIds = Object.entries(feedbackByItem)
    .filter(([, feedback]) => !showRatedItems && (feedback === "down" || feedback === "up"))
    .map(([itemId]) => itemId);
  return { persistence: "already_recorded", preferredExampleItemIds, moreLikeItemIds, maybeItemIds, lessLikeItemIds, hiddenItemIds, showRatedItems };
}

export function summarizeFeedbackSelection(
  feedbackByItem: Record<string, RecommendationFeedback>,
  titleByItem: Record<string, string>,
  preferredExampleByItem: Record<string, boolean>,
  preferredExampleTitleByItem: Record<string, string>,
  submittedFeedbackByItem: Record<string, RecommendationFeedback> = {},
  submittedPreferredExampleByItem: Record<string, boolean> = {}
) {
  const preferredExamples = Object.entries(preferredExampleByItem)
    .filter(([, selected]) => selected)
    .filter(([itemId]) => !submittedPreferredExampleByItem[itemId])
    .map(([itemId]) => preferredExampleTitleByItem[itemId])
    .filter((title): title is string => Boolean(title));
  const moreLike = Object.entries(feedbackByItem)
    .filter(([, feedback]) => feedback === "up")
    .filter(([itemId, feedback]) => submittedFeedbackByItem[itemId] !== feedback)
    .map(([itemId]) => titleByItem[itemId])
    .filter((title): title is string => Boolean(title));
  const lessLike = Object.entries(feedbackByItem)
    .filter(([, feedback]) => feedback === "down")
    .filter(([itemId, feedback]) => submittedFeedbackByItem[itemId] !== feedback)
    .map(([itemId]) => titleByItem[itemId])
    .filter((title): title is string => Boolean(title));
  const maybe = Object.entries(feedbackByItem)
    .filter(([, feedback]) => feedback === "maybe")
    .filter(([itemId, feedback]) => submittedFeedbackByItem[itemId] !== feedback)
    .map(([itemId]) => titleByItem[itemId])
    .filter((title): title is string => Boolean(title));
  const parts = [];
  if (preferredExamples.length) {
    parts.push(`Use ${formatList(preferredExamples)} as ${preferredExamples.length === 1 ? "a preferred example" : "preferred examples"} of the mood.`);
  }
  if (moreLike.length) parts.push(`More like ${formatList(moreLike)}.`);
  if (maybe.length) parts.push(`Maybe keep ${formatList(maybe)} as potentials.`);
  if (lessLike.length) parts.push(`Less like ${formatList(lessLike)}.`);
  return parts.join(" ");
}

export function availabilityScopeFromFilters(filters: SearchFilters): AvailabilityScope {
  if (filters.availability?.includes("unavailable")) return "request-attempts";
  if (filters.availability?.length === 1 && filters.availability[0] === "not_in_plex_requestable") return "verified-requestable";
  return filters.availability?.length === 1 && filters.availability[0] === "available_in_plex" ? "plex" : "plex-seerr";
}

export function availabilityFromScope(scope: AvailabilityScope): AvailabilityGroup[] | undefined {
  if (scope === "request-attempts") return ["not_in_plex_requestable", "unavailable"];
  if (scope === "verified-requestable") return ["not_in_plex_requestable"];
  if (scope === "plex") return ["available_in_plex"];
  return [...knownAvailabilityGroups];
}

export function savedQueryScope(
  session: AuthSessionResponse | null,
  adminCapability: AdminCapability,
  admin?: ConfigStatusResponse["admin"]
): string | null {
  if (session?.authenticated === true) {
    const user = session.user;
    // Moodarr issues a stable per-instance user ID. Display names can be shared or changed.
    return user?.enabled === true && typeof user.id === "string" && user.id.trim() ? `user:${user.id}` : null;
  }
  // Signing out of Plex must never reveal an unlocked admin's history.
  return session?.authenticated === false && session.plexAuthEnabled === false
    && adminCapability === "available" && admin?.authRequired === true && admin.autoSession === false
    ? "admin"
    : null;
}

export function loadSavedQueries(scope: string | null): SavedQuery[] {
  if (!scope) return [];
  try {
    const raw = localStorage.getItem(savedQueryStoragePrefix + scope);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, maxSavedQueries).flatMap((entry) => {
      if (!entry || typeof entry !== "object") return [];
      const query = typeof (entry as SavedQuery).query === "string" ? (entry as SavedQuery).query.trim() : "";
      if (!query) return [];
      return [
        {
          id: typeof (entry as SavedQuery).id === "string" ? (entry as SavedQuery).id : createId(),
          query,
          createdAt: typeof (entry as SavedQuery).createdAt === "string" ? (entry as SavedQuery).createdAt : new Date().toISOString()
        }
      ];
    });
  } catch {
    return [];
  }
}

export function persistSavedQueries(scope: string | null, queries: SavedQuery[]): SavedQuery[] | null {
  if (!scope) return null;
  const next = queries.slice(0, maxSavedQueries);
  try {
    localStorage.setItem(savedQueryStoragePrefix + scope, JSON.stringify(next));
    return next;
  } catch {
    return null;
  }
}

export function upsertSavedQuery(current: SavedQuery[], query: string) {
  const normalized = query.trim();
  const withoutDuplicate = current.filter((entry) => entry.query.trim() !== normalized);
  return [{ id: createId(), query: normalized, createdAt: new Date().toISOString() }, ...withoutDuplicate].slice(0, maxSavedQueries);
}

export async function copyText(value: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const element = document.createElement("textarea");
  element.value = value;
  element.setAttribute("readonly", "");
  element.style.position = "fixed";
  element.style.left = "-9999px";
  document.body.appendChild(element);
  element.select();
  try {
    if (!document.execCommand("copy")) throw new Error("Could not copy query.");
  } finally {
    document.body.removeChild(element);
  }
}

export function formatList(values: string[]) {
  if (values.length <= 1) return values[0] ?? "";
  if (values.length === 2) return `${values[0]} and ${values[1]}`;
  return `${values.slice(0, -1).join(", ")}, and ${values[values.length - 1]}`;
}

export function createId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function resultAvailabilityFocusId(itemId: string) {
  return `result-availability-${encodeURIComponent(itemId)}`;
}

export function getSpeechRecognitionConstructor() {
  if (typeof window === "undefined") return undefined;
  const speechWindow = window as Window & {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
}
