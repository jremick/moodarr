// Run with a Codex/Comet tab and its documented Playwright locator interface.
// No browser dependency or live integration credentials are needed.
import assert from "node:assert/strict";
import { URL } from "node:url";

const button = (p, name) => p.getByRole("button", { name, exact: true });
const prompt = (p) => p.getByRole("textbox", { name: "Finder chat prompt", exact: true });
const cardFor = (p, name) => p.getByRole("article", { name, exact: true });
const showMore = (p) => p.getByRole("button", { name: /^Show \d+ more\b/ });

async function readState(observer, url) {
  await observer.goto(`${url.origin}/__browser-test/state`);
  return JSON.parse(await observer.playwright.locator("pre").innerText());
}

async function selectAdminSection(p, section) {
  const mobile = p.getByRole("combobox", { name: "Admin section", exact: true });
  if (await mobile.isVisible()) await mobile.selectOption({ label: section });
  else await p.getByRole("link", { name: section, exact: true }).click();
}

async function unlockAdmin(tab, url) {
  const p = tab.playwright;
  await tab.goto(`${url.origin}/admin`);
  // The initial capability check is asynchronous. Wait for either a token field or the unlocked view.
  await p.locator('#admin-view [name="admin-token"], #admin-view[aria-label="Moodarr administration"]').waitFor({ state: "visible" });
  const token = p.getByLabel("Admin token", { exact: true });
  if (!(await token.isVisible())) {
    await selectAdminSection(p, "Access & Users");
    await button(p, "Lock Admin").click();
    await p.getByRole("heading", { name: "Set up or unlock Moodarr", exact: true }).waitFor({ state: "visible" });
    await tab.goto(`${url.origin}/admin`);
  }
  await token.fill("browser-fixture-admin");
  await button(p, "Unlock Admin").click();
  await p.getByRole("heading", { name: "Overview", exact: true }).waitFor({ state: "visible" });
}

async function openFilters(p) {
  const filters = button(p, "Filters");
  if (await filters.getAttribute("aria-expanded") !== "true") await filters.click();
}

async function openDetails(p, title) {
  const card = cardFor(p, title);
  await card.waitFor({ state: "visible" });
  if (!(await button(card, `Hide details for ${title}`).isVisible())) await button(card, `Details for ${title}`).click();
}

async function submit(p, query) {
  await prompt(p).fill(query);
  await prompt(p).press("Enter");
}

async function assertOrder(p, ids) {
  const cards = p.locator('article[id^="result-card-"]');
  assert.equal(await cards.count(), ids.length);
  for (const [index, id] of ids.entries()) {
    assert.equal(await cards.nth(index).getAttribute("id"), `result-card-${encodeURIComponent(id)}`, `Rank ${index + 1} follows the search response`);
  }
}

// Start a fresh fixture with --link-actions; its guard prevents all outbound links.
export async function runResultLinks(tab, { baseUrl }) {
  const url = new URL(baseUrl);
  assert.equal(url.hostname, "127.0.0.1");
  const p = tab.playwright;
  await unlockAdmin(tab, url);
  const guard = p.locator("#browser-test-link-activations");
  await guard.waitFor({ state: "visible" });
  assert.equal(await guard.getAttribute("data-count"), "0", "Start with a fresh guarded page");
  await button(p, "Open finder").click();
  await submit(p, "fantasy adventure");
  await showMore(p).click();
  const stardust = cardFor(p, "Stardust");
  const missingImdb = cardFor(p, "Hunt for the Wilderpeople");
  const targets = [
    [stardust.getByRole("link", { name: "Find trailer for Stardust", exact: true }), "https://www.youtube.com/results?search_query=Stardust%202007%20trailer"],
    [stardust.getByRole("link", { name: "Open Stardust on IMDb", exact: true }), "https://www.imdb.com/title/tt0486655/"],
    [missingImdb.getByRole("link", { name: "Find trailer for Hunt for the Wilderpeople", exact: true }), "https://www.youtube.com/results?search_query=Hunt%20for%20the%20Wilderpeople%202016%20trailer"]
  ];
  const views = ["comfortable", "compact", "list"];
  let activations = 0;
  for (const view of views) {
    await openFilters(p);
    await p.getByRole("combobox", { name: "Result view mode", exact: true }).selectOption(view);
    await openDetails(p, "Stardust");
    await openDetails(p, "Hunt for the Wilderpeople");
    assert.equal(await missingImdb.getByRole("link", { name: "Open Hunt for the Wilderpeople on IMDb", exact: true }).count(), 0);
    for (const [link, href] of targets) {
      assert.equal(await link.getAttribute("href"), href);
      assert.equal(await link.getAttribute("target"), "_blank");
      for (const activation of ["mouse", "keyboard"]) {
        if (activation === "mouse") await link.click();
        else await link.press("Enter");
        activations += 1;
        await p.locator(`#browser-test-link-activations[data-count="${activations}"]`).waitFor({ state: "visible" });
        assert.equal(await guard.getAttribute("data-href"), href);
        assert.equal(await guard.getAttribute("data-activation"), activation);
        assert.equal(await guard.getAttribute("data-view"), view);
      }
    }
  }
  return { scenario: "result-links", passed: true, views, activations, outboundNavigationBlocked: true };
}

