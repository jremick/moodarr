import {
  BookmarkSimple,
  CopySimple,
  GearSix,
  Info,
  List,
  ListChecks,
  Microphone,
  Sparkle,
  SpinnerGap,
  ThumbsUp,
  Trash,
  WarningCircle
} from "@phosphor-icons/react";
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { ResultCard } from "./ResultCard";
import type { FinderAvailabilityGroup } from "../../availability";
import { maxSearchQueryLength, maxSearchResultLimit } from "../../chatCriteria";
import { applyRuntimeRange, clearRuntimeRange, describeRuntimeRange } from "../../../shared/runtime";
import type { AiRerankStatus, ItemSummary, MediaType, RequestPreview, SearchFilters, WatchContext } from "../../../shared/types";
import {
  availabilityFromScope,
  availabilityScopeFromFilters,
  type AvailabilityScope,
  type ChatMessage,
  type DisplayMode,
  type RecommendationFeedback,
  type SavedQuery,
  type SearchProgressState,
  type VoiceState
} from "./finderModel";

import "./FinderView.css";

const genreOptions: [string, string][] = [
  ["", "Any style"],
  ["Comedy", "Comedy"],
  ["Documentary", "Documentary"],
  ["Fantasy", "Fantasy"],
  ["Adventure", "Adventure"],
  ["Family", "Family"],
  ["Animation", "Animation"],
  ["Action", "Action"],
  ["Drama", "Drama"],
  ["Horror", "Horror"],
  ["Mystery", "Mystery"],
  ["Romance", "Romance"],
  ["Science Fiction", "Sci-Fi"],
  ["Thriller", "Thriller"]
];

const starterBriefs = [
  "A funny, magical adventure",
  "A cosy mystery series",
  "A warm movie under 90 minutes",
  "A thoughtful sci-fi film"
];

function DisplayModeSelect({
  displayMode,
  onDisplayModeChange
}: {
  displayMode: DisplayMode;
  onDisplayModeChange: (mode: DisplayMode) => void;
}) {
  return (
    <label className="display-mode-field">
      <span>View</span>
      <select name="result-view-mode" value={displayMode} onChange={(event) => onDisplayModeChange(event.target.value as DisplayMode)} aria-label="Result view mode" title="Result view mode">
        <option value="compact">Compact</option>
        <option value="comfortable">Comfort</option>
        <option value="list">List</option>
      </select>
    </label>
  );
}

interface FinderProps {
  submittedPrompt?: string;
  catalogEmpty?: boolean;
  canSaveQueries?: boolean;
  searchPlexOnly?: () => Promise<void>;
  chatDraft: string;
  setChatDraft: (value: string) => void;
  chatMessages: ChatMessage[];
  notice: string;
  aiRerankStatus?: AiRerankStatus | null;
  searchError?: string;
  appliedCriteriaSummary?: string;
  feedbackUndo?: { title: string; pending: boolean; undo: () => void };
  voiceState: VoiceState;
  startVoiceTranscription: () => void;
  busy: string;
  searchProgress: SearchProgressState | null;
  grouped: { group: FinderAvailabilityGroup; items: ItemSummary[] }[];
  rankIndexByItemId: ReadonlyMap<string, number>;
  preview: RequestPreview | null;
  previewPendingItemId: string | null;
  feedbackByItem: Record<string, RecommendationFeedback>;
  pendingFeedbackItemIds?: ReadonlySet<string>;
  feedbackWatchContext?: WatchContext;
  preferredExampleByItem: Record<string, boolean>;
  seasonSelections: Record<string, string>;
  onSeasonSelection: (itemId: string, value: string) => void;
  submitChat: (event?: FormEvent, promptOverride?: string, mode?: "replace" | "refine") => Promise<void>;
  updateRecommendationFeedback: (item: ItemSummary, feedback: RecommendationFeedback) => void;
  togglePreferredExample: (item: ItemSummary) => void;
  previewRequest: (item: ItemSummary) => Promise<void>;
  createRequest: () => Promise<void>;
  cancelRequestPreview: () => void;
  displayMode: DisplayMode;
  hasSearchSession: boolean;
  criteriaDirty: boolean;
  latestSuccessfulQuery: string;
  savedQueries: SavedQuery[];
  copyLatestSuccessfulQuery: () => Promise<void>;
  saveLatestSuccessfulQuery: () => void;
  runSavedQuery: (query: string) => Promise<void>;
  deleteSavedQuery: (id: string) => void;
  resetSearchSession: () => void;
  rerunWithCurrentCriteria: () => Promise<void>;
  canRequest: boolean;
  canUseAi: boolean;
  filters: SearchFilters;
  resultLimit: number;
  watchContext: WatchContext;
  showRatedItems: boolean;
  onCriteriaChange: (change: { filters?: SearchFilters; resultLimit?: number; watchContext?: WatchContext; showRatedItems?: boolean }) => void;
  onDisplayModeChange: (mode: DisplayMode) => void;
  brand: ReactNode;
  accountControl: ReactNode;
  adminAccessRequired: boolean;
  aboutOpen: boolean;
  onOpenReview: () => void;
  onOpenSettings: () => void;
  onToggleAbout: () => void;
}

