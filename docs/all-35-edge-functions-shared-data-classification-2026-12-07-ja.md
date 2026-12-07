# 共通データ候補・全35自動処理の保存先一覧（2026-12-07）

## この一覧について
2026-12-07時点で本番に配置されている35個のEdge Functionの保存先・参照先を、GitHubに退避した本番ソースを読み直して確認した一覧。前回までのDB/RLS/RPC監査と合わせ、今後の共通データ化の範囲を確定するための資料。

この作業はソースの読み取りと文書保存のみ。開発アプリ、DB、権限、Edge Function、定期実行、接続先、公開環境には変更を加えていない。

## 1. 共通化の対象候補（公式情報）
| データ | 主な保存先 | 現状 | 将来の扱い |
|---|---|---|---|
| 選手プロフィール | racer_master | user_id付きで利用者別保存 | 登録番号を共通キーにして共通化 |
| 選手の過去成績・コース・ST・決まり手 | historical_racer_entries | user_id付きで利用者別保存 | 日付・場・R・艇を共通キーにして共通化 |
| モーター履歴・展示・直線・回り足 | historical_motor_entries | user_id付きで利用者別保存。公式値と入力・調整値の混在可能性あり | 公式取得値だけ共通化。手入力・調整メモは個人側に分離 |
| レース結果・払戻 | race_payout_results | user_id付きで利用者別保存 | 日付・場・Rを共通キーにして共通化 |
| オリジナル展示収集状況 | original_exhibition_collection_checks | user_id付き | 共通収集状況と利用者別の操作履歴を分ける |
| F情報 | racer_f_incidents / racer_incident_source_snapshots | user_id付き。公式取得と手入力が混ざる可能性あり | 公式ソース由来のみを別の共通保存先へ。手入力は個人側 |
| 斡旋・出走表の消化情報 | racer_shobugake_source_snapshots | user_id付き | 公式取得履歴を共通化する場合、取得時刻を持つ履歴形式を維持 |
| 天候 | historical_weather_entries | user_idなしの共通保存 | 現行共通保存先を再利用。観測時刻と取得時刻を分離 |
| 公式開催状況 | official_venue_status | user_idなしの共通保存 | 現行共通保存先を再利用 |
| 公式シリーズ得点 | official_series_score_snapshots | user_idなしの共通保存 | 現行共通保存先を再利用 |
| モーター整備情報 | motor_maintenance_source_events | user_idなしの共通保存 | 現行共通保存先を再利用。出典・URLを保持 |
| オッズキャッシュ | race_odds_cache | user_idなしの共通キャッシュ | 現行共通キャッシュを再利用。締切時オッズの保存要件は別途確認 |

## 2. 個人用として残すデータ
以下は利用者ごとの予想・購入・入力・権利に関わるため、全ユーザー共通データへ移さない。

- race_records：ユーザーのレース記録、天候・水面の手入力を含む。共通の公式気象観測値と混ぜない。
- race_entries：ユーザーの出走艇メモ、主観評価、プロペラ・部品交換・チルト・体重調整などの個人入力を含む。
- race_odds_snapshots：個人の予想時点オッズ・取得履歴。共通の締切時オッズキャッシュとは分ける。
- auto_prediction_jobs：利用者ごとの自動予想キュー。
- race_prediction_trials / suijin_shadow_prediction_trials：利用者別の予想履歴・比較検証。
- prediction_method_trials / race_pattern_trials：利用者別のロジック・パターン検証履歴。
- race_prediction_backtest_runs、各種ポイント・購入・会員・管理者データ。
- motor_maintenance_events：個人メモ用途のテーブル（現状0件）。
- racer_f_incidents の手入力分、Fや斡旋に関する個人メモ。
- 展示・機力に関する利用者独自の調整値やコメント。

