import { readFileSync, readdirSync } from "node:fs";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CriteriaBar, FinderView } from "../src/client/features/finder/FinderView";
import {
  availabilityFromScope,
  availabilityScopeFromFilters,
  displayedPickAccessibilityLabel,
  displayedPickLabel,
  type SearchProgressState
} from "../src/client/features/finder/finderModel";
import type { AiRerankStatus, ItemSummary, SearchFilters } from "../src/shared/types";

const clientRoot = new URL("../src/client/", import.meta.url);
const clientStyles = readFileSync(new URL("../src/client/styles.css", import.meta.url), "utf8");
const searchProgress: SearchProgressState = {
  id: "search-1",
  kind: "search",
  catalogTotal: 2_000,
  resultLimit: 20,
  requestedLimit: 40,
  startedAt: 0
};

const finderChromeProps = {
  rankIndexByItemId: new Map<string, number>(),
  filters: {},
  resultLimit: 20,
  watchContext: "solo" as const,
  showRatedItems: true,
  onCriteriaChange: () => undefined,
  onDisplayModeChange: () => undefined,
  brand: createElement("span", null, "Moodarr"),
  accountControl: createElement("span", null, "Plex user"),
  adminAccessRequired: false,
  aboutOpen: false,
  onOpenReview: () => undefined,
  onOpenSettings: () => undefined,
  onToggleAbout: () => undefined
};

function clientTsxFiles(directory: URL): URL[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const child = new URL(`${entry.name}${entry.isDirectory() ? "/" : ""}`, directory);
    if (entry.isDirectory()) return clientTsxFiles(child);
    return entry.name.endsWith(".tsx") ? [child] : [];
  });
}

function renderFinder({
  busy = "search",
  hasSearchSession = true,
  catalogEmpty = false,
  submittedPrompt = "",
  displayMode = "comfortable",
  chatDraft = "",
  chatMessages = [],
  criteriaDirty = false,
  latestSuccessfulQuery = "",
  showRatedItems = true,
  voiceState = "idle",
  currentSearchProgress = searchProgress,
  grouped = [],
  rankIndexByItemId = new Map<string, number>(),
  aiRerankStatus = null,
  watchContext = "solo",
  feedbackWatchContext,
  searchError = ""
}: {
  busy?: string;
  hasSearchSession?: boolean;
  catalogEmpty?: boolean;
  submittedPrompt?: string;
  displayMode?: React.ComponentProps<typeof FinderView>["displayMode"];
  chatDraft?: string;
  chatMessages?: React.ComponentProps<typeof FinderView>["chatMessages"];
  criteriaDirty?: boolean;
  latestSuccessfulQuery?: string;
  showRatedItems?: boolean;
  voiceState?: React.ComponentProps<typeof FinderView>["voiceState"];
  currentSearchProgress?: SearchProgressState | null;
  grouped?: React.ComponentProps<typeof FinderView>["grouped"];
  rankIndexByItemId?: ReadonlyMap<string, number>;
  aiRerankStatus?: AiRerankStatus | null;
  watchContext?: "solo" | "group";
  feedbackWatchContext?: "solo" | "group";
  searchError?: string;
} = {}) {
  return renderToStaticMarkup(
    createElement(FinderView, {
      chatDraft,
      setChatDraft: () => undefined,
      chatMessages,
      notice: "",
      aiRerankStatus,
      searchError,
      voiceState,
      startVoiceTranscription: () => undefined,
      busy,
      searchProgress: currentSearchProgress,
      grouped,
      preview: null,
      previewPendingItemId: null,
      feedbackByItem: {},
      preferredExampleByItem: {},
      seasonSelections: {},
      onSeasonSelection: () => undefined,
      submitChat: async () => undefined,
      updateRecommendationFeedback: () => undefined,
      togglePreferredExample: () => undefined,
      previewRequest: async () => undefined,
      createRequest: async () => undefined,
      cancelRequestPreview: () => undefined,
      displayMode,
      catalogEmpty,
      submittedPrompt,
      hasSearchSession,
      criteriaDirty,
      latestSuccessfulQuery,
      savedQueries: [],
      copyLatestSuccessfulQuery: async () => undefined,
      saveLatestSuccessfulQuery: () => undefined,
      runSavedQuery: async () => undefined,
      deleteSavedQuery: () => undefined,
      resetSearchSession: () => undefined,
      rerunWithCurrentCriteria: async () => undefined,
      canRequest: true,
      canUseAi: true,
      ...finderChromeProps,
      showRatedItems,
      watchContext,
      feedbackWatchContext,
      rankIndexByItemId
    })
  );
}

