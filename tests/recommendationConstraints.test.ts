import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { createDatabase } from "../src/server/db/database";
import { MediaRepository, type IngestMediaRecord } from "../src/server/db/mediaRepository";
import { RecommendationEngine } from "../src/server/recommendation/engine";
import { parseRecommendationIntent } from "../src/server/recommendation/intent";
import { scoreLibraryCandidates } from "../src/server/recommendation/scoring";
import { NoopRanker } from "../src/server/ai/ranker";
import type { BriefParser } from "../src/server/ai/briefParser";
import type { QueryOptimizer } from "../src/server/ai/queryOptimizer";
import type { SeerrClient } from "../src/server/integrations/seerrClient";
import { extractRuntimeRange } from "../src/shared/runtime";
import { buildConversationQuery, deriveChatCriteria } from "../src/client/chatCriteria";
import { buildRecommendationBrief } from "../src/server/recommendation/brief";

const databases: DatabaseSync[] = [];

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("Constraint tests must remain offline."); }));
});

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
  vi.unstubAllGlobals();
});

function record(title: string, overrides: Partial<IngestMediaRecord> = {}): IngestMediaRecord {
  return {
    title,
    mediaType: "movie",
    year: 2018,
    runtimeMinutes: 80,
    summary: "A gentle comedy about friendship.",
    genres: ["Comedy"],
    cast: [],
    directors: [],
    ratings: {},
    externalIds: {},
    plex: { ratingKey: title, guid: `test:${title}`, libraryTitle: "Test", libraryType: "movie", available: true },
    ...overrides
  };
}

function engineFor(records: IngestMediaRecord[], queryOptimizer?: QueryOptimizer, briefParser?: BriefParser) {
  const db = createDatabase(":memory:");
  databases.push(db);
  const repository = new MediaRepository(db);
  repository.upsertMany(records);
  const seerr = {
    allowsDescriptiveContent: () => false,
    search: vi.fn(async () => { throw new Error("Constraint tests must not search Seerr."); })
  } as unknown as SeerrClient;
  return {
    repository,
    engine: new RecommendationEngine(repository, seerr, new NoopRanker(), undefined, briefParser, undefined, queryOptimizer)
  };
}

