# MoodRank Current Algorithms

Status: living reference for the current recommendation pipeline.
Last updated: 2026-12-13.

## Purpose

This file is the short source of truth for how Moodarr's recommendation algorithms currently work together. Update it whenever a recommendation PR materially changes a stage, score bucket, feedback signal, eval metric, or source of truth.

Release boundary: the official `v0.1.0-beta.1` server bundle is compiled with provider policy `none` and TMDB content policy `none`. It excludes the OpenAI and direct TMDB endpoints. References below to provider embeddings or AI reranking describe the provisional direct-source path for development and future-release evaluation, not the supported beta.1 product.

Current recommendation engine version: `moodrank-v0.5.3`. See the [September completion record](MOODRANK_COMPLETION_2026_09.md) for the v5 feature/rules-v4 refresh contract and disabled experimental arms. This source version is not a public-release or experiment-activation claim.

Detailed historical rationale belongs in [MoodRank V3 Algorithm And Benchmark](MOODRANK_V3_ALGORITHM.md). Product direction belongs in [Mood/Feel Profile Research And Goal](MOOD_FEEL_PROFILE_RESEARCH_GOAL.md). Current behavior, limits, and terminology should be checked against this file first.

For a plain-language explanation, see [MoodRank And Search: Human Review Guide](MOODRANK_HUMAN_REVIEW_GUIDE.md). For an external AI review packet, see [MoodRank Agent Review Packet](MOODRANK_AGENT_REVIEW_PACKET.md). For agreed target improvements, see [MoodRank Improvement Decisions And Target Plan](MOODRANK_IMPROVEMENT_PLAN.md).

## Pipeline Summary

MoodRank is a multi-stage recommendation pipeline, not one model.

```text
Plex/local catalog truth + Seerr operational request state
  -> media feature documents
  -> mood feature index + FTS + embeddings
  -> conversational brief
  -> optional feel profile translation
  -> hybrid retrieval
  -> rank-indexed candidate window
  -> deterministic scoring
  -> diversity pass
  -> optional constrained AI reranking
  -> optional trace/evaluation telemetry
  -> feel/session feedback
  -> durable profile weights
  -> profile stress evals and diagnostics
```

## Terminology

- Library item: any known media row.
- Catalog-only item: locally imported provenance/indexing record not present in Plex.
- Retrieval source candidate: an ID surfaced by one retrieval channel.
- Selected candidate window: deduped candidates inflated and capped at 1,000 to 3,000 items.
- Eligible scored candidate: selected candidate that passes recommendation eligibility, hard filters, and hidden-item gates.
- Rerank shortlist: up to 100 top deterministic candidates selected for the AI ranker boundary.
- Serialized rerank payload: currently up to 60 rerank candidates sent to the OpenAI ranker.

## Current Stages

### 1. Catalog Truth

Source files: `src/server/integrations/*`, `src/server/db/mediaRepository.ts`

Plex and trusted local catalog imports are the descriptive sources of truth. Seerr/Jellyseerr is used only for operational request state and explicitly confirmed request creation. The recommendation engine may interpret mood, but it does not invent catalog facts, request state, or interoperability IDs.

The open catalog backbone adds source provenance and weak rank-signal tables for records imported from sources such as Wikidata. These records generate local feature documents and retrieval signals. A catalog-only record with a trusted locally supplied TMDB interoperability ID can be eligible for a confirmed Seerr request attempt; Moodarr does not call Seerr/TMDB to enrich or preflight its descriptive content. The first alpha path is a bounded Wikidata harvest/import: `npm run harvest:wikidata-catalog` followed by `npm run import:wikidata-catalog -- --file /path/to/wikidata-catalog.jsonl --version wikidata-YYYY-MM-DD`. See [Wikidata Catalog Backbone Goal](WIKIDATA_CATALOG_BACKBONE_GOAL.md).

### 2. Media Feature Documents

Source files: `src/server/recommendation/features.ts`, `src/server/db/mediaRepository.ts`

Every known media item gets a deterministic feature document from title, summary, genres, people, runtime, content rating, ratings, and availability state. Person names remain searchable, but credit-boilerplate names are not used as mood cue evidence, so records like `film by Lance Comfort` do not become false comfort matches.

Stored outputs:

- `feature_text`
- `mood_terms_json`
- `tone_terms_json`
- `watchability_terms_json`
- local semantic `vector_json`
- `feature_version`

Current state: feature documents remain the active retrieval/scoring artifact. They store searchable text, mood/tone/watchability term arrays, a local vector, and a feature version.

