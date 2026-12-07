# データの見える範囲・保存操作の安全確認（2026-12-07）

## 調査対象
- 本番Supabaseプロジェクト：`lampwxgrkrxjszmeodls`
- 開発用アプリの現行コード：`development/index.html`
- 今回は読み取り専用SQLとGitHubソース確認のみ。設定変更・データ変更は実施していない。

## 先に結論
現在の構成は、すでに一部の公式情報を全ユーザー共通で読める一方、主要な選手・モーター・レース履歴テーブルはユーザー単位で分離されている。したがって、今ある履歴テーブルをそのまま全員共通に切り替えることはできない。

特に次の点が重要。
- `racer_master`、`historical_racer_entries`、`historical_motor_entries`、`race_payout_results` はRLSで `auth.uid() = user_id` を基本とするユーザー所有設定。
- 開発用アプリの画面コードも、これらのデータを取得する際に `user_id` で絞っている箇所が確認できた。よって、現状の画面は別ユーザーの履歴を共通表示する作りではない。
- 公式共通データとして全ユーザーが読めるポリシーを持つものも存在する（例：`official_venue_status`、`official_series_score_snapshots`、`venue_equipment_generations`、`venue_original_exhibition_capabilities`、`motor_maintenance_source_events`）。
- RLSが有効でも、SELECTポリシーがなく、authenticated向けSELECT権限もないテーブルが複数ある。現状のブラウザー画面から直接読む前提ではない。Edge Functionなどのサーバー側処理を含めて経路を確認する必要がある。
- 現在のビューはすべて `security_invoker=true` を確認。ビュー所有者の権限でRLSをすり抜ける既定動作ではなく、呼び出しユーザー側の権限で参照する設定。

## 1. ユーザーごとに分離されている主要データ
| データ | 現在の保護・画面参照 | 今後の扱い |
|---|---|---|
| `racer_master` | RLSは自分の `user_id` のみ。画面の一覧・検索・性別照合も `user_id` で絞り込み | 公式プロフィールを共通マスターへ分離する候補。現行テーブルはすぐ変更しない |
| `historical_racer_entries` | RLSは自分の `user_id` のみ。選手履歴・コース成績の取得コードも `user_id` を指定 | 共通の公式履歴置き場を別に作る設計候補 |
| `historical_motor_entries` | RLSは自分の `user_id` のみ。展示・モーター履歴の主要取得箇所は `user_id` 指定。一部コードは条件を省略するがRLSが追加防壁 | 公式取得値と個人調整値を分けて共通化候補を作る |
| `historical_motor_daily` | RLSは自分の `user_id` のみ。画面の一部SELECTはuser_id条件を省略するが、RLSで制限 | 個人キャッシュとして扱うか、公式集計を別置きする |
| `race_payout_results` | RLSは自分の `user_id` のみ。画面の結果・払戻取得も `user_id` 指定 | 公式結果・払戻の共通保存先を別にする候補 |
| `race_records` / `race_entries` | RLSは自分のレース・艇データのみ。画面は自分のレースを同期。個人メモ・調整値も含み得る | テーブル丸ごと共通化しない。公式項目だけ分離 |
| `race_odds_snapshots` | 自分の `user_id` のみ。画面は自分のスナップショットを読み書き | 個人スナップショットと全員共通の締切時オッズを区別 |
| `racer_f_incidents` | 自分の `user_id` のみ。画面には手動登録・編集がある | 公式取得Fと手入力Fを分離してから共通化 |
| `racer_incident_source_snapshots` | 自分の `user_id` のみ。画面も自分の取得スナップショットを読む | 公式ソース由来の時系列履歴を別の共通置き場へ |
| `racer_shobugake_source_snapshots` | 自分の `user_id` のみ。画面は自分の勝負がけコメントを読む | 共通化は保存実績と取得経路を再確認してから |