describe("authoritative constraint parsing", () => {
  it.each([
    ["TV series, not a movie", ["tv"]],
    ["movie, not a show", ["movie"]],
    ["movies, no animated series", ["movie"]],
    ["no TV", ["movie"]],
    ["no movies", ["tv"]],
    ["no movies I've already seen", undefined],
    ["movies or shows", ["movie", "tv"]],
    ["movie rated TV-PG", ["movie"]],
    ["one episode before bed", ["tv"]],
    ["short show", ["tv"]],
    ["only show requestable options", undefined]
  ])("agrees on media type in the chat client and the server for %s", (query, expected) => {
    expect(deriveChatCriteria(query, {}, 10, "solo").filters.mediaTypes).toEqual(expected);
    expect(parseRecommendationIntent(query).hardFilters.mediaTypes).toEqual(expected);
  });

  it("does not repurpose a negative example as a positive comparison", () => {
    const query = "Less like Midnight Road; more like Quiet River";
    const intent = parseRecommendationIntent(query);
    const brief = buildRecommendationBrief({ query }, intent, intent.hardFilters, "solo", 10);
    expect(brief.softSignals.referenceTitle).toBe("Quiet River");
    expect(brief.feedback.lessLikeTitles).toEqual(["Midnight Road"]);
    expect(brief.feedback.moreLikeTitles).toEqual(["Quiet River"]);
    expect(parseRecommendationIntent("less like Midnight Road").referenceTitle).toBeUndefined();
    expect(parseRecommendationIntent("nothing like Midnight Road").referenceTitle).toBeUndefined();
    const mixed = parseRecommendationIntent("More like Quiet River. Less like Midnight Road.");
    expect(buildRecommendationBrief({ query: mixed.query }, mixed, mixed.hardFilters, "solo", 10).feedback).toMatchObject({
      moreLikeTitles: ["Quiet River"], lessLikeTitles: ["Midnight Road"]
    });
  });

  it.each([
    ["over 120 minutes and under 90 minutes", { minRuntimeMinutes: 121, maxRuntimeMinutes: 89 }],
    ["under two hours and under 90 minutes", { maxRuntimeMinutes: 89 }],
    ["no more than 90 minutes", { maxRuntimeMinutes: 90 }],
    ["no less than 90 minutes", { minRuntimeMinutes: 90 }],
    ["between 95 and 110 minutes, under 100 minutes", { minRuntimeMinutes: 95, maxRuntimeMinutes: 99 }],
    ["90 minutes maximum", { maxRuntimeMinutes: 90 }]
  ])("intersects explicit runtime bounds in %s", (query, expected) => {
    expect(extractRuntimeRange(query)).toEqual(expected);
  });

  it("retains contradictory year bounds and the strictest repeated bound", () => {
    expect(parseRecommendationIntent("movie since 2020 and before 2010").hardFilters).toMatchObject({ minYear: 2020, maxYear: 2009 });
    expect(parseRecommendationIntent("movie since 2000 and after 2010").hardFilters.minYear).toBe(2011);
  });

  it.each([
    ["2020+ comedy", { minYear: 2020 }],
    ["comedy from 2000 onward", { minYear: 2000 }],
    ["comedies between 1995 and 2003, after 2000", { minYear: 2001, maxYear: 2003 }],
    ["films from 2002 through 2010, before 2009", { minYear: 2002, maxYear: 2008 }],
    ["films released in 2001", { minYear: 2001, maxYear: 2001 }],
    ["2010–2019", { minYear: 2010, maxYear: 2019 }],
    ["2010 or older", { maxYear: 2010 }]
  ])("intersects explicit release windows in %s", (query, expected) => {
    expect(parseRecommendationIntent(query).hardFilters).toMatchObject(expected);
  });

  it.each(["2001: A Space Odyssey", "a drama set in 1995", "look up 2001 and 2012"])("leaves isolated title or story years alone in %s", (query) => {
    expect(parseRecommendationIntent(query).hardFilters).toEqual({});
  });

  it.each([
    ["released in 2005 or later", { minYear: 2005 }],
    ["released in 2005 or earlier", { maxYear: 2005 }],
    ["released in 2005–2010", { minYear: 2005, maxYear: 2010 }],
    ["not released in 2005", {}]
  ])("does not collapse a non-exact release date into one year in %s", (query, expected) => {
    expect(parseRecommendationIntent(query).hardFilters).toEqual(expected);
  });

  it.each([
    "comedies not released in 2005–2010",
    "comedies not released between 2005 and 2010",
    "nothing from 2005 onward",
    "no 2020+ releases",
    "exclude anything released in 1985 or earlier",
    "dramas set between 1980 and 1990",
    "dramas set in the 1990s",
    "stories taking place in 1980–1990",
    "a drama set before 1990"
  ])("does not make excluded dates or story settings positive release filters in %s", (query) => {
    expect(parseRecommendationIntent(query).hardFilters).toEqual({});
  });

  it("retains independent release constraints even when the story has an earlier setting", () => {
    const query = "dramas set between 1980 and 1990, released in 2010 or later";
    expect(parseRecommendationIntent(query).hardFilters).toEqual({ minYear: 2010 });
  });

  it("replaces only the facet named in a marked refinement", () => {
    const intent = parseRecommendationIntent(
      "movie under 90 minutes, not horror, since 2010, in Plex\nFollow-up refinement: under 120 minutes\nFollow-up refinement: make it warmer"
    );
    expect(intent.hardFilters).toMatchObject({
      mediaTypes: ["movie"], maxRuntimeMinutes: 119, excludedGenres: ["Horror"], minYear: 2010, availability: ["available_in_plex"]
    });
  });

  it("keeps the TV scope for a runtime-only refinement", () => {
    expect(parseRecommendationIntent("a TV series\nFollow-up refinement: under 30 minutes").hardFilters).toMatchObject({
      mediaTypes: ["tv"], maxRuntimeMinutes: 29
    });
    expect(parseRecommendationIntent("short comedy series").hardFilters.maxRuntimeMinutes).toBe(45);
    expect(parseRecommendationIntent("short comedy series under 30 minutes").hardFilters.maxRuntimeMinutes).toBe(29);
  });

  it.each([
    ["short comedy series", 45],
    ["short comedy series under 30 minutes", 29],
    ["one episode before bed", 45],
    ["short show", 75],
    ["short shows", 75],
    ["short episodes", 45],
    ["quick shows", 35],
    ["quick episodes under 20 minutes", 19],
    ["show me a short movie", 95],
    ["a short movie, not TV", 95]
  ])("applies compatible runtime defaults in chat and search for %s", (query, expected) => {
    expect(deriveChatCriteria(query, {}, 10, "solo").filters.maxRuntimeMinutes).toBe(expected);
    expect(parseRecommendationIntent(query).hardFilters.maxRuntimeMinutes).toBe(expected);
  });

  it("retains constraints when a later relaxation is not explicit", () => {
    expect(parseRecommendationIntent("movie under 90 minutes, not horror\nFollow-up refinement: maybe loosen things up").hardFilters).toMatchObject({
      maxRuntimeMinutes: 89, excludedGenres: ["Horror"]
    });
  });

  it("supports existing explicit clear commands without clearing other facets", () => {
    const intent = parseRecommendationIntent(
      "movie under 90 minutes, not horror, since 2010, in Plex\nFollow-up refinement: any runtime; any genre; clear availability"
    );
    expect(intent.hardFilters).toMatchObject({ mediaTypes: ["movie"], minYear: 2010 });
    expect(intent.hardFilters.maxRuntimeMinutes).toBeUndefined();
    expect(intent.hardFilters.excludedGenres).toEqual([]);
    expect(intent.hardFilters.availability).toBeUndefined();
    expect(intent.guardrailQuery).not.toContain("not horror");
  });
});