export async function runWorkflows(tab, observer, { baseUrl, uncertain = false }) {
  const url = new URL(baseUrl);
  assert.equal(url.hostname, "127.0.0.1", "Only run against the disposable loopback fixture");
  const p = tab.playwright;
  const visible = (text) => p.getByText(text, { exact: true }).waitFor({ state: "visible" });
  const state = () => readState(observer, url);
  await unlockAdmin(tab, url);
  await p.getByRole("link", { name: "Connect servers", exact: true }).click();
  await p.getByRole("heading", { name: "Connections", exact: true }).waitFor({ state: "visible" });
  await visible("Sample library active");
  const address = p.locator("#plex-base-url");
  await address.fill("https://fixture.invalid/?example=1");
  await address.press("Tab");
  await visible("Remove the query string and fragment from the address.");
  assert.equal(await address.getAttribute("aria-invalid"), "true");
  assert.equal(await button(p, "Test saved Plex connection").isEnabled(), false);
  assert.equal(await button(p, "Test saved Seerr connection").isEnabled(), false);
  await address.fill("");
  await p.locator("#admin-draft-status").waitFor({ state: "hidden" });
  assert.equal(await address.getAttribute("aria-invalid"), null);
  assert.equal(await button(p, "Test saved Plex connection").isEnabled(), true);
  assert.equal(await button(p, "Test saved Seerr connection").isEnabled(), true);
  await selectAdminSection(p, "Preferences");
  const limitInput = p.getByRole("spinbutton", { name: "Default results Choose between 1 and 200 titles.", exact: true });
  const resultLimit = await limitInput.getAttribute("value") === "12" ? "13" : "12";
  await limitInput.fill(resultLimit);
  await p.locator("#admin-draft-status").waitFor({ state: "visible" });
  await p.getByRole("button", { name: "Save preferences", exact: true }).click();
  await p.getByRole("form", { name: "Preferences", exact: true }).getByText("Settings are up to date.", { exact: true }).waitFor({ state: "visible" });
  await tab.reload();
  // Wait for the saved settings to load, not the client's initial defaults.
  await p.getByRole("spinbutton", { name: "Default results Choose between 1 and 200 titles.", exact: true })
    .and(p.locator(`[value="${resultLimit}"]`)).waitFor({ state: "visible" });
  assert.equal(await p.getByRole("spinbutton", { name: "Default results Choose between 1 and 200 titles.", exact: true }).getAttribute("value"), resultLimit);
  await selectAdminSection(p, "Access & Users");
  await p.getByRole("button", { name: "Lock Admin", exact: true }).click();
  await p.getByRole("heading", { name: "Set up or unlock Moodarr", exact: true }).waitFor({ state: "visible" });
  await unlockAdmin(tab, url);
  await button(p, "Open finder").click();
  await prompt(p).waitFor({ state: "visible" });
  assert.equal(await button(p, "Filters").getAttribute("aria-expanded"), "false");
  await button(p, "Together").click();
  await visible("Together uses a shared profile. Feedback on Together results can change recommendations for everyone using this Moodarr.");
  await submit(p, "fantasy adventure");
  const groupScope = "Feedback on these results updates the shared Together profile for everyone using this Moodarr.";
  await visible(groupScope);
  const ranked = (await state()).resultIds[0];
  assert.ok(ranked.length > 3, "Exercise both shortlist and full ranking");
  await assertOrder(p, ranked.slice(0, 3));
  const lead = p.locator('article[id^="result-card-"]').first();
  await lead.getByRole("button", { name: /^Skip .+ for now$/ }).click();
  await p.locator("#undo-skip:focus").waitFor({ state: "visible" });
  assert.notEqual(await lead.getAttribute("id"), `result-card-${encodeURIComponent(ranked[0])}`);
  await button(p, "Undo skip").press("Enter");
  await assertOrder(p, ranked.slice(0, 3));
  await button(p, "On Plex only").click();
  assert.equal(await button(p, "On Plex only").getAttribute("aria-pressed"), "true");
  assert.equal(await p.getByRole("link", { name: /^Open Plex/ }).count(), 3);
  await button(p, "On Plex only").click();
  await assertOrder(p, ranked.slice(0, 3));
  await showMore(p).click();
  await assertOrder(p, ranked);
  await cardFor(p, "Over the Garden Wall").waitFor({ state: "visible" });
  await button(p, "Show top 3").click();
  await assertOrder(p, ranked.slice(0, 3));
  await showMore(p).click();
  assert.deepEqual((await state()).feedbackContexts, [], "Skipping and undoing leave profile feedback untouched");
  // Changing the next search must not mislabel or redirect feedback on the existing slate.
  await button(p, "For me").click();
  await visible(groupScope);
  await openDetails(p, "Stardust");
  await button(p, "More like Stardust").click();
  await p.locator('button[aria-label="More like Stardust"][aria-pressed="true"]').waitFor({ state: "visible" });
  assert.deepEqual((await state()).feedbackContexts, ["group"]);
  await openFilters(p);
  await p.getByRole("combobox", { name: "Type", exact: true }).selectOption("movie");
  await button(p, "Update picks").click();
  await p.getByText(groupScope, { exact: true }).waitFor({ state: "hidden" });
  await showMore(p).click();
  assert.equal(await cardFor(p, "Over the Garden Wall").count(), 0);
  await button(p, "Together").click();
  await visible("Feedback on these results updates the For Me profile.");
  assert.deepEqual((await state()).searchContexts, ["group", "solo"]);

  const preview = p.getByRole("button", { name: "Preview Seerr request for The Princess Bride", exact: true });
  await preview.click();
  await p.getByRole("button", { name: "Confirm Request", exact: true }).waitFor({ state: "visible" });
  assert.equal((await state()).upstreamWrites, 0, "Preview must not write upstream");
  await p.getByRole("button", { name: "Cancel Request", exact: true }).click();
  assert.equal((await state()).upstreamWrites, 0, "Cancel must not write upstream");
  await preview.click();
  if (uncertain) {
    await p.getByRole("button", { name: "Confirm Request", exact: true }).click();
    await visible("Seerr did not return a confirmed request outcome. Moodarr will reconcile before any retry and will not resend automatically.");
    await p.getByRole("button", { name: "Confirm Request", exact: true }).click();
    await visible("The earlier Seerr request outcome is uncertain. Moodarr did not resend it; verify in Seerr or retry later to reconcile again.");
  } else {
    await p.getByRole("button", { name: "Confirm Request", exact: true }).dblclick();
    await visible("Request created.");
    assert.equal(await p.getByRole("button", { name: "Confirm Request", exact: true }).count(), 0);
  }
  const result = await state();
  assert.equal(result.upstreamWrites, 1, "Confirmation and retries must produce only one fixture write");
  assert.equal(result.previewCalls, 2);
  assert.ok(result.confirmationCalls >= (uncertain ? 2 : 1));
  return { scenario: uncertain ? "uncertain-retry" : "confirmed-request", passed: true, ...result };
}

