import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { __appTestInternals } from "../src/client/App";
import { ResultCard } from "../src/client/features/finder/ResultCard";
import { markRequestCreated, requestActionKind } from "../src/client/features/finder/finderModel";
import type { ItemSummary, RequestPreview } from "../src/shared/types";

describe("Finder result cards", () => {
  it("puts the lead source before feedback and keeps external research inside Details", () => {
    const markup = renderCard(finderItem({
      availabilityGroup: "available_in_plex",
      plex: { available: true, url: "https://plex.example.test/42" },
      imdbUrl: "https://www.imdb.com/title/tt0042000/",
      matchExplanation: "A puzzle unfolds at the harbour. The pace stays gentle. The setting suits a quiet evening."
    }), { variant: "lead", watchContext: "group", onSkip: () => undefined });
    const details = markup.indexOf('class="result-details" hidden=""');
    const firstAction = markup.match(/<(?:a|button|input)\b[^>]*>/)?.[0];
    expect(firstAction).toContain('aria-label="Open Plex: Harbor Lights"');
    expect(markup.indexOf("<h3")).toBeLessThan(markup.indexOf(firstAction!));
    expect(markup).toContain("First pick");
    expect(markup).toContain("Movie · 2026 · 1h 44m");
    expect(details).toBeGreaterThan(0);
    expect(markup.slice(0, details)).toContain("A puzzle unfolds at the harbour.");
    expect(markup.slice(0, details)).not.toContain("The pace stays gentle.");
    expect(markup.slice(details)).toContain("The pace stays gentle.");
    expect(markup.slice(details)).toContain('aria-label="Find trailer for Harbor Lights"');
    expect(markup.slice(details)).toContain('aria-label="Open Harbor Lights on IMDb"');
    expect(markup).toContain('aria-label="Skip Harbor Lights for now"');
    expect(markup).toContain("Less like this");
    expect(markup).toContain("More like this");
    expect(markup).toContain("Together feedback shapes picks for everyone.");
  });

  it("distinguishes partial series from a movie and does not infer a season count or episode length", () => {
    const markup = renderCard(finderItem({
      mediaType: "tv", runtimeMinutes: 480, availabilityGroup: "partially_available",
      availabilityExplanation: "Only some episodes are available."
    }), { variant: "alternative", rankIndex: 2 });
    expect(markup).toContain("Series · 2026");
    expect(markup).toContain("Partially available");
    // Icon SVG path commands can contain "8h". Check the actual copy.
    expect(markup.replace(/<[^>]+>/g, " ")).not.toMatch(/480 min|8h|per episode|8 seasons/i);
  });

  it("identifies a promoted Plex option by source while retaining its actual rank", () => {
    const markup = renderCard(finderItem({
      availabilityGroup: "available_in_plex",
      plex: { available: true, url: "https://plex.example.test/42" }
    }), { variant: "alternative", rankIndex: 6, promotedPlex: true });
    expect(markup).toContain("Highest on Plex");
    expect(markup).toContain('aria-label="Ranked 7 in the recommendations"');
    expect(markup).not.toContain("First pick");
  });

  it("shows the reason once and preserves the synopsis without padding or truncating initials", () => {
    const item = finderItem({
      summary: "Dr. Vale visits the U.S. in 1984. She meets a detective. They solve the case.",
      matchExplanation: "The detective is a close match for your mystery brief."
    });
    const markup = renderCard(item);
    expect(markup).toContain(`<p class="reason">${item.matchExplanation}</p>`);
    expect(markup.split(item.matchExplanation)).toHaveLength(2);
    expect(markup).toContain(`<p>${item.summary}</p>`);
    expect(renderCard(finderItem({ summary: " " }))).toContain("<p>No synopsis available.</p>");
  });

  it("keeps Plex availability visible even when the server supplies no launch link", () => {
    const markup = renderCard(finderItem({ availabilityGroup: "available_in_plex", plex: { available: true } }));
    expect(markup).toContain('class="availability-state available_in_plex"');
    expect(markup).toContain("<span>Available in Plex</span>");
    expect(markup).not.toContain(">Open Plex</a>");
  });

  it("provides names and pointer hints for feedback, including the independent preferred example", () => {
    const item = finderItem();
    const markup = renderCard(item);
    expect(markup).toContain(`role="group" aria-label="Feedback for ${item.title}"`);
    for (const label of ["More like", "Less like", "Maybe"]) {
      expect(markup).toContain(`aria-label="${label} ${item.title}" title="${label} ${item.title}"`);
    }
    expect(markup).toContain('title="Mark as preferred mood example"');
  });
});

