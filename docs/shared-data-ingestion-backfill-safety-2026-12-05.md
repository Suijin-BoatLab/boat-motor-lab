# Shared data migration: ingestion and backfill safety design (2026-12-05)

## Status and safety boundary

- Target branch: `migration/shared-data-foundation`.
- This document is a design and implementation checklist only.
- The only available Supabase project is the live production project. No isolated staging project is available.
- No production DDL, DML/backfill, RLS change, Edge Function deployment, cron edit, or application read-path switch is authorized or performed by this work.
- Do not run any SQL in this document against production.
- The existing app and account-scoped tables remain the source of truth until a separately approved staging comparison proves parity.

## Newly reviewed Edge Function dependencies

The following live function sources were inspected read-only on 2026-12-05. Versions below are the versions returned by Supabase at inspection time.

| Function | Version | Current behavior / migration constraint |
|---|---:|---|
| `backfill-race-history` | 3 | Cron-token protected; chooses a single `historical_motor_entries.user_id` owner; writes payout results and racer results into user-scoped tables and enriches matching motor rows. Must be split into canonical official facts plus a separate legacy enrichment adapter. Preserve source parsing and fields. |
| `backfill-weather-history` | 2 | Cron-token protected; writes `historical_weather_entries`, which is already shared and keyed by date/venue/race. Not part of the four-table account-to-shared copy. Preserve its current independent pipeline. |
| `import-motor-history-day` | 4 | JWT-authenticated; writes per-user `historical_motor_daily` aggregates. It derives motor-level daily stats from race/preview/result payloads. This is not equivalent to the lane-level canonical table and must remain account-scoped until its exact consumers and reproducibility are verified. |
| `import-racer-history-public` | 1 | JWT-authenticated; writes `historical_racer_entries` with caller `user_id`. Canonical ingestion must use a trusted server boundary; never accept a client-supplied owner ID. |
| `import-racer-history-db` | 4 | JWT-authenticated; writes caller-scoped racer results in batches of 300. Preserve its parsing and field mapping when creating a canonical writer. |
| `sync-race-results` | 14 | JWT-authenticated; writes caller-scoped `race_payout_results`. It supplements race times from BOATCAST and carries forward previously stored race times from old result JSON. That carry-forward behavior must be retained in any replacement. |
| `auto-collect-original-exhibition` | 4 | Cron-token protected; chooses an owner user from motor history, updates legacy motor rows, and records per-user collection checks. New shared writes need a separate shared collection-status record; do not repurpose or erase historical per-user checks. |
| `backfill-original-exhibition` | 3 | Cron-token protected; chooses an owner user, retrieves BOATCAST metrics, writes six lane rows into legacy motor history and per-user checks. Preserve metric support rules, including venue-specific unsupported cases. |
| `sync-racer-profiles` | 4 | JWT-authenticated and uses service role internally, but selects/updates `racer_master` filtered by caller user ID. A shared profile writer requires server-side authorization and a dedicated shared table; do not remove the caller filter in place. |
| `import-motor-history-range` | 9 | JWT-authenticated; writes caller-scoped lane-level `historical_motor_entries` and `historical_motor_daily`. A canonical shared ingestion path must be separate from the user-triggered private workflow. |

## Canonical facts versus account-specific facts

### Candidate canonical shared facts
- Lane-level historical motor/race observations.
- Lane-level historical racer/race results.
- Official race payout/result facts.
- Racer identity/profile facts.

### Keep account-scoped
- `historical_motor_daily` until it is proven to be a fully reproducible aggregate.
- `original_exhibition_collection_checks` legacy history; add a separate shared status table only after its semantics are defined.
- `racer_f_incidents` and any F-incident enrichment/period/shobugake/source snapshots.
- Prediction queues, predictions, shadow predictions, backtests, verification, odds snapshots where tied to user workflows, preferences, favorites, notes, points, purchases, and user-specific outcomes.
- `race_records` and `race_entries` until official versus account-specific fields are separated.
- Any table with mixed ownership or unresolved trigger/function dependencies.

## Trigger constraints

Two existing trigger families are especially important:

