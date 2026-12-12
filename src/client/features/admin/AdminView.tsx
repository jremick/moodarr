import {
  ArrowClockwise,
  ArrowRight,
  CheckCircle,
  Database,
  DownloadSimple,
  FloppyDisk,
  GearSix,
  HardDrives,
  LockKey,
  MagnifyingGlass,
  PlugsConnected,
  ShieldCheck,
  SignOut,
  Sparkle,
  SpinnerGap,
  Stack,
  Users,
  WarningCircle
} from "@phosphor-icons/react";
import { useEffect, useState, type Dispatch, type FormEvent, type ReactNode, type SetStateAction } from "react";
import "./AdminView.css";
import { moodarrApi } from "../../api";
import type { AdminUserUpdate } from "../../appHooks";
import { RecommendationDiagnosticsPanel } from "./RecommendationDiagnosticsPanel";
import type { AdminSettingsSection } from "./adminSettingsModel";
import { catalogRecoveryGuidance } from "./catalogRecovery";
import { maxSearchResultLimit } from "../../chatCriteria";
import { defaultSearchResultLimit, openAiReasoningEfforts, openAiServiceTiers } from "../../../shared/types";
import type {
  AdminSettings,
  AdminSettingsUpdate,
  AuthSessionResponse,
  AuthUser,
  ConfigStatusResponse,
  EmbeddingWarmupStatus,
  LibraryStats,
  OpenAiReasoningEffort,
  RecommendationDiagnostics,
  SyncRunResult,
  SyncStatus,
} from "../../../shared/types";

const adminSections = [
  { id: "overview", label: "Overview", icon: HardDrives },
  { id: "connections", label: "Connections", icon: GearSix },
  { id: "preferences", label: "Preferences", icon: Stack },
  { id: "access", label: "Access & Users", icon: Users },
  { id: "moodrank", label: "MoodRank", icon: Sparkle }
] as const;

type AdminSection = (typeof adminSections)[number]["id"];

