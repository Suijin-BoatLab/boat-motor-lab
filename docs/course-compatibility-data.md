# Course compatibility data pipeline

## Purpose
Build a separate dataset for course suitability analysis. This pipeline must not alter saved predictions, tickets, race results, or the existing backtest summary.

## Upstream source
Provider: 艇愛ボートレースDB (https://boatrace-db.jp/)

Documented endpoints:
- `/api/meta/`: coverage and update metadata
- `/api/stadium/NN/course/`: stadium course statistics (NN = 01-24)
- `/api/racer/NNNN/`: racer information
- `/api/racer/NNNN/results/`: racer results CSV

Provider instructions:
- Fetch only a few times per day; persist the response and display the stored copy.
- Display attribution near the data: 「データ提供：艇愛ボートレースDB」 with a link to https://boatrace-db.jp/
- Do not redistribute the provider API response unchanged.
- Check figures against official race announcements.
- Data may change and is not guaranteed error-free.

Reference: https://boatrace-db.jp/about/data/
Terms: https://boatrace-db.jp/about/rules/

## Required normalized row contract
Before aggregation, the source adapter must map each CSV row to:
- date: YYYY-MM-DD
- stadiumCode: two-digit venue code 01-24
- racerId: four-digit registration number
- course: actual entry course 1-6 (NOT boat/frame number)
- finish: finish/result code

Do not guess CSV header names or infer actual entry course from boat number. Inspect a real response and confirm the mapping first.

## Aggregation rules
The isolated module at `js/course-compatibility.js` aggregates:
- venue × actual course
- racer × venue × actual course
- 12-month and 36-month windows
- starts, wins, and win rate

Denominator follows the provider's published definition: include finishes 1-6, S1, S2, F, L1, K1; exclude S0, L0, K0.

## Validation gates before app integration
1. Fetch and inspect one real stadium JSON response and one real racer CSV response.
2. Confirm response schema, encoding, date format, finish codes, stadium code and actual-entry-course field.
3. Verify sample aggregation manually against provider pages / official race results.
4. Measure row counts, duplicate rows, missing fields and date coverage.
5. Only then write a source adapter and a persisted cache.
6. Keep the module isolated until validation passes; do not change prediction scoring yet.

## Current status
- Aggregation module committed separately at `js/course-compatibility.js`.
- Source adapter and live API ingestion are NOT implemented yet because the raw API payload/CSV schema has not yet been inspected.
- No existing prediction or result data was modified.
