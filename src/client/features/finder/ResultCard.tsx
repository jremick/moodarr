import { BookmarkSimple, Heart, Info, Play, SpinnerGap, ThumbsDown, ThumbsUp } from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { availabilityLabels } from "../../availability";
import type { ItemSummary, RequestPreview, WatchContext } from "../../../shared/types";
import { parseSeasonSelection, requestPreviewMatchesSeasons } from "./seasonSelection";
import { pickAngle, pickMetadata, pickReason } from "./pickPresentation";
import {
  displayedPickAccessibilityLabel,
  displayedPickLabel,
  formatItemDescription,
  requestActionKind,
  resultAvailabilityFocusId,
  trailerUrl,
  type RecommendationFeedback
} from "./finderModel";
import "./ResultCard.css";

interface ResultCardProps {
  item: ItemSummary;
  rankIndex?: number;
  animationIndex: number;
  variant?: "lead" | "alternative" | "standard";
  leadItem?: ItemSummary;
  promotedPlex?: boolean;
  watchContext?: WatchContext;
  onSkip?: () => void;
  preview: RequestPreview | null;
  previewPending: boolean;
  feedback?: RecommendationFeedback;
  feedbackPending?: boolean;
  preferredExample: boolean;
  busy: string;
  seasonSelection: string;
  onSeasonSelection: (value: string) => void;
  onFeedback: (item: ItemSummary, feedback: RecommendationFeedback) => void;
  onPreferredExample: (item: ItemSummary) => void;
  onPreviewRequest: (item: ItemSummary) => Promise<void>;
  onCreateRequest: () => Promise<void>;
  onCancelRequestPreview: () => void;
  canRequest: boolean;
}

function SeasonChoices({ item, seasonSelection, onSeasonSelection, busy }: Pick<ResultCardProps, "item" | "seasonSelection" | "onSeasonSelection" | "busy">) {
  const helpId = useId();
  const seasons = parseSeasonSelection(seasonSelection);
  const invalid = seasonSelection.trim().length > 0 && !seasons;

  function toggle(season: number) {
    const selection = new Set(seasons);
    if (selection.has(season)) selection.delete(season);
    else selection.add(season);
    onSeasonSelection([...selection].sort((a, b) => a - b).join(", "));
  }

  return (
    <div className="pick-seasons" role="group" aria-label={`Choose seasons for ${item.title}`}>
      <label>
        <span>Seasons</span>
        <input
          aria-label={`Seasons for ${item.title}`}
          aria-describedby={helpId}
          aria-invalid={invalid || undefined}
          name={`season-${encodeURIComponent(item.id)}`}
          type="text"
          autoComplete="off"
          placeholder="1, 2, 3"
          maxLength={600}
          required
          disabled={Boolean(busy)}
          value={seasonSelection}
          onChange={(event) => onSeasonSelection(event.target.value)}
        />
      </label>
      <div className="pick-season-options">
        {[1, 2, 3].map((season) => {
          const selected = seasons?.includes(season) ?? false;
          return (
            <button
              type="button"
              key={season}
              aria-label={`Season ${season}`}
              aria-pressed={selected}
              disabled={Boolean(busy) || invalid || (!selected && seasons?.length === 100)}
              onClick={() => toggle(season)}
            >
              {season}
            </button>
          );
        })}
      </div>
      <small id={helpId}>
        {invalid
          ? "Use numbers from 1 to 1000, separated by commas (up to 100 seasons)."
          : "Choose or type seasons separated by commas. Season availability is unverified."}
      </small>
    </div>
  );
}

const feedbackOptions = [
  { value: "up", label: "More like", text: "More like this", Icon: ThumbsUp },
  { value: "maybe", label: "Maybe", text: "Maybe", Icon: BookmarkSimple },
  { value: "down", label: "Less like", text: "Less like this", Icon: ThumbsDown }
] as const;

