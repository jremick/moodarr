import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildPlexAuthReturnUrl,
  cleanPlexAuthReturnUrl,
  clearPendingPlexAuth,
  isPlexAuthReturnUrl,
  loadPendingPlexAuth,
  pendingPlexAuthStorageKey,
  safePlexAuthStorage,
  savePendingPlexAuth
} from "../src/client/plexAuthState";

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();

  get length() {
    return this.values.size;
  }

  clear() {
    this.values.clear();
  }

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  key(index: number) {
    return [...this.values.keys()][index] ?? null;
  }

  removeItem(key: string) {
    this.values.delete(key);
  }

  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}

describe("Plex auth browser state", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("marks and cleans the return URL without changing the route", () => {
    const marked = buildPlexAuthReturnUrl("http://127.0.0.1:5173/?view=finder#top");

    expect(marked).toBe("http://127.0.0.1:5173/?view=finder&plexAuth=return#top");
    expect(isPlexAuthReturnUrl(marked)).toBe(true);
    expect(cleanPlexAuthReturnUrl(marked)).toBe("http://127.0.0.1:5173/?view=finder#top");
  });

  it("persists a pending PIN for the tab Plex returns to", () => {
    const storage = new MemoryStorage();
    const pending = { pinId: "123", code: "ABCD", createdAt: 1_000 };

    vi.stubGlobal("window", { localStorage: storage });
    expect(safePlexAuthStorage()).toBe(storage);
    expect(savePendingPlexAuth(storage, pending)).toBe(true);

    expect(loadPendingPlexAuth(storage, 2_000)).toEqual(pending);
    expect(clearPendingPlexAuth(storage)).toBe(true);
    expect(loadPendingPlexAuth(storage, 2_000)).toBeNull();
  });

  it("treats a denied localStorage getter as unavailable storage", () => {
    vi.stubGlobal("window", {
      get localStorage() { throw new DOMException("Access denied", "SecurityError"); }
    });
    const storage = safePlexAuthStorage();
    expect(storage).toBeNull();
    expect(loadPendingPlexAuth(storage)).toBeNull();
    expect(savePendingPlexAuth(storage, { pinId: "123", code: "ABCD", createdAt: 1_000 })).toBe(false);
    expect(clearPendingPlexAuth(storage)).toBe(false);
  });

  it("reports storage failures independently and leaves a temporarily unreadable PIN alone", () => {
    const storage = new MemoryStorage();
    const auth = { pinId: "123", code: "ABCD", createdAt: 1_000 };
    savePendingPlexAuth(storage, auth);
    vi.spyOn(storage, "getItem").mockImplementationOnce(() => { throw new Error("Read denied"); });
    expect(loadPendingPlexAuth(storage, 2_000)).toBeNull();
    expect(loadPendingPlexAuth(storage, 2_000)).toEqual(auth);

    vi.spyOn(storage, "setItem").mockImplementationOnce(() => { throw new DOMException("Full", "QuotaExceededError"); });
    expect(savePendingPlexAuth(storage, { ...auth, pinId: "456" })).toBe(false);
    expect(loadPendingPlexAuth(storage, 2_000)).toEqual(auth);
    expect(clearPendingPlexAuth(storage)).toBe(true);
  });

  it.each([
    "{",
    "null",
    JSON.stringify({ pinId: 123, code: "ABCD", createdAt: 1_000 }),
    JSON.stringify({ pinId: "123", code: ["ABCD"], createdAt: 1_000 }),
    JSON.stringify({ pinId: "123", code: "ABCD", createdAt: -2_000_000 })
  ])("ignores invalid or expired PINs even if cleanup fails (case %#)", (raw) => {
    const storage = new MemoryStorage();
    storage.setItem(pendingPlexAuthStorageKey, raw);
    const remove = vi.spyOn(storage, "removeItem").mockImplementation(() => { throw new Error("Remove denied"); });
    expect(loadPendingPlexAuth(storage, 2_000)).toBeNull();
    expect(remove).toHaveBeenCalledOnce();
    expect(clearPendingPlexAuth(storage)).toBe(false);
  });

  it("drops expired or malformed pending PINs", () => {
    const storage = new MemoryStorage();

    storage.setItem(pendingPlexAuthStorageKey, JSON.stringify({ pinId: "123", code: "ABCD", createdAt: 1_000 }));
    expect(loadPendingPlexAuth(storage, 31 * 60 * 1000 + 1_000)).toBeNull();
    expect(storage.getItem(pendingPlexAuthStorageKey)).toBeNull();

    storage.setItem(pendingPlexAuthStorageKey, "{");
    expect(loadPendingPlexAuth(storage, 2_000)).toBeNull();
    expect(storage.getItem(pendingPlexAuthStorageKey)).toBeNull();
  });
});