`media_content_fingerprints` stores deterministic `ContentFingerprintV1` JSON beside `media_features`. Each row includes schema/version/source fields, input hash, field evidence, confidence-scored dimensions, safety/friction fields, source-quality warnings, and generated/updated timestamps. Fingerprints are generated on ingest, bounded startup backfill, explicit rebuild via `npm run rebuild:content-fingerprints`, and large-catalog backfill via `npm run backfill:content-fingerprints:bulk`. When the feature-document rules change, large catalogs should use `npm run backfill:features:bulk`; that refreshes `media_features`, `media_feature_fts`, deterministic `media_mood_feature_scores`, and fingerprints from the same current item metadata.

The current deterministic fingerprint rules are intentionally deeper than the original mood/tone/watchability arrays. They derive explicit dimensions for themes such as grief, family, found family, coming-of-age, revenge, survival, investigation, crime, politics, war, music, sports, holiday, and road trip; settings such as Paris, New York, London, Los Angeles, space, small town, ocean, wilderness, school, workplace, rural, and urban; era signals such as 1920s, 1960s-2000s, future, medieval, Victorian, and release decade; pacing and attention-demand signals such as slow-burn, propulsive, breezy, attention-heavy, easy-watch, and high commitment; and safe catalog facts such as Wikidata countries, languages, franchises, award count, sitelinks, mainstream score, and metadata confidence. These catalog facts are low-confidence context signals, not availability truth.

Positive, sufficiently confident fingerprint dimensions are projected into the mood feature index as a separate `content-fingerprint` source, so richer evidence can affect candidate retrieval without reading large JSON blobs in the search hot path. See [MoodRank Improvement Decisions And Target Plan](MOODRANK_IMPROVEMENT_PLAN.md).

### 3. Mood Feature Index

Source files: `src/server/recommendation/moodFeatureIndex.ts`, `src/server/recommendation/movieLensTagGenome.ts`, `scripts/import-mood-seeds.ts`, `scripts/import-movielens-tag-genome.ts`, `scripts/validate-movielens-tag-genome.ts`

`media_mood_feature_scores` stores normalized feature scores such as `mood:cozy`, `tone:whimsical`, `watch:low-commitment`, `theme:nostalgia`, `setting:paris`, and `era:1920s`. Deterministic rows are generated locally; deterministic content-fingerprint rows are projected from `ContentFingerprintV1`; external seed rows can be imported offline.

Mood feature keys are namespaced strings. Well-formed keys use namespaces such as `mood:`, `tone:`, `watch:`, `theme:`, `setting:`, `era:`, `style:`, `pacing:`, `intensity:`, `humor:`, `romance:`, and `microgenre:`. The `moodrank-v0.4-features-v3` deterministic feature version fixes namespace preservation so stopword filtering cannot strip `watch:` into malformed `:` rows.

This makes mood matching a queryable index instead of only a full feature scan.

Positive query-to-index expansion now uses the bounded occurrence-level matcher in `src/server/recommendation/queryCuePolarity.ts`. Negated or reduced cues do not become positive mood-index keys; positive occurrences, `not only` constructions, clause boundaries, and marked cue refinements remain distinct. Soft terms explicitly contradicted by the query are not expanded, and a directly avoided feature cannot be restored by a related positive term's expansion. Composite time-travel/romance retrieval requires positive evidence for both components. The helper does not create or loosen hard filters, rewrite the user's query, or alter stored feature generation.

This is a narrow retrieval correctness repair, not a complete typed-intent redesign. Other lexical/vector/scoring paths retain their existing interpretation rules. Database, fingerprint, embedding and learned-profile versions are unchanged; no data backfill is required for this query-time change. See [September 2026 remediation ledger](MOODRANK_REMEDIATION_2026_09.md) for exact scope, validation limits and outstanding findings.

MovieLens Tag Genome import is a local, optional, non-AI seed path. Its mapper now covers the richer fingerprint vocabulary for theme, setting, era, style, pacing, and watchability terms, but it does not commit MovieLens-derived data to the repo.

### 4. Conversational Brief

Source files: `src/server/recommendation/intent.ts`, `src/server/recommendation/brief.ts`, `src/server/ai/briefParser.ts`

The brief translates the user request into:

- hard filters such as media type, runtime, availability, year, and exclusions;
- soft signals such as mood, tone, pacing, genre hints, reference titles, and watch context;
- requestability intent;
- result count and profile scope.

Deterministic parsing owns obvious constraints. Optional AI parsing can enrich soft signals but cannot loosen hard filters silently.

