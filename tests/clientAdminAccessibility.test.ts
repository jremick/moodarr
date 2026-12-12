import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AdminAccessGate } from "../src/client/AdminAccessGate";
import { AdminView } from "../src/client/features/admin/AdminView";
import type { AdminSettings, AuthUser, LibraryStats, RecommendationDiagnostics, SyncStatus } from "../src/shared/types";

async function noOpAction<T>(): Promise<T | undefined> {
  return undefined;
}

function adminProps(syncStatus: SyncStatus | null = null) {
  return {
    status: null,
    stats: null,
    settings: null,
    syncStatus,
    recommendationDiagnostics: null,
    authSession: null,
    adminUsers: [],
    updateAdminUser: async () => undefined,
    adminDraft: {},
    setAdminDraft: () => undefined,
    adminLoaded: false,
    adminLoading: false,
    adminDirty: false,
    discardAdminChanges: () => undefined,
    saveAdminSettings: async () => undefined,
    busy: "",
    runAction: noOpAction,
    logout: async () => undefined,
    refreshAdmin: async () => undefined,
    onLock: async () => undefined
  };
}

const liveSettings: AdminSettings = {
  fixtureMode: false,
  plex: { baseUrl: "http://plex:32400", tokenConfigured: true },
  seerr: { baseUrl: "https://seerr", apiKeyConfigured: true, tmdbContentPolicy: "none" },
  ai: {
    providerPolicy: "none", provider: "none", openaiModel: "", openaiEmbeddingModel: "",
    openaiReasoningEffort: "none", openaiServiceTier: "default", openaiApiKeyConfigured: false
  },
  sync: { intervalMinutes: 0, syncSeerr: false },
  search: { defaultResultLimit: 20 },
  reviewQueue: { retentionDays: 90, maxQueries: 100, captureRawQueries: false },
  plexAuth: { enabled: false, allowNewUsers: false }
};

const emptyLibrary: LibraryStats = {
  totalItems: 0, plexItems: 0, seerrItems: 0, movies: 0, tv: 0,
  availableInPlex: 0, requestable: 0, alreadyRequested: 0, partiallyAvailable: 0
};
const manualSync: SyncStatus = { enabled: false, intervalMinutes: 0, syncSeerr: false, running: false };

describe("Admin setup", () => {
  function renderSetup(settings: AdminSettings, stats = emptyLibrary, syncStatus = manualSync) {
    return renderToStaticMarkup(createElement(AdminView, {
      ...adminProps(syncStatus), adminLoaded: true, settings, stats,
      adminDraft: { fixtureMode: settings.fixtureMode, plex: { baseUrl: settings.plex.baseUrl }, seerr: { baseUrl: settings.seerr.baseUrl } },
      onOpenFinder: () => undefined
    }));
  }

  it("directs a sample installation to Connections and distinguishes sample checks from live tests", () => {
    const markup = renderSetup({
      ...liveSettings, fixtureMode: true,
      plex: { tokenConfigured: false },
      seerr: { apiKeyConfigured: false, tmdbContentPolicy: "none" }
    });
    expect(markup).toContain("Connect servers");
    expect(markup).toContain("Tests use sample data while fixture mode is on.");
    expect(markup).toContain("Automatic sync off");
    expect(markup).not.toContain("Use live servers");
    expect(markup).toContain("Save connections");
    expect(markup).toContain("Test saved Plex connection");
    expect(markup).toContain("Test saved Seerr connection");
  });

  it("points to the explicit switch to live data only after both services have saved credentials", () => {
    const markup = renderSetup({ ...liveSettings, fixtureMode: true });
    expect(markup).toContain("Use live servers");
    expect(markup).toContain("Saving with fixture mode off removes sample data.");
    expect(markup).not.toContain("Open Finder");
  });

  it("leads with manual sync before runtime details and offers Finder once the library has titles", () => {
    const markup = renderSetup(liveSettings);
    expect(markup).toContain("Sync your library");
    expect(markup.match(/>Sync Now</g)).toHaveLength(1);
    expect(markup.indexOf(">Sync Now<")).toBeLessThan(markup.indexOf(">Runtime<"));
    expect(markup).not.toContain("Open Finder");
    const ready = renderSetup(liveSettings, { ...emptyLibrary, totalItems: 5, availableInPlex: 5, plexItems: 5 });
    expect(ready).toContain("Open Finder");
    expect(ready).toContain("5 titles");
    expect(ready).toContain("Automatic sync off");
  });

  it("announces an active sync with stage progress and prevents duplicate starts", () => {
    const now = "2026-07-14T00:00:00.000Z";
    const markup = renderSetup(liveSettings, emptyLibrary, {
      ...manualSync, running: true,
      progress: { stage: "ingesting_plex", processed: 4, total: 10, startedAt: now, updatedAt: now }
    });
    expect(markup).toContain("Sync in progress");
    expect(markup).toContain("4/10");
    const button = markup.slice(markup.lastIndexOf("<button", markup.indexOf(">Sync Now<")), markup.indexOf(">Sync Now<"));
    expect(button).toContain('disabled=""');
  });

  it("keeps a save failure in the edited section and separates a Plex sign-out from an admin lock", () => {
    const markup = renderToStaticMarkup(createElement(AdminView, {
      ...adminProps(manualSync), adminLoaded: true, settings: liveSettings,
      adminDirty: true, adminDirtySections: ["connections"],
      saveError: { section: "connections", message: "The server could not save this address." },
      authSession: { authenticated: true, plexAuthEnabled: true, allowNewPlexUsers: false }
    }));
    expect(markup.match(/The server could not save this address\./g)).toHaveLength(1);
    expect(markup).toContain("Sign out of Plex");
    expect(markup).toContain("Lock Admin");
    expect(markup).toContain("pending and reviewed");
  });
});