// Use a fresh fixture started with --slow-requests to observe pending-state controls.
export async function runTvRequests(tab, observer, { baseUrl, uncertain = false }) {
  const url = new URL(baseUrl);
  assert.equal(url.hostname, "127.0.0.1");
  const p = tab.playwright;
  const state = () => readState(observer, url);
  await unlockAdmin(tab, url);
  await button(p, "Open finder").click();
  await openFilters(p);
  await p.getByRole("combobox", { name: "Type", exact: true }).selectOption("tv");
  await submit(p, "Fawlty Towers");
  const card = p.getByRole("article", { name: "Fawlty Towers", exact: true });
  await card.waitFor({ state: "visible" });
  const seasons = card.getByRole("textbox", { name: "Seasons for Fawlty Towers", exact: true });
  const preview = card.getByRole("button", { name: "Preview Seerr request for Fawlty Towers", exact: true });
  assert.equal(await preview.isEnabled(), false);
  for (const invalid of ["0", "1,,2", "1001"]) {
    await seasons.fill(invalid);
    assert.equal(await seasons.getAttribute("aria-invalid"), "true");
    assert.equal(await preview.isEnabled(), false);
    assert.equal(await button(card, "Season 1").isEnabled(), false);
  }
  assert.equal((await state()).previewCalls, 0);
  await seasons.fill("2, 1, 2");
  await preview.click();
  assert.equal(await seasons.isEnabled(), false, "Season edits are locked during preview");
  assert.equal(await button(card, "Season 2").isEnabled(), false);
  await card.getByRole("button", { name: "Confirm Request", exact: true }).waitFor({ state: "visible" });
  await card.getByText("Ready to request: Fawlty Towers, seasons 1, 2", { exact: true }).waitFor({ state: "visible" });
  assert.deepEqual((await state()).previewSeasons, [[1, 2]]);
  await seasons.fill("2");
  assert.equal(await card.getByRole("button", { name: "Confirm Request", exact: true }).count(), 0);
  await p.getByText("Seasons changed. Preview the request again before confirming.", { exact: true }).waitFor({ state: "visible" });
  await preview.click();
  await card.getByText("Ready to request: Fawlty Towers, season 2", { exact: true }).waitFor({ state: "visible" });
  await card.locator('[role="region"]:focus').waitFor({ state: "visible" });
  const cancel = card.getByRole("button", { name: "Cancel Request", exact: true });
  if (uncertain) await cancel.click();
  else await cancel.press("Escape");
  await card.locator('button[aria-label="Preview Seerr request for Fawlty Towers"]:focus').waitFor({ state: "visible" });
  assert.equal(await seasons.getAttribute("value"), "2", "Cancel keeps the selected seasons");
  assert.equal((await state()).upstreamWrites, 0);
  await button(card, "Season 1").click();
  assert.equal(await seasons.getAttribute("value"), "1, 2");
  assert.equal(await button(card, "Season 2").getAttribute("aria-pressed"), "true");
  await preview.click();
  const confirm = card.getByRole("button", { name: "Confirm Request", exact: true });
  await confirm.waitFor({ state: "visible" });
  if (uncertain) {
    await confirm.click();
    assert.equal(await seasons.isEnabled(), false, "Season edits are locked during creation");
    await p.getByText("Seerr did not return a confirmed request outcome. Moodarr will reconcile before any retry and will not resend automatically.", { exact: true }).waitFor({ state: "visible" });
    await confirm.click();
    await p.getByText("The earlier Seerr request outcome is uncertain. Moodarr did not resend it; verify in Seerr or retry later to reconcile again.", { exact: true }).waitFor({ state: "visible" });
  } else {
    await confirm.dblclick();
    await p.getByText("Request created.", { exact: true }).waitFor({ state: "visible" });
  }
  const result = await state();
  assert.deepEqual(result.previewSeasons, [[1, 2], [2], [1, 2]]);
  assert.deepEqual(result.upstreamRequests, [{ mediaType: "tv", mediaId: 2207, seasons: [1, 2] }]);
  assert.equal(result.upstreamWrites, 1);
  assert.equal(result.confirmationCalls, uncertain ? 2 : 1);
  return { scenario: uncertain ? "tv-uncertain-retry" : "tv-multiseason", passed: true, ...result };
}