Finder and the server share media-type and runtime parsing. A complete exclusion such as `A comedy, no TV` selects movies. Quoted words and qualified phrases such as `no movies I’ve seen` do not force the opposite medium. `Short comedy series` limits episodes to 45 minutes.

Runtime filters store inclusive whole-minute bounds. `Under`, `less than`, `shorter than` and `below` 90 minutes set a maximum of 89. `Over`, `more than` and `longer than` 90 minutes set a minimum of 91. `Up to`, `no longer than`, `no shorter than` and the manual controls include the stated boundary.

Explicit release windows such as `between 2000 and 2010` intersect with other year limits in the same turn. A follow-up of `any year` clears the year limits. A `less like` example stays out of the positive title references. A failed search can be retried with its full query, while edits build on the last successful turn.

For discovery, `cosy` and `cozy`, `humour` and `humor`, and common spellings of `sci-fi` and `lighthearted` share a search representation. Positive requests for a `rom-com` or `romcom` use the same signals as `romantic comedy`. Positive `feel good` and `feelgood` requests use `feel-good`. Moodarr keeps the viewer's text for display and preserves quoted phrases and recognized catalogue titles. The original request still supplies hard constraints.

Current deterministic mood language includes recurring terms such as `cozy`, `light`, `weird`, `dark`, `tense`, `intense`, `suspenseful`, `low-commitment`, `easy`, and `background`.

The parser now treats common negated genres and phrases such as `not horror`, `less horror`, `not too dark`, `not animated`, and `not comedy` as hard exclusions when the phrasing is explicit. Availability phrasing distinguishes Plex-only, requestable-only, and available-first-with-requestable-fallback prompts.

### 5. Hybrid Retrieval

Source file: `src/server/recommendation/retrieval.ts`

Retrieval gathers a broad candidate pool before ranking. Current channels include:

- bounded full-catalog fallback/catalog-rank candidates selected into the 1,000 to 3,000 item rank-index window;
- SQLite FTS;
- local semantic vectors;
- optional provider embeddings;
- catalog rank signals from open catalog imports;
- indexed mood feature scores;
- reference-title neighborhoods;
- session feedback expansion;
- quality and availability buckets;
- local catalog/request-eligibility candidates carrying trusted interoperability IDs.

The goal is high pre-rerank recall. The reranker cannot fix a title it never sees.

Candidate ordering uses catalog rank signals, lexical/semantic/mood fit, quality, feedback, resolved hard filters, and prompt-aware catalog guardrails for comfort, not-scary, group-friendly, and weird/offbeat searches. The official beta does not run a Seerr title search or detail-enrichment pass. Request eligibility is derived from trusted local identifiers plus known operational request state, and Seerr acceptance is learned only after an explicitly confirmed request attempt or request-state sync.

Repository startup backfills missing or stale generic feature rows only for small batches. Catalog-sized feature-version rebuilds are intentionally explicit work, so a large Wikidata import cannot make normal search startup block on tens of thousands of feature rewrites. Use `npm run backfill:features:bulk` for full large refreshes; it compares existing content-fingerprint projection rows and skips unchanged rewrites. If fingerprints/projections were already verified current and only feature documents, FTS rows, deterministic rows, and malformed keys need repair, use `npm run backfill:features:repair`. After either path, verify that stale feature rows and malformed `feature LIKE ':%'` mood rows are zero. Catalog readiness is measured from actual rank, feature, and mood-index coverage.

The repository full-list path bulk-loads genres, people, external IDs, Plex rows, Seerr operational rows, and safe catalog metadata summaries. Operational-only placeholder rows are excluded from discovery. This keeps full-catalog retrieval practical after importing the Wikidata dump-scale catalog instead of issuing per-item relationship queries.

Catalog lexical search uses `catalog_search_index_fts`, not raw source payloads. Schema 32 rebuilds and maintains this derived index from one explicit projection allowlist. The maintained text includes title, summary, deterministic feature text, safe aliases, countries, languages, franchises, English Wikipedia labels, and coarse rank labels such as mainstream-friendly or award-recognized. Arbitrary stored metadata, TMDB/Seerr descriptive keywords, and collection metadata are excluded from the beta.

### 6. Rank-Indexed Candidate Window

Source file: `src/server/recommendation/rankIndex.ts`

MoodRank v0.4 builds a per-search rank index across the selected retrieval window. The current implementation targets 1,000 to 3,000 selected item IDs depending on library size; it is not an unlimited full-catalog scan for very large imported catalogs. The index combines source scores and source ranks from lexical search, local semantic vectors, provider embeddings, catalog rank signals, indexed mood features, session feedback, quality buckets, and availability. It records:

- full library item count;
- retrieval source-candidate count;
- indexed item count;
- source-rank prior per item.

The rank index is intentionally a light prior, not a replacement for scoring. It lets the deterministic scoring pass evaluate the selected eligible candidate window while still preserving broad retrieval diagnostics and keeping AI reranking bounded.

### 7. Deterministic Scoring

Source files: `src/server/recommendation/scoring.ts`, `src/server/recommendation/feelProfile.ts`

Each candidate receives independent score buckets:

- query;
- semantic;
- mood;
- reference;
- taste;
- preference;
- profile;
- feedback;
- availability;
- quality;
- friction;
- novelty;
- rank index;
- diversity.

Hard filters are gates. An explicit minimum or maximum year rejects candidates whose year is unknown. Genres and mood words are soft unless the user explicitly makes them strict.

For direct title searches, an eligible literal title or title plus year takes priority within its request tier before diversity. This changes the order without changing raw scores. Quoting a title distinguishes a lookup such as `"Comedy"` from a genre search. Final duplicate detection compares media type, year and normalized title, retaining Unicode letters, combining marks and numbers. Titles with no such characters fall back to item identity.

An explicit playful or gritty tone can distinguish candidates within the same genre. The scorer checks for affirmative cues in the synopsis after removing credit boilerplate. A match adds 18 points to the normalized mood bucket and a contrasting cue subtracts 18. The adjustment applies after the generic mood cap of 88, within the 0–100 range. Absent or mixed evidence leaves the bucket unchanged. Genre weights and hard filters are unchanged.

Default explanations open with a short description using listed genres and, when available, a specific tone or subject from the synopsis. The remaining sentences give supporting context and viewing information. A series duration alone cannot establish its total length. These explanations use local metadata and do not require a provider call.

When a Feel Profile is supplied and the query contains a calibrated term, MoodRank builds a term-specific feature adjustment and scores each candidate against that adjustment. The profile bucket is centered as a bounded score delta, so high-confidence personal meanings can move close candidates while unprofiled searches keep the generic baseline.

Learned profiles are stored in `feel_profile_terms` by `solo`/`group` context. Each term stores bounded feature weights, raw evidence counts, reliability-weighted positive/negative evidence, effective evidence, conflict score, confidence, and a profile version. The live engine loads the learned profile for the active watch context before deterministic scoring.

Profile influence is evidence-conditioned. Cold-start terms remain close to the generic baseline, medium-reliability actions train less strongly than explicit right/wrong mood labels, and mixed positive/negative evidence shrinks effective confidence before the profile score can move ranking.

### 8. Diversity Pass

Source file: `src/server/recommendation/scoring.ts`

MoodRank applies deterministic diversity pressure so broad prompts do not collapse into near-duplicate choices. Diversity pressure is lower for narrow reference-title prompts and higher for ambiguous mood prompts.

A positive request for a quiet tone counts as a mood. It can draw on calm, gentle and low-conflict evidence without inferring a preference for slow pacing. For a request such as `quiet without a slow burn`, the first five matches keep their relevance order before the remaining candidates are diversified.

Explicit negation, comparison, availability, and runtime prompts protect more of the score-ranked head before diversity pressure runs. This prevents diversity from pushing out the best hard-intent matches on narrow prompts such as `dark but not scary`.

### 9. Optional Constrained AI Reranking

Source files: `src/server/ai/briefParser.ts`, `src/server/ai/queryOptimizer.ts`, `src/server/ai/ranker.ts`, `src/server/ai/tasteScout.ts`, `src/server/ai/embeddings.ts`, `src/server/recommendation/engine.ts`

In a configurable source run, when enabled and useful, the engine selects up to 100 deterministic candidates for reranking. The current OpenAI reranker payload serializes up to 60 of them with the resolved brief, safe metadata, and score buckets. It can score known candidates and return a summary and refinements.

The provider must return one integer score from 0 to 100 for every serialized ordinal key (`c0`, `c1`, and so on), a bounded summary, and exactly three refinement options. Missing, duplicate, or unknown keys invalidate the response. Moodarr sorts the complete score map locally, breaks ties by input order, and appends candidates outside the serialized window in deterministic order. Public `results[].score` and per-item explanations remain deterministic; AI scores are internal trace evidence. Web and iOS clients present ordinal rank labels.

It cannot:

- return unknown ordinal keys;
- override availability;
- create requests;
- leak private URLs or tokens.