export function AdminView(props: {
  status: ConfigStatusResponse | null;
  stats: LibraryStats | null;
  settings: AdminSettings | null;
  syncStatus: SyncStatus | null;
  recommendationDiagnostics: RecommendationDiagnostics | null;
  authSession: AuthSessionResponse | null;
  adminUsers: AuthUser[];
  updateAdminUser: (user: AuthUser, update: AdminUserUpdate) => Promise<void>;
  adminDraft: AdminSettingsUpdate;
  setAdminDraft: Dispatch<SetStateAction<AdminSettingsUpdate>>;
  adminLoaded: boolean;
  adminLoading: boolean;
  adminDirty: boolean;
  adminDirtySections?: AdminSettingsSection[];
  adminLoadErrors?: Partial<Record<"settings" | "sync" | "diagnostics" | "users", string>>;
  retryAdminSurface?: (surface: "settings" | "sync" | "diagnostics" | "users") => Promise<void>;
  discardAdminChanges: (section?: AdminSettingsSection) => void;
  saveAdminSettings: (event: FormEvent, section?: AdminSettingsSection) => Promise<void>;
  busy: string;
  runAction: <T>(name: string, action: () => Promise<T>, message: (result: T) => string) => Promise<T | undefined>;
  logout: () => Promise<void>;
  refreshAdmin: () => Promise<void>;
  onLock: () => Promise<void>;
  onOpenFinder?: () => void;
  saveError?: { section: AdminSettingsSection; message: string };
}) {
  const { status, stats, settings, syncStatus, recommendationDiagnostics, authSession, adminUsers, adminDraft, setAdminDraft, busy, adminLoaded, adminLoading, adminDirty } = props;
  const authReady = status?.admin.authRequired;
  // Fixture mode is saved in Preferences, independently of Connections.
  const fixtureMode = settings?.fixtureMode ?? status?.fixtureMode ?? false;
  const connectionsDirty = props.adminDirtySections?.includes("connections") ?? adminDirty;
  const plexSaved = settings ? Boolean(settings.plex.baseUrl && settings.plex.tokenConfigured) : Boolean(status?.plex.configured);
  const seerrSaved = settings ? Boolean(settings.seerr.baseUrl && settings.seerr.apiKeyConfigured) : Boolean(status?.seerr.configured);
  const serversSaved = plexSaved && seerrSaved;
  const openAiConfigurable = (settings?.ai.providerPolicy ?? status?.ai.providerPolicy ?? "none") === "configurable";
  const runSync = async () => {
    await props.runAction("admin-sync", moodarrApi.runSync, syncResultMessage);
    await props.refreshAdmin();
  };
  const [activeSection, setActiveSection] = useState<AdminSection>(() => adminSectionFromHash(typeof window === "undefined" ? "" : window.location.hash));

  useEffect(() => {
    const syncSectionFromHash = () => {
      const next = adminSectionFromHash(window.location.hash);
      const fromPanel = document.activeElement?.closest(".admin-section");
      setActiveSection(next);
      if (fromPanel) {
        window.requestAnimationFrame(() => {
          document.getElementById(`admin-${next}-title`)?.focus({ preventScroll: true });
          document.querySelector(".admin-section-nav-shell")?.scrollIntoView({ block: "start" });
        });
      }
    };
    window.addEventListener("hashchange", syncSectionFromHash);
    return () => window.removeEventListener("hashchange", syncSectionFromHash);
  }, []);

  return (
    <section id="admin-view" className="admin-redesign-grid" aria-label="Moodarr administration" tabIndex={-1}>
      {Object.entries(props.adminLoadErrors ?? {}).map(([surface, message]) => <div className="notice" role="status" key={surface}>
        <span>{surface === "settings" ? "Settings" : surface === "sync" ? "Sync status" : surface === "users" ? "Users" : "MoodRank diagnostics"} unavailable. {message}</span>
        <button type="button" onClick={() => void props.retryAdminSurface?.(surface as "settings" | "sync" | "diagnostics" | "users")}>Retry {surface}</button>
      </div>)}
      <AdminSectionNavigation activeSection={activeSection} dirty={adminDirty} dirtySections={props.adminDirtySections} />

      <section id="admin-overview-panel" className="admin-section" aria-labelledby="admin-overview-title" hidden={activeSection !== "overview"}>
        <h2 id="admin-overview-title" className="admin-overview-heading" tabIndex={-1}>Overview</h2>
        <LibraryGuide
          fixtureMode={fixtureMode}
          serversSaved={serversSaved}
          stats={stats}
          syncStatus={syncStatus}
          loadFailed={Boolean(props.adminLoadErrors?.sync)}
          busy={busy}
          onSync={runSync}
          onOpenFinder={props.onOpenFinder}
        />
        <TrustedRefreshNotice catalog={recommendationDiagnostics?.features.catalog} />
        <div className="admin-overview-grid">
          <SyncPanel syncStatus={syncStatus} loadFailed={Boolean(props.adminLoadErrors?.sync)} busy={busy} openAiConfigurable={openAiConfigurable} runAction={props.runAction} />
          <div className="admin-overview-side">
            <HealthPanel status={status} stats={stats} busy={busy} runAction={props.runAction} dirty={connectionsDirty} />
            <RuntimePanel status={status} busy={busy} runAction={props.runAction} refreshAdmin={props.refreshAdmin} />
          </div>
        </div>
      </section>

      <form
        id="admin-connections-panel"
        className="admin-section admin-settings-form admin-connections"
        onSubmit={(event) => void props.saveAdminSettings(event, "connections")}
        aria-labelledby="admin-connections-title"
        aria-busy={adminLoading}
        hidden={activeSection !== "connections"}
      >
        <input type="text" name="settings-username" autoComplete="username" value="moodarr-admin" readOnly hidden />
        <AdminSectionHeader
          id="admin-connections-title"
          title="Connections"
          description="Use addresses the Moodarr server can reach. Save both services here, then test each saved connection."
        />
        {fixtureMode ? (
          <div className="admin-setup-note">
            <div>
              <strong>Sample library active</strong>
              <p>Tests use sample data while fixture mode is on. Save both servers, then turn off fixture mode in Preferences.</p>
            </div>
            {serversSaved && !connectionsDirty ? <a className="admin-step-link" href="#admin-preferences">Use live servers <ArrowRight size={16} aria-hidden="true" /></a> : null}
          </div>
        ) : null}
        <fieldset className="admin-panel admin-settings-body" disabled={!adminLoaded || adminLoading || busy === "admin-save"}>
          <legend className="sr-only">Connection settings</legend>
          <div className="admin-server-grid">
            <SettingsGroup
              title="Plex"
              description="Sync movies, series and posters from Plex Media Server."
              badge={<span className="legend-badge plex">Library</span>}
            >
              <ServerUrlField
                id="plex-base-url" label="Plex server URL" description="Include the port if needed, usually 32400."
                placeholder="http://plex:32400" required={!fixtureMode} value={adminDraft.plex?.baseUrl}
                onChange={(baseUrl) => setAdminDraft((current) => ({ ...current, plex: { ...current.plex, baseUrl } }))}
              />
              <IntegrationCredential
                service="Plex"
                fixtureMode={fixtureMode}
                configured={Boolean(settings?.plex.tokenConfigured)}
                savedUrl={settings?.plex.baseUrl}
                draftUrl={adminDraft.plex?.baseUrl}
                value={adminDraft.plex?.token}
                onChange={(token) => setAdminDraft((current) => ({ ...current, plex: { ...current.plex, token } }))}
              />
              <ServerUrlField
                id="plex-web-base-url" label="Plex Web URL" description="Where viewers open titles. Leave the default for Plex Web."
                placeholder="https://app.plex.tv/desktop" value={adminDraft.plex?.webBaseUrl}
                onChange={(webBaseUrl) => setAdminDraft((current) => ({ ...current, plex: { ...current.plex, webBaseUrl } }))}
              />
              <ConnectionTest service="Plex" busy={busy} dirty={connectionsDirty} runAction={props.runAction} lastSync={stats?.lastLibrarySync} settingsKey={settings} />
            </SettingsGroup>

            <SettingsGroup
              title="Seerr"
              description="Keep request status current and send confirmed requests."
              badge={<span className="legend-badge seerr">Requests</span>}
            >
              <ServerUrlField
                id="seerr-base-url" label="Seerr server URL" description="Use the Seerr or Jellyseerr address without the API path."
                placeholder="http://seerr:5055" required={!fixtureMode} value={adminDraft.seerr?.baseUrl}
                onChange={(baseUrl) => setAdminDraft((current) => ({ ...current, seerr: { ...current.seerr, baseUrl } }))}
              />
              <IntegrationCredential
                service="Seerr"
                fixtureMode={fixtureMode}
                configured={Boolean(settings?.seerr.apiKeyConfigured)}
                savedUrl={settings?.seerr.baseUrl}
                draftUrl={adminDraft.seerr?.baseUrl}
                value={adminDraft.seerr?.apiKey}
                onChange={(apiKey) => setAdminDraft((current) => ({ ...current, seerr: { ...current.seerr, apiKey } }))}
              />
              <p className="admin-key-hint">Use the server API key from Seerr settings. Keep it private.</p>
              <ConnectionTest service="Seerr" busy={busy} dirty={connectionsDirty} runAction={props.runAction} lastSync={stats?.lastSeerrSync} settingsKey={settings} />
            </SettingsGroup>
          </div>

          <SettingsGroup
            title="Recommendations"
            description={openAiConfigurable ? "Choose the interpretation provider and the models used by this build." : "This build ranks titles locally."}
            badge={<span className="legend-badge ai">{openAiConfigurable && adminDraft.ai?.provider === "openai" ? "OpenAI" : "Local"}</span>}
          >
            {!openAiConfigurable ? (
              settings?.ai.openaiApiKeyConfigured ? (
                <AdminField id="clear-openai-api-key" label="Stored OpenAI key" description="Remove a key left by an earlier or locally configurable build.">
                  <AdminToggle id="clear-openai-api-key" name="clear-openai-api-key" checked={Boolean(adminDraft.ai?.clearOpenaiApiKey)} onChange={(checked) => setAdminDraft((current) => ({ ...current, ai: { ...current.ai, clearOpenaiApiKey: checked || undefined } }))} label="Remove on save" />
                </AdminField>
              ) : (
                <p className="admin-settings-empty">No provider credentials are required for local ranking.</p>
              )
            ) : (
              <>
                <AdminField id="ai-provider" label="Provider" description="Use local ranking or optional OpenAI interpretation.">
                  <select id="ai-provider" name="ai-provider" value={adminDraft.ai?.provider ?? "none"} onChange={(event) => setAdminDraft((current) => ({ ...current, ai: { ...current.ai, provider: event.target.value as "none" | "openai" } }))}>
                    <option value="none">Local ranking</option>
                    <option value="openai">OpenAI provider</option>
                  </select>
                </AdminField>
                <AdminField id="openai-model" label="Model" description="Model used to interpret a natural-language brief.">
                  <input id="openai-model" name="openai-model" autoComplete="off" value={adminDraft.ai?.openaiModel ?? ""} onChange={(event) => setAdminDraft((current) => ({ ...current, ai: { ...current.ai, openaiModel: event.target.value } }))} placeholder="e.g. gpt-6-luna…" />
                </AdminField>
                <AdminField id="openai-reasoning-effort" label="Reasoning effort" description="Controls provider latency and depth.">
                  <select id="openai-reasoning-effort" name="openai-reasoning-effort" value={adminDraft.ai?.openaiReasoningEffort ?? "none"} onChange={(event) => setAdminDraft((current) => ({ ...current, ai: { ...current.ai, openaiReasoningEffort: event.target.value as OpenAiReasoningEffort } }))}>
                    {openAiReasoningEfforts.map((effort) => <option key={effort} value={effort}>{formatReasoningEffort(effort)}</option>)}
                  </select>
                </AdminField>
                <AdminField id="openai-service-tier" label="Service tier" description="Fast prioritizes these latency-sensitive provider requests at higher cost.">
                  <select id="openai-service-tier" name="openai-service-tier" value={adminDraft.ai?.openaiServiceTier ?? "fast"} onChange={(event) => setAdminDraft((current) => ({ ...current, ai: { ...current.ai, openaiServiceTier: event.target.value as "default" | "fast" } }))}>
                    {openAiServiceTiers.map((tier) => <option key={tier} value={tier}>{tier === "fast" ? "Fast" : "Standard"}</option>)}
                  </select>
                </AdminField>
                <AdminField id="openai-embedding-model" label="Embedding model" description="Model used for semantic similarity features.">
                  <input id="openai-embedding-model" name="openai-embedding-model" autoComplete="off" value={adminDraft.ai?.openaiEmbeddingModel ?? ""} onChange={(event) => setAdminDraft((current) => ({ ...current, ai: { ...current.ai, openaiEmbeddingModel: event.target.value } }))} placeholder="e.g. text-embedding-3-large…" />
                </AdminField>
                <AdminField id="openai-api-key" label="API key" description="Leave blank to keep the configured key.">
                  <span className="field-wrap field-with-state">
                    <input id="openai-api-key" name="openai-api-key" value={adminDraft.ai?.openaiApiKey ?? ""} type="password" autoComplete="off" onChange={(event) => setAdminDraft((current) => ({ ...current, ai: { ...current.ai, openaiApiKey: event.target.value || undefined } }))} placeholder={settings?.ai.openaiApiKeyConfigured ? "Configured…" : "Optional…"} />
                    <ConfigState configured={Boolean(settings?.ai.openaiApiKeyConfigured)} unsetLabel="Optional" />
                  </span>
                </AdminField>
              </>
            )}
          </SettingsGroup>
        </fieldset>
        <AdminSaveBar error={props.saveError?.section === "connections" ? props.saveError.message : undefined} dirty={connectionsDirty} section="connections" loading={adminLoading} loaded={adminLoaded} busy={busy} note="Save connections before testing. A new server needs its own credentials." onDiscard={() => props.discardAdminChanges("connections")} />
        {!fixtureMode && serversSaved && !connectionsDirty ? (
          <a className="admin-step-link" href="#admin-overview">Go to library sync <ArrowRight size={16} aria-hidden="true" /></a>
        ) : null}
      </form>

      <form
        id="admin-preferences-panel"
        className="admin-section admin-settings-form"
        onSubmit={(event) => void props.saveAdminSettings(event, "preferences")}
        aria-labelledby="admin-preferences-title"
        aria-busy={adminLoading}
        hidden={activeSection !== "preferences"}
      >
        <AdminSectionHeader id="admin-preferences-title" title="Preferences" description="Set the sync schedule, Finder defaults and review history limits." />
        <fieldset className="admin-panel admin-settings-body" disabled={!adminLoaded || adminLoading || busy === "admin-save"}>
          <legend className="sr-only">Moodarr preferences</legend>
          <SettingsGroup title="Library & requests" description="Set how often Moodarr checks your library and request status.">
            <AdminField id="fixture-mode" label="Fixture mode" description="Use sample data instead of your live servers.">
              <AdminToggle id="fixture-mode" name="fixture-mode" checked={Boolean(adminDraft.fixtureMode)} onChange={(checked) => setAdminDraft((current) => ({ ...current, fixtureMode: checked }))} />
            </AdminField>
            {fixtureMode ? (
              <div className="admin-setup-note">
                {serversSaved ? (
                  <p>Saving with fixture mode off removes sample data. Test your saved connections, then sync from Overview.</p>
                ) : (
                  <p>Save both servers in <a href="#admin-connections">Connections</a> before turning off fixture mode.</p>
                )}
              </div>
            ) : serversSaved && stats?.totalItems === 0 ? (
              <div className="admin-setup-note">
                <p>Live mode is on. <a href="#admin-connections">Test your connections</a>, then <a href="#admin-overview">sync the library</a>.</p>
              </div>
            ) : null}
            <AdminField id="sync-interval-minutes" label="Sync interval" description="Minutes between scheduled runs. Enter 0 to disable scheduling.">
              <input id="sync-interval-minutes" name="sync-interval-minutes" type="number" inputMode="numeric" min="0" max="10080" value={adminDraft.sync?.intervalMinutes ?? 0} onChange={(event) => setAdminDraft((current) => ({ ...current, sync: { ...current.sync, intervalMinutes: Number(event.target.value) } }))} />
            </AdminField>
            <AdminField id="sync-seerr" label="Sync Seerr" description="Refresh operational request state on each sync.">
              <AdminToggle id="sync-seerr" name="sync-seerr" checked={adminDraft.sync?.syncSeerr ?? true} onChange={(checked) => setAdminDraft((current) => ({ ...current, sync: { ...current.sync, syncSeerr: checked } }))} />
            </AdminField>
          </SettingsGroup>
          <SettingsGroup title="Finder" description="Choose the initial result volume for a new discovery session.">
            <AdminField id="search-default-result-limit" label="Default results" description={`Choose between 1 and ${maxSearchResultLimit} titles.`}>
              <input id="search-default-result-limit" name="search-default-result-limit" type="number" inputMode="numeric" min="1" max={maxSearchResultLimit} value={adminDraft.search?.defaultResultLimit ?? settings?.search.defaultResultLimit ?? defaultSearchResultLimit} onChange={(event) => setAdminDraft((current) => ({ ...current, search: { ...current.search, defaultResultLimit: Number(event.target.value) } }))} />
            </AdminField>
          </SettingsGroup>
          <SettingsGroup title="Review queue" description="Age and count limits apply to pending and reviewed searches. The oldest entries are removed first.">
            <AdminField id="review-retention-days" label="Retention" description="Keep reviews for this many days.">
              <input id="review-retention-days" name="review-retention-days" type="number" inputMode="numeric" min="1" max="3650" value={adminDraft.reviewQueue?.retentionDays ?? settings?.reviewQueue.retentionDays ?? 90} onChange={(event) => setAdminDraft((current) => ({ ...current, reviewQueue: { ...current.reviewQueue, retentionDays: Number(event.target.value) } }))} />
            </AdminField>
            <AdminField id="review-max-queries" label="Maximum queries" description="Keep up to this many searches across the queue.">
              <input id="review-max-queries" name="review-max-queries" type="number" inputMode="numeric" min="1" max="10000" value={adminDraft.reviewQueue?.maxQueries ?? settings?.reviewQueue.maxQueries ?? 500} onChange={(event) => setAdminDraft((current) => ({ ...current, reviewQueue: { ...current.reviewQueue, maxQueries: Number(event.target.value) } }))} />
            </AdminField>
          </SettingsGroup>
        </fieldset>
        <AdminSaveBar error={props.saveError?.section === "preferences" ? props.saveError.message : undefined} dirty={props.adminDirtySections?.includes("preferences") ?? adminDirty} section="preferences" loading={adminLoading} loaded={adminLoaded} busy={busy} note="Changes apply to new Finder, sync, and review activity after saving." onDiscard={() => props.discardAdminChanges("preferences")} />
      </form>

      <section id="admin-access-panel" className="admin-section" aria-labelledby="admin-access-title" hidden={activeSection !== "access"}>
        <AdminSectionHeader id="admin-access-title" title="Access & Users" description="Manage the current admin session, Plex sign-in policy, and per-user capabilities." />
        <div className="admin-access-grid">
          <section className="admin-panel">
            <input type="text" name="admin-username" autoComplete="username" value="moodarr-admin" readOnly hidden />
            <div className="panel-heading-row">
              <PanelTitle icon={<ShieldCheck size={18} aria-hidden="true" />} title="Admin session" />
              <span className={authReady ? "admin-tag live" : "admin-tag warn"}><span className="tag-dot" aria-hidden="true" />{authReady === undefined ? "Checking…" : authReady ? "Protected" : "Open access"}</span>
            </div>
            <p className="panel-copy">{authReady === false ? "This instance allows admin access without a token." : "Lock Admin before sharing this browser. Signing out of Plex leaves Admin unlocked."}</p>
            <div className="status-list">
              <StatusRow label="Admin token" ready={authReady} detail={authReady === undefined ? "Checking…" : authReady ? "Required" : "Not required"} />
              <StatusRow label="Automatic unlock" ready={!status?.admin.autoSession} detail={status?.admin.autoSession ? "On · trusted LAN only" : "Off"} />
            </div>
            <div className="admin-action-row access-actions">
              {authSession?.authenticated ? <button type="button" onClick={() => void props.logout()} disabled={Boolean(busy)}>{busy === "logout" ? <SpinnerGap size={16} className="spin" aria-hidden="true" /> : <SignOut size={16} aria-hidden="true" />}Sign out of Plex</button> : null}
              <button type="button" className="secondary-admin-button" onClick={() => void props.onLock()} disabled={Boolean(busy) || authReady === false}>{busy === "admin-lock" ? <SpinnerGap size={16} className="spin" aria-hidden="true" /> : <LockKey size={16} aria-hidden="true" />}Lock Admin</button>
            </div>
          </section>

          <form className="admin-panel admin-access-settings" onSubmit={(event) => void props.saveAdminSettings(event, "access")} aria-busy={adminLoading}>
            <div className="panel-heading-row">
              <PanelTitle icon={<Users size={18} aria-hidden="true" />} title="Plex sign-in" />
              <span className={adminDraft.plexAuth?.enabled ? "admin-tag live" : "admin-tag"}>{adminDraft.plexAuth?.enabled ? "Enabled" : "Disabled"}</span>
            </div>
            <fieldset className="admin-settings-body" disabled={!adminLoaded || adminLoading || busy === "admin-save"}>
              <legend className="sr-only">Plex sign-in settings</legend>
              <AdminField id="plex-auth-enabled" label="Plex sign-in" description="Let Plex users open Finder without the admin token.">
                <AdminToggle id="plex-auth-enabled" name="plex-auth-enabled" checked={adminDraft.plexAuth?.enabled ?? false} onChange={(checked) => setAdminDraft((current) => ({ ...current, plexAuth: { ...current.plexAuth, enabled: checked } }))} />
              </AdminField>
              <AdminField id="plex-auth-new-users" label="New Plex users" description={adminDraft.plexAuth?.enabled ? "Allow first sign-in for Plex accounts with server access." : "Enable Plex sign-in to allow new accounts."}>
                <AdminToggle id="plex-auth-new-users" name="plex-auth-new-users" checked={adminDraft.plexAuth?.allowNewUsers ?? true} disabled={!adminDraft.plexAuth?.enabled} onChange={(checked) => setAdminDraft((current) => ({ ...current, plexAuth: { ...current.plexAuth, allowNewUsers: checked } }))} />
              </AdminField>
            </fieldset>
            <AdminSaveBar error={props.saveError?.section === "access" ? props.saveError.message : undefined} dirty={props.adminDirtySections?.includes("access") ?? adminDirty} section="access" loading={adminLoading} loaded={adminLoaded} busy={busy} note="Policy changes apply after saving." onDiscard={() => props.discardAdminChanges("access")} />
          </form>

          <PlexUsersPanel users={adminUsers} loadFailed={Boolean(props.adminLoadErrors?.users)} busy={busy} openAiConfigurable={openAiConfigurable} onUpdateUser={props.updateAdminUser} />
        </div>
      </section>

      <section id="admin-moodrank-panel" className="admin-section" aria-labelledby="admin-moodrank-title" hidden={activeSection !== "moodrank"}>
        <AdminSectionHeader id="admin-moodrank-title" title="MoodRank" description="Inspect recommendation readiness, feel profiles, drift, and recent ranking activity." />
        <RecommendationDiagnosticsPanel diagnostics={recommendationDiagnostics} users={adminUsers} busy={busy} runAction={props.runAction} refreshAdmin={props.refreshAdmin} />
      </section>
    </section>
  );
}

