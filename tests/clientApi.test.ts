import { afterEach, describe, expect, it, vi } from "vitest";
import {
  defaultApiTimeoutMs,
  diagnosticsApiTimeoutMs,
  embeddingWarmupApiTimeoutMs,
  MoodarrApiError,
  MoodarrConnectionError,
  moodarrApi,
  plexAuthCompletionApiTimeoutMs,
  queuedSearchApiTimeoutMs,
  unauthorizedApiEvent
} from "../src/client/api";
import type { RequestPreview } from "../src/shared/types";

function mockJsonResponse(body: unknown, status = 200) {
  const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();
  fetchMock.mockImplementation(async (input, init) => {
    void input;
    void init;
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("Moodarr client API", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("locks the browser admin session with an explicit DELETE", async () => {
    const fetchMock = mockJsonResponse({ ok: true });

    await moodarrApi.lockAdminSession();

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/session",
      expect.objectContaining({ method: "DELETE", body: "{}", credentials: "same-origin" })
    );
  });

  it("sends valid JSON bodies for bodyless sync actions", async () => {
    const fetchMock = mockJsonResponse({ accepted: true, running: true, message: "Sync accepted." });

    await moodarrApi.syncLibrary();
    await moodarrApi.syncSeerr();
    await moodarrApi.runSync();

    expect(fetchMock.mock.calls.map(([path, init]) => [path, init?.method, init?.body])).toEqual([
      ["/api/library/sync", "POST", "{}"],
      ["/api/seerr/sync", "POST", "{}"],
      ["/api/admin/sync/run", "POST", "{}"]
    ]);
  });

  it("surfaces a busy sync response message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ accepted: false, running: true, message: "Sync is already running." }), {
          status: 409,
          headers: { "Content-Type": "application/json" }
        })
      )
    );

    await expect(moodarrApi.runSync()).rejects.toThrow("Sync is already running.");
  });

  const blockedPreview: RequestPreview = {
    canRequest: false,
    blockedReason: "Seerr already has request status approved.",
    requestMode: "attempt",
    seerrAvailabilityChecked: false,
    requiresConfirmation: true,
    confirmationPhrase: "REQUEST HARBOR LIGHTS",
    confirmationToken: "a".repeat(64),
    request: { mediaType: "tv", mediaId: 42, title: "Harbor Lights", seasons: [2] },
    item: {
      id: "tv-42", title: "Harbor Lights", mediaType: "tv", genres: [], ratings: {}, posterUrl: "/poster",
      availabilityGroup: "already_requested", availabilityExplanation: "Requested.", matchExplanation: "", score: 0
    }
  };

  it("returns a blocked 409 preview for the selected card without treating creation conflicts as success", async () => {
    const fetchMock = mockJsonResponse(blockedPreview, 409);
    await expect(moodarrApi.previewRequest({ itemId: "tv-42", seasons: [2] })).resolves.toEqual(blockedPreview);
    expect(fetchMock).toHaveBeenCalledOnce();
    await expect(moodarrApi.createRequest({
      itemId: "tv-42", mediaType: "tv", tmdbId: 42, seasons: [2], confirmed: true,
      confirmationPhrase: blockedPreview.confirmationPhrase, confirmationToken: blockedPreview.confirmationToken
    })).rejects.toMatchObject({ name: "MoodarrApiError", status: 409 });
  });

  it.each([
    { label: "access denied", status: 403, body: blockedPreview },
    { label: "unrelated conflict", status: 409, body: { error: "Unrelated conflict." } },
    { label: "incomplete preview", status: 409, body: { canRequest: false, blockedReason: "Missing preview fields." } },
    { label: "actionable preview", status: 409, body: { ...blockedPreview, canRequest: true } },
    { label: "proxy markup", status: 409, body: { ...blockedPreview, blockedReason: "<html>proxy</html>" } },
    { label: "different item", status: 409, body: { ...blockedPreview, item: { ...blockedPreview.item, id: "other" } } },
    { label: "different seasons", status: 409, body: { ...blockedPreview, request: { ...blockedPreview.request, seasons: [3] } } }
  ])("preserves HTTP preview errors for $label", async ({ status, body }) => {
    mockJsonResponse(body, status);
    await expect(moodarrApi.previewRequest({ itemId: "tv-42", seasons: [2] })).rejects.toMatchObject({
      name: "MoodarrApiError", status, body
    });
  });

  it("preserves the HTTP status and structured JSON error body", async () => {
    const body = { error: "Sync is already running.", accepted: false, running: true, retryAfterSeconds: 12 };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify(body), {
          status: 409,
          headers: { "Content-Type": "application/json" }
        })
      )
    );

    const error = await moodarrApi.runSync().catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(MoodarrApiError);
    expect(error).toMatchObject({ status: 409, body });
  });

  it("notifies the app when a request proves the browser session is unauthorized", async () => {
    const browserEvents = new EventTarget();
    const listener = vi.fn();
    browserEvents.addEventListener(unauthorizedApiEvent, listener);
    vi.stubGlobal("window", browserEvents);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Sign in again." }), { status: 401 })));

    await expect(moodarrApi.stats()).rejects.toMatchObject({ status: 401 });

    expect(listener).toHaveBeenCalledOnce();
  });

  it.each([
    {
      label: "HTML",
      response: new Response("<html><body>upstream secret proxy page</body></html>", {
        status: 502,
        headers: { "Content-Type": "text/html" }
      }),
      expected: "Moodarr request failed (HTTP 502). The server or proxy returned an unexpected response. Try again or check the Moodarr logs."
    },
    {
      label: "empty",
      response: new Response(null, { status: 503 }),
      expected: "Moodarr request failed (HTTP 503). The server returned no error details. Check the server or proxy and try again."
    }
  ])("uses a bounded actionable message for a $label error response", async ({ response, expected }) => {
    vi.stubGlobal("fetch", vi.fn(async () => response));

    const error = await moodarrApi.configStatus().catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(MoodarrApiError);
    expect(error).toMatchObject({ body: null, message: expected });
    if (!(error instanceof MoodarrApiError)) throw error;
    expect(error.message).not.toMatch(/<html>|upstream secret proxy page/i);
  });

  it("bounds structured error copy and rejects markup-bearing messages", async () => {
    const longMessage = "x".repeat(400);
    const responses = [
      new Response(JSON.stringify({ error: longMessage }), { status: 400 }),
      new Response(JSON.stringify({ error: "<strong>proxy secret</strong>" }), { status: 502 })
    ];
    vi.stubGlobal("fetch", vi.fn(async () => responses.shift()!));

    const bounded = await moodarrApi.configStatus().catch((reason: unknown) => reason);
    const redacted = await moodarrApi.configStatus().catch((reason: unknown) => reason);

    expect(bounded).toBeInstanceOf(MoodarrApiError);
    expect((bounded as MoodarrApiError).message).toHaveLength(320);
    expect((bounded as MoodarrApiError).message.endsWith("\u2026")).toBe(true);
    expect(redacted).toMatchObject({
      message: "Moodarr request failed (HTTP 502). The server or proxy returned an unexpected response. Try again or check the Moodarr logs."
    });
    expect((redacted as Error).message).not.toContain("proxy secret");
  });

  it("rejects a successful HTTP response with malformed non-empty content", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("not-json", { status: 200 })));

    await expect(moodarrApi.configStatus()).rejects.toMatchObject({
      name: "MoodarrConnectionError",
      kind: "invalid-response"
    } satisfies Partial<MoodarrConnectionError>);
  });

  it("surfaces actionable Web Origin guidance for a rejected search", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            error:
              "This browser address does not match Moodarr's configured Web Origin. Open Moodarr using the configured scheme, host, and port, or update the deployment setting and recreate the container."
          }),
          { status: 403, headers: { "Content-Type": "application/json" } }
        )
      )
    );

    await expect(moodarrApi.search({ query: "cozy adventure", watchContext: "group" })).rejects.toThrow(
      "This browser address does not match Moodarr's configured Web Origin. Open Moodarr using the configured scheme, host, and port, or update the deployment setting and recreate the container."
    );
  });

  it("scopes solo profile reads and exports to the selected Plex user", async () => {
    const fetchMock = mockJsonResponse({});

    await moodarrApi.feelProfile("solo", "user/id");
    await moodarrApi.exportFeelProfiles("user/id");

    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/admin/feel-profiles?watchContext=solo&authUserId=user%2Fid");
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/admin/feel-profiles/export?authUserId=user%2Fid");
  });

  it("adds authUserId only to explicitly user-scoped mutations", async () => {
    const fetchMock = mockJsonResponse({ ok: true });

    await moodarrApi.resetFeelProfile({ watchContext: "solo", authUserId: "plex-user" });
    await moodarrApi.rollbackFeelProfile({ watchContext: "group", term: "cozy", version: 2 });

    const soloBody = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.body));
    const groupBody = JSON.parse(String((fetchMock.mock.calls[1]?.[1] as RequestInit | undefined)?.body));
    expect(soloBody).toEqual({ watchContext: "solo", authUserId: "plex-user" });
    expect(groupBody).toEqual({ watchContext: "group", term: "cozy", version: 2 });
  });

  it("attaches cancellation-aware signals for search and review reads", async () => {
    const fetchMock = mockJsonResponse({ items: [] });
    const searchController = new AbortController();
    const reviewController = new AbortController();

    await moodarrApi.search({ query: "cozy", watchContext: "solo" }, searchController.signal);
    await moodarrApi.reviewQueue("pending", 50, reviewController.signal);

    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(fetchMock.mock.calls[1]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("preserves AbortError semantics when the caller cancels", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
        })
      )
    );
    const controller = new AbortController();
    const request = moodarrApi.search({ query: "cozy", watchContext: "solo" }, controller.signal);

    controller.abort();

    await expect(request).rejects.toMatchObject({ name: "AbortError" });
  });

  it("replaces low-level fetch failures with actionable network guidance", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new TypeError("Failed to fetch internal proxy page");
    }));

    await expect(moodarrApi.configStatus()).rejects.toMatchObject({
      name: "MoodarrConnectionError",
      kind: "network",
      message: "Could not reach the Moodarr server. Check the server or network connection and try again."
    } satisfies Partial<MoodarrConnectionError>);
  });

  it("turns the default timeout into an actionable connection error", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn((_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
        })
      )
    );
    const request = moodarrApi.configStatus();
    const rejection = expect(request).rejects.toMatchObject({
      name: "MoodarrConnectionError",
      kind: "timeout",
      message: "Moodarr did not respond within 30 seconds. Check the server or network connection and try again."
    } satisfies Partial<MoodarrConnectionError>);

    await vi.advanceTimersByTimeAsync(defaultApiTimeoutMs);

    await rejection;
  });

  it.each([
    {
      label: "Plex completion",
      start: () => moodarrApi.completePlexAuth({ pinId: "pin", code: "code" }),
      serverBudgetMs: 36_000,
      clientBudgetMs: plexAuthCompletionApiTimeoutMs
    },
    {
      label: "an accepted queued search",
      start: () => moodarrApi.search({ query: "cozy", watchContext: "solo" }),
      serverBudgetMs: 45_000,
      clientBudgetMs: queuedSearchApiTimeoutMs
    },
    {
      label: "fresh diagnostics",
      start: () => moodarrApi.recommendationDiagnostics(),
      serverBudgetMs: 47_000,
      clientBudgetMs: diagnosticsApiTimeoutMs
    },
    {
      label: "default embedding warmup",
      start: () => moodarrApi.warmEmbeddings(),
      serverBudgetMs: 80_000,
      clientBudgetMs: embeddingWarmupApiTimeoutMs
    }
  ])("lets $label outlive its aggregate server budget before timing out", async ({ start, serverBudgetMs, clientBudgetMs }) => {
    vi.useFakeTimers();
    let requestSignal: AbortSignal | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn((_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          requestSignal = init?.signal ?? null;
          requestSignal?.addEventListener("abort", () => reject(requestSignal?.reason), { once: true });
        })
      )
    );
    const request = start();
    const rejection = expect(request).rejects.toMatchObject({ kind: "timeout" });

    await vi.advanceTimersByTimeAsync(serverBudgetMs);
    expect((requestSignal as AbortSignal | null)?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(clientBudgetMs - serverBudgetMs);

    await rejection;
  });
});
