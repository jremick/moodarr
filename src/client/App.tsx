import { GearSix, Info, ListChecks, MagnifyingGlass, ShieldCheck, SpinnerGap, User, WarningCircle } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";
import type * as React from "react";
import { moodarrApi, unauthorizedApiEvent } from "./api";
import { finderAvailabilityGroup, type FinderAvailabilityGroup } from "./availability";
import { ExclusiveActionLock, isActionNavigationBlocked, runActionTask, settleRefreshTasks } from "./actionTask";
import { AdminAccessGate, type AdminCapability } from "./AdminAccessGate";
import { useAdminConsole, useReviewQueueState } from "./appHooks";
import { activeViewFromPathname, pathnameForActiveView, type ActiveView } from "./navigation";
import { isAbortError, LatestRequestLifecycle } from "./requestLifecycle";
import { FeedbackSessionController, feedbackPrincipalKey, type DisplayedFeedbackSession, type FeedbackChoice } from "./feedbackSession";
import {
  buildPlexAuthReturnUrl,
  cleanPlexAuthReturnUrl,
  clearPendingPlexAuth,
  isPlexAuthReturnUrl,
  loadPendingPlexAuth,
  safePlexAuthStorage,
  savePendingPlexAuth,
  type PendingPlexAuth
} from "./plexAuthState";
import { FinderView } from "./features/finder/FinderView";
import { parseSeasonSelection, requestPreviewMatchesSeasons } from "./features/finder/seasonSelection";
import {
  buildFeedbackContext,
  copyText,
  createId,
  describeChangedCriteria,
  describeAppliedCriteria,
  formatList,
  getSpeechRecognitionConstructor,
  hiddenFeedbackCount,
  loadSavedQueries,
  markRequestCreated,
  persistSavedQueries,
  savedQueryScope,
  resultAvailabilityFocusId,
  summarizeFeedbackSelection,
  upsertSavedQuery,
  visibleResultsFromPool,
  type ChatMessage,
  type DisplayMode,
  type RecommendationFeedback,
  type SearchProgressState,
  type SpeechRecognitionLike,
  type VoiceState
} from "./features/finder/finderModel";
import { ReviewQueueView } from "./features/review/ReviewQueueView";
import { AdminView } from "./features/admin/AdminView";
import { buildConversationQuery, deriveChatCriteria, maxSearchResultLimit, searchWatchContextFields, withClearedControls, type ChatCriteria } from "./chatCriteria";
import {
  currentWatchModeCriteria,
  initialWatchMode,
  pickWatchMode,
  resetWatchMode,
  watchModeAfterSearch,
  watchModeBeforeSearch,
  type WatchModeState
} from "./watchMode";
import { CreditsPanel } from "./CreditsPanel";
import { defaultSearchResultLimit } from "../shared/types";
import type {
  AiRerankStatus,
  AuthSessionResponse,
  AuthUser,
  ConfigStatusResponse,
  ItemSummary,
  LibraryStats,
  RequestPreview,
  SearchFilters,
  SyncStatus,
  WatchContext
} from "../shared/types";

const groupOrder: FinderAvailabilityGroup[] = [
  "available_in_plex",
  "not_in_plex_requestable",
  "already_requested",
  "partially_available",
  "request_attempt",
  "unavailable"
];

type BootstrapConnectionState =
  | { phase: "checking" }
  | { phase: "ready" }
  | { phase: "unavailable"; message: string };

