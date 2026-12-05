# SUIJIN CENTRAL — Shared Data Migration Plan

## Status
- Planning / inventory phase only.
- This branch is based on `fix/start-rank-ties` so the latest verified result-odds display fix is retained.
- No production database schema, data, RLS policy, Edge Function, cron job, or public deployment has been changed by this plan.
- Existing tables and user-scoped records must remain intact throughout migration.

## Goals
1. Collect public boat-racing data once in the backend and make the same canonical data available to every authenticated app user.
2. Keep personal data private and scoped to the owning account.
3. Preserve the administrator's current analysis, prediction, pattern testing, backtesting, and collection-monitoring capabilities.
4. Make ingestion independent of whether any particular user is logged in or has the app open.
5. Prevent regressions by using additive schema changes, parity checks, staged read cutover, and a rollback path.

## Current inventory findings
Observed in the connected Supabase project:
- `historical_motor_entries`: 297,866 rows, one distinct `user_id`; no duplicate `(race_date, venue_code, race_no, lane)` business keys.
- `historical_racer_entries`: 312,562 rows, one distinct `user_id`; no duplicate `(race_date, venue_code, race_no, lane)` business keys.
- `race_payout_results`: 52,091 rows, one distinct `user_id`; no duplicate `(race_date, venue_code, race_no)` business keys.
- `racer_master`: 1,662 rows, one distinct `user_id`; no duplicate racer registration numbers.
- Several existing public-oriented tables already have no `user_id`, including `historical_weather_entries`, `official_venue_status`, `race_odds_cache`, `official_series_score_snapshots`, `motor_maintenance_source_events`, `race_pattern_training_samples`, and `venue_original_exhibition_capabilities`.
- Private analysis/operation tables include `race_prediction_trials`, `race_pattern_trials`, `prediction_method_trials`, `suijin_shadow_prediction_trials`, `auto_prediction_jobs`, `race_odds_snapshots`, and `race_records` / `race_entries`. These must not be indiscriminately globalized.
- RLS policies on several historical tables currently restrict reads and writes to `auth.uid() = user_id`.
- `private.is_suijin_admin()` exists and checks `public.suijin_admins`.
- Active Supabase cron jobs invoke result, exhibition, weather, venue-status, official-series, motor-maintenance, enqueue, and worker functions. Their current behavior and schedules must be preserved unless deliberately changed after verification.
- The deployed `suijin-daily-worker` contains a fixed account ID and scopes its queue, history reads, predictions, and shadow trials to that account. This worker is an admin prediction workflow, not a shared-data collector; its ownership model must be separated from canonical ingestion rather than blindly made public.
- `auto-collect-original-exhibition` also discovers the owner by selecting the most-populated `historical_motor_entries.user_id`, then updates historical motor rows and collection-check rows under that owner. It must be redirected to canonical shared records as part of the ingestion cutover.
- `racer_master` currently has a composite primary key `(user_id, racer_registration_no)`, so moving it to shared ownership requires a new canonical key and a reviewed upsert path.
- Historical motor/racer unique constraints currently include `user_id`; their natural race-entry keys are already unique within the present single-owner dataset. `race_payout_results` likewise has a user-scoped unique race key.
- Several source domains are already shared (without `user_id`) and have unique keys such as `(race_date, venue_code, race_no)` for weather and official status, and `(race_date, venue_code, race_no, odds_type)` for odds cache.

## Target data boundaries

### Shared canonical public data
Candidate domains:
- racer master/profile
- historical racer entries and derived racer form
- historical motor entries and daily motor summaries
- original exhibition / straight / turn / lap metrics
- official race results and payouts
- odds snapshots/cache where legally and technically appropriate
- weather, water, venue status, equipment generations, maintenance source facts

Shared data should have canonical uniqueness keys independent of user identity, e.g. race date + venue + race + lane / racer / motor as appropriate. The exact key must be validated against source semantics before migration. Track source, fetched time, update time, and data quality/status.

### User-private data
Keep user scoped:
- each user's prediction history and saved tickets
- personal purchase/budget history and point ledger
- favorites, preferences, notification settings
- personal notes and custom selections
- user-specific prediction views/history where the product requires individual ownership

### Administrator-only capabilities
Retain server-enforced admin access using the existing admin identity mechanism or a hardened equivalent:
- full shared-data inspection and collection health
- all-venue analysis and motor/racer trend analysis
- prediction engine controls and shadow tests
- A/B4/B1 and saved-pattern verification
- backtests, payout/return-rate analytics, and data repair/retry tools
- job queue and collection monitoring

Do not rely only on hiding admin UI elements. Enforce authorization in database policies and server functions.

