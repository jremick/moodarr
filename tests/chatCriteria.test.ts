import { describe, expect, it } from "vitest";
import { buildConversationQuery, deriveChatCriteria, withClearedControls } from "../src/client/chatCriteria";
import { parseRecommendationIntent } from "../src/server/recommendation/intent";
import { describeRuntimeRange } from "../src/shared/runtime";

describe("chat and deterministic search agree on format and duration", () => {
  it("keeps cleared controls from reappearing when the original prompt is replayed", () => {
    const original = "a movie under 90 minutes on Plex";
    const previous = deriveChatCriteria(original, {}, 50, "solo").filters;
    expect(withClearedControls(original, previous, previous)).toBe(original);
    const relaxed = withClearedControls(original, previous, { mediaTypes: ["movie"] });
    const parsed = parseRecommendationIntent(relaxed).hardFilters;
    expect(parsed.maxRuntimeMinutes).toBeUndefined();
    expect(parsed.availability).toBeUndefined();
    expect(parsed.mediaTypes).toEqual(["movie"]);
    expect(parseRecommendationIntent(withClearedControls(original, previous, {})).hardFilters.mediaTypes).toEqual(["movie", "tv"]);
  });

  it.each([
    ["No movies, a comedy", ["tv"]],
    ["A comedy, no movies", ["tv"]],
    ["No TV, a light romance", ["movie"]],
    ["A comedy, no TV", ["movie"]],
    ["No TV shows please; comedy", ["movie"]],
    ["a comedy but not a movie", ["tv"]],
    ["no movies I’ve seen", undefined],
    ["no shows with long episodes", undefined],
    ["no animated series", undefined],
    ["no TV-MA shows", ["tv"]],
    ["a TV series without movies I've seen", ["tv"]],
    ["movies but no movies I’ve seen", ["movie"]],
    ["a comedy under 90 minutes", ["movie"]],
    ["find “No TV, Please”", undefined],
    ['"No Movies"', undefined],
    ["films like 'The TV Series'", ["movie"]]
  ])("respects the scope of a format cue in %s", (query, expected) => {
    expect(deriveChatCriteria(query, {}, 50, "solo").filters.mediaTypes).toEqual(expected);
    expect(parseRecommendationIntent(query).hardFilters.mediaTypes).toEqual(expected);
  });

  it.each([
    ["under 90 minutes", undefined, 89, "89 min max"],
    ["less than 90 minutes", undefined, 89, "89 min max"],
    ["shorter than 1.5 hours", undefined, 89, "89 min max"],
    ["under 2 hours 15 minutes", undefined, 134, "134 min max"],
    ["no longer than one hour and thirty minutes", undefined, 90, "90 min max"],
    ["less than an hour and a half", undefined, 89, "89 min max"],
    ["under 89.5 minutes", undefined, 89, "89 min max"],
    ["up to 90 minutes", undefined, 90, "90 min max"],
    ["at most 90 minutes", undefined, 90, "90 min max"],
    ["no longer than 90 minutes", undefined, 90, "90 min max"],
    ["not longer than 90 minutes", undefined, 90, "90 min max"],
    ["no shorter than 90 minutes", 90, undefined, "at least 90 min"],
    ["at least 90 minutes", 90, undefined, "at least 90 min"],
    ["longer than 90 minutes", 91, undefined, "at least 91 min"],
    ["over 90 minutes", 91, undefined, "at least 91 min"],
    ["90 minutes or more", 90, undefined, "at least 90 min"],
    ["over 80 minutes and less than 90 minutes", 81, 89, "81-89 min"],
    ["between 1 hour and 90 minutes", 60, 90, "60-90 min"],
    ["between 80 and 90 minutes", 80, 90, "80-90 min"]
  ])("displays and enforces the same whole-minute limits for %s", (duration, min, max, label) => {
    const query = "a comedy movie " + duration;
    const criteria = deriveChatCriteria(query, {}, 50, "solo");
    const { hardFilters } = parseRecommendationIntent(query);
    for (const filters of [criteria.filters, hardFilters]) {
      expect(filters.minRuntimeMinutes).toBe(min);
      expect(filters.maxRuntimeMinutes).toBe(max);
      expect(describeRuntimeRange(filters)).toBe(label);
    }
    expect(criteria.applied).toContain(label);
  });

  it("keeps a quoted title intact and applies only surrounding instructions", () => {
    const query = 'TV series like "Under 90 Minutes", up to two hours';
    const criteria = deriveChatCriteria(query, {}, 50, "solo");
    expect(criteria.query).toBe(query);
    expect(criteria.filters).toMatchObject({ mediaTypes: ["tv"], maxRuntimeMinutes: 120 });
    expect(parseRecommendationIntent(query).hardFilters).toEqual({ mediaTypes: ["tv"], maxRuntimeMinutes: 120 });
  });

  it("represents an impossible duration without silently dropping the cap", () => {
    const { filters } = deriveChatCriteria("comedy under one minute", {}, 50, "solo");
    expect(filters.maxRuntimeMinutes).toBeGreaterThan(0);
    expect(filters.minRuntimeMinutes).toBeGreaterThan(filters.maxRuntimeMinutes!);
    expect(describeRuntimeRange(filters)).toBe("no matching duration");
  });

  it("replays format switches and runtime replacements without turning a qualified exclusion into a switch", () => {
    const first = deriveChatCriteria("no movies, a comedy under 45 minutes", {}, 50, "solo");
    const next = deriveChatCriteria("no shows I've seen", first.filters, 50, "solo");
    expect(next.filters).toMatchObject({ mediaTypes: ["tv"], maxRuntimeMinutes: 44 });
    const query = buildConversationQuery("actually no TV, up to 90 minutes", buildConversationQuery(next.query, first.query));
    for (const filters of [deriveChatCriteria(query, {}, 50, "solo").filters, parseRecommendationIntent(query).hardFilters]) {
      expect(filters).toMatchObject({ mediaTypes: ["movie"], maxRuntimeMinutes: 90 });
    }
  });
});
