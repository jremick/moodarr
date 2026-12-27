# Changelog

## Unreleased

## 0.1.0-beta.11

- Update the Linux amd64 runtime to Node 24.24.0 with OpenSSL 3.5.10 and signed Wolfi glibc 2.44-r39. Verify the Node executable against the upstream release and check the loaded versions in the container smoke test.
- Update Vite and Rolldown in both web builds, refresh the server and lint dependencies, and update the MCP adapter's Hono and Cloudflare tooling to address dependency advisories.
- Add direct beta.10 upgrade, restart and cold-backup rollback checks. Require fresh catalog validation for beta.11.

## 0.1.0-beta.10

- Require browser approval before the preview MCP adapter submits a media request. Update its Hono dependencies.
- Reject OpenAI output and Seerr descriptions that reflect known credentials. Preserve confirmed Seerr request status when a description is rejected.
- Update the signed Wolfi runtime packages to Node 24.22.3 and ICU 79.
- Verify direct beta.9 upgrades, restarts and cold-backup rollback.

## 0.1.0-beta.9

- Restore editable web feedback selections across searches and reloads, scoped to the requesting user and viewing context, without submitting duplicate feedback.
- Preserve replacement, clear and Undo revisions across searches; omit controls whose replay history was reset, rolled back, invalidated or expired.
- Update Fastify static serving and scoped lint-tool matching dependencies to remove vulnerable minimatch versions while retaining compatible glob behavior.
- Add direct beta.8 upgrade, restart and cold-backup rollback validation and bind current catalog evidence to beta.9.
- Reconcile release and roadmap records. Database schema 34, official AI/TMDB policies and experimental ranking defaults remain unchanged.

## 0.1.0-beta.8

- Update vulnerable web/server, ChatGPT UI and MCP dependencies, including Fastify, Undici, Zod, Vite, Vitest and the MCP SDK.
- Limit preview MCP tool input to 512 elements before schema validation; retain per-request isolation and reject oversized chunked requests.
- Remove the obsolete ChatGPT UI audit exception after updating its bundler plugin.
- Update the builder and runtime to Node 24.22.1, refresh the same 23 pinned Wolfi packages, and fix the Node.js and Brotli runtime advisories.
- Add direct beta.7 upgrade, restart and cold-backup rollback gates.
- Keep schema 34, current ranking behavior, and official AI/TMDB policies unchanged. The preview MCP service remains subject to separate launch gates.

## 0.1.0-beta.7

See the [release scope and gates](docs/BETA7_RELEASE.md). GitHub Releases determines availability. Official AI/TMDB policies remain `none`; no database migration is included. The search and ranking corrections below do not establish broad recommendation-quality improvement.

- Replace the container runtime with 23 pinned Wolfi packages, a verified vendor-signed index and offline installation. Keep Node 24, nonroot operation and the shellless final image; update OpenSSL, glibc and zlib to fix six High OS findings.
- Add opt-in exact proxy IP trust so configured reverse proxies can preserve client rate limits without trusting forwarded headers from direct clients.
- Add a separately deployed OAuth MCP adapter and ChatGPT component with scoped tools, explicit request confirmation, tenant separation and bounded authenticated artwork. ChatGPT host acceptance and public deployment remain separate pending checks.
- Refresh vulnerable transitive npm packages, add direct beta.6 upgrade/restart/cold-backup rollback validation, and bind the catalog checker to beta.7 receipts.
- Infer shared viewing from explicit partner, couple and group phrases while preserving a picked For Me or Together mode and catalogue-title intent.
- Keep mood words from receiving title-match boosts. Prefer owned or available titles with similar relevance for mood queries while preserving explicit title lookups.
- Add a deterministic fast path for simple queries. Configurable-source AI searches can overlap brief parsing and retrieval, use a bounded cache partitioned by user, and fall back within the brief budget. Official images remain provider-disabled; no measured speedup is claimed.
- Lower recently watched Plex titles and fully watched shows using the signed-in user's watch state, with a default 180-day recent window. Named-title and rewatch requests remain eligible; shared-account history is excluded.

## 0.1.0-beta.6

