# SUIJIN CENTRAL — Application Read/Write Dependency Audit

## Scope
- Audited `index.html` on `migration/shared-data-foundation` (645,311 characters).
- Counted Supabase `.from(...)` call sites and direct `.eq('user_id', cloudUser.id)` filters in the current app client.
- Audited the deployed Edge Function behavior for the original-exhibition collector, racer profile sync, and daily prediction worker.
- This is a source-code inventory, not a runtime test. No live DB, function, cron, or deployment changes were made.

## Browser app table access inventory

Counts below are source call-site counts, not unique functions or query executions.

| Table | `.from()` call sites | Explicit current-user filters | Boundary |
|---|---:|---:|---|
| `racer_master` | 6 | 6 | Shared public racer profile; currently owner-scoped in app |
| `historical_racer_entries` | 8 | 6 | Shared public race history; two call paths already omit owner filter |
| `historical_motor_entries` | 7 | 2 | Shared public motor/race history; several call paths already omit owner filter |
| `race_payout_results` | 5 | 5 | Shared official race outcomes/payouts; currently owner-scoped in app |
| `racer_f_incidents` | 5 | 3 | Source facts should be shared; ownership/derived fields need review |
| `racer_f_incidents_enriched` | 2 | 2 | Derived facts; verify lineage before sharing |
| `racer_incident_source_snapshots` | 2 | 2 | Source snapshots; verify RLS and provenance |
| `racer_shobugake_source_snapshots` | 2 | 2 | Source snapshots; verify RLS and provenance |
| `racer_f_period_summary` | 1 | 1 | Derived public racer stats; verify view security and ownership |
| `official_series_score_snapshots` | 3 | 0 | Already read without user filter |
| `venue_equipment_generations` | 1 | 0 | Already read without user filter |
| `venue_original_exhibition_capabilities` | 1 | 0 | Already read without user filter |
| `historical_motor_daily` | 1 | 0 | Needs ownership/RLS inspection before classification |
| `original_exhibition_collection_checks` | 1 | 0 | Collection monitoring; should become admin-only/shared operational state |
| `race_records` | 5 | 3 | Mixed: race facts vs user-owned race-entry snapshots need separation |
| `race_entries` | 1 | 0 | Linked to race_records; inspect before any sharing |
| `race_odds_snapshots` | 2 | 0 | Current odds history; likely shared fact but retention/permissions need review |
| `racer_f_incidents` etc. | — | — | See individual rows above |

Private prediction/experiment tables remain account-scoped:
- `race_prediction_trials` (14 call sites; 13 current-user filters)
- `race_pattern_trials` (5; 4)
- `prediction_method_trials` (5; 4)
- `suijin_shadow_prediction_trials` (1; 1)
- `auto_prediction_jobs` (10; 2 in source; additional worker-side scoping applies)
- `race_prediction_backtest_runs` (1; 1)

Other account-scoped tables observed include `race_records`, `racer_f_incidents`, `racer_master`, and history/result tables listed above. This is why broad removal of `user_id` filters is unsafe.

## Critical app findings
1. The UI currently applies `cloudUser.id` filters to several public facts. After moving data to shared tables, those filters must be removed only from explicitly classified shared-data queries.
2. `historical_racer_entries` and `historical_motor_entries` already have a mixture of filtered and unfiltered reads. A compatibility layer is required so all screens use one consistent data source.
3. `race_records` and `race_entries` are not safe to globalize as a pair without reviewing their contents and ownership semantics. Keep them private until a clean split between official race facts and user-specific snapshots exists.
4. `racer_master` is used by profile search, individual racer detail, racer history enrichment, gender lookup, and incident screens. It must become a canonical shared profile source consistently across all these screens.
5. The current official venue status fetch uses the REST endpoint without a user filter and is already aligned with a shared read model.

## Edge Function dependencies requiring a coordinated change
- `auto-collect-original-exhibition`: currently picks the most-populated owner partition from `historical_motor_entries`, updates that owner's motor-history rows, and writes collection-check rows with that owner. This must be migrated with the canonical motor-history table, not separately.
- `sync-racer-profiles`: authenticates a caller and reads/updates `racer_master` using that caller's ID. Shared profile refresh should be a server-only/admin-only process; ordinary clients should read profiles, not independently maintain duplicate master datasets.
- `suijin-daily-worker`: its job queue, history lookups, prediction trials, and A/B shadow trials are intentionally scoped to a fixed operator account. Keep this prediction/verification workflow private and admin-controlled; do not turn its outputs into canonical shared facts.
- Other collectors (race results, motor history imports, racer history imports, weather, odds, official series score, venue status, and maintenance) need individual write-target review before deployment. Do not assume all functions use the same ownership strategy.

## Recommended app migration shape
1. Add a single shared-data access layer in the browser app (e.g. `sharedDataClient`) for canonical facts only.
2. Keep the existing `cloudClient` and `cloudUser` requirements for personal predictions, tickets, points, notes, preferences, and private verification history.
3. During compatibility testing, allow the shared-data layer to read from the old owner-scoped tables as a fallback, but never write duplicate rows from the browser.
4. Convert one read domain at a time: racer master, racer history, motor history, then payouts/results, then supporting snapshots.
5. Use a feature flag to switch each read domain independently; record query errors and row-count parity before enabling it for all users.
6. Keep the existing admin pages functional by routing admin-only collection and experiment operations through server-side admin endpoints.

## Not yet safe to implement
- Do not simply delete every `.eq('user_id', cloudUser.id)` filter.
- Do not make `race_records`, prediction trials, points, or collection job tables public.
- Do not change the browser's direct writes to prediction and experiment tables.
- Do not change cron jobs or deployed Edge Functions until a staging project and parity test are available.

## Next technical step
Create the additive shared schema and resumable backfill SQL only after reviewing all current source migrations and the remaining collector functions. Then add a browser compatibility layer that is inert by default until staging parity is proven.