function adminSectionFromHash(hash: string): AdminSection {
  const requested = hash.replace(/^#admin-/, "");
  return adminSections.some((section) => section.id === requested) ? requested as AdminSection : "overview";
}

function AdminSectionNavigation({
  activeSection,
  dirty,
  dirtySections = []
}: {
  activeSection: AdminSection;
  dirty: boolean;
  dirtySections?: AdminSettingsSection[];
}) {
  const unsaved = new Set<AdminSection>(dirtySections);
  return (
    <div className="admin-section-nav-shell">
      <nav className="admin-section-nav" aria-label="Admin sections">
        {adminSections.map((section) => {
          const Icon = section.icon;
          return (
            <a
              key={section.id}
              href={`#admin-${section.id}`}
              className={activeSection === section.id ? "active" : undefined}
              aria-current={activeSection === section.id ? "page" : undefined}
              aria-controls={`admin-${section.id}-panel`}
              aria-describedby={unsaved.has(section.id) ? "admin-draft-status" : undefined}
            >
              <Icon size={16} aria-hidden="true" />
              {section.label}
              {unsaved.has(section.id) ? <span aria-hidden="true">*</span> : null}
            </a>
          );
        })}
      </nav>
      <label className="admin-section-select">
        <span>Admin section</span>
        <select
          value={activeSection}
          aria-describedby={dirty ? "admin-draft-status" : undefined}
          onChange={(event) => { window.location.hash = `admin-${event.target.value}`; }}
        >
          {adminSections.map((section) => (
            <option key={section.id} value={section.id}>{section.label}{unsaved.has(section.id) ? " *" : ""}</option>
          ))}
        </select>
      </label>
      {dirty ? <span id="admin-draft-status" role="status" className="admin-tag warn admin-draft-tag">* Unsaved changes</span> : null}
    </div>
  );
}

function AdminSectionHeader({ id, title, description }: { id: string; title: string; description: string }) {
  return (
    <header className="admin-section-header">
      <h2 id={id} tabIndex={-1}>{title}</h2>
      <p>{description}</p>
    </header>
  );
}

function SettingsGroup({
  title,
  description,
  badge,
  children
}: {
  title: string;
  description: string;
  badge?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="admin-settings-group">
      <header className="admin-settings-group-header">
        <div>
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
        {badge}
      </header>
      <div className="admin-form-rows">{children}</div>
    </section>
  );
}

function AdminField({ id, label, description, children }: { id: string; label: string; description: string; children: ReactNode }) {
  return (
    <div className="admin-form-row">
      <label htmlFor={id}>
        <strong>{label}</strong>
        <small>{description}</small>
      </label>
      <div className="admin-control">{children}</div>
    </div>
  );
}

function AdminToggle({
  id,
  name,
  checked,
  disabled = false,
  label,
  onChange
}: {
  id: string;
  name: string;
  checked: boolean;
  disabled?: boolean;
  label?: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="admin-toggle-control" htmlFor={id}>
      <input id={id} name={name} type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <span>{label ?? (checked ? "On" : "Off")}</span>
    </label>
  );
}

function serverAddressError(value: string, required: boolean) {
  if (!value.trim()) return required ? "Enter the server URL." : "";
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "Start the address with http:// or https://.";
    if (url.username || url.password) return "Remove the username and password from the address.";
    if (url.search || url.hash) return "Remove the query string and fragment from the address.";
    return "";
  } catch {
    return "Enter a full address starting with http:// or https://.";
  }
}