The [approved beta.6 profile](docs/BETA_RELEASE_CRITERIA.md#approved-beta6-ranking-corrections-release-profile) requires fresh source, exact-image, upgrade/rollback, catalog and rendered workflow evidence. Named comprehensive gaps remain pending for this version only; GitHub Releases determines availability. Official AI/TMDB policies remain `none`.

- Preserve SQLite FTS5 BM25 ordering so weaker lexical matches cannot receive stronger downstream lexical evidence.
- Give tied signals and aggregate rank-index evidence equal numeric ranks, including stored provenance; preserve deterministic final ordering.
- Add direct beta.5 upgrade, restart and cold-backup rollback validation. No schema or dependency change.

- Select the final answer when an OpenAI response includes intermediate commentary, so valid structured recommendations are not discarded. Apply the same handling to recommendation brief parsing, query optimization and taste scouting, while rejecting incomplete or refused responses.
- Use GPT-6 Luna with reasoning `none` and Fast service for new configurable OpenAI profiles. Preserve existing administrator-selected models and settings.

## 0.1.0-beta.5

The [approved fixes profile](docs/BETA_RELEASE_CRITERIA.md#approved-beta5-fixes-release-profile) requires fresh exact-source and exact-image security, install/upgrade/rollback, full catalog, Plex-link and browser request-flow checks. It keeps the named comprehensive evidence gaps pending for this version only. GitHub Releases is authoritative for publication; preparing this version does not change the immutable beta.4 release.

- Validate stored Plex title links before returning them to Finder, restoring the configured Plex-home fallback for missing or invalid metadata while preserving valid legacy links and safely encoded server identifiers.
- Add direct beta.4 upgrade, restart and cold-backup rollback validation while retaining the original alpha.21, beta.1, beta.2 and beta.3 baselines.

This fixes release does not change the database schema, dependencies, ranking, providers or feature set. Official AI-provider and TMDB-content policies remain `none`. Native Plex launch, dedicated real integration writes, the full browser/Unraid matrix, independent ranking evaluation, production-scale native responsiveness and the comprehensive manual artifact remain pending.

## 0.1.0-beta.4

The [approved replacement profile](docs/BETA_RELEASE_CRITERIA.md#approved-beta4-replacement-release-profile) requires fresh exact-source and exact-image checks after the authorized retirement of alpha.21 and beta.1/beta.2/beta.3 and affected public history. Original release identities remain historical provenance and are never reassigned to rewritten commits. GitHub Releases is authoritative for publication. Independent ranking evaluation and the comprehensive manual matrix remain pending.

- Added direct beta.3 upgrade, restart and cold-backup rollback validation while retaining the exact alpha.21, beta.1 and beta.2 image baselines.
- Removed the test-data subtitle from fallback posters used for normal catalog results.
- Moved the native iOS app and its tests, assets, build files, and plans to a separate repository. The server's native authentication and feedback APIs remain available.

## 0.1.0-beta.3

The [approved fixes profile](docs/BETA_RELEASE_CRITERIA.md#approved-beta3-fixes-release-profile) requires fresh exact-image security, install/upgrade/rollback, full catalog-import and runtime smoke evidence. Independent ranking evaluation and comprehensive manual coverage remain explicitly pending, with no new ranking-quality claim. The separate beta.3 decision accepts the existing retired-screenshot history risk without adding artwork or granting rights. GitHub Releases is authoritative for publication.

- Restored mouse activation for IMDb and Trailer links in all Finder result views, with desktop and narrow-screen browser regression checks.
- Moved year and runtime immediately below the poster, followed by the Trailer and IMDb buttons, in all Finder result views.
- Changed full-snapshot catalog imports to rebuild search indexes once inside the snapshot transaction, preserving index content and rolling back if rebuilding or final file verification fails. Incremental imports and trusted recovery keep their existing indexing behavior.
- Added direct beta.2 upgrade, restart and cold-backup rollback validation using the immutable published beta.2 image. The existing alpha.21 and beta.1 validation paths remain required.

## 0.1.0-beta.2

The [approved early-release profile](docs/BETA_RELEASE_CRITERIA.md#approved-beta2-early-release-profile) retains exact-digest automated validation and protected promotion while deferring the >=100-case independent ranking evaluation and comprehensive manual evidence. Broad recommendation quality remains unvalidated. Large optional-catalog imports have a confirmed scaling defect; use Plex-only discovery until the fix is verified. IMDb/Trailer pointer actions require keyboard focus and Enter. These fixes precede new features. The profile also records Jarel's acceptance of the retired screenshots remaining in alpha history, without granting artwork rights or adding them to this release. GitHub Releases is authoritative for publication.

- Updated the default to MoodRank v0.5.3: negated descriptive cues and director credits no longer act as affirmative content evidence, true-crime preferences are handled separately from documentary intensity, and TV runtime no longer implies whole-series commitment.
- Added disabled source-only viewing-intent, ranking, and local semantic-discovery experiments with offline preparation and evaluation tools. These experiments do not activate in ordinary application callers.
- Advanced deterministic features to v5 and fingerprint rules to v4. Existing catalogs require a stopped-service full feature/fingerprint refresh, with the previous image and data backup retained together for rollback.
- Made original search constraints authoritative, preserved server rank in Finder, and corrected mood matching for negated phrases and person names.
- Added durable, session-bound feedback replacement and Undo, with learning reversal and retry-safe acknowledgements.
- Reconciled request state from complete Seerr snapshots, preserved uncertain outcomes, and made TV season requests explicit.
- Integrated Finder and Admin navigation, accessibility, focus, responsive layout, and recoverable-state improvements.
- Added beta.1-to-beta.2 migration and cold-backup rollback validation, with explicit version binding for manual release evidence.

- Added a frozen, local-only MoodRank evaluation protocol with independent judgments, confidence intervals, provenance, and a leakage guard; expanded trace checks with additive `ScoreTraceV2` contribution and rank-movement evidence.
- Made valid AI rerank order authoritative while rejecting unknown or duplicate IDs, retaining deterministic scores and backend facts, appending stable deterministic leftovers, and preventing Taste Scout from displacing the AI prefix.
- Replaced user-facing numeric match claims with ordinal result ranks in the web and experimental iOS clients, removed fixture-derived scoring cues, and made explicit year ranges reject candidates whose year is unknown.
- Added schema 32 to atomically rebuild derived catalog search rows from an explicit metadata allowlist, removing arbitrary stored metadata from FTS without rewriting catalog source records or changing the FTS schema, tokenizer, or ranking weights.
- Consolidated routine dependency maintenance: matched React and React DOM patch levels, refreshed test/runtime tooling and the distroless runtime digest, repaired the `fast-uri` advisory, advanced trusted GitHub Actions under full-SHA approval tests, and grouped future Dependabot updates to avoid split or unsupported major-version pull requests.
- Cleared current high-severity production and development dependency advisories while preserving the immutable beta.1 release artifacts.
- Kept session authentication read-only under SQLite writer contention, moved expired-session cleanup to session creation, and rejected unsafe port or sync-interval configuration before startup.
- Added bounded, redacted client error handling plus a recoverable server-bootstrap state that preserves confirmed sessions during transient background refresh failures.
- Reconciled compatibility and release documentation with the narrower beta.1 publication decision and made issue #32 the authoritative evidence and follow-up ledger.

## 0.1.0-beta.1

- Advances Moodarr's target from public alpha to an early public beta for external self-hosters, with the Linux `amd64` web/server container as the supported product surface and the iOS client explicitly experimental.
- Hardened admin and Plex-user authentication, session and origin handling, external-write confirmation, integration URL validation, bounded provider calls, secret redaction, container isolation, and supply-chain verification.
- Moved expensive recommendation search and diagnostics off the request thread, and isolated full Plex/Seerr synchronization so health and Finder traffic remain responsive during maintenance; required worker roles now have bounded startup retries, generation-bound failure and deadline resets, clean queued-work rejection, degraded readiness through `/api/health`, and container health-check participation.
- Hardened the provisional source embedding path so model, dimensions, vector shape, feature version, exact input hash, and feature freshness must all match before a cached vector can be retrieved; incompatible rows are detected and gradually replaced without loading the entire catalog into memory. The official beta.1 image remains provider-locked.
- Added a copy-safe named-volume Compose path, non-root container smoke coverage, digest-bound release identity checks, CodeQL and image scanning, SBOM/provenance attestations, and a default-branch ancestry gate for semantic release tags.
- Added public beta support, compatibility, upgrade, rollback, backup, privacy, and measurable release-criteria contracts; added a curated documentation entry point and privacy-safe setup-question form, removed vendor-shaped action glyphs in favor of text labels, and corrected support-bundle privacy wording and stale public metadata.
- Refactored the web client into focused Finder, Admin, review, and diagnostics modules while retaining the Screening Desk design system; decorative icons are hidden from assistive technology and fast visual search progress now announces only meaningful phase changes.
- Removed the redundant **Available in Plex** card pill so the existing **Open Plex** action is the single availability signal, while meaningful Seerr request-state pills remain visible; legacy available rows without an item-specific link now fall back to Plex home instead of leaving an actionless card.
- Made candidate publication and supply-chain validation buffer and retry pinned BuildKit readiness checks, preventing early-output pipe failures from stranding an otherwise publishable immutable candidate.
- Made exact-digest validation request and parse explicit JSON from `gh attestation verify`, so newer silent-success CLI output cannot fail a valid candidate before its install, upgrade, and supply-chain gates run.
- Added an explicit protected-instance Finder unlock path, preserved request confirmation after uncertain failures, updated successful request cards immediately, serialized interactive mutations against search/navigation races, and tightened request-action contrast and disclosure semantics.
- Bound OCI version/revision labels to the verified package version and full commit, and aligned the Unraid template and documentation with the shellless UID/GID `999:999` distroless runtime.
- Added a digest-bound black-box beta responsiveness harness with disposable-data confirmation, exact container/resource checks, full-sync proof, concurrent health/search/diagnostics sampling, safe public JSON evidence, and deterministic threshold/ownership tests; provider-work checks remain available only for source and future-release analysis.
- Corrected responsiveness reconciliation to distinguish raw Plex editions from distinct Plex media and consolidated Seerr snapshot records from distinct persisted media, while allowing deliberately retained conservative Seerr history; versioned the live baseline semantics, bound each measured search response to its submitted query, reject any total catalog loss or active catalog-source count or identity/mapping drift, and retain a five-percent reconciliation window only for operational Plex and Seerr snapshots.
- Replaced archive commands that could not run in the distroless release image with the digest-pinned, networkless build helper, protected host-created backup output, fresh restore-volume guards, and explicit runtime ownership repair.
- Documented the required alpha.21-to-beta.1 origin, persistent-mount, admin-session, UID/GID, and container-hardening changes instead of treating that upgrade as an image-only replacement.
- Required restore and rollback tests to run the exact recorded image digest with a running-container image read-back, and made the local Docker quick start loopback-only with separate trusted-LAN origin guidance.
- Requested a no-additional-swap container envelope by setting memory-plus-swap equal to the 2 GiB memory limit in Docker, Compose, and Unraid examples; release evidence must still prove that the Docker host enforces the swap limit or has zero usable host swap.
- Made the clean-install, upgrade/rollback, and responsiveness validators recognize Docker's observed `MemorySwap=-1` normalization only when a bounded, fail-closed read of host `SwapTotal` is exactly zero; the fallback rejects `0`, other limits, missing or malformed host evidence, and positive host swap, while responsiveness additionally rejects before/after swap-state drift. The requested 2 GiB memory-plus-swap ceiling remains unchanged.
- Added candidate-only clean Docker/Compose validation with private deterministic Plex/Seerr protocol stubs, exact poster proof, persisted restart/recreate checks, runtime-envelope inspection, and safe aggregate evidence; a controlled accepted-upstream/dropped-response path now proves uncertain Seerr creation reconciles without a duplicate POST and remains durable through recreation and the final sync.
- Added an immutable alpha.21-to-beta migration and cold-rollback validator with 80k representative-catalog, user-capability, self-authored poster-blob/route, feedback-linked recommendation-graph, canonical-state, semantic/raw configuration-hash, database-integrity, and foreign-key checks, plus a read-only native-Linux candidate workflow. This closes the validator's required depth as a harness capability; it does not claim that an official candidate has passed.
- Bound every candidate-validation job to a revision reachable from current `origin/main` before checked-out repository code can run and to the exact GitHub artifact-attestation policy, pinned attestation actions to peeled commit objects, and added credential-free anonymous exact-digest pull proof, published-index digest recomputation, exact-byte-verified Buildx installation, pinned BuildKit/SBOM tooling, attached SPDX/provenance validation, and an exact-digest Trivy evidence artifact.
- Added mode-`0600` SHA-256 sidecars, checksum-before-restore and archive-name checks, exact backup-time image-digest recording, and ownership-guarded failure cleanup to the backup/restore procedure.
- Replaced the provisional TMDB attribution/artwork path with a strict public-beta data boundary: the official image performs no Seerr descriptive search/detail ingestion, makes no direct TMDB request, serves no TMDB artwork, and retains locally supplied TMDB IDs only for interoperability with confirmed Seerr request attempts.
- Added fail-closed schema 29 sanitation for ambiguous Seerr-linked descriptions, artwork/cache rows, features, indexes, fingerprints, embeddings, and review snapshots while retaining factual IDs, user/profile/request state, and safe local relationships. A visible Admin readiness warning, explicit stale-materialization markers, and the packaged networkless trusted-catalog importer make required alpha recovery measurable; operational-only Seerr rows remain excluded from discovery.
- Repaired legacy alpha catalog source identities that were bound across movie/TV namespaces when both types shared a numeric TMDB ID. The stopped networkless recovery now uses a read-only discovery followed by one atomic write bound to the exact asset/counts and a canonical SHA-256 plan covering pre-write bindings, repair targets, companion rematerialization, external-ID cleanup, and final closure.
- Made request preview explicitly describe an honest Seerr request attempt rather than an availability preflight, allowed trusted Plex/local-catalog TMDB IDs without a pre-existing Seerr row, and retained explicit confirmation, idempotency, uncertain-outcome reconciliation, and local request-state updates.
- Reduced confirmed-request responses to an explicit Seerr operational allowlist (`id` and normalized status), preventing nested upstream user, token, descriptive, or unknown fields from reaching the API or idempotency store. A live `2xx` without a positive numeric request ID is now an uncertain outcome rather than a false success, and schema 29 rebuilds legacy stored responses into the safe shape while clearing malformed or non-created response bodies.
- Made Seerr request-state snapshots fail closed on malformed movie/TV rows, bounded pagination and response bodies, rejected overlapping pages, ignored only explicit unsupported media types, and conservatively merged historical requests so an active or uncertain row cannot be made requestable by response order.
- Made Plex library snapshots require safe, unique upstream rating keys and reject repeated or overlapping pages before ingestion, with a second sync-runner identity guard preventing an unproven snapshot from marking omitted items unavailable.
- Finalized Plex availability by rating key rather than merged Moodarr item ID, so removing one edition no longer leaves its row falsely available; projected links now prefer an available, most-recent edition and library statistics count distinct Moodarr items.
- Baked non-overridable AI-provider and TMDB-content policies into the official beta.1 server bundle and OCI identity, rejected hostile runtime attempts to widen them, exposed both policies in health/config evidence, and excluded OpenAI plus descriptive Seerr/TMDB implementation markers from the release artifact.
- Added startup repair and benchmark health reporting for a materialized catalog index whose FTS projection is missing or incomplete, restoring exact indexed rows without changing ranking semantics and substantially reducing large-catalog retrieval latency.
- Added schema 30 retrieval indexes, exact hard-filter seeding, single-pass catalog-rank retrieval, and semantics-preserving scoring-loop caches; controlled 86k-item A/B runs retained identical top results while materially reducing deterministic search latency.
- Added schema 31 durable per-item integration-identity quarantine: an upstream record whose multiple strong identifiers resolve to different Moodarr items is skipped without rebinding stored IDs, safe sibling records continue, and request actions for the quarantined item remain blocked. This is separate from catalog importer ambiguity.
- Made the local catalog benchmark membership-aware, multi-pass, strict-argument parsed, directly contract-tested, and explicit about invalid evidence versus cache-sensitive advisory latency targets.
- Fixed startup feature repair so a stray feature row on an operational placeholder cannot hide a missing or stale feature document on an eligible catalog item.
- Bound pull-request and main CI to the exact event-source commit, added a read-only exact-source container scan and native Linux clean-install/alpha.21-upgrade matrix with 30-day allowlisted evidence, and kept package publication permissions out of the CI path.
- Required an explicit closed candidate-versus-promotion mode with the same full-SHA source input, limited the workflow to beta prerelease package versions, required the semantic Git tag to remain absent until the Tier 3-approved GHCR promotion succeeds, and disabled administrator bypass on both GitHub publication environments.
- Added a release-revocation policy that validates one nonempty document and blocks abandoned source revisions or image digests both at dispatch and against latest protected `main` immediately before registry mutation, and made GitHub prerelease creation require `--verify-tag` so it cannot silently create the semantic Git tag early.
- Preserved original SQLite failures across migrations, catalog and integration writes, requests, feedback, recommendation traces, feature maintenance, and other transaction cleanup paths when SQLite has already discarded a transaction or savepoint; identity quarantine and optional trace suppression now continue only after their savepoint rollback is proven.
- Replaced the alpha-recovery example's undersized SQLite temp filesystem with a fresh, labeled, host-backed recovery-temp volume, explicit 4 GiB free-space and write probes, no-network execution, and exit cleanup; revoked the exact-digest candidate that validation rejected after the old 64 MiB limit exhausted.
- Made semantic image promotion safely resumable after a successful GHCR write followed by a transient verification failure: a new Tier 3-approved run adopts only an existing manifest whose media type, registry and recomputed digests, and exact bytes match the validated candidate, while every mismatch remains non-overwritable and fail-closed.
- Made candidate publication require semantic Git-tag absence before push and fail closed after attestation unless anonymous raw OCI-index reads by the full-SHA tag and emitted digest have the same declared and response media type, registry and recomputed digest, and exact bytes, and the semantic GHCR version tag remains absent at final registry read-back.
- Added bounded retries and timeouts to candidate-validation and promotion registry reads while keeping the semantic manifest write bounded and deliberately non-retrying; captured token responses in private temporary files and rejected multiple, multiline, malformed, or unsafe token bodies before masking; clarified that invalid, expired, or incorrectly staged observations may be repeated against the same unchanged digest, while publication failures, confirmed published-identity mismatches, safety failures, or source/harness defects abandon the candidate, and made exact-digest validation and promotion rows explicitly non-waivable.
- Added a strict privacy-safe manual evidence contract and fail-closed runbook for exact-digest Unraid, real Plex/Seerr, native responsiveness, and current-stable Chrome, Edge, Firefox, and macOS Safari validation without publishing private host, account, media, request, or log data.
- Bound the retained responsiveness report's harness SHA-256 to the canonical benchmark-script blob at the expected Git revision, while documenting the broader manual matrix honestly as a structured operator attestation that still requires maintainer review.
- Replaced public Docker and Unraid shell examples that invited inline admin-token values with silent-prompt, mode-`0600` environment-file setup and `--env-file` usage; the Unraid Apps template retains its masked token field.
- Required full catalog snapshots to bind a regular non-symlink input, match both the validated manifest count and exact compressed SHA-256 before writes, re-hash the same file before commit, and roll back every catalog, derived-index, inactive-marking, and sync-evidence write on any failure.
- Added the separate `wikidata-20260622-min5-v1` CC0 beta catalog asset contract: 90,397 importable rows at pinned SHA-256 `dd25ba6602e1bdb8e6999b0442bc40165e6d4faadd02e91e74e1a24e2b55e85a`, whole-file provenance/count validation, and a stopped networkless full-snapshot bootstrap path. Plex-only operation remains supported without the asset.
- Added narrowly scoped catalog request attempts for 82,865 ambiguity-safe records—70,841 movies and 12,024 TV series—while keeping their availability `unavailable` and visibly **not checked** in Seerr. Thirty-six groups share a strong importer identifier across 72 importable source records, including 59 otherwise eligible records—10 movies and 49 TV series; their ambiguous catalog materializations remain indexed for provenance and diagnostics but cannot independently surface in Finder or authorize request actions. Independently identified available Plex items remain discoverable, while catalog ambiguity still blocks preview and creation. Generic and verified-requestable-only searches exclude attempt rows, explicit request intent labels them separately, and preview remains non-writing until confirmation.
- Bound request creation to the previewed media type, TMDB interoperability ID, seasons, phrase, and confirmation token so stale identity changes fail closed; unresolved operations now serialize the shared Seerr write globally per item across users. A fresh preview after a prior successful request is declined advances a durable confirmation generation instead of replaying the cached success, and successful generation markers are not removed by failed-operation cleanup. Request previews also gain an explicit Cancel action without overlapping card controls, and full catalog snapshots no longer perform startup-repair writes outside their atomic transaction.
- Made the Unraid first-install ownership boundary explicit and fail-closed: the template and guide now require a fresh Appdata bind path to be pre-created as private UID/GID `999:999` storage before Apply, because Docker Manager otherwise creates missing paths as `99:100`; candidate evidence forbids hiding that mismatch with a post-Apply repair or world-writable permissions. Hosts whose Docker cannot enforce a swap ceiling must also prove zero usable host swap rather than claiming the configured no-extra-swap limit was applied.
- Made direct Unraid installs explicitly IP-canonical when using Docker Manager's WebUI shortcut, documented the separate hostname/HTTPS path, and replaced opaque origin-mismatch failures with actionable recovery guidance while preserving exact-origin CSRF enforcement.
- Recorded version-pinned npm install-script approvals for the required `esbuild` binary setup and optional macOS `fsevents` binding, keeping clean installs explicit and warning-free under npm's install-script review policy.
- Revoked the abandoned restrictive-umask candidate after testing exposed bind-mounted fixtures that were unreadable to unprivileged validation containers; the replacement harness explicitly normalizes their completed modes before read-only container use.

## 0.1.0-alpha.21 - 2026-07-05

- Supersedes alpha.20 by treating plain `already available` wording as a Plex-available hard filter, not only phrases that explicitly say `in Plex`.
- Added regression coverage from the live broad-persona pass so already-available TV prompts cannot leak requestable or pending catalog rows into the ranked window.

## 0.1.0-alpha.20 - 2026-07-05

- Supersedes alpha.19 by enforcing explicit `PG or lower` and `PG-13 or lower` rating boundaries against unknown-rating catalog candidates.
- Added regression coverage so shared-screen/kids rating ceilings reject unknown-rating decoys instead of treating missing metadata as safe.

## 0.1.0-alpha.19 - 2026-07-05

- Added opt-in MoodRank trace persistence with redacted review-queue prompts, result provenance, rejection reasons, impression rows, and live trace diagnostics.
- Expanded MoodRank release-readiness coverage across persona, availability, hard-filter, language/subtitle, seasonal, franchise, documentary, animation, and feedback/profile cases.
- Hardened MoodRank scoring and intent handling for negation, adult/family boundaries, availability constraints, requestable-only prompts, documentary/mockumentary drift, and AI rerank parity.

## 0.1.0-alpha.18 - 2026-07-02

- Added `npm run backfill:features:repair` for large live catalogs that already have current fingerprints but need feature documents, FTS rows, deterministic mood rows, and malformed mood keys repaired quickly.
- Added staged bulk-backfill flags for skipping fingerprint rewrites, deferring FTS into one rebuild, and cleaning malformed mood feature keys.

## 0.1.0-alpha.17 - 2026-07-02

- Optimized bulk feature refreshes by skipping unchanged content-fingerprint mood projection rewrites while still refreshing feature documents, FTS rows, deterministic mood rows, and fingerprint JSON.

## 0.1.0-alpha.16 - 2026-07-02

- Added `npm run backfill:features:bulk` for large-catalog refreshes of `media_features`, `media_feature_fts`, deterministic mood rows, and content-fingerprint projections in one pass.
- Documented the feature-vector refresh requirement for large catalogs and the post-backfill malformed mood-key verification guardrail.

## 0.1.0-alpha.15 - 2026-07-02

- Expanded deterministic content fingerprints with richer theme, setting, era, pacing, intensity, watchability, rating, and safe catalog metadata signals.
- Threaded Wikidata catalog countries, languages, franchises, aliases, awards, and rank signals into fingerprints and catalog lexical search without changing Plex/Seerr availability truth.
- Added fingerprint-depth diagnostics, broader query and MovieLens Tag Genome mappings, and regression coverage for catalog metadata, catalog FTS rebuilds, and non-AI retrieval.

## 0.1.0-alpha.14 - 2026-07-02

- Added deterministic `ContentFingerprintV1` storage with evidence, confidence, source-quality, and safety/friction dimensions for richer content understanding.
- Projected positive fingerprint dimensions into the mood feature index as a separate source, improving no-AI retrieval for searches such as nostalgic time travel in Paris.
- Fixed mood feature namespace preservation, added fingerprint rebuild tooling, and refreshed the MoodRank human/agent review docs and improvement plan.

## 0.1.0-alpha.13 - 2026-07-02

- Supersedes alpha.12 with the same preferred-example, ranking, Plex-link, and iOS alpha scaffold changes after tightening the rank-index coverage eval timeout for GitHub CI.

## 0.1.0-alpha.12 - 2026-07-02

- Added preferred mood examples with heart controls in comfortable, list, and compact result views, giving users a stronger representative-example signal than thumbs-up.
- Kept thumbs-up feedback from immediately reordering the visible result list while preserving explicit heart-driven ranking steering.
- Expanded candidate coverage and diagnostics for larger catalogs, kept AI reranking bounded to the top deterministic slice, and tightened Plex TV metadata links.
- Added the native SwiftUI iOS alpha scaffold and goal docs with Plex-first user auth, server URL persistence, search, feedback, poster proxy, and request preview/create flows.

## 0.1.0-alpha.11 - 2026-07-01

- Added a Screening Desk-style search processing overlay with progress, catalog-count, and result-target indicators for first searches and refinements.
- Added safe IMDb title links to result cards when valid stored IMDb IDs are available.
- Tightened recommendation explanation wording to avoid repetitive process language and repeated lead genres.

## 0.1.0-alpha.10 - 2026-07-01

- Fixed result-card Plex actions to open the reliable Plex web URL before falling back to custom app links.
- Restyled Seerr open/request actions as bottom card tabs with Seerr-colored treatment to match the Plex action pattern.
- Kept follow-up refinements on a fresh eligible-catalog search pass under the current availability filter.

## 0.1.0-alpha.9 - 2026-07-01

- Refined follow-up option generation so refinement turns avoid repeating already-requested directions and produce more decisive next-step choices.
- Added deterministic variation to recommendation explanations so repeated result cards do not all read with the same stock phrasing.
- Moved signed-in Plex user logout from the compact account chip into Admin access controls.

## 0.1.0-alpha.8 - 2026-07-01

- Calibrated visible match percentages so refined result lists no longer collapse many broad matches to `100%`.
- Kept internal ranking scores separate from display percentages, preserving refinement ordering while making visible confidence more granular.
- Moved repeated genre-feedback boosts off the `100%` ceiling so users can compare close recommendations more easily.

## 0.1.0-alpha.7 - 2026-07-01

- Added Wikidata-backed catalog import, normalization, readiness, and deterministic mood-enrichment tooling for the larger ranked catalog.
- Added candidate-first catalog search and scoped bulk inflation so local retrieval no longer scans the full catalog per query.
- Added a materialized catalog search index and benchmark harness for full-catalog latency regression checks.
- Preserved Plex and bounded Seerr gating so catalog-only items stay out of final recommendations unless they are attached or verified requestable.

## 0.1.0-alpha.6 - 2026-06-29

- Added MoodRank v0.4 rank-indexed full-library deterministic scoring so later refinement passes are not bounded by the first-stage retrieval candidate cap.
- Added v0.3-vs-v0.4 recommendation eval reporting and a regression case proving v0.4 can surface a valid match that v0.3's capped retrieval path misses.
- Expanded MoodRank eval coverage to 16 golden cases, 40 adversarial cases, and a 4-case v0.4-only rank-index stress suite.
- Raised AI reranking input to the top 100 deterministic candidates.
- Added signed-in Plex Watchlist support for available Plex items.
- Improved Plex sign-in return handling and item/refinement copy for the web app.

## 0.1.0-alpha.5 - 2026-06-18

- Added native-client user session support for Plex auth without granting admin access.
- Added recommendation `sessionId` responses and idempotent feel feedback retries for mobile clients.
- Published the alpha.5 container image.

## 0.1.0-alpha.4 - 2026-06-18

- Added request-audit attribution fields for signed-in Plex users.
- Published the alpha.4 container image.

## 0.1.0-alpha.3 - 2026-06-17

- Added Feel Profile scoring for user-specific mood language, including persisted profile terms, structured feel feedback events, and admin diagnostics/reset APIs.
- Added synthetic profile personalization evals with `PersonalizationLift@3` and term-level win/loss/tie reporting.
- Added synthetic profile journey evals, drift diagnostics, checkpoint rollback, and admin profile export/reset/rollback controls.
- Wired web result-card feedback into structured feel signals without storing raw prompts by default.
- Changed the default Finder result count from 20 to 50 and added an Admin setting for the default result count.
- Refreshed the public README, security reporting, release checklist, and Mood/Feel recommendation docs for public alpha.

## 0.1.0-alpha.2 - 2026-06-16

- Fixed bundled-container admin access by issuing an HTTP-only same-origin admin session from the container-side `MOODARR_ADMIN_TOKEN`.
- Added configurable OpenAI reasoning effort through env, Admin settings, and server-side persisted config.
- Defaulted GPT 5.5 reasoning effort to `low` and documented the new container knobs.

## 0.1.0-alpha.1 - 2026-06-16

- Initial local-first Plex + Seerr companion app MVP.
- Natural-language recommendation flow with deterministic retrieval, optional OpenAI parsing/reranking, feedback signals, and fixture-mode evaluation.
- Admin settings, sync controls, support diagnostics, and token redaction.
- Docker, Compose, and Unraid packaging scaffolding.
- Request preview/create confirmation, audit logging, and local request-state updates.
- Poster proxying with backend cache and secret-safe URL handling.