// Use a fresh --retry-search fixture. Every other search fails before reaching the engine.
export async function runSearchRecovery(tab, observer, { baseUrl }) {
  const url = new URL(baseUrl);
  assert.equal(url.hostname, "127.0.0.1");
  const p = tab.playwright;
  const searches = async () => (await readState(observer, url)).searches;
  await unlockAdmin(tab, url);
  await button(p, "Open finder").click();
  const prompt = p.getByRole("textbox", { name: "Finder chat prompt" });
  const failure = p.getByRole("heading", { name: "Search could not finish" });
  const card = p.getByRole("article", { name: "Stardust", exact: true });
  const initial = "fantasy adventure";
  await prompt.fill(initial);
  await prompt.press("Enter");
  await failure.waitFor({ state: "visible" });
  await prompt.press("Enter");
  await card.waitFor({ state: "visible" });
  const first = await searches();
  assert.deepEqual(first.map((entry) => entry.query), [initial, initial], "Enter retries the restored prompt exactly once");
  assert.deepEqual(first[1], first[0]);

  await button(p, "Refine search").click();
  await prompt.fill("movies only");
  await prompt.press("Enter");
  await failure.waitFor({ state: "visible" });
  assert.ok(await card.isVisible(), "Keep the last successful results on failure");
  await p.getByText("Previous results are still shown.", { exact: true }).waitFor({ state: "visible" });
  await p.getByRole("button", { name: "Retry search", exact: true }).click();
  await failure.waitFor({ state: "hidden" });
  await card.waitFor({ state: "visible" });
  const refined = initial + "\nFollow-up refinement: movies only";
  const second = await searches();
  assert.deepEqual(second.map((entry) => entry.query), [initial, initial, refined, refined], "Retry keeps the entire brief");
  assert.deepEqual(second[3], second[2]);

  const rejected = "show 4 TV series under 30 minutes to watch together";
  await button(p, "Refine search").click();
  await prompt.fill(rejected);
  await prompt.press("Enter");
  await failure.waitFor({ state: "visible" });
  await prompt.fill("something funny");
  await prompt.press("Enter");
  await failure.waitFor({ state: "hidden" });
  await card.waitFor({ state: "visible" });
  const [failed, edited] = (await searches()).slice(4);
  assert.equal(failed.query, refined + "\nFollow-up refinement: " + rejected);
  assert.deepEqual(failed.filters.mediaTypes, ["tv"]);
  assert.equal(failed.resultLimit, 4);
  assert.deepEqual(edited, { ...second[3], query: refined + "\nFollow-up refinement: something funny" },
    "Replacing a failed turn discards its inferred criteria and keeps successful turns");
  return { scenario: "search-recovery", passed: true };
}