function ServerUrlField({ id, label, description, placeholder, required = false, value = "", onChange }: {
  id: string;
  label: string;
  description: string;
  placeholder: string;
  required?: boolean;
  value?: string;
  onChange: (value: string) => void;
}) {
  const [touched, setTouched] = useState(false);
  const error = serverAddressError(value, required);
  const showError = touched && Boolean(error);
  return (
    <AdminField id={id} label={label} description={description}>
      <input
        id={id}
        name={id}
        type="url"
        inputMode="url"
        autoComplete="off"
        spellCheck={false}
        required={required}
        placeholder={placeholder}
        value={value}
        ref={(field) => { field?.setCustomValidity(error); }}
        aria-invalid={showError || undefined}
        aria-describedby={showError ? `${id}-error` : undefined}
        onBlur={() => setTouched(true)}
        onInvalid={() => setTouched(true)}
        onChange={(event) => onChange(event.target.value)}
      />
      {showError ? <span className="admin-form-error" id={`${id}-error`} role="alert">{error}</span> : null}
    </AdminField>
  );
}

function IntegrationCredential({
  service, fixtureMode, configured, savedUrl, draftUrl, value, onChange
}: {
  service: "Plex" | "Seerr";
  fixtureMode: boolean;
  configured: boolean;
  savedUrl?: string;
  draftUrl?: string;
  value?: string;
  onChange: (value?: string) => void;
}) {
  const plex = service === "Plex";
  const id = plex ? "plex-token" : "seerr-api-key";
  const credential = plex ? "token" : "key";
  const changed = configured && draftUrl !== undefined && !sameServer(savedUrl, draftUrl);
  const reusable = configured && !changed;
  const required = !fixtureMode && !reusable;
  const [touched, setTouched] = useState(false);
  const showError = touched && required && !value;
  const description = changed
    ? fixtureMode
      ? `Saving a different server clears the stored ${credential} unless you replace it.`
      : plex ? "Enter a token for the new Plex server." : "Enter an API key for the new Seerr server."
    : reusable ? `Leave blank to keep the configured ${credential}.`
      : fixtureMode ? "Optional while fixture mode is active." : "Required for live data.";
  const ready = Boolean(fixtureMode || (draftUrl && !serverAddressError(draftUrl, true) && (reusable || value)));
  return (
    <>
      <AdminField id={id} label={plex ? "Plex token" : "API key"} description={description}>
        <span className="field-wrap field-with-state">
          <input
            id={id}
            name={id}
            value={value ?? ""}
            type="password"
            autoComplete="off"
            required={required}
            aria-invalid={showError || undefined}
            aria-describedby={showError ? `${id}-error` : undefined}
            onBlur={() => setTouched(true)}
            onInvalid={() => setTouched(true)}
            onChange={(event) => onChange(event.target.value || undefined)}
            placeholder={reusable ? "Configured…" : required ? "Required…" : "Optional…"}
          />
          <ConfigState configured={Boolean(value) || reusable || fixtureMode} label={value ? "On save" : reusable ? "Configured" : "Optional"} />
        </span>
        {showError ? <span className="admin-form-error" id={`${id}-error`} role="alert">Enter the {plex ? "Plex token" : "Seerr API key"} to save.</span> : null}
      </AdminField>
      <div className={ready ? "test-line ready" : "test-line"} role="status" aria-live="polite">
        {ready ? <CheckCircle size={15} aria-hidden="true" /> : <WarningCircle size={15} aria-hidden="true" />}
        {fixtureMode
          ? plex ? "Fixture library data active" : "Fixture request data active"
          : `Base URL and ${plex ? "token" : "API key"} ${ready ? "supplied" : "required"}`}
      </div>
    </>
  );
}