The configurable source default uses `gpt-6-luna`, reasoning `none`, and Fast service. Existing model/effort profiles without an explicit service tier remain on Standard until changed by an administrator. The production ranker has an eight-second request timeout and a 2,400-token output budget. Provider failures preserve deterministic results and appear as `aiRerank` fallback status in search responses and Admin diagnostics. These settings do not change the official build policy.

Local-first boundary: the official beta.1 build cannot enable a provider. In a separately configurable source run, enabling OpenAI causes parsing/optimization to send the user's query, filters, watch context, and refinement summary; reranking/taste scouting send bounded candidate titles, summaries, genres, ratings, availability/request state, score evidence, and liked/disliked examples; provider embeddings send query and media feature text. Persistent state remains local, but those inputs leave the Moodarr host for OpenAI processing. See [Data And Privacy](DATA_AND_PRIVACY.md).

### 10. Trace Persistence And Reviewability

Source files: `src/server/recommendation/tracing.ts`, `src/server/db/mediaRepository.ts`, `scripts/evaluate-moodrank-traces.ts`

MoodRank can write an opt-in `moodrank-trace-v1` envelope for recommendation sessions. Its additive `ScoreTraceV2` candidate payload records exact contributions and weights, profile and rank-index adjustments, unrounded and rounded utility, diversity movement, AI and Taste Scout movement, and final response rank/reason. Legacy keys remain readable. Trace writes are off by default for normal production use and are enabled with `MOODRANK_TRACE_WRITE=on` for local evals, live double-testing, or targeted debugging. `MOODRANK_TRACE_WRITE=strict` is reserved for development/eval because trace persistence failures are allowed to fail the request in that mode.

When enabled, sessions store versioned trace flags plus compact brief, retrieval, and rerank trace JSON. Result rows store bounded candidate provenance and score-trace JSON. Normalized trace tables store bounded candidate provenance rows, sampled window-cut rejection reasons, and optional server-returned impressions.

Failed AI reranks can include optional `failureDetails` in the existing `rerank-trace-v2` JSON. Fixed reason codes distinguish incomplete responses, JSON errors, and score, summary, or refinement validation failures. When available, details include the provider completion status, an allowlisted incomplete reason, output and reasoning token counts, and the requested output-token limit. Provider response text, prompts, and arbitrary error messages are excluded. These fields are diagnostic only; they do not change fallback ordering, public search responses, or trace-write settings. Older traces without these fields remain valid.

Trace persistence does not change ranking by itself. It is a review and eval layer for answering whether a miss came from intent parsing, retrieval, eligibility/window cuts, deterministic scoring, or reranking.

Privacy defaults are conservative:

- raw prompts are not stored in trace payloads;
- prompt-derived labels use hashes or counts;
- trace detail rows avoid private Plex/Seerr URLs and poster paths;
- review queue rows redact raw query text by default unless `MOODARR_REVIEW_CAPTURE_RAW_QUERIES=true` is explicitly enabled.

Exposure logging is intentionally narrow. `MOODRANK_EXPOSURE_LOGGING=server_returned` writes `server_returned` impressions for displayed results. The `client_visible` mode is reserved for a future real client beacon and does not currently fabricate visible-client events on the server.

The trace eval command is:

```bash
npm run eval:moodrank-traces -- --db-path /path/to/moodarr.sqlite --min-traces 1 --sample-traces 5
```

It checks trace schema shape, result provenance/score-trace presence, score consistency, known rejection reason taxonomy, rerank trace counts, and sampled privacy fields.

### 11. Feedback And Feel Signals

Source files: `src/server/recommendation/engine.ts`, `src/server/db/mediaRepository.ts`

Existing search feedback supports preferred examples, more-like, less-like, and hidden items for the next search. Durable preference weights are updated separately for `solo` and `group`. `maybeItemIds` are accepted and stored as recommendation feedback, but today they are not treated as a positive/negative ranking signal in the same way as preferred, more-like, less-like, or hidden items.

`feel_feedback_events` adds a more general signal layer used by web and iOS clients. Current actions include:

- `swipe_right`, `swipe_left`, `swipe_skip`;
- `more_like`, `less_like`, `right_mood`, `wrong_mood`;
- `pairwise_pick`;
- `open`, `expand`, `save`, `hide`;
- `request_preview`, `request_create`.

Every feel feedback event stores an action reliability class:

- `high`: `right_mood`, `wrong_mood`, `pairwise_pick`;
- `medium`: `swipe_right`, `swipe_left`, `save`, `hide`, `more_like`, `less_like`;
- `weak`: `request_create`;
- `diagnostic`: `open`, `expand`, `swipe_skip`, `request_preview`.

