import type { ItemDetail } from "../../shared/types";
import type { DeterministicScoreComputationTrace } from "./scoring";
import { stripCreditBoilerplate } from "./features";
import { createContentCueMatcher, literalCuePattern } from "./queryCuePolarity";

export interface ExperienceSignal { moodTerms: string[]; toneTerms: string[]; watchabilityTerms: string[] }
const normalize = (value: string) => value.toLowerCase().replace(/[-_\s]+/g, " ").trim();
/** Missing experiential evidence is unknown, not a reason to maximise diversity. */
export function experientialSimilarity(left: ExperienceSignal | undefined, right: ExperienceSignal | undefined, structural: number) {
  if (!left || !right) return structural;
  const keys = (value: ExperienceSignal) => new Set([
    ...value.moodTerms.map((term) => `mood:${normalize(term)}`),
    ...value.toneTerms.map((term) => `tone:${normalize(term)}`),
    ...value.watchabilityTerms.filter((term) => !/^(?:in[- ]plex|requestable|shared[- ]screen|group[- ]friendly)$/i.test(term)).map((term) => `watch:${normalize(term)}`)
  ].slice(0, 96));
  const a = keys(left); const b = keys(right);
  if (!a.size || !b.size) return structural;
  const overlap = [...a].filter((value) => b.has(value)).length;
  const similarity = overlap / (a.size + b.size - overlap);
  return 0.7 * similarity + 0.3 * structural;
}
const labels: Record<string, string> = {
  query: "textual relevance", semantic: "semantic similarity", mood: "mood-related relevance", reference: "reference-title similarity",
  taste: "viewing-context fit", preference: "learned preferences", feedback: "example feedback", quality: "stored ratings", friction: "viewing-friction fit"
};
/** Explains actual weighted contributions, not a calibrated probability or causal lift. */
export function contributionExplanation(item: ItemDetail, trace: DeterministicScoreComputationTrace) {
  if (!item.summary?.trim()) return "This ranking relies on limited stored metadata; the viewing experience is uncertain.";
  const contributions = trace.buckets.filter((bucket) => labels[bucket.bucket] && bucket.value >= 60 && bucket.contribution > 0)
    .sort((a, b) => b.contribution - a.contribution || a.bucket.localeCompare(b.bucket)).slice(0, 2);
  const factors = contributions.map((bucket) => labels[bucket.bucket]);
  const first = factors.length ? `The strongest supported scoring signals are ${factors.join(" and ")}.` : "The available metadata gives limited evidence of a close mood match.";
  const availability = item.availabilityGroup === "available_in_plex" ? " It is available in Plex."
    : item.availabilityGroup === "not_in_plex_requestable" ? " It is requestable, not currently available in Plex." : "";
  return first + availability;
}

const storySubjects = new Map([
  ["time travel", "time travel"], ["small town", "a small town"], ["found family", "a found family"],
  ["friendship", "friendship"], ["rivalry", "a rivalry"], ["reunion", "a reunion"],
  ["road trip", "a road trip"], ["quest", "a quest"], ["heist", "a heist"], ["caper", "a caper"],
  ["detective", "a detective"], ["investigation", "an investigation"], ["murder", "a murder"],
  ["pirates", "pirates"], ["witches", "witches"], ["dragons", "dragons"], ["folklore", "folklore"],
  ["survival", "survival"], ["expedition", "an expedition"], ["journey", "a journey"],
  ["competition", "a competition"], ["rescue", "a rescue"], ["revenge", "revenge"],
  ["conspiracy", "a conspiracy"], ["betrayal", "betrayal"], ["redemption", "redemption"]
]);
const subjectPattern = new RegExp("\\b(?:" + [...storySubjects.keys()].join("|") + ")\\b", "gi");
const tonePattern = /\b(?:warm|witty|playful|cozy|cosy|gritty|gentle|tense|suspenseful|bleak|whimsical|breezy|unflinching|light[- ]?hearted|heartwarming|surreal|offbeat|deadpan|melancholy|tender|uplifting)\b/gi;

/** Keep the lead self-contained for the shortlist. Use only bounded, affirmative
 * synopsis cues rather than quoting untrusted text or inferring a story from its title. */
export function catalogueExplanation(item: ItemDetail, reasons: string[], requestedGenres: string[]) {
  const summary = stripCreditBoilerplate(item.summary ?? "").toLowerCase();
  const cues = createContentCueMatcher(summary);
  const firstCue = (pattern: RegExp) => {
    for (const match of summary.matchAll(pattern)) {
      if (cues.has(literalCuePattern(match[0])!)) return match[0];
    }
  };
  const subject = storySubjects.get(firstCue(subjectPattern) ?? "");
  const tone = firstCue(tonePattern);
  const genres = item.genres.filter((genre) => /^[\p{L} &-]{1,32}$/u.test(genre));
  const genre = genres.find((genre) => requestedGenres.some((requested) => requested.toLowerCase() === genre.toLowerCase())) ?? genres[0];
  const format = item.mediaType === "movie" ? "film" : "series";
  const kind = genre && /^(?:adventure|comedy|documentary|drama|fantasy|mystery|romance|thriller|western)$/i.test(genre)
    ? genre.toLowerCase()
    : [genre?.toLowerCase(), format].filter(Boolean).join(" ");
  const description = [tone, kind].filter(Boolean).join(" ");
  const article = /^[aeiou]/i.test(description) ? "An" : "A";
  const name = (names: string[]) => names.find((value) => /^[\p{L}\p{M}'’ -]{2,38}$/u.test(value));
  const director = name(item.directors);
  const performer = name(item.cast);
  const lead = article + " " + description + (subject ? " featuring " + subject : director ? " directed by " + director : performer ? " with " + performer : "") + ".";
  const secondaryGenre = genres.find((value) => value !== genre);
  const detail = reasons.some((reason) => reason.startsWith("title fit for ")) ? "A direct title match."
    : !summary ? "Story details are limited."
    : subject && director ? "Directed by " + director + "."
    : performer && (subject || director) ? "Featuring " + performer + "."
    : secondaryGenre ? "Also listed under " + secondaryGenre.toLowerCase() + "."
    : item.year ? "Released in " + item.year + "."
    : "The synopsis gives more context.";
  return [lead, detail, viewingNote(item)].join(" ");
}

function viewingNote(item: ItemDetail) {
  switch (item.availabilityGroup) {
    case "not_in_plex_requestable": return "Not in Plex yet, but it appears requestable.";
    case "already_requested": return "There is already a request in Seerr.";
    case "partially_available": return "Check which parts are in Plex.";
    case "unavailable": return "Availability is unconfirmed.";
  }
  if (item.mediaType === "tv") return "Total series length is unknown.";
  if (!item.runtimeMinutes) return "Length is unknown.";
  if (item.runtimeMinutes <= 90) return "It fits within an hour and a half.";
  return item.runtimeMinutes <= 120 ? "It fits within two hours." : "Allow more than two hours.";
}
