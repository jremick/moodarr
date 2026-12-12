/** Disposable real-app fixture for the browser scenarios in tests/browser/workflows.mjs. */
import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/server/app";
import { loadConfig } from "../src/server/config";
import { PlexAuthClient } from "../src/server/integrations/plexAuthClient";
import { SeerrClient } from "../src/server/integrations/seerrClient";
import { fixturePlexItems } from "../src/server/fixtures/media";

const port = Number(process.argv[2] ?? "14401");
const uncertain = process.argv.includes("--uncertain");
const slowRequests = process.argv.includes("--slow-requests");
const linkActions = process.argv.includes("--link-actions");
const retrySearch = process.argv.includes("--retry-search");
const accountAccess = process.argv.includes("--account-access");
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Use a loopback port from 1024 to 65535.");
if (!existsSync("dist/client/index.html")) throw new Error("Run npm run build:client first.");
const dataDir = mkdtempSync(join(tmpdir(), "moodarr-browser-"));
process.env.NODE_ENV = "test";
// Pass an explicit environment: never inherit a real instance's credentials or data paths.
const config = loadConfig({
  NODE_ENV: "test", MOODARR_DATA_DIR: dataDir,
  MOODARR_API_PORT: String(port), MOODARR_API_HOST: "127.0.0.1",
  MOODARR_WEB_ORIGIN: `http://127.0.0.1:${port}`, MOODARR_SERVE_CLIENT: "true",
  MOODARR_FIXTURE_MODE: "true", MOODARR_REQUIRE_ADMIN_TOKEN: "true",
  MOODARR_ADMIN_TOKEN: "browser-fixture-admin", MOODARR_ADMIN_AUTO_SESSION: "false",
  MOODARR_PLEX_AUTH_ENABLED: String(accountAccess), MOODARR_SYNC_INTERVAL_MINUTES: "0",
  ...(accountAccess ? { PLEX_BASE_URL: "http://plex.invalid", PLEX_TOKEN: "browser-fixture-plex" } : {})
});
// loadConfig resolves environment database paths; SQLite memory mode must be assigned directly.
config.dbPath = ":memory:";
// Fixture integrations must not make any network calls, including accidental provider calls.
globalThis.fetch = async () => { throw new Error("Outbound network is disabled in the browser fixture."); };
if (linkActions) {
  const item = fixturePlexItems.find((item) => item.title === "Hunt for the Wilderpeople");
  if (!item?.externalIds) throw new Error("Missing IMDb-negative fixture.");
  delete item.externalIds.imdb;
}
const state = {
  upstreamWrites: 0, previewCalls: 0, confirmationCalls: 0,
  feedbackContexts: [] as string[], searchContexts: [] as string[],
  resultIds: [] as string[][],
  signInStarts: accountAccess ? 0 : undefined,
  searches: [] as { query: string; filters: unknown; resultLimit: number; watchContext: string }[],
  previewSeasons: [] as (number[] | null)[],
  upstreamRequests: [] as { mediaType: string; mediaId: number; seasons?: number[] }[]
};
if (accountAccess) {
  // Only replace the external provider. Keep Moodarr's challenge, user, cookie and session routes intact.
  PlexAuthClient.prototype.createPin = async () => {
    state.signInStarts = (state.signInStarts ?? 0) + 1;
    if (state.signInStarts === 1) throw Object.assign(new Error("Fixture could not start Plex sign-in."), { statusCode: 503 });
    return {
      pinId: String(state.signInStarts), code: `fixture-${state.signInStarts}`,
      authUrl: `http://127.0.0.1:${port}/__browser-test/plex`,
      expiresAt: new Date(Date.now() + 120_000).toISOString()
    };
  };
  PlexAuthClient.prototype.completePin = async (pinId) => {
    if (pinId === "2" || pinId === "3") return { pending: true as const };
    const viewer = pinId === "5" ? "B" : "A";
    return {
      pending: false as const, token: `browser-fixture-viewer-${viewer}`,
      user: { providerUserId: `fixture-${viewer}`, displayName: `Viewer ${viewer}` }
    };
  };
}
const fixtureCreate = SeerrClient.prototype.createRequest;
SeerrClient.prototype.createRequest = async function (...args) {
  if (!config.fixtureMode) throw new Error("Browser fixture mode must remain enabled.");
  state.upstreamWrites += 1;
  state.upstreamRequests.push(args[0]);
  if (slowRequests) await new Promise((resolve) => setTimeout(resolve, 600));
  const result = await fixtureCreate.apply(this, args);
  if (uncertain) throw new Error("Simulated lost response after a fixture write.");
  return result;
};
const app = createApp({ config });
if (accountAccess) {
  app.get("/__browser-test/plex", async (_request, reply) => reply.type("text/html").send(
    '<p>Simulated Plex approval. Return to Moodarr.</p><script src="/__browser-test/plex.js"></script>'
  ));
  app.get("/__browser-test/plex.js", async (_request, reply) => reply.type("application/javascript").send("window.close();"));
}
if (linkActions) {
  // Only this disposable fixture serves the guard. It never changes card styles.
  app.addHook("onRequest", async (request, reply) => {
    if (request.method !== "GET" || !["/", "/admin"].includes(request.url)) return;
    const html = readFileSync("dist/client/index.html", "utf8");
    return reply.type("text/html").send(html.replace("</head>", '<script defer src="/__browser-test/link-actions.js"></script></head>'));
  });
  app.get("/__browser-test/link-actions.js", async (_request, reply) => reply.type("application/javascript").send(`
    const output = document.createElement("output");
    output.id = "browser-test-link-activations";
    output.setAttribute("role", "status");
    output.dataset.count = "0";
    output.textContent = "Browser link guard active. 0 links intercepted.";
    output.style.cssText = "position:fixed;bottom:0;left:0;z-index:10000;background:white;color:black;padding:8px;pointer-events:none;font:12px monospace";
    document.body.append(output);
    function intercept(event) {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!link || new URL(link.href).origin === location.origin) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      output.dataset.count = String(Number(output.dataset.count) + 1);
      output.dataset.href = link.href;
      output.dataset.activation = event.detail === 0 ? "keyboard" : "mouse";
      output.dataset.view = document.querySelector('[name="result-view-mode"]')?.value ?? "unknown";
      output.textContent = "Blocked link " + output.dataset.count + ": " + output.dataset.activation + " / " + output.dataset.view + " / " + link.href;
    }
    document.addEventListener("click", intercept, true);
    document.addEventListener("auxclick", intercept, true);
  `));
}
app.addHook("preHandler", async (request, reply) => {
  if (request.method !== "POST") return;
  if (request.url === "/api/requests/preview") {
    state.previewCalls += 1;
    state.previewSeasons.push((request.body as { seasons?: number[] })?.seasons ?? null);
    if (slowRequests) await new Promise((resolve) => setTimeout(resolve, 600));
  }
  if (request.url === "/api/requests/create") state.confirmationCalls += 1;
  const body = request.body as { watchContext?: string; query?: string } | undefined;
  if (request.url === "/api/search") {
    state.searchContexts.push(body?.watchContext ?? "solo");
    if (retrySearch) {
      const { query, filters, resultLimit, watchContext } = request.body as typeof state.searches[number];
      state.searches.push({ query, filters, resultLimit, watchContext });
      if (state.searches.length % 2 === 1) return reply.code(503).send({ error: "Temporary search failure." });
    }
  }
  if (request.url === "/api/feel-feedback") state.feedbackContexts.push(body?.watchContext ?? "solo");
});
app.addHook("onSend", async (request, reply, payload) => {
  if (request.url === "/api/search" && reply.statusCode === 200 && typeof payload === "string") {
    const response = JSON.parse(payload) as { results: { id: string }[] };
    state.resultIds.push(response.results.map(({ id }) => id));
  }
  return payload;
});
// Read-only synthetic observations, served only by this standalone loopback process.
app.get("/__browser-test/state", async (_request, reply) => reply.type("text/html").send(`<h1>Browser fixture state</h1><pre>${JSON.stringify(state).replaceAll("&", "&amp;").replaceAll("<", "&lt;")}</pre>`));
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  await app.close();
  rmSync(dataDir, { recursive: true, force: true });
}
process.once("SIGINT", () => void close());
process.once("SIGTERM", () => void close());
try {
  await app.listen({ host: "127.0.0.1", port });
  console.log(`Browser fixture: http://127.0.0.1:${port} (${uncertain ? "uncertain" : "successful"} requests).`);
} catch (error) {
  await close();
  throw error;
}