## Migration strategy — additive and reversible
1. Freeze an inventory of schemas, primary/unique keys, foreign keys, indexes, RLS policies, views, RPCs, Edge Functions, cron schedules, and app query/write call sites.
2. Record row counts, distinct race keys, duplicate keys, date ranges, source coverage, and per-user ownership. Export/backup before bulk movement.
3. Create new shared canonical tables (or carefully designed shared views where suitable) without altering or deleting current tables.
4. Add service-role-only ingestion writes and authenticated read-only policies for shared public facts. No client write access to canonical shared data.
5. Backfill existing public facts with deterministic deduplication and source precedence. Keep source rows untouched. Record rejected/conflicting rows for review.
6. Compare counts and sampled records between old and new data, including all six lanes, race results, payout values, original exhibition exceptions, and known venue source limitations.
7. Update ingestion Edge Functions to write once to shared tables, with idempotent upserts and per-source job logs. Preserve current cron cadence and token verification.
8. Update app/admin reads behind a feature flag or staged compatibility layer. Keep old reads available during parity testing.
9. Verify admin analyses and predictions against the previous outputs, and test with a second non-admin account to confirm common reads work while private data remains isolated.
10. Only after sign-off, switch default reads to shared data. Keep old tables read-only for a defined rollback window; do not drop or truncate them as part of initial cutover.

## Critical safeguards
- Never copy prediction/trial records into shared public data merely because they contain race information; those are experiment/user records.
- Never replace all `user_id` policies with public access.
- Never let authenticated clients insert/update/delete shared canonical facts.
- Do not change live cron schedules until each replacement function is deployed and verified.
- Avoid running large backfills in one transaction; use bounded batches with checkpoints and resumability.
- Preserve existing pattern definitions, engine versions, bet combinations, score snapshots, and verification history.
- Ensure public data collection is not gated by the current fixed admin `USER_ID`.
- Test with a non-admin user before production release.

## Rollback
- Before read cutover: disable new ingestion route and leave the original tables/functions active.
- After read cutover: flip the read feature flag back to the old tables while preserving new shared tables for diagnosis.
- Never delete old data during initial migration. Schema cleanup is a separate, explicitly approved later project.

## Acceptance criteria
- Two different user accounts see identical current shared racer/motor/race-result facts.
- Neither account can read the other's private prediction, purchase, points, favorites, or notes.
- Admin can still run every existing analysis and verification workflow.
- One scheduled ingestion updates the shared record once, not once per user.
- Re-running a collection job is idempotent and does not create duplicate race facts.
- Data freshness, failed jobs, source coverage, and retry status are visible to admin.
- Existing public app behavior and the latest result/odds display remain intact.

## Detailed audit — 2026-12-05

### Verified canonical-key checks
Read-only SQL checks returned:
| Dataset | Rows | Distinct owners | Duplicate natural keys |
|---|---:|---:|---:|
| historical motor entries | 297,866 | 1 | 0 |
| historical racer entries | 312,562 | 1 | 0 |
| payout results | 52,091 | 1 | 0 |
| racer master | 1,662 | 1 | 0 |

These checks support an additive backfill using the candidate natural keys, but do not by themselves prove source completeness or resolve conflicting values across different source feeds.

### Important ingestion dependencies
- The original-exhibition collector currently locates the owner row dynamically from the largest owner partition and writes updates to the owner-scoped motor history. A shared-data migration must change both the target table and the collection-check ownership model.
- The daily prediction worker is intentionally account-scoped for jobs, predictions, and A/B shadow trials. It must remain an admin workflow; do not convert its private trial tables into public shared tables.
- Racer profile synchronization currently reads and updates `racer_master` using the authenticated caller's ID. It needs a privileged, admin-only shared profile sync path, while keeping any user-triggered profile refresh path safe until app reads have migrated.
- Existing scheduled jobs are active for result, exhibition, weather, venue status, series score, maintenance, daily enqueue/worker, and verification. Keep their schedules untouched during the first migration phases.

### Migration design decision
Do not alter the existing historical tables in place in the first cutover. Create new canonical shared tables with explicit natural-key constraints, service-role-only writes, authenticated read-only access, and source metadata. Backfill in resumable batches, compare old/new rows and key fields, then switch application reads behind a reversible compatibility layer. Leave the old owner-scoped tables intact and read-only through the rollback period.

### Environment limitation
The connected Supabase project is the live project currently inspected. No separate staging Supabase project has been confirmed. Therefore SQL migrations and Edge Function replacements must be authored and reviewed on this Git branch first; do not apply DDL, deploy functions, or modify live cron jobs until an isolated staging project is available or a separately approved controlled test plan is established.