function sameServer(savedUrl: string | undefined, draftUrl: string) {
  if (!savedUrl) return false;
  try {
    return new URL(savedUrl).origin === new URL(draftUrl).origin;
  } catch {
    return false;
  }
}

function AdminSaveBar({
  error,
  dirty,
  loading,
  loaded,
  busy,
  note,
  onDiscard,
  section
}: {
  section: AdminSettingsSection;
  error?: string;
  dirty: boolean;
  loading: boolean;
  loaded: boolean;
  busy: string;
  note: string;
  onDiscard: () => void;
}) {
  return (
    <div className={dirty ? "admin-save-bar has-edits" : "admin-save-bar"}>
      {dirty && error ? <span className="admin-form-error" role="alert">{error}</span> : (
        <span role="status">{loading ? "Loading settings…" : !loaded ? "Settings unavailable." : dirty ? note : "Settings are up to date."}</span>
      )}
      <div>
        <button type="button" className="secondary-admin-button" onClick={onDiscard} disabled={Boolean(busy) || loading || !dirty}>Discard {section === "access" ? "sign-in changes" : section}</button>
        <button type="submit" disabled={Boolean(busy) || loading || !loaded || !dirty}>
          {busy === "admin-save" ? <SpinnerGap size={16} className="spin" aria-hidden="true" /> : <FloppyDisk size={16} aria-hidden="true" />}
          Save {section === "access" ? "Plex sign-in" : section}
        </button>
      </div>
    </div>
  );
}

function TrustedRefreshNotice({ catalog }: { catalog: RecommendationDiagnostics["features"]["catalog"] | undefined }) {
  if (!catalog) return null;
  const guidance = catalogRecoveryGuidance(catalog);
  if (!guidance.requiresAction) return null;
  return (
    <div className="usage-readiness review_needed admin-trusted-refresh-notice" role="status" aria-live="polite">
      <div className="usage-readiness-status">
        <WarningCircle size={18} aria-hidden="true" />
        <div>
          <span>{guidance.noticeLabel}</span>
          <strong>{guidance.noticeHeadline}</strong>
        </div>
      </div>
      <div className="usage-readiness-facts">
        <RuntimeFact label="Unique affected" value={String(catalog.trustedRefreshRequiredItems)} />
        <RuntimeFact label="Catalog reimport" value={String(catalog.catalogRefreshRequiredItems)} />
        <RuntimeFact label="Plex resync" value={String(catalog.plexRefreshRequiredItems)} />
        <RuntimeFact label="Requestable affected" value={String(catalog.requestableTrustedRefreshRequiredItems)} />
      </div>
      <p>
        {guidance.instructions} <a href="#admin-moodrank">Open MoodRank</a> to inspect the completion state.
      </p>
    </div>
  );
}