describe("Finder Seerr request attempts", () => {
  it("uses the Plex action tab as the availability signal and keeps other Seerr state visible", () => {
    const plexItem = finderItem({
      availabilityGroup: "available_in_plex",
      availabilityExplanation: "Available in Plex.",
      plex: {
        available: true,
        url: "https://app.plex.tv/desktop/#!/server/server-abc/details?key=%2Flibrary%2Fmetadata%2F123",
        appUrl: "plex://play/?metadataKey=%2Flibrary%2Fmetadata%2F123&server=server-abc",
        homeUrl: "https://plex.example.test/custom/web"
      }
    });
    const seerrItem = finderItem({
      availabilityGroup: "already_requested",
      availabilityExplanation: "Already requested.",
      seerr: { status: "requested", requestable: false, url: "https://seerr.example.test/movie/42" }
    });
    const plexMarkup = renderCard(plexItem);
    const seerrMarkup = renderCard(seerrItem);

    expect(plexMarkup).toContain(`aria-label="Open Plex: ${plexItem.title}"`);
    expect(plexMarkup).toContain(">Open Plex</a>");
    expect(plexMarkup).toContain(`href="${plexItem.plex?.url}"`);
    expect(plexMarkup).not.toContain('href="plex://');
    expect(plexMarkup).not.toContain('href="https://plex.example.test/custom/web"');
    expect(plexMarkup).not.toContain('class="availability-state available_in_plex"');
    expect(plexMarkup).toMatch(/class="result-details" hidden=""[\s\S]*Available in Plex/);
    expect(seerrMarkup).toContain(`aria-label="Open Seerr: ${seerrItem.title}"`);
    expect(seerrMarkup).toContain(">Open Seerr</a>");
    expect(seerrMarkup).toContain('class="availability-state already_requested"');
    expect(seerrMarkup).toContain("Already requested");
    expect(`${plexMarkup}${seerrMarkup}`).not.toMatch(/(?:plex|seerr)-glyph/);
  });

  it("keeps legacy Plex-available cards actionable when their item link is missing", () => {
    const item = finderItem({
      availabilityGroup: "available_in_plex",
      availabilityExplanation: "Available in Plex.",
      plex: { available: true, homeUrl: "http://plex.example.test/web" }
    });
    const markup = renderCard(item);

    expect(markup).toContain(`aria-label="Open Plex home; ${item.title} is available"`);
    expect(markup).toContain('href="http://plex.example.test/web"');
    expect(markup).toContain('title="Open Plex home"');
    expect(markup).toContain(">Open Plex</a>");
    expect(markup).not.toContain('class="availability-state available_in_plex"');
    expect(markup).toMatch(/class="result-details" hidden=""[\s\S]*Available in Plex/);
    expect(markup).not.toContain("Request</button>");
    expect(markup).not.toContain("Open Seerr");
  });

  it("identifies verified request-only titles and makes the preview step explicit", () => {
    const item = finderItem({
      availabilityGroup: "not_in_plex_requestable",
      availabilityExplanation: "Not in Plex but requestable.",
      seerr: { status: "unknown", requestable: true }
    });
    const markup = renderCard(item);

    expect(requestActionKind(item)).toBe("verified");
    expect(markup).toContain("Not in Plex but requestable");
    expect(markup).toContain('class="request-tab"');
    expect(markup).toContain("Request only");
    expect(markup).toContain(">Preview request</button>");
    expect(markup).not.toContain("seerr-glyph");
    expect(markup).not.toContain("Seerr request attempt");
    expect(markup).not.toContain("Availability not checked");
    expect(markup).not.toContain("Try Request");
  });

  it("labels an unverified attempt without presenting it as requestable", () => {
    const item = requestAttemptItem();
    const markup = renderCard(item);

    expect(requestActionKind(item)).toBe("attempt");
    expect(markup).toContain('class="availability-state unavailable"');
    expect(markup).toContain("Unchecked");
    expect(markup).toContain("Seerr hasn’t checked the catalog match or availability.");
    expect(markup).toContain('class="request-tab request-attempt-tab"');
    expect(markup).toContain(`aria-label="Preview Seerr request attempt for ${item.title}"`);
    expect(markup).toContain(">Preview request attempt</button>");
    expect(markup).not.toContain("Not in Plex but requestable");
  });

  it("requires valid explicit TV seasons before enabling the request attempt", () => {
    const item = requestAttemptItem({ mediaType: "tv" });
    const missingSeason = renderCard(item);
    const selectedSeason = renderCard(item, { seasonSelection: "2" });

    expect(missingSeason).toContain("<span>Seasons</span>");
    expect(missingSeason).toMatch(/<input[^>]+type="text"[^>]+required=""/);
    expect(missingSeason).toMatch(/<button[^>]+class="request-tab request-attempt-tab"[^>]+disabled=""/);
    expect(selectedSeason).toContain('value="2"');
    expect(selectedSeason).toContain('aria-label="Season 2" aria-pressed="true"');
    expect(selectedSeason).toContain('aria-label="Season 1" aria-pressed="false"');
    expect(selectedSeason).toContain("Season availability is unverified.");
    expect(selectedSeason).not.toMatch(/<button[^>]+class="request-tab request-attempt-tab"[^>]+disabled=""/);
  });

  it("shows a visible live loading state before preview data exists", () => {
    const item = requestAttemptItem();
    const markup = renderCard(item, { busy: "preview", previewPending: true });

    expect(markup).toContain('aria-busy="true"');
    expect(markup).toContain(`aria-label="Preparing Seerr request attempt preview for ${item.title}"`);
    expect(markup).toContain("Preparing…");
    expect(markup).toContain('class="spin"');
    expect(markup).toContain('role="status"');
    expect(markup).toContain(`Preparing Seerr request attempt preview for ${item.title}.`);
    expect(markup).not.toContain("Preview request attempt</button>");
    expect(markup).not.toContain("confirm-box");
  });

  it.each(["0", "1001", "1,,2", "2.5"])("disables a TV request for invalid seasons %s", (seasonSelection) => {
    const markup = renderCard(requestAttemptItem({ mediaType: "tv" }), { seasonSelection });
    expect(markup).toContain('aria-invalid="true"');
    expect(markup).toContain("Use numbers from 1 to 1000");
    expect(markup).toMatch(/<button[^>]+class="request-tab request-attempt-tab"[^>]+disabled=""/);
  });

  it("locks season edits while preview or creation is pending", () => {
    for (const busy of ["preview", "create"]) {
      const markup = renderCard(requestAttemptItem({ mediaType: "tv" }), { seasonSelection: "1, 2", busy });
      expect(markup).toMatch(/<input[^>]+aria-label="Seasons for Harbor Lights"[^>]+disabled=""/);
    }
  });

  it("does not offer a stale confirmation after eligibility, media type or account permissions change", () => {
    const item = requestAttemptItem();
    const preview: RequestPreview = {
      canRequest: true,
      requestMode: "attempt",
      seerrAvailabilityChecked: false,
      requiresConfirmation: true,
      confirmationPhrase: "REQUEST HARBOR LIGHTS",
      confirmationToken: "a".repeat(64),
      request: { mediaType: "movie", mediaId: 42, title: item.title },
      item
    };
    const denied = renderCard(item, { preview, canRequest: false });
    expect(denied).toContain("Requests are disabled for this account.");
    for (const markup of [
      denied,
      renderCard({ ...item, mediaType: "tv" }, { preview, seasonSelection: "1" }),
      renderCard({ ...item, availabilityGroup: "already_requested" }, { preview }),
      renderCard({ ...item, catalogIdentityAmbiguous: true }, { preview })
    ]) {
      expect(markup).not.toContain("Confirm Request");
      expect(markup).not.toContain("Ready to attempt");
    }
    const blocked = renderCard(item, { preview: { ...preview, canRequest: false, blockedReason: "Already requested." } });
    expect(blocked).toContain("Already requested.");
    expect(blocked).not.toContain(preview.confirmationPhrase);
    expect(blocked).not.toContain("Confirm Request");
    expect(blocked).toContain("Dismiss");
    const stale = renderCard({
      ...item,
      availabilityGroup: "not_in_plex_requestable",
      availabilityExplanation: "Not in Plex but requestable.",
      matchExplanation: "A playful fantasy. Not in Plex yet, but it appears requestable.",
      seerr: { status: "unknown", requestable: true }
    }, { preview: { ...preview, canRequest: false, blockedReason: "Already requested." } });
    expect(stale).toContain("Already requested.");
    expect(stale).toContain("A playful fantasy.");
    expect(stale).not.toContain("Not in Plex but requestable");
    expect(stale).not.toContain("appears requestable");
  });

  it("uses a focused labelled confirmation region for an attempt", () => {
    const item = requestAttemptItem({ mediaType: "tv" });
    const preview: RequestPreview = {
      canRequest: true,
      requestMode: "attempt",
      seerrAvailabilityChecked: false,
      requiresConfirmation: true,
      confirmationPhrase: "REQUEST HARBOR LIGHTS",
      confirmationToken: "a".repeat(64),
      request: { mediaType: "tv", mediaId: 424242, seasons: [2], title: item.title },
      item
    };
    const markup = renderCard(item, { preview, seasonSelection: "2" });

    expect(markup).toContain('role="region"');
    expect(markup).toContain('aria-label="Confirm request attempt for Harbor Lights"');
    expect(markup).not.toContain('aria-live="polite"');
    expect(markup).toContain('tabindex="-1"');
    expect(markup).toContain("Ready to attempt Seerr request: Harbor Lights, season 2");
    expect(markup).toContain("Catalog match and availability have not been checked by Seerr.");
    expect(markup).toContain("Moodarr will send TMDB 424242.");
    expect(markup).toContain("Confirm the resulting title in Seerr.");
    expect(markup).toContain("Confirm Request Attempt");
    expect(markup).toContain("Cancel Request Attempt");
    expect(markup).toContain("has-request-preview");
    expect(markup).not.toContain("Feedback for Harbor Lights");
    expect(markup).not.toContain('class="request-tab');
    expect(markup).not.toContain("Preview request attempt</button>");

    const multiple = { ...preview, request: { ...preview.request, seasons: [2, 3] } };
    expect(renderCard(item, { preview: multiple, seasonSelection: "2, 3" })).toContain("Harbor Lights, seasons 2, 3");
    const stale = renderCard(item, { preview: multiple, seasonSelection: "2, 4" });
    expect(stale).not.toContain("Confirm Request Attempt");
    expect(stale).toContain("Preview request attempt</button>");
  });

  it("keeps the confirmation mounted and announces request creation progress", () => {
    const item = requestAttemptItem();
    const preview: RequestPreview = {
      canRequest: true,
      requestMode: "attempt",
      seerrAvailabilityChecked: false,
      requiresConfirmation: true,
      confirmationPhrase: "REQUEST HARBOR LIGHTS",
      confirmationToken: "a".repeat(64),
      request: { mediaType: "movie", mediaId: 424242, title: item.title },
      item
    };
    const markup = renderCard(item, { preview, busy: "create" });

    expect(markup).toContain(item.title);
    expect(markup).toContain("has-request-preview");
    expect(markup).toMatch(/class="confirm-box compact-confirm"[^>]*aria-busy="true"/);
    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*aria-busy="true"[^>]*>/);
    expect(markup).toContain('class="spin"');
    expect(markup).toContain("Requesting…");
    expect(markup).toContain('role="status"');
    expect(markup).toContain('aria-live="polite"');
    expect(markup).toContain(`Requesting ${item.title} in Seerr.`);
  });

  it("invalidates an older confirmation as soon as another preview begins", async () => {
    const firstItem = requestAttemptItem({ id: "catalog-a", title: "Harbor Lights" });
    const firstPreview: RequestPreview = {
      canRequest: true,
      requestMode: "attempt",
      seerrAvailabilityChecked: false,
      requiresConfirmation: true,
      confirmationPhrase: "REQUEST HARBOR LIGHTS",
      confirmationToken: "a".repeat(64),
      request: { mediaType: "movie", mediaId: 101, title: firstItem.title },
      item: firstItem
    };
    let activePreview: RequestPreview | null = firstPreview;
    let pendingItemId: string | null = null;
    let finishLoad: ((value: RequestPreview | undefined) => void) | undefined;
    const load = new Promise<RequestPreview | undefined>((resolve) => {
      finishLoad = resolve;
    });

    const lifecycle = __appTestInternals.runRequestPreviewLifecycle({
      itemId: "catalog-b",
      load: () => load,
      setPreview: (value) => {
        activePreview = value;
      },
      beginPending: (itemId) => {
        pendingItemId = itemId;
      },
      endPending: (itemId) => {
        if (pendingItemId === itemId) pendingItemId = null;
      }
    });

    expect(activePreview).toBeNull();
    expect(pendingItemId).toBe("catalog-b");
    finishLoad!(undefined);
    await lifecycle;
    expect(activePreview).toBeNull();
    expect(pendingItemId).toBeNull();
  });

  it("removes attempt eligibility after a successful request", () => {
    const updated = markRequestCreated([requestAttemptItem()], "catalog-1", "pending")[0]!;

    expect(updated.availabilityGroup).toBe("already_requested");
    expect(updated.requestAttempt).toBeUndefined();
    expect(updated.seerr).toMatchObject({ status: "requested", requestStatus: "pending", requestable: false });
    expect(requestActionKind(updated)).toBeUndefined();
  });

  it("fails closed if attempt metadata appears on a non-unavailable item", () => {
    const stale = requestAttemptItem({ availabilityGroup: "already_requested" });

    expect(requestActionKind(stale)).toBeUndefined();
    expect(renderCard(stale)).not.toContain("Preview request attempt</button>");
  });

  it("never offers requests for ambiguous catalog identities, even with stale Seerr state", () => {
    for (const item of [
      requestAttemptItem({ catalogIdentityAmbiguous: true }),
      finderItem({ catalogIdentityAmbiguous: true, availabilityGroup: "not_in_plex_requestable", seerr: { status: "unknown", requestable: true } })
    ]) {
      expect(requestActionKind(item)).toBeUndefined();
      expect(renderCard(item)).not.toContain("request-tab");
    }
  });
});

