export interface PendingPlexAuth {
  pinId: string;
  code: string;
  createdAt: number;
}

export const pendingPlexAuthStorageKey = "moodarr.pendingPlexAuth";
const plexAuthReturnParam = "plexAuth";
const plexAuthReturnValue = "return";
const pendingPlexAuthMaxAgeMs = 30 * 60 * 1000;

export function buildPlexAuthReturnUrl(href: string) {
  const url = new URL(href);
  url.searchParams.set(plexAuthReturnParam, plexAuthReturnValue);
  return url.toString();
}

export function isPlexAuthReturnUrl(href: string) {
  const url = new URL(href);
  return url.searchParams.get(plexAuthReturnParam) === plexAuthReturnValue;
}

export function cleanPlexAuthReturnUrl(href: string) {
  const url = new URL(href);
  url.searchParams.delete(plexAuthReturnParam);
  return url.toString();
}

// Browser policy can block the property itself or individual operations.
export function safePlexAuthStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage ?? null;
  } catch {
    return null;
  }
}

export function savePendingPlexAuth(storage: Storage | null, auth: PendingPlexAuth): boolean {
  if (!storage) return false;
  try {
    storage.setItem(pendingPlexAuthStorageKey, JSON.stringify(auth));
    return true;
  } catch {
    return false;
  }
}

export function loadPendingPlexAuth(storage: Storage | null, now = Date.now()): PendingPlexAuth | null {
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(pendingPlexAuthStorageKey);
  } catch {
    // A read failure alone does not invalidate a pending sign-in.
    return null;
  }
  if (raw === null) return null;

  const auth = parsePendingPlexAuth(raw, now);
  if (!auth) clearPendingPlexAuth(storage);
  return auth;
}

function parsePendingPlexAuth(raw: string, now: number): PendingPlexAuth | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || !("pinId" in parsed) || !("code" in parsed) || !("createdAt" in parsed)) return null;
  const { pinId, code, createdAt } = parsed;
  if (typeof pinId !== "string" || !pinId.trim() || typeof code !== "string" || !code.trim()) return null;
  if (typeof createdAt !== "number" || !Number.isFinite(createdAt) || now - createdAt > pendingPlexAuthMaxAgeMs) return null;
  return { pinId, code, createdAt };
}

export function clearPendingPlexAuth(storage: Storage | null): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(pendingPlexAuthStorageKey);
    return true;
  } catch {
    return false;
  }
}
