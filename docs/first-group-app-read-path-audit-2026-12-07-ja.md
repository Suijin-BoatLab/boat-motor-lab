# 第1グループ共通データのアプリ読み込み経路監査（2026-12-07）

## 調査範囲
- 対象：developmentブランチの index.html（blob SHA: 0517dc4ede40d4240e597e13ec5b8b861489a0ce）
- 既存の全35 Edge Function分類資料、RPC/cron監査資料、保存済み本番ソースを参照。
- アプリ本体・DB・権限・Edge Function・cron・公開環境は変更していない。

## 1. 画面から直接読むことを確認できたデータ

| テーブル | index.html内の読み込み | ログイン条件・用途 |
|---|---|---|
| official_venue_status | REST APIへ直接GET。日付で絞り、場ごとの開催状態マップを作る | apikeyヘッダーで取得。アプリ側コード上、ログイン確認を必須にしていない |
| official_series_score_snapshots | SupabaseクライアントからSELECT。日付・場・選手登録番号等で絞る | 公式得点率ランキング表示・照合。ログイン初期化済みのcloudClientを利用 |
| venue_original_exhibition_capabilities | SupabaseクライアントからSELECT。24場の計測対応状況を取得 | ログイン必須の収集状況画面で利用 |
| venue_equipment_generations | SupabaseクライアントからSELECT。場コードで1件取得 | ログイン済みの過去モーター履歴表示の準備で利用 |

### 重要な発見：official_venue_status
アプリはSupabase REST APIを直接呼び出し、apikeyのみをヘッダーに付けて開催状態を取得している。今回のDB監査ではanon向けSELECTポリシーが確認できたため、現行の呼び出し方式と整合している。アプリから見えるデータは公式開催状態の項目に限定されている。

## 2. 第1グループだが、index.htmlで直接読む箇所が見つからなかったもの

| テーブル | index.html内の直接参照 | 現時点の確認 |
|---|---|---|
| historical_weather_entries | なし | 天候取得関数は存在するが、画面側の個人レース記録 race_records に入力された風・波・気温等と、公式観測履歴テーブルは別経路。Edge Function・RPC経由の参照を続けて確認する |
| race_odds_cache | なし | get-race-oddsをEdge Functionへ直接fetchする。テーブル名を画面コード内に持たず、関数側でキャッシュを扱う構成 |
| motor_maintenance_source_events | なし | 現在の画面から直接読む箇所は未確認。関数は公式整備情報をこのテーブルへ保存する。画面で利用するかは未確定 |

「index.htmlにテーブル名がない」ことは「機能がない」ことを意味しない。Edge Function・RPC・ビュー経由の可能性があるため、未使用と断定しない。

## 3. 画面での個人データとの境界

- race_records / race_entries はユーザー別の記録・主観メモ・調整値を含む。公式の共通気象・展示データと一緒に丸ごと共有しない。
- official_venue_status は開催状態の公式データであり、ユーザーのレースメモとは分離している。
- official_series_score_snapshots は公式得点率データ。画面表示では日付・場・選手登録番号を指定して取得する。
- venue_original_exhibition_capabilities は場ごとの公式計測対応情報。一方、original_exhibition_collection_checksは利用者別の収集記録を含むため、現状のまま全ユーザー共有にしない。
- venue_equipment_generations は場ごとのモーター・ボート交換日マスター。利用者別の過去履歴とは別の共通マスターとして参照している。

## 4. Edge Function側で確認できたこと／未確認

- sync-motor-maintenanceの保存ソースでは、motor_maintenance_source_eventsへuser_idなしで公式整備情報を保存し、既存の一意キーで競合更新する処理を確認した。
- get-race-oddsはアプリからEdge Functionを呼び出すが、今回のdevelopment内ソースパスでは実装ソースを取得できず、キャッシュ読み取り・書き込みの詳細を再確認できていない。既存の35本分類資料にはrace_odds_cacheを扱う関数として記録されているため、接続ありとして扱うが、キャッシュ権限の安全性は未確定。
- auto-sync-weather-current / backfill-weather-history / sync-official-venue-status / collect-official-series-score の本番ソースは、今回試したdevelopment内の通常パスでは取得できなかった。過去の全35本分類・cron監査記録には各処理と保存先が記録されているが、今回そのソース本文を再確認できていないため、詳細なSELECT/INSERT/RLS挙動を新たに断定しない。
- したがって、次の調査では保存済み本番ソースの正確な格納パスを特定し、関数本文とDB権限を突き合わせる必要がある。

## 5. 現時点の判定

### 現行の画面接続が確認できた共通データ
1. official_venue_status
2. official_series_score_snapshots
3. venue_original_exhibition_capabilities
4. venue_equipment_generations

### 関数経由の接続は確認できるが、画面からの直接テーブル参照ではない
1. race_odds_cache（get-race-odds経由）

### 保存先は確認済みだが、画面表示への接続は未確定
1. historical_weather_entries
2. motor_maintenance_source_events

## 6. 次に行う安全な確認
1. 本番ソース保存ブランチの正確なファイル配置を特定し、未取得の関数ソースを再読込する。
2. 各関数の認証チェック、読み書き権限、キャッシュキー、競合時の更新、返却項目を確認する。
3. 画面から利用されていない共通候補を、利用していると誤認して新規接続しない。
4. 必要な読み込み経路が確認できたものだけを、将来の共通データ参照候補として確定する。

## 結論
現時点で、4つの共通マスター／公式情報テーブルが画面から直接読まれていることを確認した。オッズはEdge Function経由。気象履歴と整備情報は保存先が共通でも、画面からの利用経路は未確定。権限変更やテーブル移行は不要で、まず未確認の関数ソースを正確に照合する。