Only medium/high reliability actions can train Feel Profile terms. Weak and diagnostic actions are stored for diagnostics and future replay but cannot update term-profile weights. `request_create` can still update broad preference as a weak intent signal, but it does not directly teach mood-term meaning.

Each recommendation session records the active `profile_id` and `profile_version` at the time results were produced. Each feel feedback event records the resulting `profile_version` plus whether that event actually applied a profile update. Term-profile updates are capped to three applied updates for the same recommendation session and mood term, which limits damage from repeated same-slate taps or swipes.

User scope: authenticated Plex users use `solo:user:<user-id>` profiles, and recommendation sessions/feedback validate that user's ownership and slate membership. Admin-authenticated/no-user activity uses `solo:default`. Group context intentionally uses the shared `group:shared` profile, so group feedback can affect later group results for other users.

Profile learning uses action reliability weights: high reliability counts as `1.0`, medium as `0.55`, weak as `0.2`, and diagnostic as `0`. Pairwise picks count as positive evidence with contrastive negative feature deltas rather than as contradictory term sentiment.

Every tenth eligible medium/high reliability mood-term signal is marked as a local profile holdout. Holdout events are still stored and can update broad preference, but they do not update term-profile weights. This creates a small replay set for measuring whether profile learning would have helped.

Reason chips are normalized and stored with feedback events. Current negative reason chips include `too_scary`, `too_bleak`, `too_slow`, `too_silly`, `too_cute`, `too_sentimental`, `wrong_kind_of_weird`, and `not_available_enough`. For medium/high reliability mood feedback, known reason chips add targeted bounded feature deltas, such as moving a term away from `genre:horror` and `watch:high friction` for `too_scary`.

The web Finder result-card thumbs submit background `more_like` and `less_like` feel feedback. They reuse the existing UI controls and extract only a narrow recurring mood term from the latest query, not the raw prompt. External clients can submit swipe/pairwise feedback with the recommendation `sessionId` and idempotent `clientEventId`. Client retry queues and native distribution are maintained separately from the web/server beta contract.

### 12. Evals, Drift, And Diagnostics

Source files: `src/server/recommendation/evaluation.ts`, `src/server/recommendation/rankIndexEvaluation.ts`, `src/server/recommendation/profileJourneyEvaluation.ts`, `scripts/evaluate-recommendations.ts`, `scripts/evaluate-moodrank-independent.ts`, `scripts/evaluate-profile-journeys.ts`, `scripts/evaluate-profile-replay.ts`, `scripts/evaluate-moodrank-traces.ts`

Current evals report:

- pre-rerank recall;
- top-10 recall;
- top-3 hit rate;
- MRR;
- `NDCG@3`;
- hard constraint accuracy;
- availability accuracy;
- failure taxonomy counts.
- synthetic profile `PersonalizationLift@3`;
- generic vs personalized profile `NDCG@3`.
- profile term breakdowns for recurring ambiguous words.
- adversarial pass rate by priority and failure class.
- held-out profile replay wins/losses/ties.
- synthetic journey replay wins/losses/ties.
- stable journey replay losses.
- profile drift alert counts.
- v0.3-vs-v0.4 golden-suite comparison.
- v0.3-vs-v0.4 rank-index coverage cases for capped-candidate misses.
- opt-in trace persistence and privacy checks for traced recommendation sessions.
- frozen, local-only independent judgments with bootstrap confidence intervals, family coverage, pairwise preferences, constraint checks, source-tree identity, and a leakage guard.

The independent protocol is documented in [MoodRank Independent Evaluation Protocol](MOODRANK_EVALUATION_PROTOCOL.md). It opens the evaluation catalog read-only, blocks network access and provider calls, and keeps private cases, judgments, and full reports outside the repository.

Admin diagnostics report recommendation runs, recommendation profile snapshot versions, feature coverage, catalog source summaries, catalog rank/feature/mood readiness counts, catalog verification candidates, embedding coverage, preference weights, learned Feel Profile terms, reliability-weighted evidence, conflict scores, drift alerts, recent checkpoint timeline entries, replay storage counts, retention policy, action reliability counts, recent feel-signal events, applied profile-update flags, holdout flags, and feel-signal counts without secrets.

Admin diagnostics also include a derived `usageReadiness` summary for controlled local usage. It classifies the real signal loop as `cold_start`, `collecting`, `replay_ready`, or `review_needed` from real feel-signal totals, applied profile updates, holdouts, replay comparisons, drift alerts, profile versions, and recent activity. The first readiness target is intentionally conservative: at least 10 applied profile updates, at least 1 holdout, at least 1 replay comparison, and no active drift alerts.

