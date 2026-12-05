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
- `historical_motor_entries`: approximately 297,866 rows, currently one distinct `user_id`.
- `historical_racer_entries`: 312,520 rows, currently one distinct `user_id`.
- `race_payout_results`: 52,084 rows, currently one distinct `user_id`.
- `racer_master`: 1,662 rows, currently one distinct `user_id`.
- Several existing public-oriented tables already have no `user_id`, including `historical_weather_entries`, `official_venue_status`, `race_odds_cache`, `official_series_score_snapshots`, `motor_maintenance_source_events`, `race_pattern_training_samples`, and `venue_original_exhibition_capabilities`.
- Private analysis/operation tables include `race_prediction_trials`, `race_pattern_trials`, `prediction_method_trials`, `suijin_shadow_prediction_trials`, `auto_prediction_jobs`, `race_odds_snapshots`, and `race_records` / `race_entries`. These must not be indiscriminately globalized.
- RLS policies on several historical tables currently restrict reads and writes to `auth.uid() = user_id`.
- `private.is_suijin_admin()` exists and checks `public.suijin_admins`.
- Active Supabase cron jobs invoke result, exhibition, weather, venue-status, official-series, motor-maintenance, enqueue, and worker functions. Their current behavior and schedules must be preserved unless deliberately changed after verification.
- The deployed `suijin-daily-worker` contains a fixed `USER_ID` and writes prediction/verification data under that account. This is a critical coupling to remove from public-data ingestion while retaining admin analysis.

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
