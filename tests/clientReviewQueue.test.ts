import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { hasReviewIntent, reconcileReviewEdits } from "../src/client/features/review/reviewEdits";
import { ReviewQueueView } from "../src/client/features/review/ReviewQueueView";
import type { QueryReviewQueueResponse, QueryReviewStatus } from "../src/shared/types";

const reviewedQueue: QueryReviewQueueResponse = {
  status: "reviewed",
  count: 1,
  items: [
    {
      id: "review-1",
      sessionId: "session-1",
      query: "A quiet reviewed query",
      watchContext: "solo",
      resultCount: 1,
      moodFitRating: 3,
      moodFeedbackText: "A little too bleak",
      reviewedAt: "2026-07-13T02:00:00.000Z",
      createdAt: "2026-07-13T01:00:00.000Z",
      results: [
        {
          id: "result-1",
          title: "Old Review Result",
          mediaType: "movie",
          year: 2024,
          genres: ["Drama"],
          score: 0.84,
          matchExplanation: "Quiet and reflective.",
          availabilityGroup: "available_in_plex"
        }
      ]
    }
  ]
};

function renderReviewQueue({
  queue = reviewedQueue,
  status = "reviewed",
  loadState = { status: "reviewed", phase: "loaded" },
  busy = ""
}: {
  queue?: QueryReviewQueueResponse | null;
  status?: QueryReviewStatus;
  loadState?: { status: QueryReviewStatus | null; phase: "idle" | "loading" | "loaded" | "error" };
  busy?: string;
} = {}) {
  return renderToStaticMarkup(
    createElement(ReviewQueueView, {
      queue,
      status,
      loadState,
      setStatus: () => undefined,
      drafts: {},
      ratings: {},
      busy,
      refreshReviewQueue: async () => undefined,
      updateReviewDraft: () => undefined,
      updateReviewRating: () => undefined,
      submitReviewFeedback: async () => undefined
    })
  );
}