function renderCard(
  item: ItemSummary,
  overrides: Partial<ComponentProps<typeof ResultCard>> = {}
) {
  return renderToStaticMarkup(
    createElement(ResultCard, {
      item,
      rankIndex: 0,
      animationIndex: 0,
      preview: overrides.preview ?? null,
      previewPending: overrides.previewPending ?? false,
      preferredExample: false,
      busy: overrides.busy ?? "",
      seasonSelection: overrides.seasonSelection ?? "",
      onSeasonSelection: () => undefined,
      onFeedback: () => undefined,
      onPreferredExample: () => undefined,
      onPreviewRequest: async () => undefined,
      onCreateRequest: async () => undefined,
      onCancelRequestPreview: () => undefined,
      canRequest: true,
      ...overrides
    })
  );
}

function requestAttemptItem(overrides: Partial<ItemSummary> = {}): ItemSummary {
  return finderItem({
    availabilityGroup: "unavailable",
    availabilityExplanation: "Not found in Plex. Seerr availability has not been checked.",
    requestAttempt: { available: true, seerrAvailabilityChecked: false },
    ...overrides
  });
}

function finderItem(overrides: Partial<ItemSummary> = {}): ItemSummary {
  return {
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
    availabilityExplanation: "Unavailable.",
    matchExplanation: "A gentle mystery with a warm coastal setting.",
    score: 87,
    ...overrides
  };
}
