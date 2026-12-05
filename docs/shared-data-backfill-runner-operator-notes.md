# Staging backfill runner — operator notes

Runner: `scripts/shared-data-backfill-staging.ts`

## Do not run against production

This runner is for an isolated staging project only. At the time this was prepared, the account had only one Supabase project and that project is live production. Therefore there is currently no valid TARGET project and no run has been performed.

Do not create or use a target project until the owner has reviewed and approved the separate project's organization placement and any recurring cost.

## What the runner does

- Reads the four legacy source tables through the source project's Supabase API.
- Copies only explicitly mapped factual columns; it never copies source `id` or `user_id`.
- Uses natural keys:
  - motor history: date / venue / race / lane
  - racer history: date / venue / race / lane
  - payout results: date / venue / race
  - racer master: registration number
- Processes dated tables one day at a time and pages source reads in batches of 500.
- Writes target rows with conflict-ignore semantics. Existing target keys are not overwritten.
- Reads the target scope back and compares all mapped columns. Missing, extra, duplicate, or differing rows stop the run.
- Saves a local JSON checkpoint after each fully reconciled unit. A failed unit is not marked complete and can be retried.
- Has no delete/update calls against source or target tables.

## Important interpretation of modes

- Default mode is `DRY_RUN`. It performs reads and parity checks only. It expects the target scope to already contain the corresponding rows; it is not a preview of future inserts.
- `APPLY_SHARED_BACKFILL=YES` enables additive target inserts. Use only after staging schema, RLS, credentials and source-to-target mappings have been reviewed.
- After the initial copy, run a fresh delta pass with a new checkpoint and an updated end date. Because source collectors remain active, the initial copy alone is not a final snapshot.

## Required environment variables

- `SOURCE_SUPABASE_URL`
- `SOURCE_SUPABASE_SERVICE_ROLE_KEY`
- `SOURCE_OWNER_USER_ID` — restricts source reads to the intended legacy owner. Required operationally even though the runner can detect duplicate natural keys if omitted.
- `TARGET_SUPABASE_URL`
- `TARGET_SUPABASE_SERVICE_ROLE_KEY`
- Optional: `BACKFILL_FROM` (default `2026-01-01`), `BACKFILL_TO` (default `2026-12-05`), `BACKFILL_CHECKPOINT`.

Never store service-role keys in GitHub, source files, screenshots, or chat. Inject them only into a trusted isolated execution environment.

## Pre-run gates still required

1. Separate staging project provisioned and approved.
2. Additive canonical schema applied to staging only.
3. Confirm the target schema has exactly the mapped columns and natural-key unique constraints.
4. Confirm authenticated browser users are SELECT-only and anonymous users cannot read.
5. Confirm source and target service credentials are scoped to the intended projects.
6. Verify source owner ID and current row counts.
7. Execute a small date-range test first, then compare row counts, keys and every mapped factual field.
8. Only then consider the full historical range.

## Known limitations / required follow-up

- The current runner uses date-unit pagination with deterministic ordering. Since production collectors remain active, this is not a transactionally consistent cross-project snapshot. A final delta pass and whole-scope reconciliation are mandatory.
- Racer master is copied as one logical unit (currently about 1.6k rows), then fully compared.
- The runner stops if target has extra rows in a date scope; investigate these rather than deleting them.
- A source owner filter must be set explicitly for the real run.
- Before first execution, perform a code review against the exact staging schema and test the installed Supabase JS version/Node runtime.
- Do not switch application reads, change Edge Functions, or edit cron schedules as part of running this script.

## Current status

Prepared and committed to `migration/shared-data-foundation`; not executed. No production database, application, Edge Function, or cron change was made.