## 2. 現時点ですでに共通で読める主なデータ
| データ | 現在の設定 |
|---|---|
| `official_venue_status` | RLS有効。anon/authenticated向けSELECT許可ポリシー |
| `official_series_score_snapshots` | RLS有効。anon/authenticated向けSELECT許可ポリシー |
| `venue_equipment_generations` | RLS有効。anon/authenticated向けSELECT許可ポリシー |
| `venue_original_exhibition_capabilities` | RLS有効。authenticated向けSELECT許可ポリシー |
| `motor_maintenance_source_events` | RLS有効。authenticated向けSELECT許可ポリシー |

これらは「誰でも更新できる」という意味ではない。今回確認したのは主に読み取り設定。書き込み権限・実際の更新元は別途確認する。

## 3. ブラウザー画面から直接読めない設定のデータ
以下はRLS有効だがポリシーがなく、authenticated向けSELECT権限もないことを確認。
- `historical_weather_entries`
- `race_odds_cache`
- `race_pattern_training_samples`
- `kyoteibiyori_f_source_probe_runs`
- `kyoteibiyori_f_sync_runs`
- `motor_maintenance_source_audit`

これらはブラウザー画面から直接読むための設定ではない。Edge Functionなどのサーバー側処理が利用しているか、書き込み・監査専用かを引き続き調べる。今の状態だけで不具合・脆弱性とは断定しない。

## 4. ビュー（集計表示用データ）の確認
本番public内のビューはすべて `security_invoker=true` を確認した。
対象には以下が含まれる。
- `race_entries_with_racer_f_status`
- `racer_actual_st_by_venue`
- `racer_actual_st_summary`
- `racer_decision_method_stats`
- `racer_f_incidents_enriched`
- `racer_f_incidents_with_status`
- `racer_f_period_summary`
- `racer_f_return_performance`
- `racer_f_return_performance_detail`
- `racer_f_summary`
- `venue_racer_condition_facts`
- `venue_water_condition_facts`

これは良い確認結果。ただし、ビューが参照する元テーブルのRLS・権限・ビュー定義の内容も合わせて維持する必要がある。特に `venue_water_condition_facts` はユーザー所有の `race_records`、`race_entries`、`race_payout_results` を結合するため、現状は全ユーザー横断の共通水面データとは言えない。

## 5. 画面コードで確認した重要な読み書き
- `race_records` はユーザーID付きでupsertし、同期時は自分の行だけ取得。
- `race_entries` は自分のレースIDに紐づく艇データとして保存。
- `race_odds_snapshots` はユーザーID付きで締切時／レース後オッズを保存。
- `racer_f_incidents` は画面から手動登録・休み日程編集があるため、公式共通情報へ丸ごと移さない。
- `original_exhibition_collection_checks` の画面コードはユーザーID条件を明示しないSELECTがあるが、RLSの所有者ポリシーで自分の記録だけに制限される。
- `official_series_score_snapshots` は画面コードにユーザーID条件がなく、共通読み取りポリシーと整合している。

## 6. 画面から呼ぶDB関数（RPC）
`index.html` で確認できたRPC名：
- `get_racer_course_decision_method_stats_6m_pre_race`
- `get_venue_motor_recent_runs`
- `get_venue_motor_stats`
- `suijin_admin_adjust_points`
- `suijin_admin_bulk_adjust_points`

特にモーター集計・選手決まり手集計は、関数内部の権限設定と参照テーブルを確認する必要がある。ポイント調整RPCは管理機能なので一般ユーザー用の共通処理と混ぜない。

## 7. 今回の作業範囲
- 本番DBはSELECTのみ実行。
- 開発用アプリのソースは読み取りのみ。
- RLS、権限、ビュー、データ、Edge Function、接続先、アプリ本体は変更していない。
- ここに記載した権限情報は2026-12-07時点の本番プロジェクトの状態。

## 8. 次に確認すること
1. RPC 5本の定義、EXECUTE権限、SECURITY INVOKER/DEFINER、関数内のユーザーID制限を確認。
2. 画面から直接呼ばれないEdge Functionの起動元（スケジュール、他関数、外部呼び出し）を確認。
3. 共通化候補テーブルの書き込み元について、どの関数が `user_id` を付けて保存するか、公式値と個人入力を区別して一覧化する。
4. その後に初めて、現行開発環境を壊さず共通データを準備する順序を確定する。