// Use a fresh --account-access process and browser profile. Only the fixture supplies Plex identities.
export async function runAccountAccess(tab, observer, { baseUrl }) {
  const url = new URL(baseUrl);
  assert.equal(url.hostname, "127.0.0.1");
  const p = tab.playwright;
  const state = () => readState(observer, url);
  assert.equal((await state()).signInStarts, 0, "Start a fresh --account-access fixture");
  const start = button(p, "Sign in with Plex");
  const check = button(p, "Check Plex sign-in");
  const menu = button(p, "Finder menu");
  const query = "fantasy adventure with a little magic";
  const saved = button(p, query);
  const account = (name) => p.locator(`[aria-label="Account: ${name}"]`);
  const visible = (text) => p.getByText(text, { exact: true }).waitFor({ state: "visible" });

  async function openMenu(name) {
    if (await menu.getAttribute("aria-expanded") !== "true") await menu.click();
    await account(name).waitFor({ state: "visible" });
    await button(p, "Save latest successful query").waitFor({ state: "visible" });
  }
  async function signIn(name) {
    await start.click();
    await check.click();
    await prompt(p).waitFor({ state: "visible" });
    await openMenu(name);
  }
  async function signOut(name) {
    await account(name).click();
    await button(p, "Sign out of Plex").click();
    await start.waitFor({ state: "visible" });
    assert.equal(await saved.count(), 0, "Signing out removes the viewer's saved searches");
    assert.equal(await prompt(p).count(), 0);
  }

  await tab.goto(`${url.origin}/?plexAuth=return`);
  await visible("Plex authorization returned, but the sign-in request expired. Start Plex sign-in again.");
  await button(p, "Unlock Admin").waitFor({ state: "visible" });
  await start.click();
  await visible("Fixture could not start Plex sign-in.");
  await start.click();
  await check.click();
  await visible("Plex authorization is still pending.");
  await tab.reload();
  await check.waitFor({ state: "visible" });
  await button(p, "Start again").click();
  await button(p, "Cancel sign-in").click();
  await visible("Plex sign-in cancelled. You can start again.");

  await signIn("Viewer A");
  await menu.click();
  await submit(p, query);
  await p.locator('article[id^="result-card-"]').first().waitFor({ state: "visible" });
  await openMenu("Viewer A");
  await visible("Saved in this browser for your account.");
  await button(p, "Save latest successful query").click();
  await saved.waitFor({ state: "visible" });
  await signOut("Viewer A");

  await signIn("Viewer B");
  assert.equal(await saved.count(), 0, "Viewer B cannot see viewer A's save after switching accounts");
  await tab.reload();
  await openMenu("Viewer B");
  assert.equal(await saved.count(), 0, "Reloading keeps viewer A's save private");
  assert.equal(await button(p, "Delete saved query").count(), 0);
  await signOut("Viewer B");

  await signIn("Viewer A");
  await saved.waitFor({ state: "visible" });
  await signOut("Viewer A");
  const result = await state();
  assert.equal(result.signInStarts, 6, "Failure, pending, restart and three successful sign-ins");
  assert.equal(result.upstreamWrites, 0);
  return { scenario: "account-access", passed: true, signInStarts: result.signInStarts };
}
