# Shared canonical data — index, security, and reconciliation notes

Date: 2026-12-05
Branch: migration/shared-data-foundation
Status: planning notes only; no production changes

## Index plan for the additive shared tables

Use natural-key uniqueness without user_id:

- shared_historical_motor_entries: UNIQUE (race_date, venue_code, race_no, lane)
  - lookup index (venue_code, motor_number, race_date DESC)
  - racer history index (racer_registration_no, race_date DESC)
  - race view index (race_date, venue_code, race_no)
  - backtest covering indexes should be justified by actual query plans after staging load, not copied blindly.

- shared_historical_racer_entries: UNIQUE (race_date, venue_code, race_no, lane)
  - racer/date index (racer_registration_no, race_date DESC)
  - venue/course/date index (venue_code, actual_course, race_date DESC)
  - grade/racer/date index (racer_registration_no, grade_number, race_date DESC) if query plans show value.

- shared_race_payout_results: UNIQUE (race_date, venue_code, race_no)
  - date/venue/race index (race_date DESC, venue_code, race_no)
  - decision lookup index (race_date, winning_racer_registration_no) WHERE decision_method IS NOT NULL.

- shared_racer_master: PRIMARY KEY (racer_registration_no)
  - indexes on racer_name, racer_class, branch, registration_term as required by app queries.

All index definitions are proposals. Validate query plans and load cost in staging before finalizing.

## Security design

- Enable RLS on all shared canonical tables.
- Authenticated role: SELECT only, using a simple true read policy where the data is intended to be public to signed-in app users.
- Revoke INSERT, UPDATE, DELETE from anon and authenticated roles.
- No client-side shared writes.
- Privileged ingestion must be server-side only and protected by existing cron authentication or authenticated admin workflow.
- Never expose service-role credentials to the browser.
- Confirm grants and RLS together; RLS alone is not a complete privilege boundary.

## Reconciliation and backfill rules

The current data has one user_id owner in the inspected production tables, but that fact does not prove every field is canonical or every row should be globally exposed.

Before backfill:
1. Compare natural keys across all current owners and source datasets.
2. Detect same-key conflicts field by field.
3. Preserve source_data and source_name for provenance.
4. Preserve existing raw ST/F markers; do not normalize away F or disqualification markers.
5. Retain missing values as NULL rather than filling with guessed values.
6. Keep a reconciliation ledger with source table, source user_id, natural key, decision, conflict fields and batch checkpoint.
7. Backfill only after the staging copy exists and a restore point is confirmed.
8. Compare total rows, distinct natural keys, per-day/per-venue counts, NULL counts, and selected field hashes.
9. Run old and new read paths side by side in staging and compare outputs on representative motor/racer/race queries.

Do not resolve conflicting source rows by latest timestamp alone unless the source's authority and update semantics explicitly support that rule.

## Compatibility sequence

1. Add new canonical tables in staging.
2. Add a dedicated server-side writer for one source domain at a time.
3. Backfill historical rows with resumable checkpoints.
4. Validate parity and data quality.
5. Add a feature-flagged read adapter with default OFF.
6. Run old/new result comparisons without changing the visible app.
7. Enable only in staging for functional tests.
8. Production rollout is a separate approval gate and must include a rollback path to the existing tables and readers.

## Open design decisions (must be resolved before executable migration SQL)

- Whether `historical_motor_daily` is fully reproducible from lane-level canonical history or contains additional source-only facts.
- Whether official payout source rows should retain multiple payout bet types in source_data only or receive normalized child rows later.
- How to migrate the `original_exhibition_collection_checks` status without losing historical check attempts.
- How to represent source freshness and competing source authority for motor/racer history.
- How to preserve account-scoped F incident derivation without reintroducing user_id into canonical public facts.