describe("Admin accessibility", () => {
  it("marks only sections with unsaved changes in both navigation controls", () => {
    const markup = renderToStaticMarkup(createElement(AdminView, {
      ...adminProps(),
      adminLoaded: true,
      adminDirty: true,
      adminDirtySections: ["connections", "access"]
    }));

    expect(markup).toMatch(/href="#admin-connections"[^>]*aria-describedby="admin-draft-status"/);
    expect(markup).toMatch(/href="#admin-access"[^>]*aria-describedby="admin-draft-status"/);
    expect(markup).not.toMatch(/href="#admin-preferences"[^>]*aria-describedby/);
    expect(markup).toContain('id="admin-draft-status"');
    expect(markup).toContain(">Connections *</option>");
    expect(markup).toContain(">Access &amp; Users *</option>");
    expect(markup).toContain(">Preferences</option>");
  });

  it("keeps live credentials required for changed servers despite unsaved fixture preferences", () => {
    const render = (plexUrl: string, seerrUrl: string) => renderToStaticMarkup(createElement(AdminView, {
      ...adminProps(),
      settings: liveSettings,
      adminLoaded: true,
      adminDirty: true,
      adminDirtySections: ["connections", "preferences"],
      adminDraft: { fixtureMode: true, plex: { baseUrl: plexUrl }, seerr: { baseUrl: seerrUrl } }
    }));

    const changed = render("http://plex:32401", "https://new-seerr");
    expect(changed).not.toContain("Fixture library data active");
    expect(changed).not.toContain("Fixture request data active");
    expect(changed).toMatch(/id="plex-token"[^>]*required/);
    expect(changed).toMatch(/id="seerr-api-key"[^>]*required/);
    expect(changed).toContain("Enter a token for the new Plex server.");
    expect(changed).toContain("Enter an API key for the new Seerr server.");

    const same = render("http://PLEX:32400/media", "https://seerr:443/path");
    expect(same).not.toMatch(/id="(?:plex-token|seerr-api-key)"[^>]*required/);
    expect(same).toContain("Leave blank to keep the configured token.");
    expect(same).toContain("Leave blank to keep the configured key.");
  });

  it("does not report a successful load or an empty history when admin requests fail", () => {
    const markup = renderToStaticMarkup(createElement(AdminView, {
      ...adminProps(),
      adminLoadErrors: { settings: "Offline", sync: "Offline", users: "Offline" }
    }));

    expect(markup).not.toContain("Settings are up to date.");
    expect(markup).not.toContain("No sync history yet");
    expect(markup).not.toContain("No Plex users have signed in yet.");
    expect(markup).toContain("Settings unavailable");
    expect(markup).toContain("Sync status unavailable");
    expect(markup).toContain("Users unavailable");
  });

  it("labels successful and failed sync history without relying on dot colors", () => {
    const run = { source: "fixture", startedAt: "2026-07-14T00:00:00.000Z", itemCount: 1 };
    const markup = renderToStaticMarkup(createElement(AdminView, adminProps({
      enabled: false, intervalMinutes: 0, syncSeerr: true, running: false,
      history: {
        library: [{ ...run, id: 1, status: "ok" }],
        seerr: [{ ...run, id: 2, status: "error", error: "Service unavailable" }]
      }
    })));
    expect(markup).toContain("Complete · 1 item from fixture");
    expect(markup).toContain("Failed · Service unavailable");
  });

  it("shows recent AI ranking fallbacks without exposing provider payloads", () => {
    const diagnostics = {
      engineVersion: "moodrank-test",
      sessions: {
        total: 2,
        withAi: 1,
        rerankRequests: 2,
        rerankApplied: 1,
        rerankFallbacks: 1,
        withSeerrAugmentation: 0,
        averageLatencyMs: 6_100
      },
      aiRerankHealth: {
        windowHours: 24,
        attempts: 2,
        applied: 1,
        fallbacks: 1,
        failureCategories: {
          not_attempted: 0,
          timeout: 0,
          http_failure: 0,
          malformed_or_truncated_output: 1,
          empty_ranking: 0,
          request_failure: 0
        }
      },
      features: {
        mediaFeatureCount: 0,
        providerEmbeddingCount: 0,
        embeddingModels: []
      },
      preferences: {
        solo: { positive: [], negative: [] },
        group: { positive: [], negative: [] }
      },
      recentRuns: [{
        id: "run-1",
        engineVersion: "moodrank-test",
        model: "test-model",
        watchContext: "solo",
        resultCount: 10,
        candidateCount: 60,
        rerankCandidateCount: 60,
        usedAi: false,
        aiRerank: { requested: true, status: "fallback", failureCategory: "malformed_or_truncated_output" },
        seerrAugmented: false,
        latencyMs: 6_100,
        profileVersion: 0,
        createdAt: "2026-08-27T00:00:00.000Z"
      }]
    } as RecommendationDiagnostics;

    const markup = renderToStaticMarkup(createElement(AdminView, {
      ...adminProps(),
      recommendationDiagnostics: diagnostics
    }));

    expect(markup).toContain("AI ranking · last 24 hours");
    expect(markup).toContain("1 fallback needs review");
    expect(markup).toContain("Fallback reasons · last 24 hours");
    expect(markup).toContain('aria-label="AI ranking fallback reasons and counts"');
    expect(markup).toContain(">incomplete provider output</span><strong>1</strong>");
    expect(markup).toContain("rerank fallback · incomplete provider output");
    expect(markup).not.toContain("rawPrompt");
    expect(markup).not.toContain("candidate payload");
  });

  it("renders the shallow Admin IA with one primary sync action", () => {
    const markup = renderToStaticMarkup(createElement(AdminView, adminProps()));

    expect(markup).toContain('href="#admin-overview"');
    expect(markup).toContain('href="#admin-connections"');
    expect(markup).toContain('href="#admin-preferences"');
    expect(markup).toContain('href="#admin-access"');
    expect(markup).toContain('href="#admin-moodrank"');
    expect(markup.match(/>Sync Now</g)).toHaveLength(1);
  });

  it("renders every managed Plex user instead of silently truncating the list", () => {
    const users = Array.from({ length: 9 }, (_, index): AuthUser => ({
      id: `user-${index + 1}`,
      provider: "plex",
      providerUserId: `plex-${index + 1}`,
      displayName: `Plex User ${index + 1}`,
      enabled: true,
      canRequest: true,
      canUseAi: false,
      requestCount: index,
      createdAt: "2026-07-14T00:00:00.000Z",
      updatedAt: "2026-07-14T00:00:00.000Z"
    }));
    const markup = renderToStaticMarkup(
      createElement(AdminView, { ...adminProps(), adminUsers: users })
    );

    expect(markup).toContain("Plex User 9");
    expect(markup).toContain("9 active · 9 total");
  });

  it("hides decorative Admin and access-gate SVGs from assistive technology", () => {
    const adminMarkup = renderToStaticMarkup(
      createElement(AdminView, adminProps())
    );
    const unlockMarkup = renderToStaticMarkup(
      createElement(AdminAccessGate, {
        destination: "admin",
        capability: "unavailable",
        token: "token",
        busy: false,
        onTokenChange: () => undefined,
        onSubmit: async () => undefined,
        onReturnToFinder: () => undefined
      })
    );
    const checkingMarkup = renderToStaticMarkup(
      createElement(AdminAccessGate, {
        destination: "review",
        capability: "unknown",
        token: "",
        busy: false,
        onTokenChange: () => undefined,
        onSubmit: async () => undefined,
        onReturnToFinder: () => undefined
      })
    );
    const svgTags = `${adminMarkup}${unlockMarkup}${checkingMarkup}`.match(/<svg\b[^>]*>/g) ?? [];

    expect(svgTags.length).toBeGreaterThan(10);
    expect(svgTags.filter((tag) => !tag.includes('aria-hidden="true"'))).toEqual([]);
  });

  it("shows an aggregate warning when a completed sync skipped identity conflicts", () => {
    const markup = renderToStaticMarkup(
      createElement(
        AdminView,
        adminProps({
          enabled: false,
          intervalMinutes: 0,
          syncSeerr: true,
          running: false,
          lastResult: {
            ok: true,
            plexItems: 5,
            seerrItems: 7,
            plexIdentityConflicts: 1,
            seerrIdentityConflicts: 2,
            identityQuarantinesCleared: 2,
            startedAt: "2026-07-14T00:00:00.000Z",
            finishedAt: "2026-07-14T00:00:01.000Z",
            durationMs: 1_000,
            stageDurationsMs: {}
          }
        })
      )
    );

    expect(markup).toContain("Complete with warning");
    expect(markup).toContain("Warning: 3 identity conflicts skipped");
    expect(markup).toContain("2 stale identity quarantines cleared");
    expect(markup).toContain("Stale quarantines clear only after both phases complete; reproduced conflicts remain blocked.");
  });
});