export function ResultCard(props: ResultCardProps) {
  const {
    item, rankIndex, variant = "standard", animationIndex, leadItem, promotedPlex, watchContext, onSkip,
    preview, previewPending, feedback, feedbackPending = false, preferredExample, busy, seasonSelection,
    onFeedback, onPreferredExample, onPreviewRequest, onCreateRequest, onCancelRequestPreview, canRequest
  } = props;
  const [showDescription, setShowDescription] = useState(false);
  const [failedPosterUrl, setFailedPosterUrl] = useState<string | null>(null);
  const descriptionId = useId();
  const titleId = useId();
  const requestAttemptDescriptionId = useId();
  const requestSummaryId = useId();
  const feedbackHelpId = useId();
  const confirmationRef = useRef<HTMLDivElement | null>(null);
  const requestTriggerRef = useRef<HTMLButtonElement | null>(null);
  const detailsTriggerRef = useRef<HTMLButtonElement | null>(null);

  const lead = variant === "lead";
  const requestAction = requestActionKind(item);
  const isRequestAttempt = requestAction === "attempt";
  const isPreviewForItem = canRequest && Boolean(requestAction) && preview?.item.id === item.id
    && preview.request.mediaType === item.mediaType && requestPreviewMatchesSeasons(preview, seasonSelection);
  const requestBlocked = isPreviewForItem && !preview.canRequest;
  const isCreatingRequest = busy === "create" && isPreviewForItem;
  const feedbackDisabled = feedbackPending || Boolean(busy);
  const needsSeason = Boolean(requestAction) && item.mediaType === "tv";
  const hasPlexItemLink = Boolean(item.plex?.url || item.plex?.appUrl);
  const plexHref = item.plex?.available ? item.plex.url || item.plex.appUrl || item.plex.homeUrl : undefined;
  const showAvailability = !requestBlocked && (item.availabilityGroup !== "available_in_plex" || !plexHref);
  const availability = isRequestAttempt ? "Unchecked"
    : item.availabilityGroup === "not_in_plex_requestable" && requestAction ? "Request only"
      : availabilityLabels[item.availabilityGroup];
  const { brief, full } = pickReason(item);
  const rank = rankIndex === undefined ? undefined : displayedPickLabel(rankIndex);
  const angle = promotedPlex ? "Highest on Plex"
    : lead && rankIndex === 0 ? "First pick"
      : variant === "alternative" ? pickAngle(item, leadItem) ?? rank : rank;
  const shared = watchContext === "group";
  const feedbackHelp = shared ? "Together feedback shapes picks for everyone." : "Feedback shapes your future picks.";

  useEffect(() => {
    if (isPreviewForItem) confirmationRef.current?.focus();
  }, [isPreviewForItem]);

  function cancelRequestPreview() {
    onCancelRequestPreview();
    window.requestAnimationFrame(() => requestTriggerRef.current?.focus());
  }

  function feedbackButton({ value, label, text, Icon }: typeof feedbackOptions[number]) {
    const selected = feedback === value;
    const description = `${label} ${item.title}`;
    return (
      <button
        key={value}
        type="button"
        id={value === "down" ? `result-less-like-${encodeURIComponent(item.id)}` : undefined}
        onClick={() => onFeedback(item, value)}
        disabled={feedbackDisabled}
        aria-pressed={selected}
        aria-label={description}
        title={description}
        aria-describedby={feedbackHelpId}
      >
        <Icon size={16} weight={selected ? "fill" : "regular"} aria-hidden="true" />
        {text}
      </button>
    );
  }

  const skipButton = onSkip && !preview ? (
    <button type="button" aria-label={`Skip ${item.title} for now`} onClick={onSkip} disabled={feedbackDisabled} title="Hide for this search only">
      Skip for now
    </button>
  ) : null;

  return (
    <article
      id={`result-card-${encodeURIComponent(item.id)}`}
      className={`result-card pick-card pick-${variant} ${item.availabilityGroup}${isPreviewForItem ? " has-request-preview" : ""}`}
      aria-labelledby={titleId}
      tabIndex={-1}
      style={{ "--index": Math.min(animationIndex, 5) } as CSSProperties}
      aria-busy={feedbackPending}
    >
      <div className={`pick-body${needsSeason && canRequest ? " pick-with-seasons" : ""}`}>
        <div className="pick-poster">
          {!item.posterUrl || failedPosterUrl === item.posterUrl ? (
            <span>Poster unavailable</span>
          ) : (
            <img
              src={item.posterUrl}
              alt=""
              width="336"
              height="504"
              loading={lead ? "eager" : "lazy"}
              decoding="async"
              onError={() => setFailedPosterUrl(item.posterUrl)}
            />
          )}
        </div>
        <div className="pick-heading">
          {angle ? <span className="pick-angle">{angle}</span> : null}
          <h3 id={titleId}>{item.title}</h3>
          <p className="pick-facts">
            {pickMetadata(item)}
            {showAvailability ? (
              <span id={resultAvailabilityFocusId(item.id)} className={`availability-state ${item.availabilityGroup}`} tabIndex={-1}>
                <span aria-hidden="true"> · </span><span>{availability}</span>
              </span>
            ) : null}
          </p>
        </div>
        <div className="pick-story">
          {brief ? <p className="reason">{brief}</p> : null}
          {isRequestAttempt && !requestBlocked ? (
            <p id={requestAttemptDescriptionId} className="pick-warning">Seerr hasn’t checked the catalog match or availability.</p>
          ) : null}
          {item.availabilityGroup === "partially_available" && !requestBlocked ? (
            <p className="pick-warning">Check which seasons are available before watching.</p>
          ) : null}
        </div>
        <div className="pick-decision">
          {needsSeason && canRequest ? <SeasonChoices {...props} /> : null}
          {requestAction && !canRequest ? <p className="pick-warning">Requests are disabled for this account.</p> : null}
          <div className="pick-actions">
            {plexHref ? (
              <a
                className="plex-tab"
                href={plexHref}
                target="_blank"
                rel="noreferrer"
                aria-label={hasPlexItemLink ? `Open Plex: ${item.title}` : `Open Plex home; ${item.title} is available`}
                title={hasPlexItemLink ? "Open in Plex" : "Open Plex home"}
              >Open Plex</a>
            ) : null}
            {!item.plex?.available && !requestAction && item.seerr?.url ? (
              <a className="seerr-tab" href={item.seerr.url} target="_blank" rel="noreferrer" aria-label={`Open Seerr: ${item.title}`} title="Open in Seerr">Open Seerr</a>
            ) : null}
            {requestAction && !isPreviewForItem ? (
              <>
                <button
                  ref={requestTriggerRef}
                  type="button"
                  className={isRequestAttempt ? "request-tab request-attempt-tab" : "request-tab"}
                  onClick={() => void onPreviewRequest(item)}
                  disabled={Boolean(busy) || previewPending || (needsSeason && !parseSeasonSelection(seasonSelection)) || !canRequest}
                  aria-busy={previewPending}
                  aria-describedby={isRequestAttempt ? requestAttemptDescriptionId : undefined}
                  aria-label={previewPending
                    ? `Preparing Seerr request${isRequestAttempt ? " attempt" : ""} preview for ${item.title}`
                    : `Preview Seerr request${isRequestAttempt ? " attempt" : ""} for ${item.title}`}
                >
                  {previewPending ? <SpinnerGap size={15} className="spin" aria-hidden="true" /> : null}
                  {previewPending ? "Preparing…" : isRequestAttempt ? "Preview request attempt" : "Preview request"}
                </button>
                {previewPending ? (
                  <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
                    Preparing Seerr request{isRequestAttempt ? " attempt" : ""} preview for {item.title}.
                  </span>
                ) : null}
              </>
            ) : null}
            <button
              type="button"
              ref={detailsTriggerRef}
              className="pick-details-toggle"
              onClick={() => setShowDescription((current) => !current)}
              aria-expanded={showDescription}
              aria-controls={descriptionId}
              aria-label={`${showDescription ? "Hide details for" : "Details for"} ${item.title}`}
            >
              {showDescription ? "Hide details" : "Details"}
            </button>
          </div>
        </div>
      </div>
      {isPreviewForItem ? (
        <div
          ref={confirmationRef}
          className="confirm-box compact-confirm"
          role="region"
          aria-label={`${!preview.canRequest ? "Request blocked" : isRequestAttempt ? "Confirm request attempt" : "Confirm request"} for ${preview.request.title}`}
          aria-describedby={preview.canRequest && isRequestAttempt ? `${requestSummaryId} ${requestAttemptDescriptionId}-warning` : requestSummaryId}
          aria-busy={isCreatingRequest}
          tabIndex={-1}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || busy) return;
            event.preventDefault();
            cancelRequestPreview();
          }}
        >
          <strong>{preview.canRequest ? preview.confirmationPhrase : "Request blocked"}</strong>
          {preview.canRequest ? (
            <span id={requestSummaryId}>
              {isRequestAttempt ? "Ready to attempt Seerr request" : "Ready to request"}: {preview.request.title}
              {preview.request.seasons?.length ? `, ${preview.request.seasons.length === 1 ? "season" : "seasons"} ${preview.request.seasons.join(", ")}` : ""}
            </span>
          ) : (
            <span id={requestSummaryId}>{preview.blockedReason ?? "This title cannot be requested."}</span>
          )}
          {preview.canRequest && isRequestAttempt ? (
            <span id={`${requestAttemptDescriptionId}-warning`} className="request-attempt-warning">
              Catalog match and availability have not been checked by Seerr. Moodarr will send TMDB {preview.request.mediaId}. Confirm the resulting title in Seerr.
            </span>
          ) : null}
          <div className="confirm-actions">
            {preview.canRequest ? (
              <button type="button" onClick={() => void onCreateRequest()} disabled={Boolean(busy)} aria-busy={isCreatingRequest}>
                {isCreatingRequest ? <SpinnerGap size={15} className="spin" aria-hidden="true" /> : null}
                {isCreatingRequest ? "Requesting…" : isRequestAttempt ? "Confirm Request Attempt" : "Confirm Request"}
              </button>
            ) : null}
            <button type="button" className="confirm-cancel" onClick={cancelRequestPreview} disabled={Boolean(busy)}>
              {!preview.canRequest ? "Dismiss" : isRequestAttempt ? "Cancel Request Attempt" : "Cancel Request"}
            </button>
            {isCreatingRequest ? (
              <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
                Requesting {preview.request.title} in Seerr.
              </span>
            ) : null}
          </div>
        </div>
      ) : null}
      <div
        id={descriptionId}
        className="result-details"
        hidden={!showDescription}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          setShowDescription(false);
          detailsTriggerRef.current?.focus();
        }}
      >
        <div className="pick-details-meta">
          {rankIndex !== undefined ? (
            <span role="group" aria-label={displayedPickAccessibilityLabel(rankIndex)}>{rank}</span>
          ) : null}
          {item.genres.length ? <span>{item.genres.join(", ")}</span> : null}
          {item.contentRating ? <span>{item.contentRating}</span> : null}
        </div>
        {full ? <p><strong>Why this pick</strong> {full}</p> : null}
        <p>{formatItemDescription(item)}</p>
        {!requestBlocked ? <p>{item.availabilityExplanation}</p> : null}
        <div className="pick-links">
          <a href={trailerUrl(item)} target="_blank" rel="noreferrer" aria-label={`Find trailer for ${item.title}`}>
            <Play size={15} aria-hidden="true" /> Trailer
          </a>
          {item.imdbUrl ? (
            <a href={item.imdbUrl} target="_blank" rel="noreferrer" aria-label={`Open ${item.title} on IMDb`}>
              <Info size={15} aria-hidden="true" /> IMDb
            </a>
          ) : null}
        </div>
        {!isPreviewForItem ? (
          <div className="pick-feedback" role="group" aria-label={`Feedback for ${item.title}`}>
            <p id={feedbackHelpId}>{feedbackHelp} Select a rating again to clear it.</p>
            {feedbackOptions.filter(({ value }) => !lead || value !== "up").map(feedbackButton)}
            <button
              type="button"
              onClick={() => onPreferredExample(item)}
              disabled={feedbackDisabled}
              aria-pressed={preferredExample}
              aria-label={preferredExample ? `Remove ${item.title} as a preferred mood example` : `Mark ${item.title} as a preferred mood example`}
              title={preferredExample ? "Remove preferred mood example" : "Mark as preferred mood example"}
              aria-describedby={feedbackHelpId}
            >
              <Heart size={16} weight={preferredExample ? "fill" : "regular"} aria-hidden="true" /> Preferred mood example
            </button>
            {!lead ? skipButton : null}
          </div>
        ) : null}
      </div>
      {lead && !isPreviewForItem ? (
        <div className="pick-footer">
          {shared ? <p>{feedbackHelp}</p> : null}
          {feedbackButton(feedbackOptions[0])}
          {skipButton}
        </div>
      ) : null}
    </article>
  );
}