export function App() {
  const [activeView, setActiveView] = useState<ActiveView>(() => activeViewFromPathname(window.location.pathname));
  const [adminCapability, setAdminCapability] = useState<AdminCapability>("unknown");
  const [adminTokenDraft, setAdminTokenDraft] = useState("");
  const [status, setStatus] = useState<ConfigStatusResponse | null>(null);
  const [bootstrapConnection, setBootstrapConnection] = useState<BootstrapConnectionState>({ phase: "checking" });
  const [authSession, setAuthSession] = useState<AuthSessionResponse | null>(null);
  const [pendingPlexAuth, setPendingPlexAuth] = useState<PendingPlexAuth | null>(() => loadPendingPlexAuth(safePlexAuthStorage()));
  const [stats, setStats] = useState<LibraryStats | null>(null);
  const [chatDraft, setChatDraft] = useState("");
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [filters, setFilters] = useState<SearchFilters>({});
  const [resultLimit, setResultLimit] = useState(defaultSearchResultLimit);
  // For Me / Together. Once the user picks a mode it always wins, over wording and catalogue titles.
  const [watchMode, setWatchMode] = useState<WatchModeState>(initialWatchMode);
  const watchContext = watchMode.watchContext;
  const watchContextPicked = watchMode.picked;
  const [resultPool, setResultPool] = useState<ItemSummary[]>([]);
  const [displayedFeedbackSession, setDisplayedFeedbackSession] = useState<DisplayedFeedbackSession | null>(null);
  const [pendingFeedbackItemIds, setPendingFeedbackItemIds] = useState<ReadonlySet<string>>(() => new Set());
  const [rankIndexByItemId, setRankIndexByItemId] = useState<ReadonlyMap<string, number>>(() => new Map());
  const [displayMode, setDisplayMode] = useState<DisplayMode>("comfortable");
  const [feedbackByItem, setFeedbackByItem] = useState<Record<string, RecommendationFeedback>>({});
  const [preferredExampleByItem, setPreferredExampleByItem] = useState<Record<string, boolean>>({});
  const [showRatedItems, setShowRatedItems] = useState(true);
  const [criteriaDirty, setCriteriaDirty] = useState(false);
  const [lastSearchQuery, setLastSearchQuery] = useState("");
  const [latestSuccessfulQuery, setLatestSuccessfulQuery] = useState("");
  const [submittedPrompt, setSubmittedPrompt] = useState("");
  const [savedRevision, setSavedRevision] = useState(0);
  const queryScope = savedQueryScope(authSession, adminCapability, status?.admin);
  // Read on identity changes during render, so a new viewer never sees a previous viewer's list.
  const savedQueries = useMemo(() => loadSavedQueries(queryScope), [queryScope, savedRevision]);
  const manualFiltersRef = useRef<SearchFilters>({});
  const appliedFiltersRef = useRef<SearchFilters>({});
  const [preview, setPreview] = useState<RequestPreview | null>(null);
  const [previewPendingItemId, setPreviewPendingItemId] = useState<string | null>(null);
  const [seasonSelections, setSeasonSelections] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string>("");
  const [aiRerankStatus, setAiRerankStatus] = useState<AiRerankStatus | null>(null);
  const [failedSearch, setFailedSearch] = useState<{ message: string; query: string; prompt?: string; replace: boolean } | null>(null);
  const [appliedCriteriaSummary, setAppliedCriteriaSummary] = useState("");
  const [pendingDislikes, setPendingDislikes] = useState<{ item: ItemSummary; feedback?: RecommendationFeedback; preferred: boolean; acknowledged: boolean }[]>([]);
  const [showCredits, setShowCredits] = useState(false);
  const [busy, setBusy] = useState<string>("");
  const [searchProgress, setSearchProgress] = useState<SearchProgressState | null>(null);
  const [voiceState, setVoiceState] = useState<VoiceState>("idle");
  const voiceRecognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const plexReturnHandledRef = useRef(false);
  const adminLoadRequestedRef = useRef(false);
  const previousDefaultResultLimitRef = useRef(defaultSearchResultLimit);
  const bootstrapReadyRef = useRef(false);
  const statusRefreshGenerationRef = useRef(0);
  const recoveringSessionRef = useRef(false);
  const statusRefreshInFlightRef = useRef<Promise<void> | null>(null);
  const authSessionRef = useRef<AuthSessionResponse | null>(null);
  const feedbackSessionRef = useRef<FeedbackSessionController | null>(null);
  feedbackSessionRef.current ??= new FeedbackSessionController(moodarrApi.feelFeedback);
  const searchRequestRef = useRef<LatestRequestLifecycle | null>(null);
  searchRequestRef.current ??= new LatestRequestLifecycle();
  const actionLockRef = useRef<ExclusiveActionLock | null>(null);
  actionLockRef.current ??= new ExclusiveActionLock();
  const {
    reviewQueue,
    reviewDirtyIds,
    discardReviewEdits,
    loadMoreReviews,
    reviewStatus,
    reviewLoadState,
    setReviewStatus,
    reviewDrafts,
    reviewRatings,
    refreshReviewQueue,
    updateReviewDraft,
    updateReviewRating,
    submitReviewFeedback
  } = useReviewQueueState(beginBusy, endBusy, setNotice);
  const {
    settings,
    syncStatus,
    recommendationDiagnostics,
    adminUsers,
    adminDraft,
    setAdminDraft,
    adminLoaded,
    adminLoading,
    adminDirty,
    adminDirtySections,
    adminLoadErrors,
    saveError,
    resetAdminConsole,
    retryAdminSurface,
    refreshAdmin,
    discardAdminChanges,
    saveAdminSettings,
    updateAdminUser
  } = useAdminConsole(runAction, handleSyncSettled);

  useEffect(() => {
    void refreshStatus({ preserveReadyOnFailure: false }).catch(() => undefined);
    return () => {
      searchRequestRef.current?.abort();
      feedbackSessionRef.current?.invalidate();
    };
  }, []);

  useEffect(() => {
    const refreshVisibleSession = () => {
      if (document.visibilityState === "visible") refreshStatusInBackground();
    };
    window.addEventListener("focus", refreshVisibleSession);
    document.addEventListener("visibilitychange", refreshVisibleSession);
    return () => {
      window.removeEventListener("focus", refreshVisibleSession);
      document.removeEventListener("visibilitychange", refreshVisibleSession);
    };
  }, []);

  useEffect(() => {
    const refreshUnauthorizedSession = () => {
      statusRefreshGenerationRef.current += 1;
      applyAuthSession(null, true);
      setAdminCapability("unavailable");
      // The recovery request itself can get a 401 (e.g. stale session plus a protected stats read).
      if (recoveringSessionRef.current) {
        bootstrapReadyRef.current = false;
        setBootstrapConnection({ phase: "unavailable", message: "Your session could not be verified. Retry to reconnect." });
        return;
      }
      recoveringSessionRef.current = true;
      void refreshStatus({ preserveReadyOnFailure: false })
        .catch(() => undefined)
        .finally(() => { recoveringSessionRef.current = false; });
    };
    window.addEventListener(unauthorizedApiEvent, refreshUnauthorizedSession);
    return () => window.removeEventListener(unauthorizedApiEvent, refreshUnauthorizedSession);
  }, []);

  useEffect(() => {
    if (plexReturnHandledRef.current || !isPlexAuthReturnUrl(window.location.href)) return;
    plexReturnHandledRef.current = true;
    window.history.replaceState(window.history.state, "", cleanPlexAuthReturnUrl(window.location.href));
    const storedAuth = loadPendingPlexAuth(safePlexAuthStorage());
    if (!storedAuth) {
      setNotice("Plex authorization returned, but the sign-in request expired. Start Plex sign-in again.");
      return;
    }
    setPendingPlexAuth(storedAuth);
    void completePlexSignIn(storedAuth);
  }, []);

  useEffect(() => {
    if (!getSpeechRecognitionConstructor()) setVoiceState("unsupported");
  }, []);

  useEffect(() => {
    if (adminCapability === "unavailable") {
      adminLoadRequestedRef.current = false;
      resetAdminConsole();
    }
  }, [adminCapability]);

  useEffect(() => {
    if (activeView === "review" && adminCapability === "available") void refreshReviewQueue();
  }, [activeView, reviewStatus, adminCapability]);

  useEffect(() => {
    if (
      activeView === "admin"
      && adminCapability === "available"
      && !adminLoaded
      && !adminLoading
      && !adminLoadRequestedRef.current
      && !isActionNavigationBlocked(actionLockRef.current!)
    ) {
      adminLoadRequestedRef.current = true;
      void refreshAdmin();
    }
  }, [activeView, adminCapability, adminLoaded, adminLoading, busy]);

  useEffect(() => {
    const handlePopState = () => {
      const nextView = activeViewFromPathname(window.location.pathname);
      if (nextView === activeView) return; // Section anchors keep their own navigation and focus.
      if (isActionNavigationBlocked(actionLockRef.current!) || !confirmAdminNavigation(nextView)) {
        window.history.pushState(window.history.state, "", pathnameForActiveView(activeView));
        return;
      }
      setActiveView(nextView);
      focusActiveView(nextView);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [activeView, adminDirty]);

  useEffect(() => {
    if (!adminDirty && reviewDirtyIds.size === 0) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [adminDirty, reviewDirtyIds.size]);

  useEffect(() => {
    if (!showCredits) return;
    const closeCreditsOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setShowCredits(false);
      window.requestAnimationFrame(() => document.getElementById("credits-button")?.focus({ preventScroll: true }));
    };
    document.addEventListener("keydown", closeCreditsOnEscape);
    return () => document.removeEventListener("keydown", closeCreditsOnEscape);
  }, [showCredits]);

  const results = useMemo(
    () => visibleResultsFromPool(resultPool, feedbackByItem, showRatedItems, resultLimit),
    [resultPool, feedbackByItem, showRatedItems, resultLimit]
  );
  const grouped = useMemo(() => {
    return groupOrder.map((group) => ({
      group,
      items: results.filter((item) => finderAvailabilityGroup(item) === group)
    }));
  }, [results]);
  const lastUndoableDislike = pendingDislikes.findLast((entry) => entry.acknowledged);
  const hasSearchSession = Boolean(lastSearchQuery) || results.length > 0 || Object.keys(feedbackByItem).length > 0 || Object.keys(preferredExampleByItem).length > 0;
  const configuredDefaultResultLimit = status?.runtime.defaultResultLimit ?? defaultSearchResultLimit;
  const finderCanRequest = authSession?.authenticated ? authSession.user?.canRequest !== false : true;
  const finderCanUseAi = authSession?.authenticated ? authSession.user?.canUseAi !== false : true;
  const finderAccessBlocked = isFinderAccessBlocked(status, adminCapability, authSession);

  useEffect(() => {
    const nextDefault = status?.runtime.defaultResultLimit;
    if (nextDefault === undefined) return;
    setResultLimit((current) => {
      const previousDefault = previousDefaultResultLimitRef.current;
      previousDefaultResultLimitRef.current = nextDefault;
      return !hasSearchSession && current === previousDefault ? nextDefault : current;
    });
  }, [status?.runtime.defaultResultLimit, hasSearchSession]);

  function refreshStatus({ preserveReadyOnFailure = bootstrapReadyRef.current }: { preserveReadyOnFailure?: boolean } = {}) {
    const request = performStatusRefresh(preserveReadyOnFailure);
    statusRefreshInFlightRef.current = request;
    void request.then(
      () => {
        if (statusRefreshInFlightRef.current === request) statusRefreshInFlightRef.current = null;
      },
      () => {
        if (statusRefreshInFlightRef.current === request) statusRefreshInFlightRef.current = null;
      }
    );
    return request;
  }

  function refreshStatusInBackground() {
    if (statusRefreshInFlightRef.current) return;
    void refreshStatus({ preserveReadyOnFailure: true }).catch(() => undefined);
  }

  async function performStatusRefresh(preserveReadyOnFailure: boolean) {
    const generation = ++statusRefreshGenerationRef.current;
    try {
      const [adminSessionResult, configStatus, sessionResult] = await Promise.all([
        settleStatusCall(moodarrApi.adminSession()),
        moodarrApi.configStatus(),
        settleStatusCall(moodarrApi.authSession())
      ]);
      const accessGranted = canLoadLibraryStats({
        adminSessionAvailable: adminSessionResult.ok && adminSessionResult.value.ok,
        adminAuthRequired: configStatus.admin.authRequired,
        userAuthenticated: sessionResult.ok && Boolean(sessionResult.value.authenticated)
      });
      const accessResolved = !configStatus.admin.authRequired || (adminSessionResult.ok && sessionResult.ok);
      const libraryStats = accessGranted
        ? await moodarrApi.stats().catch(() => null)
        : accessResolved
          ? null
          : undefined;
      if (!isCurrentStatusRefresh(generation, statusRefreshGenerationRef.current)) return;
      setAdminCapability((current) =>
        adminSessionResult.ok
          ? adminSessionResult.value.ok
            ? "available"
            : "unavailable"
          : current === "unknown"
            ? "unavailable"
            : current
      );
      setStatus(configStatus);
      if (libraryStats !== undefined) setStats(libraryStats);
      if (sessionResult.ok) applyAuthSession(sessionResult.value);
      bootstrapReadyRef.current = true;
      setBootstrapConnection({ phase: "ready" });
      if (sessionResult.ok && sessionResult.value.authenticated) {
        clearPendingPlexAuth(safePlexAuthStorage());
        setPendingPlexAuth(null);
      }
    } catch (error) {
      if (
        isCurrentStatusRefresh(generation, statusRefreshGenerationRef.current)
        && shouldSurfaceBootstrapFailure(preserveReadyOnFailure, bootstrapReadyRef.current)
      ) {
        bootstrapReadyRef.current = false;
        setAdminCapability((current) => current === "unknown" ? "unavailable" : current);
        setBootstrapConnection({ phase: "unavailable", message: describeBootstrapFailure(error) });
      }
      throw error;
    }
  }

  function retryBootstrap() {
    bootstrapReadyRef.current = false;
    setBootstrapConnection({ phase: "checking" });
    void refreshStatus({ preserveReadyOnFailure: false }).catch(() => undefined);
  }

  async function handleSyncSettled(finalStatus: SyncStatus) {
    await refreshStatus();
    if (finalStatus.lastResult && !finalStatus.lastResult.ok) {
      setNotice(`Sync failed: ${finalStatus.lastResult.error ?? "Check the sync history and server logs."}`);
    }
  }

  async function runAction<T>(
    name: string,
    action: () => Promise<T>,
    message: (result: T) => string,
    refreshAfter?: () => Promise<unknown>
  ) {
    if (!beginBusy(name)) return undefined;
    setNotice("");
    try {
      return await runActionTask(
        action,
        message,
        refreshAfter ? () => settleRefreshTasks([refreshStatus, refreshAfter]) : refreshStatus,
        setNotice
      );
    } finally {
      endBusy(name);
    }
  }

  function beginBusy(name: string) {
    if (feedbackSessionRef.current!.hasInFlight) {
      setNotice("Wait for your feedback to finish saving, then try again.");
      return false;
    }
    if (!actionLockRef.current!.tryAcquire(name)) return false;
    setBusy(name);
    return true;
  }

  function endBusy(name: string) {
    if (!actionLockRef.current!.release(name)) return;
    setBusy("");
  }

  function confirmAdminNavigation(nextView: ActiveView) {
    if (activeView !== "admin" || nextView === "admin" || !adminDirty) return true;
    if (!window.confirm("Discard unsaved Admin settings?")) return false;
    discardAdminChanges();
    return true;
  }

  function navigateToView(nextView: ActiveView) {
    if (nextView === activeView) return;
    if (isActionNavigationBlocked(actionLockRef.current!)) return;
    if (!confirmAdminNavigation(nextView)) return;
    setNotice("");
    window.history.pushState(window.history.state, "", pathnameForActiveView(nextView));
    setActiveView(nextView);
    focusActiveView(nextView);
  }

  function toggleCredits() {
    const nextOpen = !showCredits;
    setShowCredits(nextOpen);
    window.requestAnimationFrame(() => {
      if (nextOpen) document.getElementById("credits-panel")?.focus({ preventScroll: true });
      else document.getElementById("credits-button")?.focus({ preventScroll: true });
    });
  }

  function closeCredits() {
    setShowCredits(false);
    window.requestAnimationFrame(() => document.getElementById("credits-button")?.focus({ preventScroll: true }));
  }

  async function lockAdminSession() {
    if (adminDirty && !window.confirm("Lock Admin and discard unsaved settings?")) return;
    if (adminDirty) discardAdminChanges();
    const result = await runAction("admin-lock", moodarrApi.lockAdminSession, () => "Admin access locked for this browser.");
    if (!result?.ok) return;
    setAdminCapability("unavailable");
    adminLoadRequestedRef.current = false;
    window.history.pushState(window.history.state, "", pathnameForActiveView("finder"));
    setActiveView("finder");
    focusActiveView("finder");
  }

  async function createAdminSession(event: React.FormEvent) {
    event.preventDefault();
    const token = adminTokenDraft.trim();
    if (!token) return;
    try {
      const result = await runAction("admin-sign-in", () => moodarrApi.createAdminSession(token), () => "Admin access unlocked for this browser session.");
      if (result?.ok) {
        setAdminCapability("available");
        focusActiveView(activeView);
      }
    } finally {
      setAdminTokenDraft("");
    }
  }

  function cancelPlexSignIn() {
    clearPendingPlexAuth(safePlexAuthStorage());
    setPendingPlexAuth(null);
    setNotice("Plex sign-in cancelled. You can start again.");
  }

  async function restartPlexSignIn() {
    cancelPlexSignIn();
    await startPlexSignIn();
  }

  async function startPlexSignIn() {
    const authWindow = window.open("about:blank", "_blank");
    if (authWindow) authWindow.opener = null;
    const result = await runAction(
      "plex-sign-in",
      () => moodarrApi.startPlexAuth({ returnUrl: buildPlexAuthReturnUrl(window.location.href) }),
      () => "Plex authorization opened."
    );
    if (!result) {
      authWindow?.close();
      return;
    }
    const pendingAuth = { pinId: result.pinId, code: result.code, createdAt: Date.now() };
    const stored = savePendingPlexAuth(safePlexAuthStorage(), pendingAuth);
    if (!stored && (!authWindow || authWindow.closed)) {
      setNotice("Allow pop-ups or browser storage for Moodarr, then start Plex sign-in again.");
      return;
    }
    setPendingPlexAuth(pendingAuth);
    if (authWindow && !authWindow.closed) authWindow.location.replace(result.authUrl);
    else window.location.assign(result.authUrl);
  }

  async function completePlexSignIn(auth: PendingPlexAuth | null = pendingPlexAuth) {
    if (!auth) return;
    const result = await runAction(
      "plex-sign-in-check",
      () => moodarrApi.completePlexAuth({ pinId: auth.pinId, code: auth.code }),
      (session) => (session.authenticated ? `Signed in as ${displayUserName(session.user)}.` : "Plex authorization is still pending.")
    );
    if (result?.authenticated) {
      applyAuthSession(result);
      setPendingPlexAuth(null);
      clearPendingPlexAuth(safePlexAuthStorage());
    }
  }

  async function logout() {
    const result = await runAction("logout", moodarrApi.logout, () => "Signed out.");
    if (!result?.ok) return;
    applyAuthSession({ authenticated: false, plexAuthEnabled: Boolean(status?.auth.plexAuthEnabled), allowNewPlexUsers: Boolean(status?.auth.allowNewPlexUsers) });
  }

  function applyAuthSession(session: AuthSessionResponse | null, forceReset = false) {
    const principalChanged = authSessionRef.current !== null && feedbackPrincipalKey(authSessionRef.current) !== feedbackPrincipalKey(session);
    authSessionRef.current = session;
    setAuthSession(session);
    if (principalChanged || forceReset) resetSearchSession();
  }

  async function submitChat(event?: React.FormEvent, promptOverride?: string, mode: "replace" | "refine" = "replace") {
    event?.preventDefault();
    const prompt = (promptOverride ?? chatDraft).trim();
    if (!prompt) return;
    if (!promptOverride && prompt === failedSearch?.prompt) return rerunWithCurrentCriteria();
    const replace = mode === "replace";
    const criteria = deriveChatCriteria(prompt, replace ? manualFiltersRef.current : filters, resultLimit,
      replace && !watchContextPicked ? "solo" : watchContext, watchContextPicked);
    const previous = replace ? "" : withClearedControls(lastSearchQuery, appliedFiltersRef.current, filters);
    await runRecommendationSearch({ ...criteria, query: buildConversationQuery(prompt, previous) }, prompt, replace);
  }

  async function rerunWithCurrentCriteria() {
    const query = failedSearch?.query ?? withClearedControls(lastSearchQuery, appliedFiltersRef.current, filters);
    if (!query) return;
    const prompt = failedSearch?.prompt;
    const replace = failedSearch?.replace ?? false;
    const criteria = prompt
      ? deriveChatCriteria(prompt, replace ? manualFiltersRef.current : filters, resultLimit, replace && !watchContextPicked ? "solo" : watchContext, watchContextPicked)
      : { filters, resultLimit, ...currentWatchModeCriteria(watchMode), applied: [] };
    await runRecommendationSearch({ ...criteria, query }, prompt, replace);
  }

  async function searchPlexOnly() {
    if (!lastSearchQuery) return;
    await runRecommendationSearch({
      query: lastSearchQuery, filters: { ...filters, availability: ["available_in_plex"] },
      resultLimit, ...currentWatchModeCriteria(watchMode), applied: ["On Plex"]
    });
  }

  async function runRecommendationSearch(criteria: ChatCriteria, prompt?: string, replace = false) {
    if (!beginBusy("search")) return;
    const request = searchRequestRef.current!.begin();
    const principalKey = feedbackPrincipalKey(authSessionRef.current);
    setFailedSearch(null);
    const userMessage: ChatMessage = { id: createId(), role: "user", text: prompt ?? "Update recommendations with the current filters." };
    const sameFeedbackContext = !replace && displayedFeedbackSession?.watchContext === criteria.watchContext;
    const requestedLimit = Math.min(maxSearchResultLimit, criteria.resultLimit + (sameFeedbackContext ? hiddenFeedbackCount(feedbackByItem, showRatedItems) : 0));
    setChatMessages((current) => [...current, userMessage]);
    setWatchMode((current) => watchModeBeforeSearch(current, criteria));
    setCriteriaDirty(false);
    setSearchProgress({
      id: createId(),
      kind: hasSearchSession ? "refinement" : "search",
      catalogTotal: stats?.totalItems ?? 0,
      resultLimit: criteria.resultLimit,
      requestedLimit,
      startedAt: Date.now()
    });
    setNotice("");
    setPreview(null);
    try {
      const response = await moodarrApi.search(
        {
          query: criteria.query,
          ...searchWatchContextFields(criteria),
          resultLimit: requestedLimit,
          filters: criteria.filters,
          feedbackContext: buildFeedbackContext(sameFeedbackContext ? feedbackByItem : {}, sameFeedbackContext ? preferredExampleByItem : {}, showRatedItems)
        },
        request.signal
      );
      if (!searchRequestRef.current!.isCurrent(request.generation) || principalKey !== feedbackPrincipalKey(authSessionRef.current)) return;
      setRankIndexByItemId(responseRankIndexByItemId(response.results));
      setResultPool(response.results);
      setDisplayedFeedbackSession(feedbackSessionRef.current!.activate({
        principalKey,
        searchGeneration: request.generation,
        sessionId: response.sessionId,
        watchContext: response.watchContext,
        query: response.query,
        items: response.results,
        selections: response.feedbackSelections
      }));
      const selection = feedbackSessionRef.current!.snapshot();
      setPendingFeedbackItemIds(new Set());
      setFeedbackByItem(selection.feedbackByItem);
      setPreferredExampleByItem(selection.preferredExampleByItem);
      // Only completed turns belong to the next refinement. A retry has its own full query.
      setLastSearchQuery(criteria.query);
      appliedFiltersRef.current = criteria.filters;
      if (prompt) {
        const sentence = replace || !submittedPrompt ? prompt : `${submittedPrompt} · ${prompt}`;
        setSubmittedPrompt(sentence);
        setChatDraft((current) => current === chatDraft ? sentence : current);
      }
      // Preserve any changes made in the controls while the request was in flight.
      setFilters((current) => current === filters ? criteria.filters : current);
      setResultLimit((current) => current === resultLimit ? criteria.resultLimit : current);
      setLatestSuccessfulQuery(response.optimizedQuery || criteria.query);
      setAiRerankStatus(response.aiRerank);
      // A picked mode stays put. An unpicked one follows the server, which keeps a bare catalogue title personal.
      setWatchMode((current) => watchModeAfterSearch(current, criteria, response.watchContext));
      setAppliedCriteriaSummary(describeAppliedCriteria(response.resolvedFilters, response.watchContext));
      setPendingDislikes([]);
      setChatMessages((current) => [
        ...current,
        {
          id: createId(),
          role: "assistant",
          kind: "search",
          text: response.summary,
          refinementOptions: response.refinementOptions
        }
      ]);
      refreshStatusInBackground();
    } catch (error) {
      if (isAbortError(error)) return;
      if (!searchRequestRef.current!.isCurrent(request.generation)) return;
      const message = error instanceof Error ? error.message : String(error);
      setFailedSearch({ message, query: criteria.query, prompt, replace });
      setWatchMode((current) => current.picked ? current : watchMode);
      if (prompt) setChatDraft((current) => current || prompt);
      setCriteriaDirty(true);
      setNotice(message);
      setChatMessages((current) => [
        ...current,
        {
          id: createId(),
          role: "assistant",
          kind: "search",
          text: `I couldn’t finish that search: ${message}`
        }
      ]);
    } finally {
      if (searchRequestRef.current!.isCurrent(request.generation)) {
        setSearchProgress(null);
        endBusy("search");
        if (activeView === "finder") focusFinderAfterSearch();
      }
    }
  }

  async function copyLatestSuccessfulQuery() {
    const query = latestSuccessfulQuery.trim();
    if (!query) return;
    try {
      await copyText(query);
      setNotice("Copied latest successful query.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not copy query.");
    }
  }

  function saveLatestSuccessfulQuery() {
    const query = latestSuccessfulQuery.trim();
    if (!query) return;
    if (!persistSavedQueries(queryScope, upsertSavedQuery(loadSavedQueries(queryScope), query))) {
      setNotice("Could not save this search. Check your account and browser storage.");
      return;
    }
    setSavedRevision((revision) => revision + 1);
    setNotice("Saved latest successful query.");
  }

  async function runSavedQuery(query: string) {
    const prompt = query.trim();
    if (!prompt) return;
    await submitChat(undefined, prompt, "replace");
  }

  function deleteSavedQuery(id: string) {
    if (!persistSavedQueries(queryScope, loadSavedQueries(queryScope).filter((entry) => entry.id !== id))) {
      setNotice("Could not remove the saved search from this browser.");
      return;
    }
    setSavedRevision((revision) => revision + 1);
  }

  function updateManualCriteria(change: {
    filters?: SearchFilters;
    resultLimit?: number;
    watchContext?: WatchContext;
    showRatedItems?: boolean;
  }) {
    const nextFilters = change.filters ?? filters;
    const nextLimit = change.resultLimit ?? resultLimit;
    const nextContext = change.watchContext ?? watchContext;
    const nextShowRatedItems = change.showRatedItems ?? showRatedItems;
    const nextCriteriaDirty = Boolean(change.filters || change.watchContext || change.resultLimit !== undefined);

    if (change.filters) {
      // Only carry explicit controls to a replacement sentence, never terms inferred from the previous one.
      const manual = { ...manualFiltersRef.current };
      for (const key of new Set([...Object.keys(filters), ...Object.keys(nextFilters)] as (keyof SearchFilters)[])) {
        if (nextFilters[key] !== filters[key]) Object.assign(manual, { [key]: nextFilters[key] });
      }
      manualFiltersRef.current = manual;
      setFilters(nextFilters);
    }
    if (change.resultLimit !== undefined) setResultLimit(nextLimit);
    if (change.watchContext) setWatchMode(pickWatchMode(nextContext));
    if (change.showRatedItems !== undefined) setShowRatedItems(nextShowRatedItems);
    if (nextCriteriaDirty && hasSearchSession) setCriteriaDirty(true);
    noteCriteriaChange(change, nextContext, nextShowRatedItems);
  }

  function noteCriteriaChange(
    change: {
      filters?: SearchFilters;
      resultLimit?: number;
      watchContext?: WatchContext;
      showRatedItems?: boolean;
    },
    nextContext: WatchContext,
    nextShowRatedItems: boolean
  ) {
    const changedCriteria = describeChangedCriteria(change, nextContext);
    const text =
      changedCriteria.length > 0
        ? hasSearchSession
          ? `Got it. I’ll keep the same mood and use ${formatList(changedCriteria)} on the next pass. Tap Update when you’re ready to refresh the recommendations.`
          : `Got it. I’ll use ${formatList(changedCriteria)} when you describe what you feel like watching.`
        : nextShowRatedItems
          ? "Got it. I’ll show things you’ve already rated again for this round."
          : "Got it. I’ll hide things you’ve already rated for this round.";
    setChatMessages((current) => {
      const next = [...current];
      const message: ChatMessage = { id: createId(), role: "assistant", kind: "criteria", text };
      if (next[next.length - 1]?.kind === "criteria") {
        next[next.length - 1] = { ...message, id: next[next.length - 1].id };
        return next;
      }
      return [...next, message];
    });
  }

  function startVoiceTranscription() {
    const SpeechRecognition = getSpeechRecognitionConstructor();
    if (!SpeechRecognition) {
      setVoiceState("unsupported");
      return;
    }
    if (voiceState === "listening") {
      voiceRecognitionRef.current?.stop();
      setVoiceState("idle");
      return;
    }

    const recognition = new SpeechRecognition();
    voiceRecognitionRef.current = recognition;
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = navigator.language || "en-US";
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((result) => result[0]?.transcript ?? "")
        .join(" ")
        .trim();
      if (transcript) setChatDraft((current) => (current.trim() ? `${current.trim()} ${transcript}` : transcript));
    };
    recognition.onerror = () => {
      setVoiceState("idle");
      setNotice("Voice transcription was not available.");
    };
    recognition.onend = () => setVoiceState("idle");
    try {
      setVoiceState("listening");
      recognition.start();
    } catch {
      setVoiceState("idle");
      setNotice("Voice transcription was not available.");
    }
  }

  function updateSeasonSelection(itemId: string, value: string) {
    if (actionLockRef.current!.active) return;
    setSeasonSelections((current) => ({ ...current, [itemId]: value }));
    if (preview?.item.id === itemId) {
      setPreview(null);
      setNotice("Seasons changed. Preview the request again before confirming.");
    }
  }

  async function previewRequest(item: ItemSummary) {
    if (actionLockRef.current!.active) return;
    const seasons = item.mediaType === "tv" ? parseSeasonSelection(seasonSelections[item.id] ?? "") : undefined;
    if (seasons === null) return;
    await runRequestPreviewLifecycle({
      itemId: item.id,
      load: () =>
        runAction(
          "preview",
          () => moodarrApi.previewRequest({ itemId: item.id, seasons }),
          (result) => (result.canRequest ? "Request preview ready." : result.blockedReason ?? "Request blocked.")
        ),
      setPreview,
      beginPending: setPreviewPendingItemId,
      endPending: (itemId) => setPreviewPendingItemId((current) => (current === itemId ? null : current))
    });
  }

  async function createRequest() {
    const requestPreview = preview;
    if (!requestPreview) return;
    if (!requestPreviewMatchesSeasons(requestPreview, seasonSelections[requestPreview.item.id] ?? "")) {
      setPreview(null);
      setNotice("Seasons changed. Preview the request again before confirming.");
      return;
    }
    const result = await runAction(
      "create",
      () =>
        moodarrApi.createRequest({
          itemId: requestPreview.item.id,
          mediaType: requestPreview.request.mediaType,
          tmdbId: requestPreview.request.mediaId,
          seasons: requestPreview.request.seasons,
          confirmed: true,
          confirmationPhrase: requestPreview.confirmationPhrase,
          confirmationToken: requestPreview.confirmationToken
        }),
      () => "Request created."
    );
    if (!result?.ok) return;
    setResultPool((current) => markRequestCreated(current, requestPreview.item.id, result.seerr?.status));
    setPreview(null);
    setPreviewPendingItemId(null);
    window.requestAnimationFrame(() => document.getElementById(resultAvailabilityFocusId(requestPreview.item.id))?.focus({ preventScroll: false }));
  }

  function cancelRequestPreview() {
    setPreview(null);
    setNotice("Request preview cancelled.");
  }

  function updateRecommendationFeedback(item: ItemSummary, feedback: RecommendationFeedback) {
    void saveCardFeedback(item, { slot: "rating", action: feedback === "up" ? "more_like" : feedback === "down" ? "less_like" : "swipe_skip" });
  }

  function undoLastDislike() {
    const previous = pendingDislikes.findLast((entry) => entry.acknowledged);
    if (!previous) return;
    void saveCardFeedback(previous.item, { slot: "restore", feedback: previous.feedback, preferred: previous.preferred });
  }

  function togglePreferredExample(item: ItemSummary) {
    void saveCardFeedback(item, { slot: "preferred_example", action: "right_mood" });
  }

  async function saveCardFeedback(item: ItemSummary, choice: FeedbackChoice) {
    const controller = feedbackSessionRef.current!;
    if (actionLockRef.current!.active || controller.isItemInFlight(item.id) || !controller.isCurrent(displayedFeedbackSession)) return;
    const before = controller.snapshot();
    const savingDislike = choice.slot === "rating" && choice.action === "less_like" && before.feedbackByItem[item.id] !== "down";
    const focusBeforeSave = document.activeElement;
    const dislikeControl = document.getElementById(`result-less-like-${encodeURIComponent(item.id)}`);
    if (savingDislike) {
      setPendingDislikes((current) => current.some((entry) => entry.item.id === item.id) ? current : [...current, {
        item, feedback: before.feedbackByItem[item.id], preferred: Boolean(before.preferredExampleByItem[item.id]), acknowledged: false
      }]);
    }
    setNotice(controller.retryNotice ?? "Saving feedback…");
    setPendingFeedbackItemIds((current) => new Set(current).add(item.id));
    const outcome = await controller.choose(displayedFeedbackSession, item.id, choice);
    if (!controller.isCurrent(displayedFeedbackSession) || outcome.status === "stale" || outcome.status === "busy") return;
    setPendingFeedbackItemIds((current) => {
      const next = new Set(current);
      next.delete(item.id);
      return next;
    });
    const selection = outcome.selection;
    if (outcome.status === "acknowledged") {
      setPendingDislikes((current) => selection.feedbackByItem[item.id] === "down" && savingDislike
        ? current.map((entry) => entry.item.id === item.id ? { ...entry, acknowledged: true } : entry)
        : current.filter((entry) => entry.item.id !== item.id));
      const nextResults = visibleResultsFromPool(resultPool, selection.feedbackByItem, showRatedItems, resultLimit);
      const wasRemoved = !nextResults.some((entry) => entry.id === item.id);
      if (choice.slot === "restore" || (wasRemoved && focusBeforeSave === dislikeControl)) {
        const nextItem = choice.slot === "restore" ? item : nextResults[Math.min(results.findIndex((entry) => entry.id === item.id), nextResults.length - 1)];
        window.requestAnimationFrame(() => {
          if (!controller.isCurrent(displayedFeedbackSession)) return;
          if (document.activeElement !== focusBeforeSave && document.activeElement !== document.body) return;
          const target = nextItem ? document.getElementById(`result-less-like-${encodeURIComponent(nextItem.id)}`) : null;
          const card = nextItem ? document.getElementById(`result-card-${encodeURIComponent(nextItem.id)}`) : null;
          (target?.getClientRects().length ? target : card ?? document.getElementById("finder-results-heading"))?.focus({ preventScroll: choice.slot !== "restore" });
        });
      }
    }
    setFeedbackByItem(selection.feedbackByItem);
    setPreferredExampleByItem(selection.preferredExampleByItem);
    if (selection.feedbackByItem[item.id] === "down") setPreview((current) => current?.item.id === item.id ? null : current);
    setNotice(outcome.status === "failed" ? outcome.message : controller.retryNotice ?? (controller.hasInFlight ? "Saving feedback…" : "Feedback saved."));
  }

  function clearCardFeedback() {
    setPendingFeedbackItemIds(new Set());
    setFeedbackByItem({});
    setPreferredExampleByItem({});
  }

  function resetSearchSession() {
    searchRequestRef.current!.abort();
    feedbackSessionRef.current!.invalidate();
    setDisplayedFeedbackSession(null);
    setSearchProgress(null);
    endBusy("search");
    setPendingDislikes([]);
    setFailedSearch(null);
    setAppliedCriteriaSummary("");
    setChatDraft("");
    setSubmittedPrompt("");
    manualFiltersRef.current = {};
    appliedFiltersRef.current = {};
    setChatMessages([]);
    setFilters({});
    setResultLimit(configuredDefaultResultLimit);
    setWatchMode(resetWatchMode());
    setResultPool([]);
    setRankIndexByItemId(new Map());
    clearCardFeedback();
    setShowRatedItems(true);
    setCriteriaDirty(false);
    setLastSearchQuery("");
    setLatestSuccessfulQuery("");
    setPreview(null);
    setPreviewPendingItemId(null);
    setSeasonSelections({});
    setNotice("");
    setAiRerankStatus(null);
  }

  const account = {
    status, authSession, pendingPlexAuth, busy,
    onStartPlexSignIn: startPlexSignIn, onCompletePlexSignIn: completePlexSignIn,
    onCancelPlexSignIn: cancelPlexSignIn, onRestartPlexSignIn: restartPlexSignIn,
    onLogout: logout
  };

  return (
    <main id="main-content" className="app-shell" tabIndex={-1}>
      <a
        className="skip-link"
        href={`#${activeView}-view`}
        onClick={(event) => {
          event.preventDefault();
          focusActiveView(activeView);
        }}
      >
        Skip to {activeView === "finder" ? "Finder" : activeView === "review" ? "Review Queue" : "Admin"}
      </a>
      {activeView !== "finder" || finderAccessBlocked || bootstrapConnection.phase !== "ready" ? (
        <section className="topbar admin-topbar">
          <div className="topbar-meta">
            <MoodarrBrand
              subtitle={activeView === "admin" ? "Administration" : activeView === "review" ? "Review queue" : "I feel like watching…"}
            />
            <nav className="topbar-actions" aria-label="Primary">
              {activeView !== "finder" ? (
                <>
                  <AccountControls {...account} />
                  <button className="tab-button" onClick={() => navigateToView("finder")} disabled={Boolean(busy)} aria-label="Open finder">
                    <MagnifyingGlass size={18} aria-hidden="true" />
                    <span>Finder</span>
                  </button>
                  <button
                    className={activeView === "review" ? "tab-button active" : "tab-button"}
                    onClick={() => navigateToView("review")}
                    disabled={Boolean(busy)}
                    aria-label={adminCapability === "unavailable" ? "Open review queue and unlock admin access" : "Open review queue"}
                    aria-current={activeView === "review" ? "page" : undefined}
                  >
                    <ListChecks size={18} aria-hidden="true" />
                    <span>Review</span>
                  </button>
                  <button
                    className={activeView === "admin" ? "tab-button active" : "tab-button"}
                    onClick={() => navigateToView("admin")}
                    disabled={Boolean(busy)}
                    aria-label={adminCapability === "unavailable" ? "Open admin settings and unlock admin access" : "Open admin settings"}
                    aria-current={activeView === "admin" ? "page" : undefined}
                  >
                    <GearSix size={18} aria-hidden="true" />
                    <span>Admin</span>
                  </button>
                </>
              ) : null}
              <button
                id="credits-button"
                className={showCredits ? "tab-button icon-only active" : "tab-button icon-only"}
                type="button"
                onClick={toggleCredits}
                aria-label={showCredits ? "Close About and credits" : "Open About and credits"}
                aria-expanded={showCredits}
                aria-controls="credits-panel"
                title="About & credits"
              >
                <Info size={18} aria-hidden="true" />
              </button>
            </nav>
          </div>
        </section>
      ) : null}

      {showCredits ? <CreditsPanel onClose={closeCredits} /> : null}

      {notice && activeView !== "finder" ? (
        <div className="notice global-notice" role="status" aria-live="polite" aria-atomic="true">
          <Info size={16} aria-hidden="true" />
          {notice}
        </div>
      ) : null}

      {bootstrapConnection.phase !== "ready" ? (
        <BootstrapConnectionNotice
          destination={activeView}
          state={bootstrapConnection}
          onRetry={retryBootstrap}
        />
      ) : activeView === "finder" && finderAccessBlocked ? (
        <FinderAccessGate
          account={account}
          notice={notice}
          onUnlockAdmin={() => navigateToView("admin")}
        />
      ) : activeView === "finder" ? (
        <FinderView
          submittedPrompt={submittedPrompt}
          catalogEmpty={stats?.totalItems === 0 && status?.fixtureMode === false}
          canSaveQueries={Boolean(queryScope)}
          searchPlexOnly={searchPlexOnly}
          chatDraft={chatDraft}
          setChatDraft={setChatDraft}
          chatMessages={chatMessages}
          notice={notice}
          aiRerankStatus={aiRerankStatus}
          searchError={failedSearch?.message}
          appliedCriteriaSummary={appliedCriteriaSummary}
          feedbackUndo={lastUndoableDislike ? { title: lastUndoableDislike.item.title, pending: pendingFeedbackItemIds.has(lastUndoableDislike.item.id), undo: undoLastDislike } : undefined}
          voiceState={voiceState}
          startVoiceTranscription={startVoiceTranscription}
          busy={busy}
          searchProgress={searchProgress}
          grouped={grouped}
          rankIndexByItemId={rankIndexByItemId}
          preview={preview}
          previewPendingItemId={previewPendingItemId}
          feedbackByItem={feedbackByItem}
          pendingFeedbackItemIds={pendingFeedbackItemIds}
          feedbackWatchContext={displayedFeedbackSession?.watchContext}
          preferredExampleByItem={preferredExampleByItem}
          seasonSelections={seasonSelections}
          onSeasonSelection={updateSeasonSelection}
          submitChat={submitChat}
          updateRecommendationFeedback={updateRecommendationFeedback}
          togglePreferredExample={togglePreferredExample}
          previewRequest={previewRequest}
          createRequest={createRequest}
          cancelRequestPreview={cancelRequestPreview}
          displayMode={displayMode}
          hasSearchSession={hasSearchSession}
          criteriaDirty={criteriaDirty}
          latestSuccessfulQuery={latestSuccessfulQuery}
          savedQueries={savedQueries}
          copyLatestSuccessfulQuery={copyLatestSuccessfulQuery}
          saveLatestSuccessfulQuery={saveLatestSuccessfulQuery}
          runSavedQuery={runSavedQuery}
          deleteSavedQuery={deleteSavedQuery}
          resetSearchSession={resetSearchSession}
          rerunWithCurrentCriteria={rerunWithCurrentCriteria}
          canRequest={finderCanRequest}
          canUseAi={finderCanUseAi}
          filters={filters}
          resultLimit={resultLimit}
          watchContext={watchContext}
          showRatedItems={showRatedItems}
          onCriteriaChange={updateManualCriteria}
          onDisplayModeChange={setDisplayMode}
          brand={<MoodarrBrand />}
          accountControl={<AccountControls {...account} />}
          adminAccessRequired={adminCapability === "unavailable"}
          aboutOpen={showCredits}
          onOpenReview={() => navigateToView("review")}
          onOpenSettings={() => navigateToView("admin")}
          onToggleAbout={toggleCredits}
        />
      ) : adminCapability !== "available" ? (
        <AdminAccessGate
          destination={activeView}
          capability={adminCapability}
          token={adminTokenDraft}
          busy={busy === "admin-sign-in"}
          onTokenChange={setAdminTokenDraft}
          onSubmit={createAdminSession}
          onReturnToFinder={() => navigateToView("finder")}
        />
      ) : activeView === "review" ? (
        <ReviewQueueView
          queue={reviewQueue}
          dirtyIds={reviewDirtyIds}
          onDiscard={discardReviewEdits}
          loadMore={loadMoreReviews}
          status={reviewStatus}
          loadState={reviewLoadState}
          setStatus={setReviewStatus}
          drafts={reviewDrafts}
          ratings={reviewRatings}
          busy={busy}
          refreshReviewQueue={refreshReviewQueue}
          updateReviewDraft={updateReviewDraft}
          updateReviewRating={updateReviewRating}
          submitReviewFeedback={submitReviewFeedback}
        />
      ) : (
        <AdminView
          status={status}
          stats={stats}
          settings={settings}
          syncStatus={syncStatus}
          recommendationDiagnostics={recommendationDiagnostics}
          authSession={authSession}
          adminUsers={adminUsers}
          updateAdminUser={updateAdminUser}
          adminDraft={adminDraft}
          setAdminDraft={setAdminDraft}
          adminLoaded={adminLoaded}
          adminLoading={adminLoading}
          adminDirty={adminDirty}
          adminDirtySections={adminDirtySections}
          adminLoadErrors={adminLoadErrors}
          retryAdminSurface={retryAdminSurface}
          discardAdminChanges={discardAdminChanges}
          saveAdminSettings={saveAdminSettings}
          busy={busy}
          runAction={runAction}
          logout={logout}
          refreshAdmin={refreshAdmin}
          saveError={saveError}
          onOpenFinder={() => navigateToView("finder")}
          onLock={lockAdminSession}
        />
      )}
    </main>
  );
}

function MoodarrBrand({ subtitle = "I feel like watching…" }: { subtitle?: string }) {
  return (
    <div className="brand-lockup">
      <span className="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 64 64" focusable="false">
          <rect className="mark-stub-bg" width="64" height="64" rx="14" />
          <path
            className="mark-stub-ticket"
            fillRule="evenodd"
            d="M10 18a6 6 0 0 1 6-6h32a6 6 0 0 1 6 6v8a6 6 0 0 0 0 12v8a6 6 0 0 1-6 6H16a6 6 0 0 1-6-6v-8a6 6 0 0 0 0-12v-8Z"
          />
          <path className="mark-stub-lines" d="M26 24h18M26 32h13M26 40h18" />
          <circle className="mark-stub-punch" cx="18" cy="32" r="5" />
        </svg>
      </span>
      <div>
        <h1>Moodarr</h1>
        <p>{subtitle}</p>
      </div>
    </div>
  );
}

function focusActiveView(view: ActiveView) {
  window.requestAnimationFrame(() => {
    document.getElementById(`${view}-view`)?.focus({ preventScroll: true });
  });
}

function focusFinderAfterSearch() {
  window.requestAnimationFrame(() => {
    // On narrow screens the composer and results are stacked. Move past the on-screen keyboard.
    const heading = document.getElementById("finder-results-heading");
    if (heading && window.matchMedia("(max-width: 980px)").matches) {
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: "start" });
      return;
    }
    const prompt = document.getElementById("finder-chat-prompt");
    const compactAction = document.getElementById("finder-recommendation-action");
    const target = prompt?.getClientRects().length ? prompt : compactAction ?? prompt;
    target?.focus({ preventScroll: true });
  });
}