function focusPrompt() {
  window.requestAnimationFrame(() => document.getElementById("finder-chat-prompt")?.focus());
}

function focusResults() {
  window.requestAnimationFrame(() => document.getElementById("finder-results-heading")?.focus());
}

function focusPick(item: ItemSummary) {
  window.requestAnimationFrame(() => document.getElementById(`result-card-${encodeURIComponent(item.id)}`)?.focus());
}

export function FinderView(props: FinderProps) {
  const { busy, hasSearchSession, chatDraft, submittedPrompt, searchError, feedbackUndo, notice, voiceState, watchContext } = props;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [refinement, setRefinement] = useState<{ ranks: FinderProps["rankIndexByItemId"]; draft: string } | null>(null);
  const refining = refinement !== null && refinement.ranks === props.rankIndexByItemId;
  const ranks = props.rankIndexByItemId;
  // A successful response replaces the rank map. Failed searches keep the previous view and its undo history.
  const [previous, setView] = useState<PickView | null>(null);
  const view: PickView = previous?.ranks === ranks ? previous : { ranks, skipped: [], plexOnly: false, expanded: false };
  const ordered = useMemo(() => props.grouped.flatMap(({ items }) => items)
    .sort((a, b) => (ranks.get(a.id) ?? Infinity) - (ranks.get(b.id) ?? Infinity)), [props.grouped, ranks]);
  const hasDraft = Boolean(chatDraft.trim());
  const editing = hasSearchSession && !refining && chatDraft.trim() !== submittedPrompt?.trim();
  const updating = hasSearchSession && !refining && !editing && !searchError;
  const showStart = !hasSearchSession && !searchError && busy !== "search" && !props.catalogEmpty;
  const showAiFallback = busy !== "search" && props.aiRerankStatus?.status === "fallback";
  const voiceLabel = voiceState === "listening" ? "Stop voice transcription" : "Start voice transcription";

  function toggleRefinement() {
    if (refining) {
      props.setChatDraft(refinement.draft);
      setRefinement(null);
    } else {
      setRefinement({ ranks: props.rankIndexByItemId, draft: chatDraft });
      props.setChatDraft("");
    }
    focusPrompt();
  }

  function submit() {
    if (busy || (!hasDraft && !updating)) return;
    if (updating) void props.rerunWithCurrentCriteria();
    else void props.submitChat(undefined, undefined, refining ? "refine" : "replace");
  }

  function startOver() {
    setFiltersOpen(false);
    setRefinement(null);
    props.resetSearchSession();
    focusPrompt();
  }

  return (
    <section id="finder-view" className="finder-desk" tabIndex={-1}>
      <FinderMenu
        {...props}
        currentPicks={ordered.slice(0, 3).filter((item) => !view.skipped.includes(item.id))}
        onJump={(item) => {
          setView({ ...view, expanded: true, plexOnly: false });
          focusPick(item);
        }}
      />
      <section className="finder-start">
        <h2><label htmlFor="finder-chat-prompt">{refining ? "What would you change?" : "What are you in the mood for?"}</label></h2>
        {refining && submittedPrompt ? <p className="finder-note">Refining “{submittedPrompt}”</p> : null}
        <form className="finder-composer" onSubmit={(event) => { event.preventDefault(); submit(); }}>
          <div className="finder-field">
            <textarea
              id="finder-chat-prompt"
              aria-label="Finder chat prompt"
              name="moodarr-query"
              autoComplete="off"
              value={chatDraft}
              rows={1}
              maxLength={maxSearchQueryLength}
              placeholder={refining ? "A little funnier, or something shorter…" : "A mood, a title or a little of both"}
              onChange={(event) => props.setChatDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing && !event.shiftKey) {
                  event.preventDefault();
                  submit();
                }
              }}
            />
            {voiceState !== "unsupported" ? (
              <button type="button" className="finder-button finder-voice" aria-label={voiceLabel} title={voiceLabel}
                aria-pressed={voiceState === "listening"} onClick={props.startVoiceTranscription}>
                <Microphone size={19} aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <button type="button" className="finder-button" aria-expanded={filtersOpen} aria-controls="finder-filters"
            onClick={() => setFiltersOpen(!filtersOpen)}>Filters</button>
          <button id="finder-recommendation-action" className="finder-button finder-primary" type="submit"
            disabled={Boolean(busy) || (!hasDraft && !updating)}>
            {busy === "search" ? <SpinnerGap size={18} className="spin" aria-hidden="true" /> : null}
            {refining ? "Apply refinement" : updating && props.criteriaDirty ? "Update picks" : "Find picks"}
          </button>
        </form>
        {!showStart ? <a className="skip-link" href="#finder-results-heading">Skip to results</a> : null}
        <div id="finder-filters" hidden={!filtersOpen}>
          <CriteriaBar {...props} />
        </div>
        {watchContext === "group" ? <p className="finder-note" id="finder-context-help" role="status">
          Together uses a shared profile. Feedback on Together results can change recommendations for everyone using this Moodarr.
        </p> : null}
        {hasSearchSession && busy !== "search" ? (
          <div className="finder-edit">
            <span role="status">
              {searchError ? null : props.criteriaDirty ? "Filters changed. Showing the previous picks until you search again."
                : editing ? "Find picks replaces your previous search." : null}
            </span>
            <button type="button" className="finder-link" onClick={toggleRefinement} disabled={Boolean(busy)}>
              {refining ? "Cancel refinement" : "Refine search"}
            </button>
          </div>
        ) : null}
      </section>
      {!props.canUseAi || notice || showAiFallback ? (
        <div className="finder-notices">
          {!props.canUseAi ? (
            <div className="notice capability-notice" role="status">
              <Info size={16} aria-hidden="true" />
              AI ranking is disabled for this account. Moodarr will use local ranking.
            </div>
          ) : null}
          {showAiFallback ? (
            <div className="notice finder-notice ai-rerank-fallback-notice" role="status" aria-live="polite" aria-atomic="true">
              <WarningCircle size={16} aria-hidden="true" />
              AI reranking failed for this search. Moodarr kept the results from the earlier search steps.
            </div>
          ) : null}
          {notice ? (
            <div className="notice finder-notice" role="status" aria-live="polite" aria-atomic="true">
              <Info size={16} aria-hidden="true" />
              {notice}
            </div>
          ) : null}
        </div>
      ) : null}
      {feedbackUndo ? <div className="feedback-undo">
        <span role="status">Less like {feedbackUndo.title} saved.</span>
        <button className="finder-link" type="button" disabled={Boolean(busy) || feedbackUndo.pending} onClick={feedbackUndo.undo}>Undo</button>
      </div> : null}
      {showStart ? !hasDraft && (
        <section className="finder-examples" aria-label="Starter briefs">
          <h2>Try a starting point</h2>
          <div className="finder-actions">
            {starterBriefs.map((prompt) => (
              <button className="finder-button" key={prompt} type="button" onClick={() => { props.setChatDraft(prompt); focusPrompt(); }}>{prompt}</button>
            ))}
          </div>
        </section>
      ) : (
        <FinderPicks {...props} view={view} setView={setView} ordered={ordered} />
      )}
      {hasSearchSession || searchError ? (
        <footer className="finder-footer">
          <button className="finder-link" type="button" onClick={startOver} disabled={Boolean(busy)}>New search</button>
        </footer>
      ) : null}
    </section>
  );
}

