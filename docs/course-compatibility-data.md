# Course compatibility data pipeline

## Purpose
Build a separate dataset for course suitability analysis. This pipeline must not alter saved predictions, tickets, race results, or the existing backtest summary.

## Upstream source
Provider: 艇愛ボートレースDB (https://boatrace-db.jp/)

Documented endpoints:
- `/api/meta/`: coverage and update metadata
- `/api/stadium/NN/course/`: stadium course statistics (NN = 01-24)
- `/api/racer/NNNN/`: racer information and career statistics
- `/api/racer/NNNN/results/`: all racer results as CSV

Provider documentation states that its database is built from official BOAT RACE downloadable race-result, program, and racer-term files. The racer results CSV is the documented route for per-racer race history. The published page describes the venue course endpoint but does not clearly specify its aggregation window; do not assume it is a 12- or 36-month result.

Provider instructions:
- Fetch only a few times per day; persist the response and display the stored copy.
- Display attribution near the data: 「データ提供：艇愛ボートレースDB」 with a link to https://boatrace-db.jp/
- Do not redistribute the provider API response unchanged.
- Check figures against official race announcements.
- Data may change and is not guaranteed error-free.

References:
- Data/API specification: https://boatrace-db.jp/about/data/
- Terms: https://boatrace-db.jp/about/rules/

## Required normalized row contract
Before aggregation, the source adapter must map each CSV row to:
- date: YYYY-MM-DD
- stadiumCode: two-digit venue code 01-24
- racerId: four-digit registration number
- course: actual entry course 1-6 (NOT boat/frame number)
- finish: finish/result code

Do not guess CSV header names or infer actual entry course from boat number. Inspect a real response and confirm the mapping first.

## Aggregation rules
The isolated module at `js/course-compatibility.js` aggregates three views:
- venue × actual course
- racer × actual course (nationwide)
- racer × venue × actual course (local venue)
- 12-month window only for the first release; 36-month analysis is deferred
- starts, wins, and win rate

The first release uses the provider's verified 12-month period for stadium JSON and a matching rolling 12-month window for racer CSV calculations. The date window is calendar-month based and clamps to the last valid day of the target month. Invalid calendar dates are rejected. 36-month analysis is deferred until there is a demonstrated need.

Denominator follows the provider's published definition: include finishes 1-6, S1, S2, F, L1, K1; exclude S0, L0, K0.

## Internal-use policy for BOAT MOTOR LAB

Intended use is internal analysis to improve race-selection and prediction logic. The raw API JSON/CSV and provider tables are not to be exposed or redistributed to app users. Only independently calculated prediction features or internal scores should flow into the prediction engine.

The provider describes API use as free for personal/research purposes and separately gives conditions for displaying data on a website or app. It does not clearly state whether a commercial prediction service may use API-derived internal features without displaying the source data. Therefore:
- Keep the integration disabled for any paid/commercial offering until the provider's permission is confirmed.
- Do not assume that hiding the raw data automatically makes commercial use permitted.
- Preserve source attribution and provenance in internal metadata.
- Do not publish the provider's raw response or reproduce its tables.

## Verified sample: racer 4787 CSV (uploaded 2026-12-02)

The first actual racer-results CSV has now been inspected. Observed schema (UTF-8 with BOM, comma-separated, CRLF):
`日付, 場, R, レース, 開催, グレード(推定), 艇番, コース, ST, ST記号, 着, 結果記号, 決まり手, 展示, モーター, ボート, タイム`.

Confirmed mappings:
- `日付` -> date
- `場` -> venue name (all 24 standard venue names were present)
- `コース` -> actual entry course (1-6); distinct from `艇番`
- `結果記号` -> result code; observed `01`-`06`, `S1`, `S2`, `F`, `S0`, `L0`
- `着` -> numeric placing when available; not populated for all non-finish outcomes
- Racer ID is supplied by the racer-specific endpoint / requested file context, not a CSV column.

Sample file contained 3,129 rows from 2013-11-09 through 2026-12-02, all 24 venues, and no exact duplicate rows. There were 94 rows without a placing and 41 rows without an entry course; all rows with a populated result code had a course. The final 2026-12-02 row had no result yet and must not be counted. Use `結果記号`, not `着`, as the denominator/result classification field.

Important adapter correction: provider finish codes for numeric placings are zero-padded (`01`-`06`), so the aggregation module now normalizes these to `1`-`6` before applying the denominator and win rules.

Limit: this one-racer CSV can validate nationwide course stats and this racer's venue/course stats only. It cannot produce overall venue/course rates across all racers. Those require a complete race-level dataset or the provider's venue endpoint after its payload and time window are verified.

## Actual CSV verification results (racer 4787)

The uploaded sample was reopened and parsed directly from the conversation attachment.
- 3,129 data rows; UTF-8 with BOM; 17 columns.
- 24 venue names; dates 2013-11-09 through 2026-12-02.
- 94 rows have blank `着`; 37 have blank `結果記号`; 41 have blank `コース`. Of rows with a nonblank result code, 4 lack a course. The final 2026-12-02 row is unfinished and excluded.
- No exact duplicate rows were found.
- `結果記号` is used for denominator and win classification. Numeric codes are zero-padded `01`-`06`; observed other codes include `S1`, `S2`, `F`, `S0`, `L0`, and `K0`.

### Recalculated nationwide course results for racer 4787
Reference date 2026-12-01. Windows: 2025-12-01 to 2026-12-01 and 2023-12-01 to 2026-12-01, inclusive.
| Course | 12 months wins/starts | 36 months wins/starts |
|---|---:|---:|
| 1 | 45/55 = 81.8% | 118/153 = 77.1% |
| 2 | 14/43 = 32.6% | 34/118 = 28.8% |
| 3 | 15/45 = 33.3% | 38/118 = 32.2% |
| 4 | 8/40 = 20.0% | 22/115 = 19.1% |
| 5 | 6/47 = 12.8% | 16/120 = 13.3% |
| 6 | 2/31 = 6.5% | 3/116 = 2.6% |

### Racer 4787 at Kiryu (sample only)
| Course | 12 months wins/starts | 36 months wins/starts |
|---|---:|---:|
| 1 | 11/12 = 91.7% | 33/37 = 89.2% |
| 2 | 1/10 = 10.0% | 10/33 = 30.3% |
| 3 | 3/11 = 27.3% | 10/24 = 41.7% |
| 4 | 5/9 = 55.6% | 8/21 = 38.1% |
| 5 | 1/6 = 16.7% | 6/18 = 33.3% |
| 6 | 0/6 = 0.0% | 0/19 = 0.0% |

These are one racer's observations only; local samples are small and must not be treated as stable ability estimates. The adapter uses the actual `コース` column, not `艇番`. The 24-name-to-code map uses the standard BOAT RACE venue-code order.

## Verified stadium JSON sample from Safari screenshot (venue code 01)

A Safari screenshot of `/api/stadium/01/course/` exposed the JSON structure directly (Safari displayed raw JSON, not an error). The visible payload showed:
- `period.from = 2025-12-01`, `period.to = 2026-11-30`
- `courses[]` entries with `course`, `starts`, `win_rate`, `place2_rate`, `place3_rate`
- `kimarite[]` entries with `kimarite`, `wins`, `share`
- `pid`, `venue`, `url`, and `credit` metadata.

The visible six course rows were:
| Course | Starts | Win % | Place 2 % | Place 3 % |
|---|---:|---:|---:|---:|
| 1 | 2,394 | 50.6 | 68.9 | 81.8 |
| 2 | 2,387 | 12.7 | 36.5 | 55.3 |
| 3 | 2,379 | 13.2 | 36.3 | 54.9 |
| 4 | 2,383 | 12.5 | 27.1 | 47.3 |
| 5 | 2,383 | 8.8 | 23.1 | 42.5 |
| 6 | 2,363 | 2.5 | 9.0 | 22.8 |

The screenshot's venue name text was mojibake and is not treated as authoritative. The URL path uses venue code 01; venue mapping is maintained separately. The screenshot proves the endpoint returns a period-labelled one-year aggregate for this sample, but does not prove that the same endpoint supports arbitrary 36-month periods.

A separate adapter at `js/course-compatibility-stadium-json.js` now validates and normalizes this JSON shape while preserving the exact provider period. It does not convert this pre-aggregated dataset into raw rows or mix it into racer-level statistics.

## Validation gates before app integration
1. Confirm the stadium JSON payload and the racer CSV schema (completed for one stadium screenshot and one racer CSV).
2. Confirm date format, finish codes, venue mapping and actual-entry-course field (completed for the sample).
3. Verify 12-month sample aggregation against official results and provider figures.
4. Measure row counts, duplicates, missing fields and date coverage for additional racer samples.
5. Confirm browser CORS access and implement persistent cache behavior.
6. Only then connect the modules to a separate internal analysis layer.
7. Keep prediction scoring unchanged until the analysis has been backtested.

## Current status
- Aggregation module committed separately at `js/course-compatibility.js`.
- Aggregation supports venue/course, racer/nationwide-course, and racer/venue/course views. The initial app integration will use 12 months only; 36-month reporting is deferred.
- The actual racer CSV header and data fields have been inspected from an uploaded sample.
- A separate adapter at `js/course-compatibility-csv.js` now parses the verified CSV format, applies the official 24-venue code map, injects the racer ID supplied by the caller, uses the actual `コース` field, normalizes zero-padded finish codes through the aggregation module, and skips pending/missing-course rows. It is still isolated from the app and prediction scoring.
- A local Node.js parsing check against the uploaded sample produced 3,129 parsed rows: 3,088 accepted, 37 pending rows skipped, 4 rows with result codes but missing course skipped, 0 invalid rows; all 24 venues were recognized.
- The stadium JSON payload structure and its 12-month period were inspected from the Safari screenshot for venue code 01. The remaining 23 venue payloads have not yet been retrieved. The screenshot alone does not verify browser CORS access or automated retrieval.
- Synthetic aggregation unit tests and an actual-sample CSV parsing check have passed. No live API fetch has been completed from this environment.
- An on-demand loader at `js/course-compatibility-loader.js` was added. It requires a caller-supplied persistent cache, reuses each venue/racer response for 24 hours, and deliberately avoids bulk crawling all 24 venues or all racers. It remains isolated and is not wired into the app.
- Provider documentation explicitly states browser direct access is possible and CORS is allowed. The earlier DNS failure was from this assistant's execution environment and does not establish that iPhone/browser access will fail. Browser-side fetch still needs to be tested in the deployed app.
- A GitHub Actions workflow at `.github/workflows/course-compatibility-tests.yml` now runs `node tests/course-compatibility.test.cjs` on relevant pushes and pull requests. The workflow has been committed; its first hosted run has not yet been observed.
- No existing prediction, ticket, or result data was modified.
