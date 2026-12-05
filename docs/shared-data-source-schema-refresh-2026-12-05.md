# Read-only source schema and row-count refresh — 2026-12-05

## Scope
Read-only inspection of the live Supabase project. No records or schema were changed. This snapshot supplements the earlier audit and supersedes its row counts where they differ.

## Latest row counts
| Legacy source table | Current rows | Key observation |
|---|---:|---|
| `historical_motor_entries` | 297,866 | `motor_number` is NOT NULL; observed NULL count: 0. `racer_registration_no` observed NULL count: 0. |
| `historical_racer_entries` | 312,736 | `racer_registration_no` is NOT NULL. |
| `race_payout_results` | 52,120 | Race result natural key remains date/venue/race. |
| `racer_master` | 1,662 | Registration number is NOT NULL. |

The earlier audit snapshot reported 312,562 racer rows and 52,091 payout rows. The live totals have since increased by 174 and 29 respectively. This is expected for actively collected data; the staging backfill must therefore use a fresh consistent snapshot and cannot rely on hard-coded row counts.

## Confirmed schema facts
- Motor history: `motor_number` is required; timing, F flags, finish rank, actual course, source name/data, import timestamp and half-lap time are present.
- Racer history: racer registration number is required; result course/rank/ST, F flag, decision method, source metadata, import/create/update timestamps, grade/title/subtitle are present.
- Payout results: combination, payout, popularity, status, source metadata, fetched/create/update timestamps and decision parse fields are present.
- Racer master: registration number is required; class, branch, seen dates, source count, profile JSON and extended profile fields are present.
- `historical_motor_daily` is explicitly per-user and contains a JSON aggregate; keep it out of the initial shared copy.
- `original_exhibition_collection_checks` is explicitly per-user; retain its history and design a separate shared collection status if required.

## Draft alignment
The design-only canonical motor table's required `motor_number` matches the live source constraint and the current observed NULL count of zero. This removes the previously listed uncertainty for the current snapshot, but the preflight must still recheck it at copy time.

The canonical racer-history draft includes grade, title and subtitle fields. The staging implementation must preserve them exactly, along with `updated_at`. The payout draft includes the live result/decision metadata fields. The racer-master draft includes the current profile fields.

## Operational implication
The row counts are moving while collectors run. Staging backfill must record a snapshot boundary and use a final delta pass after the initial bounded batches. It must not pause or modify production cron jobs merely to simplify migration. The final delta pass must be idempotent and must compare factual columns before accepting conflicts.

## Explicit non-actions
No production DDL/DML, no backfill, no trigger edits, no Edge Function deployment, no cron edits, and no app read-path changes were performed.
