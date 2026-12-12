import { ArrowClockwise, CheckCircle, ListChecks, SpinnerGap, Star } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { availabilityLabels } from "../../availability";
import type { QueryReviewQueueItem, QueryReviewQueueResponse, QueryReviewStatus } from "../../../shared/types";
import { displayedPickAccessibilityLabel, displayedPickLabel } from "../finder/finderModel";
import { hasReviewIntent } from "./reviewEdits";
import "./reviewQueue.css";

const reviewStatuses: QueryReviewStatus[] = ["pending", "reviewed", "all"];

export function ReviewQueueView({
  queue,
  status,
  loadState,
  setStatus,
  drafts,
  ratings,
  busy,
  refreshReviewQueue,
  updateReviewDraft,
  updateReviewRating,
  submitReviewFeedback,
  dirtyIds = new Set(),
  onDiscard,
  loadMore
}: {
  dirtyIds?: ReadonlySet<string>;
  onDiscard?: (item: QueryReviewQueueItem) => void;
  loadMore?: () => Promise<void>;
  queue: QueryReviewQueueResponse | null;
  status: QueryReviewStatus;
  loadState: { status: QueryReviewStatus | null; phase: "idle" | "loading" | "loaded" | "error" };
  setStatus: (status: QueryReviewStatus) => void;
  drafts: Record<string, string>;
  ratings: Record<string, number>;
  busy: string;
  refreshReviewQueue: () => Promise<void>;
  updateReviewDraft: (id: string, value: string) => void;
  updateReviewRating: (id: string, value: number) => void;
  submitReviewFeedback: (item: QueryReviewQueueItem) => Promise<void>;
}) {
  const hasCurrentQueue = queue?.status === status;
  const currentLoadPhase = loadState.status === status ? loadState.phase : "idle";
  const isRefreshing = busy === "review-refresh" || (!hasCurrentQueue && currentLoadPhase !== "error");
  // The server pages unreviewed entries together. Only classify the loaded
  // rows, keeping rows with no retained prompt out of the pending workload.
  const loaded = hasCurrentQueue ? queue.items : [];
  const withIntent: QueryReviewQueueItem[] = [];
  const inspectOnly: QueryReviewQueueItem[] = [];
  for (const item of loaded) {
    if (hasReviewIntent(item)) withIntent.push(item);
    else inspectOnly.push(item);
  }
  const pendingFirst = status === "pending" && inspectOnly.length > 0 && withIntent.length > 0;
  const items = pendingFirst ? [...withIntent, ...inspectOnly] : loaded;
  const loadedSummary = `Loaded ${items.length} of ${queue?.count ?? 0}`;
  let statusMessage = "";
  if (isRefreshing) statusMessage = "Loading queue…";
  else if (!hasCurrentQueue) statusMessage = "Queue unavailable. Refresh to try again.";
  else if (currentLoadPhase === "error") statusMessage = "Could not update the queue. Showing the last loaded reviews.";
  else if (!items.length) statusMessage = queue.nextCursor ? "Load more to see older searches." : "No queries in this view.";
  const reviewTabRefs = useRef<Partial<Record<QueryReviewStatus, HTMLButtonElement | null>>>({});
  const pendingReviewTabFocusRef = useRef<QueryReviewStatus | null>(null);

  useEffect(() => {
    const pendingStatus = pendingReviewTabFocusRef.current;
    if (!pendingStatus || pendingStatus !== status || loadState.status !== pendingStatus || loadState.phase === "loading" || busy) return;
    const frame = window.requestAnimationFrame(() => {
      reviewTabRefs.current[pendingStatus]?.focus({ preventScroll: true });
      pendingReviewTabFocusRef.current = null;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [busy, loadState.phase, loadState.status, status]);

  function moveReviewTab(current: QueryReviewStatus, offset: number) {
    const currentIndex = reviewStatuses.indexOf(current);
    const nextStatus = reviewStatuses[(currentIndex + offset + reviewStatuses.length) % reviewStatuses.length];
    pendingReviewTabFocusRef.current = nextStatus;
    setStatus(nextStatus);
    reviewTabRefs.current[nextStatus]?.focus();
  }

  return (
    <section id="review-view" className="review-queue-layout" tabIndex={-1}>
      <section className="admin-panel review-header-panel">
        <PanelTitle icon={<ListChecks size={18} aria-hidden="true" />} title="Review Queue" />
        <div className="review-toolbar">
          <div className="review-status-tabs" role="tablist" aria-label="Review queue status">
            {reviewStatuses.map((entry) => (
              <button
                key={entry}
                ref={(element) => {
                  reviewTabRefs.current[entry] = element;
                }}
                id={`review-tab-${entry}`}
                type="button"
                role="tab"
                aria-selected={status === entry}
                aria-controls="review-queue-panel"
                tabIndex={status === entry ? 0 : -1}
                className={status === entry ? "tab-button active" : "tab-button"}
                disabled={Boolean(busy)}
                onClick={() => setStatus(entry)}
                onKeyDown={(event) => {
                  if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                    event.preventDefault();
                    moveReviewTab(entry, 1);
                  } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                    event.preventDefault();
                    moveReviewTab(entry, -1);
                  } else if (event.key === "Home" || event.key === "End") {
                    event.preventDefault();
                    const nextStatus = event.key === "Home" ? reviewStatuses[0] : reviewStatuses[reviewStatuses.length - 1];
                    pendingReviewTabFocusRef.current = nextStatus;
                    setStatus(nextStatus);
                    reviewTabRefs.current[nextStatus]?.focus();
                  }
                }}
              >
                {reviewStatusLabel(entry)}
              </button>
            ))}
          </div>
          <button type="button" className="tab-button" onClick={() => void refreshReviewQueue()} disabled={Boolean(busy)}>
            {isRefreshing ? <SpinnerGap size={16} className="spin" aria-hidden="true" /> : <ArrowClockwise size={16} aria-hidden="true" />}
            Refresh
          </button>
        </div>
        {hasCurrentQueue ? (
          <div className="review-summary">
            <p className="panel-copy">
              {loadedSummary} · {pendingFirst ? "Pending first" : "Newest first"}
            </p>
            <div className="metric-grid review-metrics">
              <Metric label={status === "pending" ? "Pending" : "With query"} value={withIntent.length} />
              <Metric label="Inspect only" value={inspectOnly.length} />
            </div>
          </div>
        ) : null}
        {dirtyIds.size ? <span className="admin-tag warn" role="status">{dirtyIds.size} unsaved {dirtyIds.size === 1 ? "review" : "reviews"}</span> : null}
        {withIntent.length || dirtyIds.size ? (
          <p className="panel-copy">Refresh keeps drafts across queue views. Reloading the page clears them.</p>
        ) : null}
      </section>

      <section
        id="review-queue-panel"
        className="review-panel"
        role="tabpanel"
        aria-labelledby={`review-tab-${status}`}
        tabIndex={0}
      >
        <ReviewQueueState visible={Boolean(statusMessage)}>
          {statusMessage || `${loadedSummary}. ${inspectOnly.length} inspect only.`}
        </ReviewQueueState>
        <div className="review-list" aria-busy={isRefreshing}>
          {items.map((item) => (
            <ReviewQueueCard
              key={item.id}
              item={item}
              draft={drafts[item.id] ?? ""}
              rating={ratings[item.id] ?? item.moodFitRating ?? 0}
              busy={busy}
              onDraftChange={updateReviewDraft}
              onRatingChange={updateReviewRating}
              onSubmit={submitReviewFeedback}
              dirty={dirtyIds.has(item.id)}
              onDiscard={onDiscard}
            />
          ))}
        </div>
        {queue?.nextCursor && hasCurrentQueue && loadMore ? <button className="tab-button" type="button" disabled={Boolean(busy)} onClick={() => void loadMore()}>Load more reviews · {items.length} of {queue.count}</button> : null}
      </section>
    </section>
  );
}

function ReviewQueueCard({
  item,
  draft,
  rating,
  busy,
  onDraftChange,
  onRatingChange,
  onSubmit,
  dirty,
  onDiscard
}: {
  dirty?: boolean;
  onDiscard?: (item: QueryReviewQueueItem) => void;
  item: QueryReviewQueueItem;
  draft: string;
  rating: number;
  busy: string;
  onDraftChange: (id: string, value: string) => void;
  onRatingChange: (id: string, value: number) => void;
  onSubmit: (item: QueryReviewQueueItem) => Promise<void>;
}) {
  const [showAllResults, setShowAllResults] = useState(false);
  const intentAvailable = hasReviewIntent(item);
  const isSaving = busy === `review-save:${item.id}`;
  const shownResults = showAllResults ? item.results : item.results.slice(0, 6);
  return (
    <article className="review-item">
      <header className="review-item-header">
        <div>
          <div className="review-status-line">
            <span className={intentAvailable ? "admin-tag live" : "admin-tag"}>{!intentAvailable ? "Inspect only" : item.reviewedAt ? "Reviewed" : "Pending"}</span>
            <time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time>
          </div>
          <h2>{intentAvailable ? item.query : "Search intent unavailable"}</h2>
          {!intentAvailable ? <p>Privacy settings hid the query, so mood fit cannot be assessed.</p> : null}
          {intentAvailable && item.optimizedQuery && item.optimizedQuery !== item.query ? <p>{item.optimizedQuery}</p> : null}
        </div>
        <div className="review-meta">
          <span>{item.watchContext === "group" ? "Together" : "For Me"}</span>
          <span>{item.resultCount} {item.resultCount === 1 ? "result" : "results"}</span>
          {item.reviewedAt ? <span>Reviewed {formatDate(item.reviewedAt)}</span> : null}
        </div>
      </header>

      {!item.results.length ? (
        <p className="panel-copy">{item.resultCount ? "No result details were retained." : "This search returned no results."}</p>
      ) : shownResults.length < item.results.length || item.results.length < item.resultCount ? (
        <p className="panel-copy">Showing {shownResults.length} of {item.results.length} retained results</p>
      ) : null}
      {shownResults.length ? <ol className="review-results">
        {shownResults.map((result, index) => (
          <li key={result.id}>
            <span aria-label={displayedPickAccessibilityLabel(index)}>{displayedPickLabel(index)}</span>
            <strong>
              {result.title}
              {result.year ? ` (${result.year})` : ""}
            </strong>
            <em>{availabilityLabels[result.availabilityGroup]} · {result.mediaType === "tv" ? "Series" : "Film"} · {result.genres.join(", ") || "Genres not cached"}</em>
            <p>{result.matchExplanation || "Match explanation not retained."}</p>
          </li>
        ))}
      </ol> : null}

      {item.results.length > 6 ? (
        <button className="tab-button" type="button" aria-expanded={showAllResults} onClick={() => setShowAllResults((current) => !current)}>
          {showAllResults ? "Show first 6 results" : `Show all ${item.results.length} retained results`}
        </button>
      ) : null}
      {dirty ? (
        <div className="review-unsaved">
          <span role="status">Unsaved changes</span>
          {onDiscard ? (
            <button className="tab-button" type="button" disabled={Boolean(busy)} onClick={() => {
              if (window.confirm("Discard this review’s unsaved note and rating?")) onDiscard(item);
            }}>
              Discard this review’s changes
            </button>
          ) : null}
        </div>
      ) : null}
      {intentAvailable ? <div className="review-feedback-row">
        <div className="review-fit">
          <span className="panel-copy">{rating ? reviewRatingLabel(rating) : "Choose a rating to save"}</span>
          <div className="review-rating" role="group" aria-label={`Mood fit rating for ${item.query}`}>
            {[1, 2, 3, 4, 5].map((value) => (
              <button
                key={value}
                type="button"
                className={rating === value ? "active" : ""}
                onClick={() => onRatingChange(item.id, value)}
                disabled={Boolean(busy)}
                aria-pressed={rating === value}
                aria-label={`${value} of 5: ${reviewRatingLabel(value)}`}
                title={reviewRatingLabel(value)}
              >
                <Star size={14} weight={rating >= value ? "fill" : "regular"} aria-hidden="true" />
                {value}
              </button>
            ))}
          </div>
        </div>
        <label className="review-note">
          <span>Review note (optional)</span>
          <textarea
            name={`review-note-${encodeURIComponent(item.id)}`}
            autoComplete="off"
            rows={3}
            maxLength={1000}
            value={draft}
            onChange={(event) => onDraftChange(item.id, event.target.value)}
            disabled={Boolean(busy)}
          />
        </label>
        <button type="button" className="review-save-button" onClick={() => void onSubmit(item)} disabled={Boolean(busy) || rating < 1}>
          {isSaving ? <SpinnerGap size={16} className="spin" aria-hidden="true" /> : <CheckCircle size={16} aria-hidden="true" />}
          Save review
        </button>
      </div> : null}
    </article>
  );
}

function ReviewQueueState({ children, visible }: { children: ReactNode; visible: boolean }) {
  return (
    <div className={visible ? "empty-results" : "sr-only"} role="status" aria-live="polite" aria-atomic="true">
      {children}
    </div>
  );
}

function PanelTitle({ icon, title }: { icon: ReactNode; title: string }) {
  return (
    <div className="panel-title">
      {icon}
      <h2>{title}</h2>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function formatDate(value?: string) {
  if (!value) return "not synced";
  return new Date(value).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function reviewStatusLabel(status: QueryReviewStatus) {
  if (status === "pending") return "Inbox";
  if (status === "reviewed") return "Reviewed";
  return "All";
}

function reviewRatingLabel(value: number) {
  if (value <= 1) return "Poor mood fit";
  if (value === 2) return "Weak mood fit";
  if (value === 3) return "Mixed mood fit";
  if (value === 4) return "Good mood fit";
  return "Excellent mood fit";
}