describe("Review Queue states", () => {
  it("treats a newly selected status as loading instead of announcing a false error", () => {
    const markup = renderReviewQueue({ queue: reviewedQueue, status: "pending" });

    expect(markup).not.toContain("A quiet reviewed query");
    expect(markup).not.toContain("Old Review Result");
    expect(markup).toContain("Loading queue…");
    expect(markup).not.toContain("Queue unavailable.");
    expect(markup).toContain('role="status"');
    expect(markup).toContain('aria-live="polite"');
  });

  it("keeps the current cards mounted while refresh is announced", () => {
    const markup = renderReviewQueue({ queue: reviewedQueue, busy: "review-refresh" });

    expect(markup).toContain("A quiet reviewed query");
    expect(markup).toContain("Loading queue…");
    expect(markup).toContain('aria-busy="true"');
  });

  it("labels stale cards after a failed refresh without presenting those counts as fresh", () => {
    const markup = renderReviewQueue({ loadState: { status: "reviewed", phase: "error" } });
    expect(markup).toContain("Could not update the queue. Showing the last loaded reviews.");
    expect(markup).toContain("A quiet reviewed query");
    expect(markup).not.toContain("No queries in this view.");
  });

  it("counts only loaded entries, keeping redactions out of the Pending total", () => {
    const pending = { ...reviewedQueue.items[0], reviewedAt: undefined, moodFitRating: undefined, query: "A thoughtful comedy" };
    const hidden = { ...pending, id: "hidden", query: "[redacted-query:a1b2c3d4e5f6]" };
    const markup = renderReviewQueue({
      status: "pending",
      loadState: { status: "pending", phase: "loaded" },
      queue: { status: "pending", count: 51, nextCursor: "next", items: [hidden, pending, { ...hidden, id: "empty", query: " " }] }
    });
    expect(markup).toContain(">Inbox</button>");
    expect(markup).toContain("Loaded 3 of 51");
    expect(markup).toContain("<span>Pending</span><strong>1</strong>");
    expect(markup).toContain("<span>Inspect only</span><strong>2</strong>");
    expect(markup.indexOf(pending.query)).toBeLessThan(markup.indexOf("Search intent unavailable"));
    expect(markup.match(/>Save review<\/button>/g)).toHaveLength(1);
    expect(markup).toContain("Choose a rating to save");
    expect(markup).toContain("Refresh keeps drafts");
    expect(markup).toContain("Reloading the page clears them.");
  });

  it("preserves newest-first ordering in All and distinguishes missing snapshots from zero matches", () => {
    const hidden = { ...reviewedQueue.items[0], id: "private", query: "[redacted-query:abc]", results: [] };
    const empty = { ...reviewedQueue.items[0], resultCount: 0, results: [] };
    const markup = renderReviewQueue({
      status: "all",
      loadState: { status: "all", phase: "loaded" },
      queue: { status: "all", count: 2, items: [hidden, empty] }
    });
    expect(markup.indexOf("Search intent unavailable")).toBeLessThan(markup.indexOf(empty.query));
    expect(markup).toContain("No result details were retained.");
    expect(markup).toContain("This search returned no results.");
    expect(markup).not.toContain("Showing 0 of 0");
  });

  it("distinguishes unloaded and empty queues", () => {
    const unavailableMarkup = renderReviewQueue({ queue: null, status: "pending", loadState: { status: "pending", phase: "error" } });
    const emptyMarkup = renderReviewQueue({
      queue: { status: "pending", count: 0, items: [] },
      status: "pending",
      loadState: { status: "pending", phase: "loaded" }
    });

    expect(unavailableMarkup).toContain("Queue unavailable. Refresh to try again.");
    expect(unavailableMarkup).not.toContain("No queries in this view.");
    expect(emptyMarkup).toContain("No queries in this view.");
    expect(emptyMarkup).not.toContain("Queue unavailable.");
  });

  it("keeps its live loading status outside the busy results region", () => {
    const markup = renderReviewQueue({ queue: reviewedQueue, busy: "review-refresh", loadState: { status: "reviewed", phase: "loading" } });
    const statusIndex = markup.indexOf('role="status"');
    const busyIndex = markup.indexOf('aria-busy="true"');

    expect(statusIndex).toBeGreaterThan(-1);
    expect(busyIndex).toBeGreaterThan(statusIndex);
  });

  it("gives each mood-fit rating a descriptive accessible name", () => {
    const markup = renderReviewQueue();

    expect(markup).toContain('aria-label="1 of 5: Poor mood fit"');
    expect(markup).toContain('aria-label="3 of 5: Mixed mood fit"');
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain('name="review-note-review-1"');
    expect(markup).toContain('autoComplete="off"');
  });

  it("shows the stored result order without presenting a match percentage", () => {
    const markup = renderReviewQueue();

    expect(markup).toContain("Top pick");
    expect(markup).toContain('aria-label="Ranked 1 in the recommendations"');
    expect(markup).not.toContain("percent match");
  });
});


describe("Review edits and evidence", () => {
  it("preserves unsaved text and ratings across fresh pages and status changes", () => {
    const items = reviewedQueue.items;
    const dirty = new Set([items[0].id]);
    expect(reconcileReviewEdits({ "review-1": "Unsaved note", other: "Other status note" }, items, dirty, (item) => item.moodFeedbackText ?? "")).toEqual({ "review-1": "Unsaved note", other: "Other status note" });
    expect(reconcileReviewEdits({ "review-1": 5 }, items, dirty, (item) => item.moodFitRating ?? 0)["review-1"]).toBe(5);
    expect(reconcileReviewEdits({ "review-1": 5 }, items, new Set(), (item) => item.moodFitRating ?? 0)["review-1"]).toBe(3);
  });

  it("does not present a redacted query as rating evidence", () => {
    const item = { ...reviewedQueue.items[0], query: " [redacted-query:123456789abc] ", optimizedQuery: "Private rewrite" };
    expect(hasReviewIntent(item)).toBe(false);
    const markup = renderReviewQueue({ queue: { ...reviewedQueue, items: [item] } });
    expect(markup).toContain("Search intent unavailable");
    expect(markup).toContain("mood fit cannot be assessed");
    expect(markup).toContain("Inspect only");
    expect(markup).not.toContain("Private rewrite");
    expect(markup).not.toContain("redacted-query");
    expect(markup).not.toContain("review-save-button");
    expect(markup).not.toContain("Mood fit rating");
    expect(markup).not.toContain("<textarea");
    expect(markup).toContain("Quiet and reflective.");
    expect(markup).toContain("Drama");
    expect(markup).toContain("Available in Plex");
  });
});
