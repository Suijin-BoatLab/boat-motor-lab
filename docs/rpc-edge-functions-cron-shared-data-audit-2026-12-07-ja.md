# 共通データ化に向けた RPC・自動収集・定期実行監査（2026-12-07）

## この確認の目的
開発用アプリを壊さず、将来の全ユーザー共通データ化に必要な「集計処理」「自動収集」「定期実行」の現状を確認する。今回は読み取り専用。アプリ、DB、権限、Edge Function、定期実行、接続先、公開設定は変更していない。

## 1. RPC（アプリから呼ばれる集計・操作機能）

### 選手のコース別決まり手集計
- `get_racer_course_decision_method_stats_6m_pre_race(date, registration_numbers)`
- SECURITY DEFINER だが、SQL内で `h.user_id = auth.uid()` を明示している。
- 期間は対象日の6か月前から対象日より前まで。
- 現状は呼び出した本人の `historical_racer_entries` のみ集計する。
- 共通化後は、共通の選手履歴を参照するように変更が必要。現在の本人限定条件を外すだけではなく、共通データの信頼性・期間・対象選手条件を維持すること。

### モーター成績・直近履歴
- `get_venue_motor_recent_runs(...)`
- `get_venue_motor_stats(...)`
- どちらも SECURITY INVOKER（呼び出しユーザーの権限で動く）。
- SQL内に `user_id = auth.uid()` 条件があり、履歴の結合も user_id を一致させている。
- 現状は本人の `historical_motor_entries` と `historical_racer_entries` のみ対象。
- 共通化時は両方の参照先と結合条件を共通データ向けに揃える必要がある。

### ポイント管理
- `suijin_admin_adjust_points` / `suijin_admin_bulk_adjust_points` は公開側の呼び出し口から private 側の処理を呼ぶ構成。
- private側の実処理は SECURITY DEFINER。実行者 `auth.uid()` が `suijin_admins` に登録されているかを確認してからポイントを変更する。
- 個人のポイント・取引履歴に関わるため、共通データ化の対象外。既存の管理者チェックを維持する。今回、関数は実行していない。

## 2. 自動収集・保存処理の主な書き込み先

### 現在、利用者別に保存している主な公式データ
以下の保存処理は、現状の実装では `user_id` を含めて保存・更新している。複数利用者で同じ公式データを共有するには、保存先・重複判定・読み出し先をまとめて設計する必要がある。

- 選手プロフィール：`sync-racer-profiles` → `racer_master`。利用者の racer_master を参照・更新。
- 選手履歴：`auto-sync-race-results`、`backfill-race-history`、各種 import 機能 → `historical_racer_entries`。重複判定は user_id を含むキー。
- レース結果・払戻：`auto-sync-race-results`、`sync-race-results`、`backfill-race-history` → `race_payout_results`。保存・参照に user_id を含む。
- モーター履歴：`auto-import-motor-history`、`import-motor-history-range`、`collect-original-exhibition`、`backfill-original-exhibition` → `historical_motor_entries`。重複判定は user_id を含むキー。
- モーター日別データ：`auto-import-motor-history`、`import-motor-history-day`、`import-motor-history-range` → `historical_motor_daily`。user_id を含めて保存。
- 展示収集チェック：`auto-collect-original-exhibition`、`collect-original-exhibition`、`backfill-original-exhibition` → `original_exhibition_collection_checks`。利用者別に記録。
- F関連：`sync-kyoteibiyori-f-data` は `racer_f_incidents` と `racer_incident_source_snapshots` に user_id を付けて保存。公式情報と手入力が混ざる可能性があるため、現行テーブル全体をそのまま共通化しない。
- 斡旋・出走情報の消化状況：`sync-kyoteibiyori-shobugake-data` → `racer_shobugake_source_snapshots`。user_id を含めて保存。