1. `sync_racer_master_from_source()` expects `NEW.user_id` and updates the legacy `racer_master` by `(user_id, racer_registration_no)`. Do not attach this trigger to canonical shared tables.
2. `sync_historical_f_incident()` derives user-scoped F-incident rows from legacy racer history and expects `NEW.user_id`. Do not attach it to canonical shared racer history and do not make F-incident data public as a side effect.

Keep both legacy trigger families unchanged during the first migration phase.

## Safe staging backfill procedure

The process must be restartable, bounded, and independently reconcilable. It must never update or delete the source rows.

### Phase A — staging preparation
1. Provision a genuinely separate staging Supabase project only after the owner explicitly approves its cost and organization placement.
2. Apply the reviewed additive schema draft only to staging.
3. Create a staging-only migration ledger with one row per source table and date/key range. Track: source table, source owner ID (restricted to staging operator access), lower/upper key, status, started/finished timestamps, source row count, inserted count, updated count, conflict count, error text, and a deterministic batch checksum.
4. Validate RLS and grants: authenticated users can read only; browser clients cannot insert/update/delete; server ingestion uses a privileged server-side credential.

### Phase B — source snapshot and deterministic batches
1. Take a read-only snapshot of source row counts, minimum/maximum dates, distinct natural keys, null distributions, and per-day/per-venue counts.
2. Use deterministic keyset batches, not OFFSET pagination. Preferred range is `race_date` plus `(venue_code, race_no, lane)`; keep each transaction small and record its completed key range.
3. Read source rows from the existing account-scoped table; exclude `user_id` from the canonical target. Do not assume that a future second user can be ignored: record the source owner and reconcile cross-owner duplicates before any copy.
4. For every canonical natural key, compare all mapped factual columns before upsert:
   - identical payload: count as already matched;
   - target absent: insert;
   - target present but different: record a conflict with both source/target fingerprints and stop that batch for review; do not silently overwrite.
5. Preserve original source name, source data, and import timestamps where semantically valid. Do not manufacture timestamps or replace non-null factual values with null.
6. Resume only from a successfully committed ledger checkpoint. Re-running a completed batch must be idempotent.

### Phase C — reconciliation gates
A batch and then the full table can pass only when all checks are satisfied:
- source row count equals target row count for the exact migrated scope;
- distinct natural-key count matches and duplicate natural keys are zero;
- no unresolved natural-key collisions across different source owners;
- per-date and per-venue counts match;
- mapped column null counts match;
- all mapped values compare equal (or have an explicitly reviewed deterministic normalization);
- sampled row hashes match across the entire date range, including boundary batches;
- trigger side effects are absent on canonical tables;
- RLS tests prove anonymous users cannot read and authenticated users can read but cannot write;
- the application read adapter returns the same factual values as the legacy source for a representative set of motor, racer, result, and prediction screens.

No production switch is permitted if any gate fails.

### Phase D — dual-read observation and rollback
1. Add a feature flag defaulting OFF. Do not change the existing default read path.
2. In staging only, compare legacy and canonical reads without changing displayed values. Log mismatches without exposing private user data.
3. Exercise historical screens, current race cards, results/odds presentation, motor trend calculations, racer profiles, and the prediction/verification flows.
4. Keep the legacy tables and their triggers intact. Rollback means turning the flag OFF; no destructive reverse migration is needed.
5. Production rollout, if ever approved, is a separate change with a maintenance window, verified backup, explicit approval, and a tested rollback.

## Known schema review items before staging

- The draft canonical motor table currently has a required `motor_number`; confirm that every legitimate historical source row has a valid motor number or relax the target constraint before copying.
- Confirm all source fields that must be preserved, including any timing/flag variants and source metadata, against the actual live schema and consumers.
- Racer history grade/title/subtitle fields need explicit type and nullability mapping.
- Payout result status, decision parsing status, race-time details inside JSON, and carry-forward behavior need parity tests.
- Racer master profile fields and update precedence need a deterministic merge rule; never let an older partial profile erase a newer complete profile.
- Decide whether the shared motor history target includes rows that lack a motor number but still contain racer/result facts; do not drop such rows silently.
- Define the shared original-exhibition collection status separately from private collection history.

## Explicit non-actions

This phase does not:
- apply schema or backfill to production;
- change cron schedules;
- deploy or edit active Edge Functions;
- attach/detach triggers;
- change the app's production branch or deployed UI;
- alter prediction, odds, or verification logic;
- delete or rewrite any existing records.
