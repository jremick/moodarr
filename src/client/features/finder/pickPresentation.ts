import type { ItemSummary } from "../../../shared/types";
import { cleanFitExplanation } from "./finderModel";

export function pickMetadata(item: ItemSummary): string {
  const fields = [item.mediaType === "movie" ? "Movie" : "Series"];
  if (item.year) fields.push(String(item.year));
  // A series runtime may cover a single episode or many. The catalog doesn't specify its scope.
  const minutes = item.runtimeMinutes;
  if (item.mediaType === "movie" && minutes && minutes > 0) {
    const hours = Math.floor(minutes / 60);
    fields.push(hours ? `${hours}h ${String(minutes % 60).padStart(2, "0")}m` : `${minutes}m`);
  }
  return fields.join(" · ");
}

const genreAngles: Record<string, string> = {
  mystery: "A hint of mystery",
  romance: "For a little romance",
  comedy: "For a laugh",
  fantasy: "A touch of fantasy",
  adventure: "For an adventure",
  animation: "An animated pick",
  documentary: "A documentary",
  thriller: "For some suspense",
  family: "A family pick",
  crime: "A crime story",
  "science fiction": "A sci-fi pick"
};

export function pickAngle(item: ItemSummary, leadItem?: ItemSummary): string | undefined {
  const leadGenres = new Set(leadItem?.genres.map((genre) => genre.toLowerCase()));
  const genres = item.genres.map((genre) => genre.toLowerCase());
  const distinct = genres.find((genre) => !leadGenres.has(genre) && Object.hasOwn(genreAngles, genre));
  if (distinct) return genreAngles[distinct];
  if (leadItem && item.mediaType !== leadItem.mediaType) return item.mediaType === "tv" ? "A series instead" : "A movie instead";
  if (leadItem?.mediaType === "movie" && item.mediaType === "movie" && item.runtimeMinutes && leadItem.runtimeMinutes
    && item.runtimeMinutes < leadItem.runtimeMinutes) return "A shorter watch";
  return item.genres.slice(0, 2).join(" · ") || undefined;
}

const sentences = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("en", { granularity: "sentence" }) : null;

export function pickReason(item: ItemSummary) {
  const explanation = cleanFitExplanation(item);
  const source = explanation || item.summary?.trim() || item.genres.slice(0, 3).join(" · ") || "";
  if (!sentences) return { brief: source, full: "" };
  // Keep the engine's opening sentence intact, including common initials and abbreviations.
  let brief = "";
  for (const { segment } of sentences.segment(source)) {
    brief += segment;
    if (!/\b(?:[a-z]|mr|mrs|ms|dr|prof|st|jr|sr)\.\s*$/i.test(brief)) break;
  }
  brief = brief.trim();
  return { brief, full: explanation && explanation !== brief ? explanation : "" };
}