### すでに共通保存先を使っている主な公式データ
- 現在の天候：`auto-sync-weather-current` → `historical_weather_entries`。user_id なし。
- 天候履歴補完：`backfill-weather-history` → `historical_weather_entries`。user_id なし。
- 公式開催状態：`sync-official-venue-status` → `official_venue_status`。user_id なし。
- 公式シリーズ得点：`collect-official-series-score` → `official_series_score_snapshots`。user_id なし。
- モーター整備情報：`sync-motor-maintenance` → `motor_maintenance_source_events`。user_id なし。監査ログも別テーブル。
- オッズキャッシュ：`get-race-odds` → `race_odds_cache`。user_id なし。
- 展示会場対応表：`venue_original_exhibition_capabilities` 等は共通参照データとして扱われている。

## 3. 定期実行（本番DBの cron.job 読み取り結果）
有効な定期実行を確認。時刻は cron の設定値（UTC）であり、以下の日本時間は UTC+9 換算。今回、定期実行の登録・時刻・処理内容は変更していない。

| 処理 | 設定（UTC） | 日本時間の目安 |
|---|---|---|
| レース結果自動同期 | `*/5 23,0-14 * * *` | 8:00〜23:59、5分ごと |
| オリジナル展示自動収集（通常） | `*/5 23,0-14 * * *` | 8:00〜23:59、5分ごと |
| オリジナル展示自動収集（最終） | `0 14 * * *` | 23:00 |
| 現在天候同期 | `*/10 23,0-14 * * *` | 8:00〜23:59、10分ごと |
| 公式開催状態同期 | `*/5 23,0-14 * * *` | 8:00〜23:59、5分ごと |
| 公式シリーズ得点収集 | `*/5 23,0-14 * * *` | 8:00〜23:59、5分ごと（場を分けて呼び出し） |
| モーター整備情報 | `15 20 * * *` | 5:15 翌日 |
| 競艇日和F情報 | `10 19 * * *` | 4:10 翌日 |
| 競艇日和審査情報 | `20 19 * * *` | 4:20 翌日 |
| 全レース予想キュー登録 | `0 19 * * *` | 4:00 翌日 |
| 予想ワーカー | `*/2 19-23,0-2 * * *` | 4:00〜11:59、2分ごと |
| 前日結果検証ワーカー | `*/2 15 * * *` | 0:00〜0:59、2分ごと |
| 期間限定シャドー検証 | `*/2 19-23,0-14 * * *` | 4:00〜23:59、2分ごと（設定内に日付条件あり） |
| モーター履歴日次取込 | `30 15 * * *` | 0:30 翌日 |

※ cron一覧には上記以外のIDも欠番がある。ここでは取得できた有効ジョブのうち、データ収集・予想処理に関係するものを記載。
※ URLやトークンなどの秘密情報は記録・表示していない。

## 4. 共通化に向けた結論
1. 現行の主要データ取得は、同じ公式情報を利用者ごとに重複保存している部分がある。新しい共通保存先に移すときは、自然キー（例：日付・場・レース・艇、選手登録番号）を使い、user_id を含めない重複判定にする設計が必要。
2. 共通化対象の公式情報と、利用者が入力・調整した情報を分ける。特に F情報、モーター調整・メモ、展示の手入力値は混在させない。
3. RPCの参照先も同時に確認する。テーブルだけ共通化しても、集計が user_id で絞られたままでは全ユーザー共通の数字にならない。
4. すでに共通保存されている天候・開催状態・シリーズ得点・整備情報・オッズキャッシュは、現在の権限とデータ品質を再確認したうえで再利用する。
5. cronの呼び出し先は本番環境に向いている。共通化作業のテストでは本番の定期処理を不用意に変更せず、開発用の安全な検証経路を別に用意する。
6. 現段階は調査・設計準備であり、共通データへの移行・二重書き・画面切替はまだ実施していない。

## 5. 次の安全な作業
- 共通化候補ごとに、全35 Edge Functionの保存先・更新キー・user_idの扱いを一覧化し、未確認の関数を含めて網羅する。
- その後、現行データを残したまま共通保存先へ複製・照合する手順と、問題時に元へ戻す手順を設計する。
- 実際のテーブル作成・データ移行・権限変更・アプリ切替・本番反映は、影響範囲を説明して明示的な承認を得てから行う。