function BootstrapConnectionNotice({
  destination,
  state,
  onRetry
}: {
  destination: ActiveView;
  state: Exclude<BootstrapConnectionState, { phase: "ready" }>;
  onRetry: () => void;
}) {
  const checking = state.phase === "checking";
  return (
    <section
      id={`${destination}-view`}
      className="bootstrap-connection-state"
      aria-labelledby="bootstrap-connection-title"
      aria-busy={checking}
      tabIndex={-1}
    >
      <div className={checking ? "notice server-connection-notice checking" : "notice server-connection-notice"} role="status" aria-live="polite" aria-atomic="true">
        {checking ? (
          <SpinnerGap size={18} className="spin" aria-hidden="true" />
        ) : (
          <WarningCircle size={18} aria-hidden="true" />
        )}
        <div className="server-connection-copy">
          <strong id="bootstrap-connection-title">{checking ? "Connecting to Moodarr" : "Moodarr server is unavailable"}</strong>
          <span>{checking ? "Checking the server before the Screening Desk is ready." : state.message}</span>
        </div>
        {!checking ? (
          <button type="button" className="secondary-admin-button" onClick={onRetry}>
            Retry
          </button>
        ) : null}
      </div>
    </section>
  );
}

function describeBootstrapFailure(error: unknown): string {
  const fallback = "Check the Moodarr server or proxy, then try again.";
  if (!(error instanceof Error)) return fallback;
  const message = error.message.trim();
  if (!message || /<\/?[a-z!][^>]*>/i.test(message)) return fallback;
  return message.length <= 320 ? message : `${message.slice(0, 319).trimEnd()}\u2026`;
}

