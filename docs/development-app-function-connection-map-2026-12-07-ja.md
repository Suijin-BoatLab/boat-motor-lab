# 開発用アプリの画面・処理接続調査（2026-12-07）

## この調査の目的
開発用アプリを壊さず、画面から呼び出される処理と保存先を整理し、将来「全ユーザー共通データ」と「ユーザー個人データ」を安全に分けるための基礎資料とする。

## 調査範囲・確認方法
- 対象ブランチ：`development`
- 対象ファイル：ルートの `index.html`
- 調査時点のファイル blob SHA：`0517dc4ede40d4240e597e13ec5b8b861489a0ce`
- ファイルサイズ：約793 KB（取得内容 718,826文字）
- `cloudClient.functions.invoke(...)` の呼び出しを検索し、呼び出し先と周辺処理を確認。
- `cloudClient.from(...)` のテーブル参照を抽出。
- Supabase URLは `https://lampwxgrkrxjszmeodls.supabase.co`。つまり現行開発画面はSupabaseの開発ブランチDBではなく、本番プロジェクトに接続している。
- 公開オッズ取得は `/functions/v1/get-race-odds` を直接呼ぶ処理も確認。

## 画面から直接呼び出す処理
ユニークな呼び出し先は13種類（呼び出し箇所は合計20箇所）。

| 処理名 | 画面上の用途（コード上で確認できた範囲） |
|---|---|
| `analyze-race-motors` | 選択レースの機力分析。風向・風速・波高・進入予想を送信 |
| `backfill-race-grade-history` | 2026-01-01から指定日までの一般戦レース格データ補完 |
| `backfill-racer-f-history` | 選手のF履歴を期間指定で一括取得 |
| `collect-original-exhibition` | 対象レースのオリジナル展示・回り足等を取得。複数レースをまとめて呼ぶ箇所あり |
| `enqueue-auto-predictions` | 指定日の開催情報を確認し、自動予想キューへ登録 |
| `get-motor-history` | 期間・場・モーター指定でモーター履歴を取得 |
| `import-motor-history-range` | 指定日範囲のモーター履歴を取り込み |
| `import-racer-history-csv` | 選手履歴CSVをクラウドへ取り込み |
| `import-racer-history-db` | 登録番号と期間を指定して選手別履歴を取得 |
| `run-prediction-backtest` | 指定期間の予想バックテスト |
| `sync-kyoteibiyori-shobugake-data` | ボートレース日和の勝負がけコメント取得 |
| `sync-race-results` | 指定レースの結果・払戻取得 |
| `sync-racer-profiles` | 選手プロフィールを少人数単位で取得・更新 |

### 直接URLで呼び出す処理
- `get-race-odds`：`/functions/v1/get-race-odds` を直接fetch。3連単オッズの取得・再取得処理がある。結果表示後の締切時オッズ表示にも関係するため、今後の接続確認で重要。

## アプリが直接参照している主な保存先
以下は `cloudClient.from(...)` から抽出したテーブル／ビュー名。読み書きの全箇所・条件の完全な監査ではなく、画面接続の一次一覧。

### レース・公式データ／履歴
- `race_records`
- `race_entries`
- `historical_motor_daily`
- `historical_motor_entries`
- `historical_racer_entries`
- `race_payout_results`
- `race_odds_snapshots`
- `official_series_score_snapshots`
- `original_exhibition_collection_checks`
- `venue_equipment_generations`
- `venue_original_exhibition_capabilities`
- `racer_master`
- `racer_f_incidents`
- `racer_f_incidents_enriched`（ビュー）
- `racer_f_period_summary`（ビュー）
- `racer_incident_source_snapshots`
- `racer_shobugake_source_snapshots`

### 個人予想・検証・会員関連
- `auto_prediction_jobs`
- `race_prediction_trials`
- `race_pattern_trials`
- `prediction_method_trials`
- `race_prediction_backtest_runs`
- `suijin_shadow_prediction_trials`
- `point_accounts`
- `point_transactions`
- `suijin_members`
- `suijin_admins`

抽出されたテーブル／ビュー名は27種類。アプリ内の参照は合計112箇所。

## 共通化の設計に関する重要な注意
1. 現在の画面は本番Supabaseへ接続しているため、開発用アプリの操作でも本番側のユーザー別データに触れる可能性がある。今後も本番DBへの変更は、対象・影響・戻し方を確認し、明示承認なしには実行しない。
2. `historical_motor_entries`、`historical_racer_entries`、`racer_master`、`race_payout_results` は現状の画面コードで `user_id` による絞り込みを行う箇所が確認できる。現時点で全ユーザー共通データとして表示されているとは扱わない。
3. `race_prediction_trials`、`race_pattern_trials`、`prediction_method_trials`、`auto_prediction_jobs`、ポイント・会員情報は個人単位の情報として維持する。
4. `race_records`／`race_entries` には個人メモや調整情報が含まれる可能性があるため、テーブル丸ごとの共通化はしない。
5. F情報は公式情報と個人入力が混在する可能性がある。共通化する場合は公式由来のデータだけを分離する。
6. オッズは、画面上の個人スナップショットと、全員共通で参照する締切時オッズを同一扱いにしない。

## 保存済み35本との照合
- 画面から直接呼び出す13種類は、2026-12-07時点の本番稼働Edge Function 35本の保存対象に含まれる。
- `get-race-odds` も保存対象35本に含まれるが、画面からは直接URL呼び出し。
- 35本すべての本番ソースは別ブランチ `archive/live-edge-functions-20261207` に保存し、取得元との内容一致を確認済み。
- 画面から直接呼び出されない残りの関数は、定期処理・内部処理・外部連携などの可能性がある。未使用とは断定しない。次の調査で呼び出し元（スケジュール、他の関数、外部実行）を確認する。

## 今回の変更範囲
- この文書だけを `development` ブランチに追加する。
- `index.html`、画面表示、予想ロジック、DBテーブル、データ、Edge Function実行環境、Supabase接続先は変更しない。
- マイグレーション、デプロイ、データ移動は実施していない。

## 次の安全な調査
1. 画面コード内の各テーブル操作について、SELECT／INSERT／UPDATE／DELETEと `user_id` 条件を個別に一覧化する。
2. 35本のうち画面から直接呼ばれない処理について、スケジュール設定・他関数からの呼び出し・外部起動を読み取り専用で確認する。
3. その後、共通データ候補ごとに「今の保存先」「今の読み込み先」「共通化した場合の分離方法」「個人データへの影響」を整理する。