## 3. 全35 Edge Function の保存先・役割一覧
| Edge Function | 主なテーブル／役割 | 共通化上の扱い |
|---|---|---|
| analyze-race-motors | historical_motor_entries、racer_master、historical_racer_entries、racer_f_incidents、race_payout_results、race_records、race_entries、各種分析ビュー | 参照中心。現状は利用者別履歴を参照する経路があり、共通テーブル切替時に分析参照を変更 |
| auto-collect-original-exhibition | original_exhibition_collection_checks、historical_motor_entries | 展示値は公式取得値と個人入力値を分離。収集ログも共通状態と個人操作を分離 |
| auto-import-motor-history | historical_motor_entries、historical_motor_daily | 公式履歴を共通保存へ。日別データの重複・所有者単位処理を整理 |
| auto-sync-race-results | race_payout_results、historical_racer_entries、race_entries | 公式結果・選手成績を共通化。race_entriesへの反映は個人側データとの境界を確認 |
| auto-sync-weather-current | historical_weather_entries | 現行の共通保存先を維持 |
| backfill-original-exhibition | historical_motor_entries、original_exhibition_collection_checks | 公式展示値を共通化。個人入力の上書きを防止 |
| backfill-race-grade-history | historical_racer_entries | 共通の選手履歴へ |
| backfill-race-history | race_payout_results、historical_racer_entries、historical_motor_entries | 公式結果・履歴を共通化。出典と欠損値を維持 |
| backfill-racer-f-history | racer_master、historical_racer_entries | 対象選手抽出が利用者別 racer_master に依存。共通選手マスターへ切替 |
| backfill-weather-history | historical_weather_entries | 現行の共通保存先を維持 |
| collect-official-series-score | official_series_score_snapshots | 現行の共通保存先を維持 |
| collect-original-exhibition | historical_motor_entries、original_exhibition_collection_checks | 公式展示値を共通化。個人入力値を混ぜない |
| enqueue-auto-predictions | auto_prediction_jobs | 個人用。共通化しない |
| get-motor-history | historical_motor_daily | 現状 user_id で絞る読み出し。共通化時に共有履歴参照へ変更 |
| get-race-odds | race_odds_cache | 現行の共通キャッシュを維持 |
| import-motor-history-day | historical_motor_daily | 公式データの共通化を検討。既存の個人単位取り込みの意味を確認 |
| import-motor-history-range | historical_motor_entries、historical_motor_daily | 公式データとCSV/手入力データの由来を区別してから共通化 |
| import-racer-history-csv | historical_racer_entries | CSVの出所・利用者持込データを確認。無条件で公式共通データにしない |
| import-racer-history-db | historical_racer_entries | 取込元の信頼性・出典を確認してから共通化 |
| import-racer-history-public | historical_racer_entries | 公開データ由来を確認し、出典付きで共通化 |
| probe-closing-odds | DB保存先なし（調査・取得確認） | 共通保存の実装ではない |
| probe-kyoteibiyori-f-source | kyoteibiyori_f_source_probe_runs | 取得元調査ログ。運用監査用 |
| probe-motor-maintenance-source | DB保存先なし（ソース確認用） | 共通保存の実装ではない |
| probe-official-series-score | DB保存先なし（ソース確認用） | 共通保存の実装ではない |
| run-prediction-backtest | RPC run_race_prediction_backtest | 検証処理。個人用の予測・検証データ範囲を維持 |
| suijin-daily-enqueue | auto_prediction_jobs | 個人用の予想キュー。現在は固定の処理ユーザーIDを使う箇所があり、マルチユーザー化前に設計確認が必要 |
| suijin-daily-worker | auto_prediction_jobs、race_prediction_trials、suijin_shadow_prediction_trials、historical_racer_entries、historical_motor_entries、prediction_method_trials、race_pattern_trials | 予想履歴・キューは個人用。分析入力の選手・モーター履歴だけ共通参照に変更 |
| sync-kyoteibiyori-f-data | kyoteibiyori_f_sync_runs、racer_f_incidents、racer_incident_source_snapshots | 公式F情報は共通化候補。手入力データと分離 |
| sync-kyoteibiyori-race-f-data | racer_incident_source_snapshots | 公式取得スナップショットを共通化候補。取得時刻・ソースURLを保持 |
| sync-kyoteibiyori-shinsa-data | racer_incident_source_snapshots | 公式審査情報の履歴を共通化候補。上書きではなく時系列保存 |
| sync-kyoteibiyori-shobugake-data | racer_shobugake_source_snapshots | 公式斡旋・消化情報を共通化候補。時系列保存 |
| sync-motor-maintenance | motor_maintenance_source_events、motor_maintenance_source_audit | 現行共通保存先を維持 |
| sync-official-venue-status | official_venue_status | 現行共通保存先を維持 |
| sync-race-results | race_payout_results | 現在は利用者別保存。公式結果を共通化 |
| sync-racer-profiles | racer_master | 現在は利用者別保存。共通選手マスターへ |

## 4. 共通データ化の実施順（現状維持を最優先）
1. 共通データの新しい保存先を追加する。既存テーブルは削除・改名・初期化しない。
2. 公式データだけを新しい共通保存先へ複製する。元データと出典・取得日時を保持する。
3. 新旧の件数、自然キー重複、値の一致、NULL、出典、更新日時を照合する。
4. 開発用アプリに「共通データを読む」切替を追加する場合も、初期値は現行の個人データ参照のままにし、戻せるようにする。
5. 読み出しを段階的に切り替え、予想画面・展示・履歴・集計の結果を比較する。
6. 旧テーブルは十分な検証期間中残す。問題時は読み出し先を戻せるようにする。
7. 全確認後にのみ本番の共通参照へ移す。全ユーザー共通のデータ公開は、権限・出典・個人情報の最終確認後に行う。

## 5. 実装前に解決すべき注意点
- import系関数にはCSV・DB・公開データ取込が含まれる。取込元を調べずに共通化すると、利用者が独自に追加した値を全員に公開する危険がある。
- historical_motor_entries は公式展示値と利用者の入力・調整値が同じ行に入る可能性がある。列単位・出典単位で分ける必要がある。
- F関連は公式情報と手入力が混在しうる。公式取得元の行だけを抽出し、履歴を残す必要がある。
- auto-sync-race-results は共通候補の race_payout_results / historical_racer_entries に加えて、個人用 race_entries も更新する。共通化後も個人の出走表メモを壊さないよう、処理を分割する。
- auto-sync-weather-current と backfill-weather-history は共通テーブルへ書くが、現時点でブラウザ利用者が直接読める権限があるとは限らない。サーバー経由の読み出しと権限を確認する。
- 予想キューの自動処理には固定ユーザーIDの使用が見える。全ユーザー向けサービスとして展開する前に、各ユーザーの権利・会員状態・ポイント・予想対象を個別に扱う設計が必要。
- 公式データの共通化は「user_id条件を外すだけ」では完了しない。重複防止、取得元、更新権限、参照権限、個人データとの分離、復旧方法を一緒に整える。

## 6. 現在の完了状況
- 35本の本番Edge Functionソースは専用GitHubブランチに保存済み。保存したソースは本番取得元と一致確認済み。
- 今回は35本すべてについて、主なテーブル参照先・保存先を一覧化。
- RPCと定期実行の監査記録も作成済み。
- 実際の共通テーブル作成、データ複製、二重書き、RLS変更、アプリ切替、本番反映はまだ行っていない。
- 開発アプリの `index.html`、DBデータ、接続先、定期実行は変更していない。