async function settleStatusCall<T>(request: Promise<T>): Promise<{ ok: true; value: T } | { ok: false }> {
  try {
    return { ok: true, value: await request };
  } catch {
    return { ok: false };
  }
}

function settledStatusValue<T>(current: T, result: { ok: true; value: T } | { ok: false }): T {
  return result.ok ? result.value : current;
}

function isCurrentStatusRefresh(generation: number, latestGeneration: number) {
  return generation === latestGeneration;
}

function shouldSurfaceBootstrapFailure(preserveReadyOnFailure: boolean, bootstrapReady: boolean) {
  return !preserveReadyOnFailure || !bootstrapReady;
}

export function canLoadLibraryStats(input: { adminSessionAvailable: boolean; adminAuthRequired: boolean; userAuthenticated: boolean }): boolean {
  return input.adminSessionAvailable || input.userAuthenticated || !input.adminAuthRequired;
}

function isFinderAccessBlocked(
  status: ConfigStatusResponse | null,
  adminCapability: AdminCapability,
  authSession: AuthSessionResponse | null
) {
  return Boolean(status?.admin.authRequired && adminCapability === "unavailable" && !authSession?.authenticated);
}

function FinderAccessGate({ account, notice, onUnlockAdmin }: {
  account: React.ComponentProps<typeof AccountControls>;
  notice: string;
  onUnlockAdmin: () => void;
}) {
  const plex = account.status?.auth.plexAuthEnabled || account.authSession?.plexAuthEnabled;
  return (
    <section id="finder-view" className="admin-access-gate finder-access-gate" aria-labelledby="finder-access-title" tabIndex={-1}>
      <div className="admin-panel">
        <h2 id="finder-access-title" className="access-gate-heading">
          {plex ? "Sign in to find your next pick" : "Set up or unlock Moodarr"}
        </h2>
        <p className="panel-copy">
          {plex ? "Use your Plex account to browse this library and save searches in this browser."
            : "Use the server’s admin token to connect your library and open Finder."}
        </p>
        {notice ? <p className="access-status" role="status" aria-live="polite">{notice}</p> : null}
        {plex ? <AccountControls {...account} inline /> : null}
        <div className="access-gate-actions">
          <button type="button" className={plex ? "secondary-admin-button" : undefined} disabled={Boolean(account.busy)} onClick={onUnlockAdmin}>
            <ShieldCheck size={16} aria-hidden="true" />
            Unlock Admin
          </button>
        </div>
      </div>
    </section>
  );
}

