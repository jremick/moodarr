import { afterEach, describe, expect, it } from "vitest";
import { NoopRanker } from "../src/server/ai/ranker";
import { createDatabase } from "../src/server/db/database";
import { MediaRepository, type IngestMediaRecord } from "../src/server/db/mediaRepository";
import type { SeerrClient } from "../src/server/integrations/seerrClient";
import { RecommendationEngine } from "../src/server/recommendation/engine";

const databases: ReturnType<typeof createDatabase>[] = [];
afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});

function movie(title: string, summary: string, genres: string[]): IngestMediaRecord {
  return {
    title, summary, genres, mediaType: "movie", year: 2018, runtimeMinutes: 97,
    plex: { available: true, ratingKey: title }, ratings: { critic: 78, audience: 79 }
  };
}

function searchLibrary(records: IngestMediaRecord[]) {
  const db = createDatabase(":memory:");
  databases.push(db);
  const repository = new MediaRepository(db);
  repository.upsertMany(records);
  const offline = { allowsDescriptiveContent: () => false } as unknown as SeerrClient;
  const engine = new RecommendationEngine(repository, offline, new NoopRanker());
  return async (query: string) => {
    const response = await engine.recommend({ query, useAi: false, resultLimit: 10 });
    expect(response.query).toBe(query);
    return response.results;
  };
}

describe("deterministic discovery language", () => {
  it("uses the same retrieval and scoring evidence for common spelling variants", async () => {
    const search = searchLibrary([
      movie("Over the Bridge", "A gentle detective investigates a theft in a small town.", ["Mystery"]),
      movie("Second Wind", "A tense police investigation follows a dangerous fugitive.", ["Mystery"]),
      movie("Engines", "Two astronauts set off on a journey through time.", ["Science Fiction"])
    ]);
    for (const [variant, canonical] of [["cosy mystery", "cozy mystery"], ["gentle sci fi", "gentle sci-fi"]]) {
      const expected = await search(canonical);
      expect(expected.length).toBeGreaterThan(0);
      expect(await search(variant)).toEqual(expected);
    }
  });

  it("preserves literal title spelling even when a competing title uses the other variant", async () => {
    const search = searchLibrary([
      movie("Cosy Harbour", "A voyage of discovery.", ["Adventure"]),
      movie("Cozy Harbour", "A quiet comedy.", ["Comedy"])
    ]);
    expect((await search('"Cosy Harbour"'))[0].title).toBe("Cosy Harbour");
    expect((await search("Cosy Harbour"))[0].title).toBe("Cosy Harbour");
  });

  it("expands positive genre shorthand without rewriting catalogue titles", async () => {
    const search = searchLibrary([
      movie("The Last Rom-Com", "A historical drama.", ["Drama"]),
      movie("The Last Romantic Comedy", "An odd couple falls in love.", ["Romance", "Comedy"]),
      movie("High Tide", "A warm adventure about friendship.", ["Adventure"])
    ]);
    for (const [variant, canonical] of [
      ["a rom-com for two", "a romantic comedy for two"],
      ["romcom movies", "romantic comedy movies"],
      ["a feel good adventure", "a feel-good adventure"]
    ]) {
      const expected = await search(canonical);
      expect(expected.length).toBeGreaterThan(0);
      expect(await search(variant)).toEqual(expected);
    }
    expect((await search('"The Last Rom-Com"'))[0].title).toBe("The Last Rom-Com");
    expect((await search("The Last Rom-Com"))[0].title).toBe("The Last Rom-Com");
  });

  it("uses clear tone evidence over unknown tone without guessing from a genre", async () => {
    const genres = ["Adventure", "Fantasy"];
    const search = searchLibrary([
      movie("The Trail", "Two companions travel the world.", genres),
      movie("The Stage", "The hilarious misadventures of two friends.", genres),
      movie("After the Storm", "An unforgiving world of bloodthirsty rivals.", genres)
    ]);
    const playful = await search("playful fantasy adventure");
    const gritty = await search("gritty fantasy adventure");
    const mood = (results: typeof playful, title: string) => results.find((item) => item.title === title)!.scoreBreakdown!.mood!;
    expect(mood(playful, "The Stage")).toBeGreaterThan(mood(playful, "The Trail"));
    expect(mood(gritty, "After the Storm")).toBeGreaterThan(mood(gritty, "The Trail"));
    expect(mood(playful, "The Trail")).toBe(mood(gritty, "The Trail"));
  });

  it("does not impose a mystery requirement when the viewer rejects that mood", async () => {
    const search = searchLibrary([
      movie("The Drawing Room", "A stern portrait of siblings facing difficult choices.", ["Drama"])
    ]);
    for (const query of ["a drama, not a cosy mystery", "a drama, not a cozy mystery"]) {
      expect((await search(query)).map((item) => item.title)).toEqual(["The Drawing Room"]);
    }
  });

  it("distinguishes contrasting tones inside the same genres using synopsis evidence", async () => {
    const genres = ["Adventure", "Fantasy"];
    const search = searchLibrary([
      movie("The Citadel", "An unflinching tale of ruthless mercenaries on a quest.", genres),
      movie("Under the Hill", "A whimsical quest with mischievous pirates.", genres),
      movie("Sunset Road", "A whimsical journey with mischievous pirates.", ["Comedy"])
    ]);
    const playful = await search("a playful fantasy adventure");
    const gritty = await search("a gritty fantasy adventure");
    expect(playful[0].title).toBe("Under the Hill");
    expect(gritty[0].title).toBe("The Citadel");
    expect(playful[0].scoreBreakdown!.mood).toBeGreaterThan(gritty.find((item) => item.title === "Under the Hill")!.scoreBreakdown!.mood!);
    expect(gritty[0].scoreBreakdown!.mood).toBeGreaterThan(playful.find((item) => item.title === "The Citadel")!.scoreBreakdown!.mood!);
    expect(playful[0].matchExplanation.split(".")[0]).toMatch(/whimsical/i);
    expect(gritty[0].matchExplanation.split(".")[0]).toMatch(/unflinching|ruthless/i);
  });

  it("gives the first sentence a specific, supported distinction without borrowing titles or negated cues", async () => {
    const search = searchLibrary([
      movie("A Playful Journey", "A detective investigates a theft. No whimsical pirates.", ["Mystery"]),
      movie("Offshore", "A heist unfolds at sea.", ["Mystery"])
    ]);
    const results = await search("mystery");
    const first = results.find((item) => item.title === "A Playful Journey")!.matchExplanation;
    const other = results.find((item) => item.title === "Offshore")!.matchExplanation;
    expect(first.split(".")[0]).toMatch(/detective/i);
    expect(first).not.toMatch(/playful|whimsical|pirates|journey/i);
    expect(other.split(".")[0]).toMatch(/heist/i);
    expect(Math.max(first.length, other.length)).toBeLessThan(145);
  });
});