describe("constraints in the final recommendation response", () => {
  const longQuery = `${"a warm funny story about friendship ".repeat(25)}; under 90 minutes; not horror; since 2010; in Plex`;
  const boundedCatalog = () => [
    record("Eligible choice"),
    record("Too long", { runtimeMinutes: 130 }),
    record("Excluded genre", { genres: ["Horror"] }),
    record("Too old", { year: 2000 }),
    record("Unknown runtime", { runtimeMinutes: undefined }),
    record("Unknown year", { year: undefined })
  ];

  it("enforces an exclusion clause through rank 50 and lets a later clause switch formats", async () => {
    const { engine } = engineFor(Array.from({ length: 51 }, (_, index) => [
      record("Comedy feature " + index),
      record("Comedy episodes " + index, { mediaType: "tv" })
    ]).flat());
    const initial = deriveChatCriteria("No movies, a comedy", {}, 50, "solo");
    const first = await engine.recommend({ query: initial.query, filters: initial.filters, resultLimit: 50, useAi: false });
    expect(first.results).toHaveLength(50);
    expect(first.results.every((item) => item.mediaType === "tv")).toBe(true);
    const change = deriveChatCriteria("a comedy, no TV", initial.filters, 50, "solo");
    const updated = await engine.recommend({
      query: buildConversationQuery(change.query, initial.query), filters: change.filters, resultLimit: 50, useAi: false
    });
    expect(updated.results).toHaveLength(50);
    expect(updated.results.every((item) => item.mediaType === "movie")).toBe(true);
  });

  it.each([
    ["less than 90 minutes", [89]],
    ["no longer than 90 minutes", [89, 90]],
    ["no shorter than 90 minutes", [90, 91]],
    ["more than 90 minutes", [91]]
  ])("applies %s to all returned items, excluding unknown durations", async (duration, expected) => {
    const { engine } = engineFor([89, 90, 91, undefined].map((runtimeMinutes) => record("Comedy feature " + runtimeMinutes, { runtimeMinutes })));
    const { query, filters } = deriveChatCriteria("a comedy movie " + duration, {}, 50, "solo");
    const response = await engine.recommend({ query, filters, resultLimit: 50, useAi: false });
    expect(response.results.map((item) => item.runtimeMinutes).sort()).toEqual(expected);
  });

  it("keeps chat and recommendation constraints aligned when a user changes the type and duration", async () => {
    const { engine } = engineFor([
      record("Feature", { runtimeMinutes: 40 }),
      record("Short episode", { mediaType: "tv", runtimeMinutes: 40 }),
      record("Long episode", { mediaType: "tv", runtimeMinutes: 60 })
    ]);
    const initial = deriveChatCriteria("comedy movie", {}, 10, "solo");
    const change = deriveChatCriteria("short comedy series, not a movie", initial.filters, 10, "solo");
    const query = buildConversationQuery(change.query, initial.query);
    const response = await engine.recommend({ query, filters: change.filters, useAi: false });
    expect(response.resolvedFilters).toMatchObject({ mediaTypes: ["tv"], maxRuntimeMinutes: 45 });
    expect(response.results.map((item) => item.title)).toEqual(["Short episode"]);

    const correction = deriveChatCriteria("under 65 minutes", change.filters, 10, "solo");
    const updated = await engine.recommend({
      query: buildConversationQuery(correction.query, query), filters: correction.filters, useAi: false
    });
    expect(updated.results.map((item) => item.title).sort()).toEqual(["Long episode", "Short episode"]);
  });

  it("filters both ends of a release window and lets a follow-up replace or clear it", async () => {
    const { engine } = engineFor(boundedCatalog());
    const query = "comedy movie under 90 minutes, not horror, from 2000 to 2018";
    const results = async (text: string) => {
      const response = await engine.recommend({ query: text, useAi: false });
      return response.results.map((item) => item.title).sort();
    };
    expect(await results(query)).toEqual(["Eligible choice", "Too old"]);
    const refined = query + "\nFollow-up refinement: 2010+";
    expect(await results(refined)).toEqual(["Eligible choice"]);
    expect(await results(refined + "\nFollow-up refinement: any year")).toEqual(["Eligible choice", "Too old", "Unknown year"]);
  });

  it("preserves late hard constraints after deterministic query shortening", async () => {
    const { engine } = engineFor(boundedCatalog());
    const response = await engine.recommend({ query: longQuery, useAi: false, resultLimit: 10 });
    expect(response.optimizedQuery.length).toBeLessThanOrEqual(600);
    expect(response.resolvedFilters).toMatchObject({ maxRuntimeMinutes: 89, excludedGenres: ["Horror"], minYear: 2010, availability: ["available_in_plex"] });
    expect(response.results.map((item) => item.title)).toEqual(["Eligible choice"]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("ignores weakened constraints from optimization and AI brief parsing", async () => {
    const optimizer: QueryOptimizer = { optimize: vi.fn(async () => ({ usedAi: true, query: "a long horror movie" })) };
    const parser: BriefParser = {
      parse: vi.fn<BriefParser["parse"]>(async () => ({
        usedAi: true,
        signals: { hardFilters: { maxRuntimeMinutes: 240, excludedGenres: [], minYear: 1900, availability: ["unavailable"] } }
      }))
    };
    const { engine } = engineFor(boundedCatalog(), optimizer, parser);
    const response = await engine.recommend({ query: longQuery, useAi: true, resultLimit: 10 });
    expect(parser.parse).toHaveBeenCalledWith(expect.objectContaining({ query: longQuery }));
    expect(response.optimizedQuery).toBe("a long horror movie");
    expect(response.resolvedFilters).toMatchObject({ maxRuntimeMinutes: 89, excludedGenres: ["Horror"], minYear: 2010, availability: ["available_in_plex"] });
    expect(response.results.map((item) => item.title)).toEqual(["Eligible choice"]);
  });

  it("honors a deliberate later runtime correction in scoring as well as retrieval", async () => {
    const { engine } = engineFor([record("Longer choice", { runtimeMinutes: 110 })]);
    const response = await engine.recommend({
      query: "comedy movie under 90 minutes, not horror\nFollow-up refinement: under 120 minutes",
      useAi: false
    });
    expect(response.resolvedFilters.maxRuntimeMinutes).toBe(119);
    expect(response.results.map((item) => item.title)).toEqual(["Longer choice"]);
  });

  it("lets explicit UI filters override inferred type, runtime and year", async () => {
    const { engine } = engineFor([record("Explicit TV choice", { mediaType: "tv", year: 2005, runtimeMinutes: 110 })]);
    const response = await engine.recommend({
      query: "comedy movie under 90 minutes since 2010",
      filters: { mediaTypes: ["tv"], maxRuntimeMinutes: 120, minYear: 2000 },
      useAi: false
    });
    expect(response.resolvedFilters).toMatchObject({ mediaTypes: ["tv"], maxRuntimeMinutes: 120, minYear: 2000 });
    expect(response.results.map((item) => item.title)).toEqual(["Explicit TV choice"]);
  });

  it.each([false, true])("does not reintroduce cleared constraints while scoring the shortened query (AI: %s)", async (useAi) => {
    const parser: BriefParser = {
      parse: vi.fn(async () => ({ usedAi: true, signals: { hardFilters: { maxRuntimeMinutes: 90, excludedGenres: ["Horror"] } } }))
    };
    const { engine } = engineFor([record("Long choice", { runtimeMinutes: 130, genres: ["Horror"] })], undefined, parser);
    const response = await engine.recommend({
      query: `comedy movie under 90 minutes, not horror; ${"a film about friendship ".repeat(30)}\nFollow-up refinement: any runtime; any genre`,
      useAi
    });
    expect(response.optimizedQuery).toContain("under 90 minutes");
    expect(response.resolvedFilters.maxRuntimeMinutes).toBeUndefined();
    expect(response.resolvedFilters.excludedGenres).toBeUndefined();
    expect(response.results.map((item) => item.title)).toEqual(["Long choice"]);
  });

  it.each(["over 120 minutes and under 90 minutes", "since 2020 and before 2010"])("returns no result for conflicting constraints: %s", async (constraints) => {
    const { engine } = engineFor([record("Candidate", { runtimeMinutes: 80 }), record("Other candidate", { runtimeMinutes: 140, year: 2024 })]);
    const response = await engine.recommend({ query: `comedy movie ${constraints}`, useAi: false });
    expect(response.results).toEqual([]);
  });

  it("never restores a disqualified candidate for a negative-only query", async () => {
    const { engine, repository } = engineFor([record("A Horror Movie", { genres: ["Drama"], summary: "A scary haunted-house story with supernatural terror." })]);
    const scored = scoreLibraryCandidates(repository.list(), "not scary", {}, "solo", { captureScoreTrace: true });
    expect(scored.intent.terms).toEqual([]);
    expect([...scored.scoreTrace!.computationByItemId.values()]).toEqual([expect.objectContaining({ disqualified: true })]);
    expect(scored.results).toEqual([]);
    const response = await engine.recommend({ query: "not scary", useAi: false });
    expect(response.sessionId).toBeDefined();
    expect(response.results).toEqual([]);
  });

  it("preserves late text guardrails when sparse metadata cannot enforce the genre filter", async () => {
    const { engine } = engineFor([record("A Horror Movie", { genres: ["Drama"], summary: "A scary haunted-house story with supernatural terror." })]);
    const response = await engine.recommend({ query: `${"watch something ".repeat(50)}not scary`, useAi: false });
    expect(response.optimizedQuery).not.toContain("not scary");
    expect(response.results).toEqual([]);
  });
});