function ConnectionTest({ service, busy, dirty, runAction, lastSync, settingsKey }: {
  service: "Plex" | "Seerr"; busy: string; dirty: boolean; lastSync?: string; settingsKey?: AdminSettings | null;
  runAction: <T>(name: string, action: () => Promise<T>, message: (result: T) => string) => Promise<T | undefined>;
}) {
  const [result, setResult] = useState<{ ok: boolean; message: string; time: string; settingsKey?: AdminSettings | null } | null>(null);
  const currentResult = result?.settingsKey === settingsKey ? result : null;
  const action = `${service.toLowerCase()}-test`;
  const testing = busy === action;
  const testConnection = async () => {
    const checked = await runAction(action, service === "Plex" ? moodarrApi.testPlex : moodarrApi.testSeerr, (value) => value.message);
    setResult({
      ok: Boolean(checked?.ok),
      message: checked?.message ?? "Connection test could not finish. Try again.",
      time: new Date().toLocaleTimeString(),
      settingsKey
    });
  };
  let resultLabel = "Not tested in this session.";
  if (testing) resultLabel = `Checking ${service}…`;
  else if (dirty) resultLabel = "Save connection changes before testing.";
  else if (currentResult) resultLabel = `${currentResult.ok ? "Test passed" : "Test failed"} at ${currentResult.time} · ${currentResult.message}`;
  return (
    <div className="connection-test">
      <button type="button" className="secondary-admin-button" disabled={Boolean(busy) || dirty} onClick={() => void testConnection()}>
        {testing ? <SpinnerGap size={16} className="spin" aria-hidden="true" /> : <PlugsConnected size={16} aria-hidden="true" />}
        Test saved {service} connection
      </button>
      <p role="status" className={!testing && !dirty && currentResult?.ok === false ? "admin-form-error" : undefined}>{resultLabel}</p>
      <p>Last sync · {formatDate(lastSync)}</p>
    </div>
  );
}

function LibraryGuide({
  fixtureMode, serversSaved, stats, syncStatus, loadFailed, busy, onSync, onOpenFinder
}: {
  fixtureMode: boolean;
  serversSaved: boolean;
  stats: LibraryStats | null;
  syncStatus: SyncStatus | null;
  loadFailed: boolean;
  busy: string;
  onSync: () => Promise<void>;
  onOpenFinder?: () => void;
}) {
  const running = syncStatus?.running || busy === "admin-sync";
  const setupNeeded = !fixtureMode && !serversSaved;
  const populated = Boolean(stats?.totalItems);
  const failed = syncStatus?.lastResult?.ok === false;
  const canOpen = populated && onOpenFinder;
  let heading = "Sync your library";
  let detail = "Start a sync to bring Plex titles into Finder. You can schedule future updates below.";
  if (running) {
    heading = "Sync in progress";
    detail = syncStatus?.running ? syncStateLabel(syncStatus) : "Starting the sync…";
  } else if (loadFailed || !syncStatus) {
    heading = loadFailed ? "Sync status unavailable" : "Checking your library…";
    detail = loadFailed ? "Retry sync status before starting another run." : "Checking the current sync and schedule.";
  } else if (fixtureMode) {
    heading = serversSaved ? "Your servers are saved" : "Bring your library to Moodarr";
    detail = serversSaved
      ? "Turn off fixture mode in Preferences, test your saved connections and sync your library."
      : "Connect Plex for movies and series and Seerr for requests. Sync Now loads sample titles until you switch to live data.";
  } else if (setupNeeded) {
    heading = "Finish connecting your servers";
    detail = "Save the Plex and Seerr addresses and credentials before syncing.";
  } else if (failed) {
    heading = "The last sync failed";
    detail = "Check the last result below and test your saved connections before retrying.";
  } else if (!stats) {
    heading = "Library counts unavailable";
    detail = "Check the latest sync result below or refresh the page to reload counts.";
  } else if (populated) {
    heading = `${stats.totalItems.toLocaleString()} ${stats.totalItems === 1 ? "title" : "titles"} in your library`;
    detail = stats.lastLibrarySync ? `Last Plex sync · ${formatDate(stats.lastLibrarySync)}` : "Run a sync to refresh your Plex library.";
  }
  const showSetup = Boolean(syncStatus) && !loadFailed && !running && (fixtureMode || setupNeeded);
  return (
    <section className="admin-panel admin-library-guide" aria-labelledby="library-guide-title">
      <div className="admin-guide-intro">
        <div className="admin-guide-label">
          <Database size={16} aria-hidden="true" />
          {fixtureMode ? "Sample library" : "Library"}
        </div>
        <div role="status" aria-atomic="true">
          <h3 id="library-guide-title">{heading}</h3>
          <p>{detail}</p>
        </div>
        <div className="admin-action-row">
          {showSetup ? (
            <a className="admin-setup-action" href={serversSaved ? "#admin-preferences" : "#admin-connections"}>
              <PlugsConnected size={18} aria-hidden="true" />
              {serversSaved ? "Use live servers" : "Connect servers"}
            </a>
          ) : null}
          {canOpen ? (
            <button type="button" className={showSetup ? "secondary-admin-button" : undefined} disabled={Boolean(busy)} onClick={onOpenFinder}>
              <MagnifyingGlass size={17} aria-hidden="true" />Open Finder
            </button>
          ) : null}
          <button
            type="button"
            className={showSetup || canOpen ? "secondary-admin-button" : undefined}
            onClick={() => void onSync()}
            disabled={Boolean(busy) || !syncStatus || loadFailed || running || setupNeeded}
          >
            {running ? <SpinnerGap size={17} className="spin" aria-hidden="true" /> : <ArrowClockwise size={17} aria-hidden="true" />}
            Sync Now
          </button>
        </div>
      </div>
      <div className="metric-grid">
        <Metric label="All titles" value={stats?.totalItems.toLocaleString() ?? "—"} />
        <Metric label="On Plex" value={stats?.availableInPlex.toLocaleString() ?? "—"} />
        <Metric label="Requestable" value={stats?.requestable.toLocaleString() ?? "—"} />
        <Metric label="Partial" value={stats?.partiallyAvailable.toLocaleString() ?? "—"} />
      </div>
    </section>
  );
}