function FinderMenu(props: FinderProps & { currentPicks: ItemSummary[]; onJump: (item: ItemSummary) => void }) {
  const { watchContext, adminAccessRequired, busy } = props;
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const chatLog = useRef<HTMLDivElement>(null);
  const summary = !props.searchError && !busy
    ? props.chatMessages.findLast((message) => message.kind === "search" && message.role === "assistant")
    : undefined;
  useEffect(() => {
    if (open && chatLog.current) chatLog.current.scrollTop = chatLog.current.scrollHeight;
  }, [open, props.chatMessages]);
  return (
    <header className="finder-header" onKeyDown={(event) => {
      if (event.key === "Escape" && open && !props.aboutOpen) {
        setOpen(false);
        menuButton.current?.focus();
      }
    }}>
      <div className="finder-top">
        {props.brand}
        <div className="finder-audience" role="group" aria-label="Who is watching?">
          <button type="button" aria-pressed={watchContext === "solo"} onClick={() => props.onCriteriaChange({ watchContext: "solo" })}>For me</button>
          <button type="button" aria-pressed={watchContext === "group"} aria-describedby={watchContext === "group" ? "finder-context-help" : undefined}
            onClick={() => props.onCriteriaChange({ watchContext: "group" })}>Together</button>
        </div>
        <button className="finder-button finder-menu-button" ref={menuButton} type="button" aria-label="Finder menu" title="Finder menu"
          aria-expanded={open} aria-controls="finder-utilities" onClick={() => setOpen(!open)}>
          <List size={21} aria-hidden="true" />
        </button>
      </div>
      <aside id="finder-utilities" aria-label="Finder tools" hidden={!open}>
        <div className="finder-account">
          {props.accountControl}
          <nav className="finder-actions" aria-label="Administration">
            <button type="button" className="finder-button" onClick={props.onOpenReview} disabled={Boolean(busy)}
              aria-label={adminAccessRequired ? "Open review queue and unlock admin access" : "Open review queue"}>
              <ListChecks size={18} aria-hidden="true" /> Review
            </button>
            <button type="button" className="finder-button" onClick={props.onOpenSettings} disabled={Boolean(busy)}
              aria-label={adminAccessRequired ? "Open settings and unlock admin access" : "Open settings"}>
              <GearSix size={18} aria-hidden="true" /> {adminAccessRequired ? "Unlock admin" : "Settings"}
            </button>
            <button type="button" className="finder-button" id="credits-button" onClick={props.onToggleAbout}
              aria-label={props.aboutOpen ? "Close About and credits" : "Open About and credits"} aria-expanded={props.aboutOpen}
              aria-controls="credits-panel"><Info size={18} aria-hidden="true" /> About</button>
          </nav>
        </div>
        <SavedQueriesPanel
          latestSuccessfulQuery={props.latestSuccessfulQuery}
          savedQueries={props.savedQueries}
          canSave={Boolean(props.canSaveQueries)}
          busy={busy}
          onCopyLatest={props.copyLatestSuccessfulQuery}
          onSaveLatest={props.saveLatestSuccessfulQuery}
          onRunSaved={async (query) => { setOpen(false); await props.runSavedQuery(query); }}
          onDeleteSaved={props.deleteSavedQuery}
        />
        <section className="finder-history">
          <h2>Recent conversation</h2>
          <div className="chat-log" role="log" aria-live="polite" aria-label="Conversation history" ref={chatLog}>
            {!props.chatMessages.length ? <p className="finder-note">Your conversation will appear here.</p> : null}
            {props.chatMessages.map((message) => (
              <div className={`chat-message ${message.role}`} key={message.id}>
                <span>{message.text}</span>
                {message === summary ? (
                  <div className="finder-actions">
                    {props.currentPicks.map((item) => (
                      <button type="button" className="finder-button" key={item.id} aria-label={`Go to ${item.title}`}
                        onClick={() => { setOpen(false); props.onJump(item); }}>
                        {item.title}
                      </button>
                    ))}
                  </div>
                ) : null}
                {message.refinementOptions?.length ? (
                  <div className="refinement-options" aria-label="Follow-up refinement options">
                    {message.refinementOptions.map((option) => (
                      <button key={option.label} type="button" aria-label={`Refine search: ${option.label}`} disabled={Boolean(busy)}
                        onClick={() => { setOpen(false); void props.submitChat(undefined, option.prompt, "refine"); }}>
                        {option.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      </aside>
    </header>
  );
}

function SavedQueriesPanel({
  canSave,
  latestSuccessfulQuery,
  savedQueries,
  busy,
  onCopyLatest,
  onSaveLatest,
  onRunSaved,
  onDeleteSaved
}: {
  canSave: boolean;
  latestSuccessfulQuery: string;
  savedQueries: SavedQuery[];
  busy: string;
  onCopyLatest: () => Promise<void>;
  onSaveLatest: () => void;
  onRunSaved: (query: string) => Promise<void>;
  onDeleteSaved: (id: string) => void;
}) {
  const hasLatest = Boolean(latestSuccessfulQuery.trim());

  return (
    <section id="finder-query-history" className="saved-queries" aria-label="Queries">
      <div className="saved-queries-header">
        <h2>Saved searches</h2>
        <div className="saved-query-actions">
          <button type="button" onClick={() => void onCopyLatest()} disabled={!hasLatest} aria-label="Copy latest successful query" title="Copy latest">
            <CopySimple size={15} aria-hidden="true" />
          </button>
          <button type="button" onClick={onSaveLatest} disabled={!canSave || !hasLatest} aria-label="Save latest successful query" title="Save latest">
            <BookmarkSimple size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
      <p className="finder-note">{canSave ? "Saved in this browser for your account." : "Sign in to save searches in this browser."}</p>
      {hasLatest ? <p className="latest-query">{latestSuccessfulQuery}</p> : null}
      {!hasLatest && savedQueries.length === 0 ? <p className="empty-query-history">Saved queries will appear here.</p> : null}
      {savedQueries.length ? (
        <div className="saved-query-list">
          {savedQueries.map((entry) => (
            <div className="saved-query-row" key={entry.id}>
              <button type="button" className="saved-query-run" onClick={() => void onRunSaved(entry.query)} disabled={Boolean(busy)} title={entry.query}>
                {entry.query}
              </button>
              <button type="button" className="saved-query-delete" onClick={() => onDeleteSaved(entry.id)} aria-label="Delete saved query" title="Delete">
                <Trash size={14} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

export function CriteriaBar({
  filters,
  resultLimit,
  showRatedItems,
  displayMode,
  onCriteriaChange,
  onDisplayModeChange
}: {
  filters: SearchFilters;
  resultLimit: number;
  watchContext: WatchContext;
  showRatedItems: boolean;
  displayMode: DisplayMode;
  onCriteriaChange: (change: { filters?: SearchFilters; resultLimit?: number; watchContext?: WatchContext; showRatedItems?: boolean }) => void;
  onDisplayModeChange: (mode: DisplayMode) => void;
}) {
  const [limitCleared, setLimitCleared] = useState(false);
  return (
    <section className="criteria-strip" aria-label="Active criteria">
      <div className="criteria-strip-controls filter-stack">
        <label className="result-limit-field">
          <span>Results</span>
          <input
            name="result-limit"
            type="number"
            inputMode="numeric"
            autoComplete="off"
            min="1"
            max={maxSearchResultLimit}
            value={limitCleared ? "" : resultLimit}
            onBlur={() => setLimitCleared(false)}
            onChange={(event) => {
              const value = event.currentTarget.valueAsNumber;
              setLimitCleared(!Number.isFinite(value));
              if (!Number.isFinite(value)) return;
              const nextLimit = Math.max(1, Math.min(maxSearchResultLimit, Math.round(value)));
              if (nextLimit !== resultLimit) onCriteriaChange({ resultLimit: nextLimit });
            }}
          />
        </label>
        <FilterSelect
          label="Type"
          name="media-type"
          value={mediaTypeFilterValue(filters.mediaTypes)}
          onChange={(value) => onCriteriaChange({ filters: { ...filters, mediaTypes: mediaTypesFromFilterValue(value) } })}
          options={[
            ["all", "Movies & TV"],
            ["movie", "Movies"],
            ["tv", "TV"]
          ]}
        />
        <FilterSelect
          label="Runtime"
          name="runtime"
          value={runtimeFilterValue(filters)}
          onChange={(value) => {
            if (value === "custom") return;
            onCriteriaChange({ filters: value ? applyRuntimeRange(filters, { maxRuntimeMinutes: Number(value) }) : clearRuntimeRange(filters) });
          }}
          options={runtimeFilterOptions(filters)}
        />
        <FilterSelect
          label="Genre"
          name="genre"
          value={filters.genres?.[0] ?? ""}
          onChange={(value) => onCriteriaChange({ filters: { ...filters, genres: value ? [value] : [] } })}
          options={genreOptions}
        />
        <FilterSelect
          label="Availability"
          name="availability"
          help="Verified Requestable shows Seerr-checked request options. Unchecked catalog request attempts appear only after an explicit request prompt or selecting Verified + Unchecked."
          value={availabilityScopeFromFilters(filters)}
          onChange={(value) => onCriteriaChange({ filters: { ...filters, availability: availabilityFromScope(value as AvailabilityScope) } })}
          options={[
            ["plex", "Plex Only"],
            ["plex-seerr", "Plex + Seerr"],
            ["verified-requestable", "Verified Requestable"],
            ["request-attempts", "Verified + Unchecked"]
          ]}
        />
        <button
          type="button"
          className={showRatedItems ? "rated-toggle active" : "rated-toggle"}
          onClick={() => onCriteriaChange({ showRatedItems: !showRatedItems })}
          aria-pressed={showRatedItems}
          aria-label={showRatedItems ? "Showing rated recommendations" : "Hiding rated recommendations"}
          title={showRatedItems ? "Rated items shown" : "Rated items hidden"}
        >
          <ThumbsUp size={16} aria-hidden="true" />
          <span>Show rated</span>
        </button>
        <DisplayModeSelect displayMode={displayMode} onDisplayModeChange={onDisplayModeChange} />
      </div>
      <p className="criteria-scope-help">
        Plex + Seerr shows known availability. Verified Requestable narrows to Seerr-checked options. Verified + Unchecked explicitly adds catalog matches that Seerr has not checked.
      </p>
    </section>
  );
}

function FilterSelect({
  label,
  name,
  help,
  value,
  onChange,
  options
}: {
  label: string;
  name: string;
  help?: string;
  value: string;
  onChange: (value: string) => void;
  options: [string, string][];
}) {
  const selectId = useId();
  const helpId = useId();
  return (
    <div className="criteria-filter-field">
      <label htmlFor={selectId}>{label}</label>
      <select
        id={selectId}
        name={name}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-describedby={help ? helpId : undefined}
      >
        {options.map(([optionValue, optionLabel]) => (
          <option key={optionValue} value={optionValue}>
            {optionLabel}
          </option>
        ))}
      </select>
      {help ? <span id={helpId} className="sr-only">{help}</span> : null}
    </div>
  );
}

const runtimePresetOptions: [string, string][] = [
  ["", "Any length"],
  ["90", "90 min max"],
  ["120", "2 hours max"],
  ["600", "10 hours max"]
];

function runtimeFilterValue(filters: SearchFilters) {
  if (filters.minRuntimeMinutes) return "custom";
  const maxRuntime = String(filters.maxRuntimeMinutes ?? "");
  if (runtimePresetOptions.some(([value]) => value === maxRuntime)) return maxRuntime;
  return filters.maxRuntimeMinutes ? "custom" : "";
}

function runtimeFilterOptions(filters: SearchFilters): [string, string][] {
  return runtimeFilterValue(filters) === "custom" ? [["custom", describeRuntimeRange(filters)], ...runtimePresetOptions] : runtimePresetOptions;
}

function mediaTypeFilterValue(value: MediaType[] | undefined) {
  return value?.length === 1 ? value[0] : "all";
}

function mediaTypesFromFilterValue(value: string): MediaType[] | undefined {
  if (value === "movie" || value === "tv") return [value];
  return undefined;
}

function SearchProcessingOverlay({ progress }: { progress: SearchProgressState }) {
  const [elapsedMs, setElapsedMs] = useState(0);
  useEffect(() => {
    const updateElapsed = () => setElapsedMs(Math.max(0, Date.now() - progress.startedAt));
    updateElapsed();
    const interval = window.setInterval(updateElapsed, 1000);
    return () => window.clearInterval(interval);
  }, [progress.id, progress.startedAt]);
  return <section className="search-processing-overlay" aria-label="Search in progress">
    <div className="search-processing-header">
      <h2 role="status">Finding matches…</h2>
      <span aria-hidden="true">{Math.floor(elapsedMs / 1000)}s elapsed</span>
    </div>
    <progress aria-label="Finding matches" />
    <p>{progress.kind === "refinement" ? "Applying your brief, feedback, and filters." : "Searching for titles that fit your brief."}</p>
  </section>;
}

function ResultSkeletons() {
  return (
    <section className="result-group" aria-label="Loading results">
      <div className="card-grid">
        {[0, 1, 2, 3].map((index) => (
          <div className="result-card skeleton-card" key={index} style={{ "--index": index } as CSSProperties}>
            <div className="skeleton-poster" />
            <div>
              <div className="skeleton-line wide" />
              <div className="skeleton-line" />
              <div className="skeleton-line short" />
              <div className="mini-meta">
                <span />
                <span />
                <span />
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

interface PickView {
  ranks: FinderProps["rankIndexByItemId"];
  skipped: string[];
  plexOnly: boolean;
  expanded: boolean;
}

function isOnPlex(item: ItemSummary) {
  return item.availabilityGroup === "available_in_plex" && item.plex?.available !== false;
}

function FinderPicks(props: FinderProps & { view: PickView; setView: (view: PickView) => void; ordered: ItemSummary[] }) {
  const { rankIndexByItemId: ranks, busy, displayMode, searchError, feedbackWatchContext, preview } = props;
  const { ordered, view, setView } = props;
  const canNarrow = availabilityScopeFromFilters(props.filters) === "plex-seerr";
  const plexOnly = canNarrow && view.plexOnly;
  const scoped = plexOnly ? ordered.filter(isOnPlex) : ordered;
  const skipped = new Set(view.skipped);
  const undoItem = ordered.find((item) => item.id === view.skipped.at(-1));
  const matches = scoped.filter((item) => !skipped.has(item.id));
  const [lead] = matches;
  const featured = displayMode === "comfortable";
  const expanded = !featured || view.expanded;
  const promote = !expanded && lead && (lead.availabilityGroup === "not_in_plex_requestable" || lead.requestAttempt?.available)
    && !matches.slice(0, 3).some(isOnPlex) ? matches.find(isOnPlex) : undefined;
  const alternatives = promote ? [matches[1], promote] : matches.slice(1, 3);
  const locked = Boolean(busy || preview);
  const searching = busy === "search";
  const ratedHidden = !ordered.length && !props.showRatedItems && ranks.size > 0;
  const skippedAll = !lead && scoped.length > 0;
  const noPlex = !lead && plexOnly && !skippedAll;
  const heading = searching ? "Finding matches"
    : searchError ? "Search could not finish"
    : lead ? "Tonight’s picks"
    : props.catalogEmpty ? "Your library is empty"
    : ratedHidden ? "Rated matches hidden"
    : skippedAll ? "All picks skipped"
    : noPlex ? "No Plex matches in these picks"
    : "No matches";

  function renderCard(item: ItemSummary, index: number, variant: "lead" | "alternative" | "standard") {
    return (
      <ResultCard
        key={item.id}
        item={item}
        variant={variant}
        leadItem={variant === "alternative" ? lead : undefined}
        promotedPlex={item === promote}
        watchContext={feedbackWatchContext}
        rankIndex={ranks.get(item.id)}
        animationIndex={index}
        preview={preview}
        previewPending={props.previewPendingItemId === item.id}
        feedback={props.feedbackByItem[item.id]}
        feedbackPending={props.pendingFeedbackItemIds?.has(item.id)}
        preferredExample={Boolean(props.preferredExampleByItem[item.id])}
        busy={busy}
        seasonSelection={props.seasonSelections[item.id] ?? ""}
        onSeasonSelection={(value) => props.onSeasonSelection(item.id, value)}
        onFeedback={props.updateRecommendationFeedback}
        onPreferredExample={props.togglePreferredExample}
        onPreviewRequest={props.previewRequest}
        onCreateRequest={props.createRequest}
        onCancelRequestPreview={props.cancelRequestPreview}
        canRequest={props.canRequest}
        onSkip={preview ? undefined : () => {
          setView({ ...view, skipped: [...view.skipped, item.id] });
          window.requestAnimationFrame(() => document.getElementById("undo-skip")?.focus());
        }}
      />
    );
  }

  function toggleExpanded() {
    setView({ ...view, expanded: !expanded });
    const target = matches[promote ? 2 : 3];
    if (expanded || !target) focusResults();
    else focusPick(target);
  }

  return (
    <section className="finder-slate" aria-labelledby="finder-results-heading">
      {lead && !searching && feedbackWatchContext ? (
        <p className={feedbackWatchContext === "group" || props.watchContext !== feedbackWatchContext ? "finder-note" : "sr-only"} role="status">
          {feedbackWatchContext === "group"
            ? "Feedback on these results updates the shared Together profile for everyone using this Moodarr."
            : "Feedback on these results updates the For Me profile."}
        </p>
      ) : null}
      {undoItem && !searching ? (
        <div className="feedback-undo">
          <span role="status">Skipped {undoItem.title} for this search.</span>
          <button type="button" id="undo-skip" className="finder-link" disabled={locked} onClick={() => {
            setView({ ...view, skipped: view.skipped.slice(0, -1) });
            focusResults();
          }}>Undo skip</button>
        </div>
      ) : null}
      <div className="finder-slate-header">
        <div role="status" aria-live="polite" aria-atomic="true">
          <h2 id="finder-results-heading" tabIndex={-1}>{heading}</h2>
          {!searching && searchError && lead ? <p className="finder-note">Previous results are still shown.</p> : null}
          {!searching && props.appliedCriteriaSummary ? <p className="finder-note">{props.appliedCriteriaSummary}</p> : null}
          {!searching && lead ? <span className="sr-only">{expanded ? matches.length : Math.min(3, matches.length)} of {matches.length} picks shown.</span> : null}
        </div>
        {!searching && searchError ? (
          <button type="button" className="finder-button" disabled={Boolean(busy)} onClick={() => void props.rerunWithCurrentCriteria()}>Retry search</button>
        ) : !searching && canNarrow && (lead || plexOnly) ? (
          <button type="button" className="finder-button" aria-pressed={plexOnly} disabled={locked}
            onClick={() => setView({ ...view, plexOnly: !plexOnly, expanded: false })}>On Plex only</button>
        ) : null}
      </div>
      {searching ? (
        <>
          {props.searchProgress ? <SearchProcessingOverlay progress={props.searchProgress} /> : null}
          <ResultSkeletons />
        </>
      ) : !lead ? (
        <section className="empty-results">
          <Sparkle size={26} aria-hidden="true" />
          {searchError ? <p>Your brief is ready to edit or retry.</p>
            : props.catalogEmpty ? <>
              <p>Connect a library or sync your catalog to start finding picks.</p>
              <button type="button" className="finder-button" onClick={props.onOpenSettings}>Open library settings</button>
            </>
            : ratedHidden ? <button type="button" className="finder-button" onClick={() => props.onCriteriaChange({ showRatedItems: true })}>Show rated matches</button>
            : skippedAll ? <button type="button" className="finder-button" onClick={() => { setView({ ...view, skipped: [] }); focusResults(); }}>Restore skipped picks</button>
            : noPlex ? <div className="finder-actions">
              <button type="button" className="finder-button" onClick={() => setView({ ...view, plexOnly: false })}>Show all sources</button>
              {props.searchPlexOnly ? <button type="button" className="finder-button" disabled={locked} onClick={() => void props.searchPlexOnly?.()}>Search Plex only</button> : null}
            </div>
            : <>
              <p>Try a broader mood, a longer runtime or another availability.</p>
              <div className="finder-actions">
                <button type="button" className="finder-button" onClick={focusPrompt}>Edit search</button>
                {props.filters.minRuntimeMinutes || props.filters.maxRuntimeMinutes ? (
                  <button type="button" className="finder-button" onClick={() => props.onCriteriaChange({ filters: clearRuntimeRange(props.filters) })}>Remove time limit</button>
                ) : null}
                <button type="button" className="finder-button" onClick={() => props.onCriteriaChange({ filters: {} })}>Clear filters</button>
              </div>
            </>}
        </section>
      ) : featured ? (
        <>
          <div className="finder-picks">
            {renderCard(lead, 0, "lead")}
            {alternatives.length ? <div className="finder-alternatives">
              {alternatives.map((item, index) => renderCard(item, index + 1, "alternative"))}
            </div> : null}
          </div>
          {expanded && matches.length > 3 ? (
            <div className="finder-more-picks">
              {matches.slice(3).map((item, index) => renderCard(item, index + 3, "alternative"))}
            </div>
          ) : null}
          {matches.length > 3 ? (
            <div className="finder-more">
              <button type="button" className="finder-button" aria-expanded={expanded} disabled={locked}
                onClick={toggleExpanded}>{expanded ? "Show top 3" : `Show ${matches.length - 3} more`}</button>
            </div>
          ) : null}
        </>
      ) : (
        <div className={displayMode === "list" ? "card-grid list-layout" : "card-grid compact-layout"}>
          {matches.map((item, index) => renderCard(item, index, "standard"))}
        </div>
      )}
    </section>
  );
}
