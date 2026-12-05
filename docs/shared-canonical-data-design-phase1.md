# Shared canonical data design — phase 1 proposal

Date: 2026-12-05
Branch: migration/shared-data-foundation
Status: DESIGN ONLY — not executable against production

## Non-negotiable safety boundary

- Existing tables and app queries remain untouched.
- No production DDL, data writes, RLS changes, function deployments, cron changes, or frontend read switch.
- New objects will be additive and separately named.
- Any production transition requires a separate staging environment, parity evidence, and explicit approval.
- All shared-table writes must be server-side using a privileged service role or tightly scoped server database connection. Authenticated clients receive read-only access only.

## Proposed canonical domains

### A. Shared motor/race-entry facts
Proposed table: `shared_historical_motor_entries`

Natural identity: (race_date, venue_code, race_no, lane).

Preserve all factual columns from the existing `historical_motor_entries` table except the account ownership field:
- venue/race/lane identity
- racer identity and class
- motor/boat number
- exhibition, lap, half-lap, straight, turn timing
- exhibition ST and actual ST raw values, numeric values and F flags
- finish rank and actual course
- source_name, source_data, imported_at, created_at

Do not make `user_id` part of the canonical key. Do not copy arbitrary owner IDs into the shared table.

The existing account-scoped `historical_motor_entries` remains in place as the compatibility layer until the app and derived triggers have been separately migrated and verified.

### B. Shared racer race-history facts
Proposed table: `shared_historical_racer_entries`

Natural identity: (race_date, venue_code, race_no, lane).

Preserve factual fields including racer registration number, actual course, finish rank, actual ST raw/numeric/F status, decision method, grade/title metadata and source provenance. Omit account ownership from the canonical table.

F incident records are NOT folded into this table. Existing user-scoped F incident tables and snapshots remain private/account-scoped until a separate derived-data design is validated.

### C. Shared official payout/result facts
Proposed table: `shared_race_payout_results`

Natural identity: (race_date, venue_code, race_no).

Preserve official result fields, payout/combination, source_data, result status, decision method, winning racer/course, parsing state and timestamps. No account owner column.

Personal prediction records, purchases, verification outcomes, odds snapshots and betting selections remain private and are never moved into this table.

### D. Shared racer master
Proposed table: `shared_racer_master`

Natural identity: racer_registration_no.

Preserve public/profile attributes: name, class, branch, first/last seen, source_count, profile_data, registration term, hometown, birth date, gender, height, weight, blood type, profile source and profile checked timestamp.

The current `racer_master` remains untouched. Its existing trigger and user-scoped primary key are not repurposed.

## Additional derived and collector data

- `historical_motor_daily` is currently account-scoped JSON aggregation. Do not migrate it blindly. Decide whether it can be recomputed from canonical lane facts or needs a separate shared aggregate after comparing all consumers.
- `original_exhibition_collection_checks` currently uses user_id in its identity. A future shared collection status should be separately keyed by (race_date, venue_code, race_no), but only after collector behavior and app reads are fully mapped.
- `venue_original_exhibition_capabilities` is already a shared read-only reference table; retain its current semantics.
- `historical_weather_entries`, official venue status, odds cache, official series score snapshots, maintenance source events and other existing shared factual tables should remain separate domains.

## Trigger and F-information compatibility

Current triggers are bound to account-scoped source tables:
- `sync_racer_master_from_source()` upserts `racer_master` with user_id.
- `sync_historical_f_incident()` creates/deletes account-scoped `racer_f_incidents`.

Do not attach these triggers to the new shared tables. Instead:
1. shared racer master updates through a dedicated privileged collector/import path;
2. shared racer history remains factual only;
3. account-scoped F records continue to use the existing account-scoped path until a tested compatibility process exists.

## Ingestion strategy

1. Build the four canonical tables as additive schema in a future isolated staging database.
2. Add constraints and indexes on the natural keys; add source/provenance columns only where needed and preserve source_data.
3. Enable RLS with authenticated SELECT only; revoke INSERT/UPDATE/DELETE from authenticated and anon. Keep writes on privileged server-only paths.
4. Implement idempotent server-side writers for each official collector, preserving source parsing and retry semantics.
5. Backfill historical data in bounded, resumable batches. For rows duplicated across current user-scoped stores, compare factual columns and source provenance; do not silently pick an arbitrary winner when values conflict.
6. Produce key-count and field-level parity reports by date/venue, including conflict counts and unresolved rows.
7. Add a frontend compatibility reader behind a feature flag default OFF. Keep the existing user-scoped read path as fallback.
8. Test read parity and all app screens in staging before considering any production cutover.

## Explicitly excluded from phase 1

- Prediction, shadow prediction, auto queue, odds snapshots, backtests, verification and user purchase records.
- User preferences, favorites, notes, points and account-specific records.
- F incident/enriched/period summaries and source snapshots.
- Race records/entries until their mixed official-vs-account-specific semantics are split.
- Cron schedule changes and automatic production backfill.

## Current blocker

Only one Supabase project is currently available and it is the live production project. Therefore this design is not to be applied there. A separate staging database/project or another isolated test target is required before DDL and data backfill can be executed safely.