function HealthPanel({
  dirty,
  status,
  stats,
  busy,
  runAction
}: {
  dirty: boolean;
  status: ConfigStatusResponse | null;
  stats: LibraryStats | null;
  busy: string;
  runAction: <T>(name: string, action: () => Promise<T>, message: (result: T) => string) => Promise<T | undefined>;
}) {
  return (
    <section className="admin-panel">
      <PanelTitle icon={<Database size={18} aria-hidden="true" />} title="Health" />
      <div className="status-list">
        <StatusRow label="Plex" ready={status ? Boolean(status.plex.configured || status.fixtureMode) : undefined} detail={!status ? "Checking…" : status.fixtureMode ? "Fixture" : status.plex.configured ? "Configured" : "Missing"} />
        <StatusRow label="Seerr" ready={status ? Boolean(status.seerr.configured || status.fixtureMode) : undefined} detail={!status ? "Checking…" : status.fixtureMode ? "Fixture" : status.seerr.configured ? "Requests only" : "Missing"} />
        <StatusRow
          label="Recommendations"
          ready={status ? Boolean(status.ai.providerPolicy === "none" || status.ai.provider === "none" || status.ai.configured) : undefined}
          detail={!status ? "Checking…" : (status.ai.providerPolicy === "none" || status.ai.provider === "none") ? "Local ranking" : status.ai.configured ? "Provider configured" : "Needs configuration"}
        />
      </div>
      <a className="admin-step-link" href="#admin-connections">Manage connections <ArrowRight size={16} aria-hidden="true" /></a>
      {dirty ? <p className="panel-copy">Save or discard your connection changes before testing.</p> : null}
      <div className="admin-action-row health-actions">
        <button type="button" onClick={() => void runAction("plex-test", moodarrApi.testPlex, (result) => result.message)} disabled={Boolean(busy) || dirty}>
          {busy === "plex-test" ? <SpinnerGap size={16} className="spin" aria-hidden="true" /> : <CheckCircle size={16} aria-hidden="true" />}
          {status?.fixtureMode ? "Test sample Plex" : "Test Plex"}
        </button>
        <button type="button" className="secondary-admin-button" onClick={() => void runAction("seerr-test", moodarrApi.testSeerr, (result) => result.message)} disabled={Boolean(busy) || dirty}>
          {busy === "seerr-test" ? <SpinnerGap size={16} className="spin" aria-hidden="true" /> : <CheckCircle size={16} aria-hidden="true" />}
          {status?.fixtureMode ? "Test sample Seerr" : "Test Seerr"}
        </button>
      </div>
      <div className="sync-times">
        <span>Library {formatDate(stats?.lastLibrarySync)}</span>
        <span>Requests {formatDate(stats?.lastSeerrSync)}</span>
      </div>
    </section>
  );
}

function RuntimePanel({
  status,
  busy,
  runAction,
  refreshAdmin
}: {
  status: ConfigStatusResponse | null;
  busy: string;
  runAction: <T>(name: string, action: () => Promise<T>, message: (result: T) => string) => Promise<T | undefined>;
  refreshAdmin: () => Promise<void>;
}) {
  return (
    <section className="admin-panel">
      <PanelTitle icon={<HardDrives size={18} aria-hidden="true" />} title="Runtime" />
      <div className="runtime-list">
        <RuntimeFact label="Storage" value="Server-side" />
        <RuntimeFact label="Database" value="SQLite" />
        <RuntimeFact label="Configuration" value="Server JSON" />
        <RuntimeFact label="Client" value={!status ? "Checking…" : status.runtime.serveClient ? "Single container" : "Development split"} />
      </div>
      <div className="admin-action-row runtime-actions">
        <button type="button" onClick={() => void refreshAdmin()} disabled={Boolean(busy)}>
          <HardDrives size={16} aria-hidden="true" />
          Refresh State
        </button>
        <button
          type="button"
          className="secondary-admin-button"
          onClick={() =>
            void runAction(
              "support",
              async () => {
                const bundle = await moodarrApi.supportBundle();
                downloadJson(`moodarr-support-${new Date().toISOString().slice(0, 10)}.json`, bundle);
                return bundle;
              },
              () => "Support bundle downloaded. Inspect it before sharing."
            )
          }
          disabled={Boolean(busy)}
        >
          <DownloadSimple size={16} aria-hidden="true" />
          Support Bundle
        </button>
      </div>
      <p className="runtime-note">Credentials are redacted. Inspect a support bundle before sharing it.</p>
    </section>
  );
}