Recommendation result rows store displayed candidate IDs, rank, score, score buckets, availability group, and feature version. Applied profile updates also write term checkpoints keyed by profile version. The admin Feel Profile export returns profile terms, preference weights, feedback summary, and recent replay slates without raw prompts, secrets, or private Plex/Seerr URLs.

Profile drift alerts are derived from learned terms with enough evidence and high conflict between positive and negative reliability-weighted feedback. The alert is a review signal, not an automatic reset. Admin rollback restores a single term/context from an earlier checkpoint as a new profile version and appends a new checkpoint, preserving old feedback events and checkpoint history.

Replay storage is compacted by bounded defaults: 180 days, 1,000 recommendation sessions, 5,000 feel feedback events, and 120 checkpoints per term. Compaction preserves current learned profile terms while pruning replay/session/event/checkpoint history.

The current profile stress suite uses a separate synthetic catalog in `src/server/recommendation/profileEvalFixtures.ts`. It covers 15 profile cases across four ambiguous terms: `cozy`, `dark`, `weird`, and `light`. The latest local run reported 12 wins, 0 losses, and 3 ties against the generic baseline, with profile `NDCG@3` moving from `0.5651` generic to `0.9188` personalized.

The current adversarial suite uses the same synthetic catalog plus adversarial-only fixtures. It covers 40 cases across negation, compound terms, comparative language, sparse metadata, context bleed, title leakage, availability override, diversity masking, and constraints. The latest local run reported a 7/7 P0 gate, overall adversarial pass rate `1.0`, P1 pass rate 20/20, and P2 pass rate 13/13. P0 cases are blocking; P1/P2 cases remain visible non-gating coverage for future robustness expansion.

The rank-index coverage suite uses large synthetic catalogs to compare MoodRank v0.3's capped retrieved-candidate scoring against MoodRank v0.4's broader rank-indexed candidate-window scoring. The latest local run covered 4 cases: runtime cap, animation negation, requestable-plus-runtime, and excluded-horror group-safety. In each case the expected target was outside the 500-item v0.3 candidate pool but inside the v0.4 selected window; v0.3 hit 0/4 and v0.4 hit 4/4.

The local profile replay command is `npm run eval:profile-replay`. It reads held-out feedback events, displayed slates, and profile checkpoints from the local DB, then compares the profile score at the held-out event's profile version against the next checkpoint for that term. It does not require raw prompts.

The synthetic profile journey command is `npm run eval:profile-journeys`. It creates in-memory recommendation sessions, applies structured feedback through the same repository path as real usage, forces replay holdouts, and checks that stable journeys have zero replay losses while intentionally conflicting journeys raise drift alerts. The current V2 follow-up suite covers 7 journeys, 89 feedback steps, 7 holdouts, and 7 replay comparisons. It includes stable profile learning, a weak-action barrage that must not create term-profile learning, pairwise-pick contrast learning, solo/group context isolation for the same term, and one intentional conflicting-drift journey.

External mood/tag sources are treated as optional local eval or metadata references, not production truth. MovieLens Tag Genome and NRC VAD are local-only research/eval references due to non-commercial/no-redistribution terms. Wikidata is the safest production enrichment candidate for structured facts because its structured data is CC0. The optional `npm run validate:movielens-tag-genome -- --dir /path/to/ml-25m --threshold 0.7` command reads ignored local MovieLens CSV files and emits aggregate mapping coverage without writing to the app DB or creating derived committed data. See [2026-06-17 External Mood Seed Assessment](research/2026-06-17-external-mood-seed-assessment.md).

Current implementation note: `catalog_source_records`, `catalog_rank_signals`, and `catalog_sync_runs` provide the first local spine for Wikidata-first catalog ingestion. `src/server/catalog/wikidataCatalogImporter.ts` maps normalized Wikidata JSON/JSONL into those tables. `npm run eval:catalog-readiness -- --min-ready <n>` reports whether an imported local catalog has enough rank/feature/mood-indexed rows for search testing. Catalog tables are provenance and indexing support tables, not a new source of availability truth.

For a simplified visual explanation of the complete system, see [Mood/Feel Profile System Map](MOOD_FEEL_SYSTEM_VISUAL.html). For the saved GPT Pro review and incorporation assessment, see [Moodarr Research Records](research/README.md). For the current implementation goal, see [Mood/Feel Controlled Usage Goal](MOOD_FEEL_CONTROLLED_USAGE_GOAL.md).

## Update Contract

When changing recommendation behavior, update this file if any of these change:

- a pipeline stage is added, removed, or reordered;
- a score bucket changes meaning;
- a feedback signal starts or stops affecting ranking;
- a new table becomes part of recommendation state;
- eval metrics or acceptance thresholds change;
- AI becomes responsible for a new decision boundary.

Every algorithm PR should still include the reporting standard from [MoodRank V3 Algorithm And Benchmark](MOODRANK_V3_ALGORITHM.md): engine version, changed stages, eval command, baseline result, new result, failures added/resolved, latency impact, fallback behavior, and privacy/security notes.

## Research Anchors

- Google recommendation systems overview: <https://developers.google.com/machine-learning/recommendation/overview/types>
- YouTube DNN recommendations: <https://research.google.com/pubs/archive/45530.pdf>
- Netflix foundation model for personalization: <https://netflixtechblog.com/foundation-model-for-personalized-recommendation-1a0bd8e02d39>
- MovieLens Tag Genome: <https://grouplens.org/datasets/movielens/tag-genome/>
- Collaborative filtering for implicit feedback datasets: <https://yifanhu.net/PUB/cf.pdf>


### September 2026 correctness corrections

Feature version `moodrank-v0.4-features-v4` and fingerprint rules `fingerprint-rules-v3` use boundary-aware, occurrence-level positive descriptive cues. Titles and people remain identity-searchable; they are not input to derived affect labels or summary-only fingerprint rules. Existing genre and classification priors remain separate follow-up calibration work.

Documentary scoring distinguishes a requested true-crime subject from explicit subject/intensity exclusions. Adult classification alone is not proof of heavy nonfiction; generic accessibility mismatches are soft penalties. Explicit quiet plus meditative/slow-burn/complex intent does not receive the generic quiet attention penalty; unwanted loudness remains a separate conflict.

Unscoped TV runtime no longer establishes whole-series commitment in feature/fingerprint generation, broad and term-profile keys, generic friction, diversity or arc explanations. Legacy runtime filters and explicit single-episode handling are unchanged. Historical series-runtime weights/checkpoints are retained but those keys are not emitted for new or active item features. No ambiguous runtime is silently relabelled as a verified episode or series total.

Existing installations require a stopped-service, full feature/fingerprint refresh using `backfill:features:bulk`; do not use the skip-fingerprint repair path for this version change. See [correctness upgrade notes](MOODRANK_CORRECTNESS_UPGRADE.md). Independent effectiveness and release evidence remain required.

### Controlled independent semantic-discovery arm

An optional source-only evaluation seam can inject a validated offline exact semantic index into `RecommendationEngine` or retrieval options. It discovers query/example neighbours before the existing candidate cap, independently of the lexical/mood/popularity window, with bounded source fusion, current input-hash and eligibility rechecks, cancellation/fallback and distinct provenance. Normal application callers do not inject it, so it is disabled by default. The active experimental arm is identified by the engine suffix `+local-semantic-discovery-v1`; model resources and independent relevance evidence are not supplied or implied. See [independent retrieval experiment](MOODRANK_INDEPENDENT_RETRIEVAL_EXPERIMENT.md) for activation boundaries, containment limits and remaining work.

### Controlled shared-intent and ranking ablations

An optional tenth engine constructor argument selects five independent source-only experiments: shared signed viewing intent, normalised example feedback, a total learned-personalisation budget, experiential diversity and contribution-based explanations. No ordinary caller enables them. They are separately versioned by `+intent-ranking-v1-<mask>` and preserve original hard-filter authority and optional/off-by-default trace persistence. Initial visible-fixture ablations include regressions, so promotion is not approved. See [experiment contract](MOODRANK_INTENT_RANKING_EXPERIMENT.md) for exact semantics, controls, evidence limitations and the reproducible seven-arm diagnostic runner.

### v0.5.3 follow-through and review candidate

Direct description-backed prohibitions now survive final scoring; content cues correctly recognise bounded non-/free and comparative negation. Features advance to v5 and fingerprint rules to v4. Shared intent v2 preserves affirmative surface/context, does not invent coping goals, handles denied first-person states, and distinguishes degree-derived genre preferences from strict/UI exclusions. Its mood fallback uses the same signed projection. The independent review candidate (source-only mask 59) uses audit-only total personalisation measurement instead of the regressing fixed-eight cap; existing callers activate neither ranking nor semantic experiments. A real loopback-only, pinned-model Ollama adapter and an explicit cold-catalogue index-preparation command are available for controlled operator evaluation. The independent evaluator supports a named review arm and an optional strictly hash-bound precomputed semantic bundle without calling that adapter or weakening its read-only/no-network policy. See [engineering follow-through](MOODRANK_COMPLETION_2026_09.md).
