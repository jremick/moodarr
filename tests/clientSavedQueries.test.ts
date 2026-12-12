import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadSavedQueries,
  persistSavedQueries,
  savedQueryScope,
  upsertSavedQuery
} from "../src/client/features/finder/finderModel";
import type { AuthSessionResponse } from "../src/shared/types";

const signedOut = { authenticated: false, plexAuthEnabled: true, allowNewPlexUsers: false };
const protectedAdmin = { authRequired: true, configured: true, autoSession: false };

function viewer(id: string, enabled = true): AuthSessionResponse {
  return {
    ...signedOut,
    authenticated: true,
    user: {
      id, enabled, provider: "plex", providerUserId: "plex-" + id, displayName: "Shared name",
      canRequest: false, canUseAi: false, requestCount: 0, createdAt: "2026-01-01", updatedAt: "2026-01-01"
    }
  };
}

function useBrowserStorage() {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value)
  });
  return data;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("saved Finder queries", () => {
  it("keeps saves separate across account changes, logout and return without claiming legacy entries", () => {
    const data = useBrowserStorage();
    const legacy = JSON.stringify(upsertSavedQuery([], "unassigned"));
    data.set("moodarr.savedQueries", legacy);
    const a = savedQueryScope(viewer("a"), "available", protectedAdmin);
    const b = savedQueryScope(viewer("b"), "available", protectedAdmin);
    expect(loadSavedQueries(a)).toEqual([]);
    const first = upsertSavedQuery([], "Rainy evening");
    expect(persistSavedQueries(a, first)).toEqual(first);
    expect(loadSavedQueries(b)).toEqual([]);
    const second = upsertSavedQuery([], "Beach comedy");
    expect(persistSavedQueries(b, second)).toEqual(second);
    const loggedOut = savedQueryScope(signedOut, "available", protectedAdmin);
    expect(loggedOut).toBeNull();
    expect(loadSavedQueries(loggedOut)).toEqual([]);
    expect(persistSavedQueries(loggedOut, first)).toBeNull();
    expect(loadSavedQueries(savedQueryScope(viewer("a"), "unavailable"))).toEqual(first);
    expect(persistSavedQueries(a, [])).toEqual([]);
    expect(loadSavedQueries(b)).toEqual(second);
    expect(data.get("moodarr.savedQueries")).toBe(legacy);
  });

  it("allows a distinct admin history only on an explicitly unlocked admin-only instance", () => {
    useBrowserStorage();
    const adminOnly = { ...signedOut, plexAuthEnabled: false };
    const admin = savedQueryScope(adminOnly, "available", protectedAdmin);
    const entries = upsertSavedQuery([], "Admin query");
    expect(persistSavedQueries(admin, entries)).toEqual(entries);
    expect(loadSavedQueries(savedQueryScope(viewer("admin"), "available", protectedAdmin))).toEqual([]);
    expect(savedQueryScope(adminOnly, "unavailable", protectedAdmin)).toBeNull();
    expect(savedQueryScope(adminOnly, "unknown", protectedAdmin)).toBeNull();
    expect(savedQueryScope(adminOnly, "available", { ...protectedAdmin, authRequired: false })).toBeNull();
    expect(savedQueryScope(adminOnly, "available", { ...protectedAdmin, autoSession: true })).toBeNull();
    expect(loadSavedQueries(savedQueryScope(adminOnly, "available", protectedAdmin))).toEqual(entries);
  });

  it("never falls back to a shared history for an unresolved, disabled or incomplete identity", () => {
    for (const session of [null, { ...signedOut, authenticated: true }, viewer("a", false), viewer(" ")]) {
      expect(savedQueryScope(session, "available", protectedAdmin)).toBeNull();
    }
  });

  it("reports unavailable storage without throwing or claiming to have saved a query", () => {
    const scope = savedQueryScope(viewer("a"), "unavailable");
    const denied = () => { throw new Error("Storage unavailable"); };
    vi.stubGlobal("localStorage", { getItem: denied, setItem: denied });
    expect(loadSavedQueries(scope)).toEqual([]);
    expect(persistSavedQueries(scope, upsertSavedQuery([], "Evening"))).toBeNull();
  });
});
