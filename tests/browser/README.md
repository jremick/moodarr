# Browser workflow regression

This suite drives the real built client and Fastify routes through a Codex or Comet browser tab. It uses disposable in-memory data, bundled media fixtures, a fixed test-only admin token, and an instrumented fixture Seerr client. Server-side outbound fetches fail. It does not use production credentials, an external Seerr instance, or a paid provider. It is an operator-run browser suite, not a CI browser job.

From the repository root, using Node 24 or later and the locked npm dependencies:

```sh
npm run build:client
node --import tsx scripts/browser-regression-server.ts 14401
```

In a separate terminal, start the independent lost-response scenario:

```sh
node --import tsx scripts/browser-regression-server.ts 14402 --uncertain
```

Using the initialized CUA browser runtime, import the module by its absolute checkout path, create two browser tabs, and run:

```js
const suite = await import("/absolute/checkout/tests/browser/workflows.mjs");
const appTab = await cua.createBrowserTab("iab", "http://127.0.0.1:14401", { visible: false });
const evidenceTab = await cua.createBrowserTab("iab", "http://127.0.0.1:14401/__browser-test/state", { visible: false });
const success = await suite.runWorkflows(appTab, evidenceTab, { baseUrl: "http://127.0.0.1:14401" });
const uncertain = await suite.runWorkflows(appTab, evidenceTab, { baseUrl: "http://127.0.0.1:14402", uncertain: true });
nodeRepl.write({ success, uncertain });
```

Use the browser tool's required first-call initialization separately. Run each scenario against a fresh fixture process; restart the corresponding process before retrying a partial or completed run. The suite deliberately checks exact counters rather than erasing earlier evidence. An imported module may be cached by the browser runtime; reload the runtime or import a fresh local copy after editing it.

The suite checks these outcomes.

- The setup link opens Connections. An invalid address shows a field error and disables saved connection tests until the draft is reverted. Admin preferences show an unsaved draft and persist through reload. Locking returns to the protected Finder and unlocking restores access. The same path works with the mobile section picker.
- Finder opens with an editable prompt and collapsed filters. The shortlist, expanded results and return to three picks follow the ranked IDs in the fixture search response. Skipping and undoing move focus without changing profile feedback. On Plex only narrows the same slate.
- Feedback stays attached to the displayed Together picks after switching the next search to For me. Updating the type filter removes TV results.
- Previewing and cancelling write nothing upstream. Double confirmation writes once. Retrying an uncertain operation reconciles without resending.

For the two TV multi-season scenarios, start two more fresh processes in separate terminals. The delay makes the pending controls observable:

```sh
node --import tsx scripts/browser-regression-server.ts 14403 --slow-requests
```

```sh
node --import tsx scripts/browser-regression-server.ts 14404 --slow-requests --uncertain
```

Reuse the browser tabs and imported suite:

```js
const tvSuccess = await suite.runTvRequests(appTab, evidenceTab, { baseUrl: "http://127.0.0.1:14403" });
const tvUncertain = await suite.runTvRequests(appTab, evidenceTab, { baseUrl: "http://127.0.0.1:14404", uncertain: true });
nodeRepl.write({ tvSuccess, tvUncertain });
```

These scenarios check invalid input, typed season numbers, season buttons, disabled edits while a preview or creation is pending, preview invalidation after edits, cancellation without a write, exact upstream seasons, double confirmation, and uncertain retry without resending. Each expects three previews and exactly one fixture write for seasons 1 and 2. The success scenario expects one confirmation call and the uncertain scenario expects two.

For IMDb and Trailer activation, start a fresh fixture with the navigation guard:

```sh
node --import tsx scripts/browser-regression-server.ts 14405 --link-actions
```

```js
const resultLinks = await suite.runResultLinks(appTab, { baseUrl: "http://127.0.0.1:14405" });
nodeRepl.write(resultLinks);
```

This mode injects a fixture-only guard into the built app. The guard cancels outbound link navigation and records the exact href, mouse/keyboard activation, and selected view in a visible status output. It does not alter card styles or link destinations. The scenario checks Stardust's IMDb and Trailer links, plus the Trailer-only card for Hunt for the Wilderpeople, in Comfort, Compact, and List views: 18 intercepted activations and no external navigation. Do not run link activation without the visible guard. For native Comet CUA, perform the same matrix using actual pointer clicks and focused Enter presses, and read the status after each action; accessibility press actions alone do not prove mouse hit testing. Retain a before-fix mouse failure to show that the guard does not mask disabled pointer events.

Capture desktop/mobile screenshots and check overflow, keyboard focus, and console errors separately. These fixture checks do not establish real Plex-client launches, live Seerr behavior, AI quality, or public-release eligibility. Stop all fixture processes with SIGINT/SIGTERM after use; they close the database and remove their own temporary settings directories.

### Recovering a search

Start a fresh fixture with `node --import tsx scripts/browser-regression-server.ts 14406 --retry-search`. Run `await suite.runSearchRecovery(appTab, evidenceTab, { baseUrl: "http://127.0.0.1:14406" })` in a fresh browser session. The fixture fails alternate searches and records synthetic queries. The checks cover Enter on a restored draft, choosing Refine search, retrying while the previous results remain visible, and replacing a failed refinement.

### Account access and saved searches

Use a fresh browser profile with pop-ups allowed and a fresh fixture process for each viewport. Include 320 px and 390 px as well as a desktop width. Never use real Plex credentials here.

```sh
node --import tsx scripts/browser-regression-server.ts 14407 --account-access
```

```js
const access = await suite.runAccountAccess(appTab, evidenceTab, { baseUrl: "http://127.0.0.1:14407" });
nodeRepl.write(access);
```

The fixture simulates Plex with a local pop-up and two fictional viewers. Moodarr still handles the sign-in challenge, cookies, sessions, search and sign-out. The workflow checks an expired return, a failed start, pending approval, restart and cancellation. Viewer A saves a search and signs out. Viewer B must see no saved searches, including after reload. Viewer A must see the original save when signing back in. The workflow finishes signed out.