function PlexUsersPanel({
  users,
  loadFailed,
  busy,
  openAiConfigurable,
  onUpdateUser
}: {
  users: AuthUser[];
  loadFailed: boolean;
  busy: string;
  openAiConfigurable: boolean;
  onUpdateUser: (user: AuthUser, update: AdminUserUpdate) => Promise<void>;
}) {
  const enabledUsers = users.filter((user) => user.enabled).length;
  return (
    <section className="admin-panel admin-users-panel">
      <div className="panel-heading-row">
        <PanelTitle icon={<Users size={18} aria-hidden="true" />} title="Plex users" />
        <span className={loadFailed ? "admin-tag warn" : "admin-tag"}>{loadFailed ? "Users unavailable" : `${enabledUsers} active · ${users.length} total`}</span>
      </div>
      <p className="panel-copy">Capabilities apply immediately to each Plex account. Access policy above controls whether new accounts can sign in.</p>
      {loadFailed ? (
        <p className="mini-empty">Retry users before changing permissions.</p>
      ) : users.length === 0 ? (
        <p className="mini-empty">No Plex users have signed in yet.</p>
      ) : (
        <div className="user-list" role="list">
          {users.map((user) => {
            const actionBusy = busy === `admin-user-${user.id}`;
            return (
              <div className="user-row" key={user.id} role="listitem">
                <span className={user.enabled ? "dot ready" : "dot"} aria-hidden="true" />
                <div>
                  <strong>{displayUserName(user)}</strong>
                  <small>{user.lastLoginAt ? `Last ${formatDate(user.lastLoginAt)}` : "Never signed in"} · {requestCountLabel(user.requestCount)}</small>
                </div>
                <div className="user-capabilities" role="group" aria-label={`Capabilities for ${displayUserName(user)}`}>
                  <label title="Allow Seerr request creation">
                    <input
                      type="checkbox"
                      aria-label={`${displayUserName(user)} · request permission`}
                      checked={user.canRequest}
                      onChange={(event) => void onUpdateUser(user, { canRequest: event.target.checked })}
                      disabled={Boolean(busy) || !user.enabled}
                    />
                    Request
                  </label>
                  {openAiConfigurable ? (
                    <label title="Allow optional AI interpretation and reranking">
                      <input
                        type="checkbox"
                        aria-label={`${displayUserName(user)} · AI permission`}
                        checked={user.canUseAi}
                        onChange={(event) => void onUpdateUser(user, { canUseAi: event.target.checked })}
                        disabled={Boolean(busy) || !user.enabled}
                      />
                      AI
                    </label>
                  ) : null}
                  <button type="button" aria-label={`${user.enabled ? "Disable" : "Enable"} ${displayUserName(user)}`} onClick={() => void onUpdateUser(user, { enabled: !user.enabled })} disabled={Boolean(busy)}>
                    {actionBusy ? <SpinnerGap size={13} className="spin" aria-hidden="true" /> : user.enabled ? "Disable" : "Enable"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function SyncPanel({
  syncStatus,
  loadFailed,
  busy,
  openAiConfigurable,
  runAction
}: {
  syncStatus: SyncStatus | null;
  loadFailed: boolean;
  busy: string;
  openAiConfigurable: boolean;
  runAction: <T>(name: string, action: () => Promise<T>, message: (result: T) => string) => Promise<T | undefined>;
}) {
  return (
    <section className="admin-panel admin-sync-panel">
      <div className="panel-heading-row">
        <PanelTitle icon={<Stack size={18} aria-hidden="true" />} title="Sync" />
        <span className={syncStatus?.enabled ? "admin-tag live" : "admin-tag"}>
          <span className="tag-dot" aria-hidden="true" />
          {!syncStatus ? loadFailed ? "Unavailable" : "Loading…" : syncStatus.enabled ? "Automatic sync on" : "Automatic sync off"}
        </span>
      </div>
      <div className="metric-grid sync-metrics">
        <Metric label="Next sync" value={!syncStatus ? "—" : syncStatus.nextRunAt ? formatDate(syncStatus.nextRunAt) : "Off"} />
        <Metric label="Interval" value={syncStatus?.intervalMinutes ? `${syncStatus.intervalMinutes} min` : "—"} />
        <Metric label="Seerr sync" value={!syncStatus ? "—" : syncStatus.syncSeerr ? "On" : "Off"} />
        <Metric label="State" value={syncStateLabel(syncStatus)} />
      </div>
      <div className="admin-sync-summary">
        <RuntimeFact label="Last result" value={syncStatus ? syncLastResultLabel(syncStatus) : "—"} />
        {openAiConfigurable ? (
          <button type="button" className="secondary-admin-button" onClick={() => void runAction("embedding-warmup", () => moodarrApi.warmEmbeddings(), embeddingWarmupMessage)} disabled={Boolean(busy)}>
            {busy === "embedding-warmup" ? <SpinnerGap size={16} className="spin" aria-hidden="true" /> : <Sparkle size={16} aria-hidden="true" />}
            Warm embeddings
          </button>
        ) : null}
      </div>
      <a className="admin-step-link" href="#admin-preferences">Edit sync schedule <ArrowRight size={16} aria-hidden="true" /></a>
      {syncStatus?.lastResult && (syncIdentityConflictCount(syncStatus.lastResult) > 0 || syncStatus.lastResult.identityQuarantinesCleared) ? (
        <p className="runtime-note">Stale quarantines clear only after both phases complete; reproduced conflicts remain blocked.</p>
      ) : null}
      {syncStatus ? <SyncHistory history={syncStatus.history} /> : null}
    </section>
  );
}


function PanelTitle({ icon, title }: { icon: ReactNode; title: string }) {
  return (
    <div className="panel-title">
      {icon}
      <h3>{title}</h3>
    </div>
  );
}

function StatusRow({ label, ready, detail }: { label: string; ready: boolean | undefined; detail: string }) {
  return (
    <div className="status-row">
      <span className={ready === undefined ? "dot neutral" : ready ? "dot ready" : "dot"} aria-hidden="true" />
      <span>{label}</span>
      <strong>{detail}</strong>
    </div>
  );
}

function ConfigState({ configured, label = "Configured", unsetLabel = "Missing" }: { configured: boolean; label?: string; unsetLabel?: string }) {
  return (
    <span className={configured ? "field-state set" : "field-state unset"}>
      {configured ? <CheckCircle size={13} aria-hidden="true" /> : <WarningCircle size={13} aria-hidden="true" />}
      {configured ? label : unsetLabel}
    </span>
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

function RuntimeFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="runtime-fact">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function SyncHistory({ history }: { history: SyncStatus["history"] | undefined }) {
  const runs = [
    ...(history?.library ?? []).map((run) => ({ ...run, label: "Plex library" })),
    ...(history?.seerr ?? []).map((run) => ({ ...run, label: "Seerr requests" }))
  ]
    .sort((left, right) => new Date(right.startedAt).getTime() - new Date(left.startedAt).getTime());

  if (runs.length === 0) {
    return (
      <div className="history-list">
        <div className="history-row empty">
          <span className="dot" aria-hidden="true" />
          <div>
            <strong>No sync history yet</strong>
            <span>Run a sync to populate recent activity.</span>
          </div>
          <em>idle</em>
        </div>
      </div>
    );
  }

  return (
    <div className="history-list" role="list" aria-label="Recent sync history">
      {runs.map((run) => (
        <div className="history-row" role="listitem" key={`${run.label}-${run.id}`}>
          <span className={run.status === "ok" ? "dot ready" : "dot"} aria-hidden="true" />
          <div>
            <strong>{run.label}</strong>
            <span>{run.status === "ok"
              ? `Complete · ${run.itemCount} ${run.itemCount === 1 ? "item" : "items"} from ${run.source}`
              : `Failed · ${run.error || "Check the server logs."}`}</span>
          </div>
          <em>{formatDate(run.startedAt)}</em>
        </div>
      ))}
    </div>
  );
}


function formatDate(value?: string) {
  if (!value) return "not synced";
  return new Date(value).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function syncResultMessage(result: SyncRunResult) {
  return result.accepted ? "Sync started. Progress is available in the sync status panel." : result.message;
}

function syncProgressLabel(status: SyncStatus) {
  const stage = status.progress?.stage.replaceAll("_", " ") ?? "starting";
  const count = status.progress?.total === undefined ? "" : ` ${status.progress.processed ?? 0}/${status.progress.total}`;
  return `${stage}${count}`;
}

function syncStateLabel(status: SyncStatus | null) {
  if (!status) return "Not loaded";
  if (status.running) return syncProgressLabel(status);
  if (!status.lastResult) return "Idle";
  if (!status.lastResult.ok) return "Failed";
  return syncIdentityConflictCount(status.lastResult) > 0 ? "Complete with warning" : "Complete";
}

function syncLastResultLabel(status: SyncStatus | null) {
  const result = status?.lastResult;
  if (!result) return "No completed run";
  if (!result.ok) return result.error ?? "Sync failed; check server logs.";
  const counts = [`${result.plexItems ?? 0} Plex`, `${result.seerrItems ?? 0} request records`];
  const identityConflicts = syncIdentityConflictCount(result);
  const warning = identityConflicts > 0
    ? ` · Warning: ${identityConflicts} identity ${identityConflicts === 1 ? "conflict" : "conflicts"} skipped`
    : "";
  const cleared = result.identityQuarantinesCleared ?? 0;
  const recovery = cleared > 0
    ? ` · ${cleared} stale identity ${cleared === 1 ? "quarantine" : "quarantines"} cleared`
    : "";
  return `${counts.join(" · ")} · ${result.durationMs}ms${warning}${recovery}`;
}

function syncIdentityConflictCount(result: NonNullable<SyncStatus["lastResult"]>) {
  return (result.plexIdentityConflicts ?? 0) + (result.seerrIdentityConflicts ?? 0);
}

function formatReasoningEffort(effort: OpenAiReasoningEffort) {
  return effort === "xhigh" ? "X-high" : effort.charAt(0).toUpperCase() + effort.slice(1);
}

function displayUserName(user: AuthUser | undefined) {
  return user?.displayName || user?.username || user?.email || "Plex user";
}

function requestCountLabel(count: number | undefined) {
  const value = count ?? 0;
  return `${value} ${value === 1 ? "request" : "requests"}`;
}

function embeddingWarmupMessage(result: EmbeddingWarmupStatus) {
  if (!result.configured) return "Embedding provider is not configured.";
  if (result.error) return result.error;
  const remaining = result.hasMore ? " More remain." : "";
  return `Warmed ${result.embedded} embeddings.${remaining}`;
}

function downloadJson(filename: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