function AccountControls({
  inline = false,
  status,
  authSession,
  pendingPlexAuth,
  busy,
  onStartPlexSignIn,
  onCompletePlexSignIn,
  onCancelPlexSignIn,
  onRestartPlexSignIn,
  onLogout
}: {
  inline?: boolean;
  status: ConfigStatusResponse | null;
  authSession: AuthSessionResponse | null;
  pendingPlexAuth: PendingPlexAuth | null;
  busy: string;
  onStartPlexSignIn: () => Promise<void>;
  onCompletePlexSignIn: () => Promise<void>;
  onCancelPlexSignIn: () => void;
  onRestartPlexSignIn: () => Promise<void>;
  onLogout: () => Promise<void>;
}) {
  const plexAuthEnabled = Boolean(status?.auth.plexAuthEnabled || authSession?.plexAuthEnabled);
  if (authSession?.authenticated) {
    const userName = displayUserName(authSession.user);
    return (
      <details className="account-menu">
        <summary className="account-chip" aria-label={`Account: ${userName}`} title={userName}>
          <User size={16} aria-hidden="true" /><span>{userName}</span>
        </summary>
        <div className="account-menu-content"><p>Signed in as {userName}</p><button type="button" disabled={Boolean(busy)} onClick={() => void onLogout()}>Sign out of Plex</button></div>
      </details>
    );
  }
  if (!plexAuthEnabled) return null;
  if (pendingPlexAuth) {
    const actions = (
      <div className="account-menu-content pending-sign-in">
        <p>Waiting for Plex authorization</p>
        <button type="button" onClick={() => void onCompletePlexSignIn()} disabled={Boolean(busy)} aria-label="Check Plex sign-in">Check sign-in</button>
        <button type="button" disabled={Boolean(busy)} onClick={() => void onRestartPlexSignIn()}>Start again</button>
        <button type="button" disabled={Boolean(busy)} onClick={onCancelPlexSignIn}>Cancel sign-in</button>
      </div>
    );
    if (inline) return actions;
    return <details className="account-menu" open>
      <summary className="account-chip" aria-label="Pending Plex sign-in"><User size={16} aria-hidden="true" /><span>Sign-in pending</span></summary>
      {actions}
    </details>;
  }
  return (
    <button type="button" className="tab-button account-button" onClick={() => void onStartPlexSignIn()} disabled={Boolean(busy)} aria-label="Sign in with Plex" title="Sign in with Plex">
      {busy === "plex-sign-in" ? <SpinnerGap size={16} className="spin" aria-hidden="true" /> : <User size={16} aria-hidden="true" />}
      <span>{inline ? "Sign in with Plex" : "Sign in"}</span>
    </button>
  );
}