describe("Finder accessibility", () => {
  it.each(["solo", "group"] as const)("describes feedback using the displayed %s slate even when the next context differs", (feedbackWatchContext) => {
    const item: ItemSummary = {
      id: "scope-result", title: "Fixture title", posterUrl: "/fixture.svg", mediaType: "movie", genres: [], ratings: {},
      availabilityGroup: "available_in_plex", availabilityExplanation: "Available in Plex.",
      matchExplanation: "Fixture match", score: 80
    };
    const markup = renderFinder({
      busy: "", currentSearchProgress: null,
      grouped: [{ group: "available_in_plex", items: [item] }],
      watchContext: feedbackWatchContext === "group" ? "solo" : "group",
      feedbackWatchContext
    });
    const sharedFeedback = "Feedback on these results updates the shared Together profile";
    const personalFeedback = "Feedback on these results updates the For Me profile.";
    expect(markup).toContain(feedbackWatchContext === "group" ? sharedFeedback : personalFeedback);
    expect(markup).not.toContain(feedbackWatchContext === "group" ? personalFeedback : sharedFeedback);
    expect(markup.indexOf("Feedback on these results")).toBeLessThan(markup.indexOf("scope-result"));
  });

  it("keeps a clear, accessible warning on a locally ranked fallback slate", () => {
    const markup = renderFinder({
      busy: "",
      aiRerankStatus: { requested: true, status: "fallback", failureCategory: "timeout" }
    });

    expect(markup).toContain("ai-rerank-fallback-notice");
    expect(markup).toContain('role="status"');
    expect(markup).toContain('aria-live="polite"');
    expect(markup).toContain("AI reranking failed for this search. Moodarr kept the results from the earlier search steps.");
    expect(markup).not.toContain("timeout");
  });

  it.each<AiRerankStatus | null>([
    null,
    { requested: false, status: "not_requested" },
    { requested: true, status: "applied" }
  ])("does not warn when AI reranking has not failed (%j)", (aiRerankStatus) => {
    expect(renderFinder({ busy: "", aiRerankStatus })).not.toContain("ai-rerank-fallback-notice");
  });

  it("hides the prior fallback warning while searching and restores it with retained results after a failed retry", () => {
    const aiRerankStatus: AiRerankStatus = { requested: true, status: "fallback", failureCategory: "malformed_or_truncated_output" };
    const loading = renderFinder({ busy: "search", aiRerankStatus });
    expect(loading).toContain("Finding matches");
    expect(loading).not.toContain("ai-rerank-fallback-notice");
    expect(loading).not.toContain("finder-notices");

    const failedRetry = renderFinder({ busy: "", aiRerankStatus, searchError: "Connection lost." });
    expect(failedRetry).toContain("Search could not finish");
    expect(failedRetry).toContain("ai-rerank-fallback-notice");

    const successfulRetry = renderFinder({ busy: "", aiRerankStatus: { requested: true, status: "applied" } });
    expect(successfulRetry).not.toContain("ai-rerank-fallback-notice");
  });

  it("describes visible result positions without fabricating match percentages", () => {
    expect(displayedPickLabel(0)).toBe("Top pick");
    expect(displayedPickLabel(1)).toBe("#2 pick");
    expect(displayedPickAccessibilityLabel(4)).toBe("Ranked 5 in the recommendations");
  });

  it("keeps utilities secondary and puts the active audience beside an immediately editable prompt", () => {
    const markup = renderFinder({ busy: "", hasSearchSession: false });
    expect(markup).toContain('aria-label="Finder menu"');
    expect(markup).toContain('aria-controls="finder-utilities"');
    expect(markup).toContain('aria-label="Who is watching?"');
    expect(markup).toContain('aria-pressed="true">For me</button>');
    expect(markup).toContain('aria-pressed="false"');
    expect(markup).toContain('>Together</button>');
    expect(markup).toContain('id="finder-recommendation-action"');
    expect(markup).toContain('>Find picks</button>');
    expect(markup).toContain('for="finder-chat-prompt"');
    expect(markup).toContain("this browser");
    expect(markup).not.toContain('Open Finder chat');
  });

  it("distinguishes a changed sentence from applying filters to existing picks", () => {
    const current = { busy: "", submittedPrompt: "a gentle mystery", chatDraft: "a gentle mystery", criteriaDirty: true };
    expect(renderFinder(current)).toContain(">Update picks</button>");
    expect(renderFinder({ ...current, chatDraft: "a comedy" })).toContain(">Find picks</button>");
    expect(renderFinder(current)).toContain("Filters changed");
    expect(renderFinder(current)).toContain(">New search</button>");
  });

  it("shows honest, indeterminate progress without synthetic counts or phases", () => {
    const markup = renderFinder();
    expect(markup).toContain('<progress aria-label="Finding matches"');
    expect(markup).toContain("0s elapsed");
    expect(markup).toContain('role="status">Finding matches…');
    expect(markup).not.toMatch(/7%|catalog records|Scanning catalog index|Applying mood and filters/);
  });

  it("places the main composer before collapsed filters, exposes a keyboard shortcut and keeps history separate", () => {
    const markup = renderFinder();
    const utilities = markup.match(/<aside[\s\S]*?<\/aside>/)?.[0] ?? "";
    expect(utilities).toContain('aria-label="Conversation history"');
    expect(utilities).not.toContain('id="finder-chat-prompt"');
    expect(markup).toContain('aria-controls="finder-filters"');
    expect(markup).toContain('id="finder-filters" hidden=""');
    expect(markup.indexOf('id="finder-chat-prompt"')).toBeLessThan(markup.indexOf('id="finder-filters"'));
    expect(markup.indexOf('id="finder-filters"')).toBeLessThan(markup.indexOf('id="finder-results-heading"'));
    expect(markup).toContain('href="#finder-results-heading"');
  });

  it("distinguishes an unused Finder, an empty library, zero matches and an unsuccessful search", () => {
    const initial = renderFinder({ busy: "", hasSearchSession: false });
    const catalog = renderFinder({ busy: "", catalogEmpty: true });
    const empty = renderFinder({ busy: "" });
    const failed = renderFinder({ busy: "", searchError: "Network unavailable" });
    expect(initial).toContain("What are you in the mood for?");
    expect(catalog).toContain("Your library is empty");
    expect(catalog).not.toContain("No matches");
    expect(empty).toContain("No matches");
    expect(empty).toContain("Clear filters");
    expect(failed).toContain("Search could not finish");
    expect(failed).not.toContain("No matches");
  });

  it("offers editable starting points without overwriting a draft", () => {
    const idle = { busy: "", hasSearchSession: false };
    const initial = renderFinder(idle);
    expect(initial).toContain("A warm movie under 90 minutes");
    expect(initial).toContain("A cosy mystery series");
    const draft = renderFinder({ ...idle, chatDraft: "A slow adventure" });
    expect(draft).toContain("A slow adventure");
    expect(draft).not.toContain("Starter briefs");
  });

  it("omits an unusable microphone and describes the active recording control", () => {
    expect(renderFinder({ voiceState: "unsupported" })).not.toContain("Start voice transcription");
    expect(renderFinder({ voiceState: "listening" })).toContain('title="Stop voice transcription"');
  });

  it("offers to restore hidden rated titles only when the last response actually contained matches", () => {
    const filters = { busy: "", showRatedItems: false };
    const hidden = renderFinder({ ...filters, rankIndexByItemId: new Map([["rated", 0]]) });
    expect(hidden).toContain("Rated matches hidden");
    expect(hidden).toContain(">Show rated matches</button>");
    expect(hidden).not.toContain("No matches");
    const empty = renderFinder(filters);
    expect(empty).toContain("No matches");
    expect(empty).not.toContain(">Show rated matches</button>");
  });

  it("offers a single retry after a failure and keeps the last successful slate distinct from a pending search", () => {
    const previous = "A quiet adventure";
    const item: ItemSummary = {
      id: "previous", title: "Previous pick", posterUrl: "/fixture.svg", mediaType: "movie", genres: [], ratings: {},
      availabilityGroup: "available_in_plex", availabilityExplanation: "Available in Plex.",
      matchExplanation: "Fixture match", score: 80
    };
    const grouped = [{ group: "available_in_plex" as const, items: [item] }];
    const pending = renderFinder({ grouped, latestSuccessfulQuery: previous });
    expect(pending).not.toContain("Results for:");
    const failure = { busy: "", searchError: "Offline", criteriaDirty: true };
    const retained = renderFinder({ ...failure, grouped, latestSuccessfulQuery: previous });
    expect(retained).toContain(previous);
    expect(retained).toContain(item.title);
    expect(retained).toContain("Previous results are still shown");
    for (const markup of [retained, renderFinder({ ...failure, hasSearchSession: false })]) {
      expect(markup.match(/>Retry search<\/button>/g)).toHaveLength(1);
      expect(markup).not.toContain("Filters changed");
    }
  });

  it("shows the strongest fit first across availability groups", () => {
    const firstRanked: ItemSummary = {
      id: "ranked-first",
      mediaType: "movie",
      title: "First Ranked Request",
      year: 2026,
      runtimeMinutes: 96,
      summary: "The original first-ranked recommendation.",
      genres: ["Drama"],
      ratings: {},
      posterUrl: "/api/items/ranked-first/poster",
      availabilityGroup: "not_in_plex_requestable",
      availabilityExplanation: "Not in Plex but requestable.",
      matchExplanation: "The strongest fit for this mood.",
      score: 91
    };
    const secondRanked: ItemSummary = {
      ...firstRanked,
      id: "ranked-second",
      title: "Second Ranked in Plex",
      availabilityGroup: "available_in_plex",
      availabilityExplanation: "Available in Plex.",
      matchExplanation: "The next strongest fit for this mood.",
      score: 88
    };
    const markup = renderFinder({
      busy: "",
      currentSearchProgress: null,
      grouped: [
        { group: "available_in_plex", items: [secondRanked] },
        { group: "not_in_plex_requestable", items: [firstRanked] }
      ],
      rankIndexByItemId: new Map([
        [firstRanked.id, 0],
        [secondRanked.id, 1]
      ])
    });
    const availableTitleStart = markup.indexOf(secondRanked.title);
    const requestableTitleStart = markup.indexOf(firstRanked.title);
    const availableCardStart = markup.lastIndexOf("<article", availableTitleStart);
    const requestableCardStart = markup.lastIndexOf("<article", requestableTitleStart);

    expect(availableCardStart).toBeGreaterThan(-1);
    expect(requestableCardStart).toBeGreaterThanOrEqual(0);
    expect(requestableCardStart).toBeLessThan(availableCardStart);
    expect(markup.slice(requestableCardStart, availableCardStart)).toContain(displayedPickLabel(0));
    expect(markup.slice(availableCardStart)).toContain(displayedPickLabel(1));
    expect(markup).toContain(">Refine search</button>");
    expect(markup).toContain(">On Plex only</button>");
    expect(markup).not.toContain("Show 0 more");
  });

  it("does not assign an ordinal to a retained item absent from the accepted response", () => {
    const retained: ItemSummary = {
      id: "retained-result",
      mediaType: "movie",
      title: "Earlier Suggestion",
      genres: ["Mystery"],
      ratings: {},
      posterUrl: "/api/items/retained-result/poster",
      availabilityGroup: "available_in_plex",
      availabilityExplanation: "Available in Plex.",
      matchExplanation: "Retained from the prior result pool.",
      score: 70
    };
    const markup = renderFinder({
      busy: "",
      currentSearchProgress: null,
      grouped: [{ group: "available_in_plex", items: [retained] }],
      rankIndexByItemId: new Map()
    });

    expect(markup).toContain(retained.title);
    expect(markup).not.toContain('class="score-badge"');
    expect(markup).not.toContain("Top pick");
  });

  it("leads with three ordered picks and retains the full slate in list mode", () => {
    const availableItems = Array.from({ length: 50 }, (_, index): ItemSummary => ({
      id: `available-${index}`,
      mediaType: "movie",
      title: `Available Rank ${index + 1}`,
      genres: ["Drama"],
      ratings: {},
      posterUrl: `/api/items/available-${index}/poster`,
      availabilityGroup: "available_in_plex",
      availabilityExplanation: "Available in Plex.",
      matchExplanation: "A ranked available result.",
      score: 100 - index
    }));
    const topRanked: ItemSummary = {
      ...availableItems[0]!,
      id: "canonical-top",
      title: "Canonical Top Pick",
      availabilityGroup: "not_in_plex_requestable",
      availabilityExplanation: "Not in Plex but requestable."
    };
    const rankIndexByItemId = new Map<string, number>([
      [topRanked.id, 0],
      ...availableItems.map((item, index): [string, number] => [item.id, index + 1])
    ]);
    const markup = renderFinder({
      busy: "",
      currentSearchProgress: null,
      grouped: [
        { group: "available_in_plex", items: availableItems },
        { group: "not_in_plex_requestable", items: [topRanked] }
      ],
      rankIndexByItemId
    });

    expect(markup).toContain(topRanked.title);
    expect(markup.match(/<article/g)).toHaveLength(3);
    expect(markup).toContain("Available Rank 2");
    expect(markup).not.toContain("Available Rank 3");
    expect(markup).toContain(">Show 48 more</button>");
    const full = renderFinder({
      busy: "", displayMode: "list", rankIndexByItemId,
      grouped: [{ group: "available_in_plex", items: availableItems }, { group: "not_in_plex_requestable", items: [topRanked] }]
    });
    expect(full.match(/<article/g)).toHaveLength(51);
    expect(full.indexOf(topRanked.title)).toBeLessThan(full.indexOf("Available Rank 1"));
    expect(full.indexOf("Available Rank 49")).toBeLessThan(full.indexOf("Available Rank 50"));
  });

  it("surfaces a playable alternative below the top three without promoting a partial series", () => {
    const items = Array.from({ length: 5 }, (_, rank): ItemSummary => ({
      id: "choice-" + rank, mediaType: "tv", title: "Option " + rank, genres: [], ratings: {},
      posterUrl: "/fixture.svg", score: 90 - rank, availabilityExplanation: "Fixture", matchExplanation: "Fixture",
      availabilityGroup: rank === 4 ? "available_in_plex" : rank === 3 ? "partially_available" : "not_in_plex_requestable"
    }));
    const markup = renderFinder({
      busy: "",
      chatMessages: [{ id: "summary", role: "assistant", kind: "search", text: "Try Option 0, Option 1 and Option 2." }],
      grouped: [{ group: "not_in_plex_requestable", items }],
      rankIndexByItemId: new Map(items.map((item, index) => [item.id, index]))
    });
    expect(markup).toContain('id="result-card-choice-0"');
    expect(markup).toContain('id="result-card-choice-1"');
    expect(markup).not.toContain('id="result-card-choice-2"');
    expect(markup).toContain('aria-label="Go to Option 2"');
    expect(markup).toContain("Option 4");
    expect(markup).not.toContain("Option 3");
    expect(markup).toContain('aria-label="Ranked 5 in the recommendations"');
  });

  it("keeps the pending result card visible while preparing a request preview", () => {
    const item: ItemSummary = {
      id: "catalog-1",
      mediaType: "movie",
      title: "Harbor Lights",
      year: 2026,
      runtimeMinutes: 104,
      summary: "A gentle coastal mystery.",
      genres: ["Mystery", "Drama"],
      ratings: {},
      posterUrl: "/api/items/catalog-1/poster",
      availabilityGroup: "unavailable",
      availabilityExplanation: "Not found in Plex. Seerr availability has not been checked.",
      requestAttempt: { available: true, seerrAvailabilityChecked: false },
      matchExplanation: "A gentle mystery with a warm coastal setting.",
      score: 87
    };
    const markup = renderToStaticMarkup(
      createElement(FinderView, {
        chatDraft: "",
        setChatDraft: () => undefined,
        chatMessages: [],
        notice: "",
        voiceState: "idle",
        startVoiceTranscription: () => undefined,
        busy: "preview",
        searchProgress: null,
        grouped: [{ group: "request_attempt", items: [item] }],
        preview: null,
        previewPendingItemId: item.id,
        feedbackByItem: {},
        preferredExampleByItem: {},
        seasonSelections: {},
        onSeasonSelection: () => undefined,
        submitChat: async () => undefined,
        updateRecommendationFeedback: () => undefined,
        togglePreferredExample: () => undefined,
        previewRequest: async () => undefined,
        createRequest: async () => undefined,
        cancelRequestPreview: () => undefined,
        displayMode: "comfortable",
        hasSearchSession: true,
        criteriaDirty: false,
        latestSuccessfulQuery: "",
        savedQueries: [],
        copyLatestSuccessfulQuery: async () => undefined,
        saveLatestSuccessfulQuery: () => undefined,
        runSavedQuery: async () => undefined,
        deleteSavedQuery: () => undefined,
        resetSearchSession: () => undefined,
        rerunWithCurrentCriteria: async () => undefined,
        canRequest: true,
        canUseAi: true,
        ...finderChromeProps,
        rankIndexByItemId: new Map([[item.id, 0]])
      })
    );

    expect(markup).toContain(item.title);
    expect(markup).toContain("Top pick");
    expect(markup).toContain('aria-label="Ranked 1 in the recommendations"');
    expect(markup).not.toContain("percent match");
    expect(markup).toContain("Preparing…");
    expect(markup).toContain('role="status"');
    expect(markup).not.toContain("confirm-box");
  });

  it("keeps Finder results and the focused confirmation mounted while creating a request", () => {
    const item: ItemSummary = {
      id: "catalog-create",
      mediaType: "movie",
      title: "Night Ferry",
      year: 2026,
      runtimeMinutes: 101,
      summary: "A quiet overnight mystery.",
      genres: ["Mystery", "Drama"],
      ratings: {},
      posterUrl: "/api/items/catalog-create/poster",
      availabilityGroup: "unavailable",
      availabilityExplanation: "Not found in Plex. Seerr availability has not been checked.",
      requestAttempt: { available: true, seerrAvailabilityChecked: false },
      matchExplanation: "A quiet mystery for a late evening.",
      score: 84
    };
    const markup = renderToStaticMarkup(
      createElement(FinderView, {
        chatDraft: "",
        setChatDraft: () => undefined,
        chatMessages: [],
        notice: "",
        voiceState: "idle",
        startVoiceTranscription: () => undefined,
        busy: "create",
        searchProgress: null,
        grouped: [{ group: "request_attempt", items: [item] }],
        preview: {
          canRequest: true,
          requestMode: "attempt",
          seerrAvailabilityChecked: false,
          requiresConfirmation: true,
          confirmationPhrase: "REQUEST NIGHT FERRY",
          confirmationToken: "b".repeat(64),
          request: { mediaType: "movie", mediaId: 525252, title: item.title },
          item
        },
        previewPendingItemId: null,
        feedbackByItem: {},
        preferredExampleByItem: {},
        seasonSelections: {},
        onSeasonSelection: () => undefined,
        submitChat: async () => undefined,
        updateRecommendationFeedback: () => undefined,
        togglePreferredExample: () => undefined,
        previewRequest: async () => undefined,
        createRequest: async () => undefined,
        cancelRequestPreview: () => undefined,
        displayMode: "comfortable",
        hasSearchSession: true,
        criteriaDirty: false,
        latestSuccessfulQuery: "",
        savedQueries: [],
        copyLatestSuccessfulQuery: async () => undefined,
        saveLatestSuccessfulQuery: () => undefined,
        runSavedQuery: async () => undefined,
        deleteSavedQuery: () => undefined,
        resetSearchSession: () => undefined,
        rerunWithCurrentCriteria: async () => undefined,
        canRequest: true,
        canUseAi: true,
        ...finderChromeProps
      })
    );

    expect(markup).toContain(item.title);
    expect(markup).toContain("has-request-preview");
    expect(markup).toContain('class="confirm-box compact-confirm"');
    expect(markup).toContain('aria-busy="true"');
    expect(markup).toContain("Requesting…");
    expect(markup).not.toContain("skeleton-card");
  });

  it("describes the availability scope without implying every catalog row is included", () => {
    const markup = renderToStaticMarkup(
      createElement(CriteriaBar, {
        filters: {},
        resultLimit: 20,
        watchContext: "solo",
        showRatedItems: false,
        displayMode: "comfortable",
        onCriteriaChange: () => undefined,
        onDisplayModeChange: () => undefined
      })
    );

    expect(markup).toContain("Plex + Seerr");
    expect(markup).not.toContain("All Catalog");
    expect(markup).toContain("Verified Requestable");
    expect(markup).toContain("Verified + Unchecked");
    expect(markup).toContain("Verified Requestable shows Seerr-checked request options. Unchecked catalog request attempts appear only after an explicit request prompt or selecting Verified + Unchecked.");
    expect(markup).toContain("Plex + Seerr shows known availability.");
    expect(markup).toContain("Verified Requestable narrows to Seerr-checked options.");
    const availabilityField = [...markup.matchAll(/<div class="criteria-filter-field">[\s\S]*?<\/div>/g)]
      .map(([field]) => field)
      .find((field) => field.includes('name="availability"')) ?? "";
    const availabilityLabelId = availabilityField.match(/<label for="([^"]+)">Availability<\/label>/)?.[1];
    const availabilitySelectId = availabilityField.match(/<select id="([^"]+)"/)?.[1];
    const availabilityHelpId = availabilityField.match(/aria-describedby="([^"]+)"/)?.[1];

    expect(availabilityLabelId).toBeTruthy();
    expect(availabilitySelectId).toBe(availabilityLabelId);
    expect(availabilityHelpId).toBeTruthy();
    expect(availabilityField).toContain(`<span id="${availabilityHelpId}" class="sr-only">Verified Requestable shows Seerr-checked request options.`);
    expect(availabilityField).not.toContain('title="Verified Requestable shows Seerr-checked request options.');
    const availabilityLabel = availabilityField.match(/<label[^>]*>[\s\S]*?<\/label>/)?.[0] ?? "";
    expect(availabilityLabel).not.toContain("Verified Requestable shows Seerr-checked request options.");
  });

  it("round-trips the visible unchecked-attempt availability scope", () => {
    const attemptFilters = { availability: ["not_in_plex_requestable", "unavailable"] } satisfies SearchFilters;

    expect(availabilityScopeFromFilters(attemptFilters)).toBe("request-attempts");
    expect(availabilityFromScope("request-attempts")).toEqual(["not_in_plex_requestable", "unavailable"]);
    expect(availabilityScopeFromFilters({ availability: ["not_in_plex_requestable"] })).toBe("verified-requestable");
    expect(availabilityFromScope("verified-requestable")).toEqual(["not_in_plex_requestable"]);
    const knownAvailability = [
      "available_in_plex",
      "not_in_plex_requestable",
      "already_requested",
      "partially_available"
    ] satisfies NonNullable<SearchFilters["availability"]>;
    expect(availabilityFromScope("plex-seerr")).toEqual(knownAvailability);
    expect(availabilityScopeFromFilters({ availability: knownAvailability })).toBe("plex-seerr");

    const markup = renderToStaticMarkup(
      createElement(CriteriaBar, {
        filters: attemptFilters,
        resultLimit: 20,
        watchContext: "solo",
        showRatedItems: false,
        displayMode: "comfortable",
        onCriteriaChange: () => undefined,
        onDisplayModeChange: () => undefined
      })
    );
    expect(markup).toMatch(/<option value="request-attempts" selected="">Verified \+ Unchecked<\/option>/);
  });

  it("shows focus for programmatically focused request confirmation and availability targets", () => {
    expect(clientStyles).toMatch(/\.availability-state:focus,\s*\.confirm-box:focus\s*\{[^}]*outline:\s*2px solid var\(--accent\);[^}]*outline-offset:\s*2px;/s);
  });

  it("reserves a separate row for 44px touch feedback controls without squeezing the title", () => {
    const cardStyles = readFileSync(new URL("../src/client/features/finder/ResultCard.css", import.meta.url), "utf8");
    expect(cardStyles).toMatch(/\.pick-footer[^{}]*\{[^}]*grid-column:\s*1 \/ -1;/s);
    expect(cardStyles).toMatch(/\.result-card\.pick-card :is\(a, button\)\s*\{[^}]*min-height:\s*44px;/s);
    expect(clientStyles).not.toMatch(/\.result-copy\s*\{[^}]*padding-right:\s*[1-9]\d*px;/s);
  });

  it("marks every direct Phosphor icon usage as decorative", () => {
    const missing: string[] = [];
    let checkedTags = 0;

    for (const file of clientTsxFiles(clientRoot)) {
      const source = readFileSync(file, "utf8");
      const relativePath = relative(fileURLToPath(clientRoot), fileURLToPath(file));
      const imports = source.matchAll(/import\s*\{([\s\S]*?)\}\s*from\s*"@phosphor-icons\/react";/g);

      for (const imported of imports) {
        const iconNames = imported[1]
          .split(",")
          .map((name) => name.trim().split(/\s+as\s+/).at(-1) ?? "")
          .filter(Boolean);

        for (const iconName of iconNames) {
          const tags = source.match(new RegExp(`<${iconName}\\b[\\s\\S]*?\\/>`, "g")) ?? [];
          checkedTags += tags.length;
          for (const tag of tags) {
            if (!tag.includes('aria-hidden="true"')) missing.push(`${relativePath}: ${tag}`);
          }
        }
      }
    }

    expect(checkedTags).toBeGreaterThan(40);
    expect(missing).toEqual([]);
  });
});
