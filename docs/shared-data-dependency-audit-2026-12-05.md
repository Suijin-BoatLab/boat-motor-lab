# Shared data migration — dependency audit (read-only)

Date: 2026-12-05
Branch: migration/shared-data-foundation

## Scope and safety

This document records read-only observations from the current production Supabase project. No schema, data, RLS, trigger, Edge Function, cron, or application changes were made to the production project.

The migration branch remains isolated. No production cutover is authorized by this document.

## Confirmed table structure

### historical_motor_entries
- Columns include: id, user_id, race_date, venue_code, venue_name, race_no, lane, racer/motor identifiers, exhibition/lap/straight/turn/half-lap timing, exhibition and actual ST raw/numeric/F flags, finish_rank, actual_course, source_name, source_data, imported_at, created_at.
- Primary key: id.
- Unique key: (user_id, race_date, venue_code, race_no, lane).
- user_id references auth.users(id) ON DELETE CASCADE.
- Authenticated policies currently allow owner-scoped SELECT/INSERT/UPDATE/DELETE.

### historical_racer_entries
- Columns include: id, user_id, race_date, venue_code, venue_name, race_no, lane, racer name/registration, actual_course, finish_rank, actual ST raw/numeric/F flag, decision_method, source metadata, timestamps, grade_number, race_title, race_subtitle.
- Primary key: id.
- Unique key: (user_id, race_date, venue_code, race_no, lane).
- user_id references auth.users(id) ON DELETE CASCADE.
- Authenticated policy currently grants owner-scoped ALL operations.

### race_payout_results
- Includes race identity, result combination, payout, popularity, result status, source metadata, fetch/update timestamps, decision method, winning racer/course and decision parse state.
- Primary key: id.
- Unique key: (user_id, race_date, venue_code, race_no).
- user_id references auth.users(id) ON DELETE CASCADE.
- Authenticated policies currently allow owner-scoped SELECT/INSERT/UPDATE.

### racer_master
- Primary key: (user_id, racer_registration_no).
- Includes racer name/class/branch, first/last seen dates, source_count, profile_data, registration term, hometown, birth date, gender, height, weight, blood type, profile source and checked timestamp.
- user_id references auth.users(id) ON DELETE CASCADE.
- Authenticated policies currently allow owner-scoped SELECT/INSERT/UPDATE/DELETE.

## Critical trigger dependencies

Two existing trigger functions make a direct table conversion unsafe:

1. `sync_racer_master_from_source()`
   - Runs after INSERT/UPDATE on historical_motor_entries and historical_racer_entries (and also references race_entries in its function body).
   - Reads NEW.user_id and updates racer_master using (user_id, racer_registration_no).
   - A new shared source row has no legitimate per-user owner. Reusing an arbitrary user's ID would preserve the current architectural flaw and can distort personal master data.
   - The shared migration must replace this implicit ownership coupling with an explicit shared racer profile pipeline, while leaving the current triggers and tables untouched until a separately tested transition.

2. `sync_historical_f_incident()`
   - Runs after INSERT/UPDATE on historical_racer_entries.
   - Creates/deletes racer_f_incidents using NEW.user_id and a unique key containing user_id.
   - F incidents and related enriched/period/shobugake views are user-scoped today. A global shared history table must not silently make F incidents public or erase account-specific derived records.
   - Required design: shared raw race facts remain shared; per-user F incident/derived records are generated or synchronized under an explicit user-scoped compatibility process.

No foreign keys from other tables to these four candidate tables were found in the reverse-FK audit. This does not remove the trigger/function dependencies above.

## Edge Function findings

### auto-sync-race-results (ACTIVE, version 27)
- Authenticates using the existing cron secret.
- Selects an owner from race_payout_results, falling back to race_records.
- Writes official race results into race_payout_results using that owner and the unique key (user_id, race_date, venue_code, race_no).
- This is a shared official data feed currently stored under one account's ownership. It must be refactored to write canonical shared official result facts first. Any legacy user-scoped copy/read compatibility must be deliberate and separately tested.
- Preserve its result parsing, race-time carry-forward behavior, payout fields, and schedule semantics during any future rewrite.

### import-motor-history-range (ACTIVE, version 9)
- Authenticates the caller and writes historical_motor_entries with auth.user.id.
- Also writes historical_motor_daily using the same account scope.
- Upserts lane history in batches of 400 using the current user-scoped unique key.
- It is a user-invoked importer; future shared ingestion should be separated from personal invocation/authorization rather than simply removing user filters.

### auto-collect-original-exhibition
- Prior audit found it selects a user_id owner and writes original exhibition data into historical_motor_entries and collection-check rows under that owner.
- It must be coordinated with a shared canonical history pipeline; do not patch this function in isolation.

### import-racer-history-db / import-racer-history-csv / backfill-racer-f-history / sync-racer-profiles
- These functions require individual review before any shared-write transition.
- In particular, sync-racer-profiles currently authenticates the caller and reads/writes racer_master with that caller's user_id; it cannot be changed to global shared writes without a privileged server-side boundary and explicit shared profile RLS.

### Intentionally private prediction operations
- suijin-daily-worker and prediction queue/verification flows are account-scoped and must remain private.
- Do not convert prediction trials, auto-prediction jobs, shadow predictions, odds snapshots, user preferences, favorites, notes, points, or purchases into shared tables as part of this migration.

## Migration implications

1. Do not rename, drop, truncate, or alter the four existing tables in place.
2. Build additive canonical shared tables separately, with service-role-only writes and authenticated read-only access, after all source functions and data semantics have been reviewed.
3. Treat official payout/result facts and user-specific prediction/verification records as separate domains.
4. Keep shared raw racer history separate from user-scoped F incident derivations.
5. Backfill in resumable batches with checkpoints and row/key/value parity reports.
6. Keep the new read path behind a feature flag defaulting OFF until staging parity checks pass.
7. No production DDL, data backfill, Edge Function deployment, RLS changes, cron changes, or frontend read-path switch until a separate staging environment is available and tested.

## Next review items

- Complete source review for remaining result, racer-history, original-exhibition, and profile functions.
- Inspect all migration SQL for current trigger/index/policy definitions and ensure the new schema can coexist.
- Obtain a staging database/project or another isolated test target before executing any DDL or backfill.