function displayUserName(user: AuthUser | undefined) {
  return user?.displayName || user?.username || user?.email || "Plex user";
}

async function runRequestPreviewLifecycle({
  itemId,
  load,
  setPreview,
  beginPending,
  endPending
}: {
  itemId: string;
  load: () => Promise<RequestPreview | undefined>;
  setPreview: (preview: RequestPreview | null) => void;
  beginPending: (itemId: string) => void;
  endPending: (itemId: string) => void;
}) {
  setPreview(null);
  beginPending(itemId);
  try {
    const request = await load();
    if (request) setPreview(request);
    return request;
  } finally {
    endPending(itemId);
  }
}

function responseRankIndexByItemId(items: readonly ItemSummary[]): ReadonlyMap<string, number> {
  return new Map(items.map((item, index) => [item.id, index]));
}

export const __appTestInternals = {
  AccountControls,
  FinderAccessGate,
  buildFeedbackContext,
  summarizeFeedbackSelection,
  visibleResultsFromPool,
  responseRankIndexByItemId,
  isFinderAccessBlocked,
  runRequestPreviewLifecycle,
  BootstrapConnectionNotice,
  describeBootstrapFailure,
  settledStatusValue,
  isCurrentStatusRefresh,
  shouldSurfaceBootstrapFailure
};
