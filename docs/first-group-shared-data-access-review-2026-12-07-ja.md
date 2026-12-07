# 共通データ第1グループの閲覧権限・保存状態の最終確認（2026-12-07）

## 調査範囲

本番Supabaseの次の7テーブルについて、件数、RLS（閲覧制限）、閲覧ポリシー、権限、重複防止キーを読み取り確認した。

- historical_weather_entries
- motor_maintenance_source_events
- official_venue_status
- official_series_score_snapshots
- race_odds_cache
- venue_original_exhibition_capabilities
- venue_equipment_generations

**今回の操作はSELECTによる読み取り確認のみ。** 本番DB・開発DB・アプリ・定期処理・公開ブランチへの変更は行っていない。

## 1. 現在の件数

| テーブル | 現在件数 | RLS | 現時点の判断 |
|---|---:|---|---|
| historical_weather_entries | 53,002 | 有効 | 共通データ候補だが、一般利用者の読み取り権限がない |
| motor_maintenance_source_events | 8,526 | 有効 | ログイン利用者の読み取りポリシーあり |
| official_venue_status | 240 | 有効 | 未ログイン・ログイン利用者の読み取りポリシーあり |
| official_series_score_snapshots | 2,169 | 有効 | 未ログイン・ログイン利用者の読み取りポリシーあり |
| race_odds_cache | 658 | 有効 | service_roleのみ権限。一般利用者の直接読み取り不可 |
| venue_original_exhibition_capabilities | 24 | 有効 | ログイン利用者の読み取りポリシーあり。未ログイン利用者のSELECT権限なし |
| venue_equipment_generations | 24 | 有効 | 未ログイン・ログイン利用者の読み取りポリシーあり |

前回の調査資料に記録した件数から増減しているテーブルがある。これは今回の確認時点の実件数を記録したもので、データ移動や修正による変化ではない。定期取得による増加・更新があり得るため、複製直前に再度基準件数を取る。

## 2. 閲覧権限の確認結果

### 一般利用者が読める状態を確認できたもの
- official_venue_status：anon / authenticated向けSELECTポリシーあり。
- official_series_score_snapshots：anon / authenticated向けSELECTポリシーあり。
- venue_equipment_generations：anon / authenticated向けSELECTポリシーあり。
- motor_maintenance_source_events：authenticated向けSELECTポリシーあり。anon向けSELECTは確認できない。
- venue_original_exhibition_capabilities：authenticated向けSELECTポリシーあり。anon向けSELECTは確認できない。

### 一般利用者の直接読み取りを確認できなかったもの
- historical_weather_entries：RLS有効だが、今回の調査でSELECTポリシーが見つからず、anon/authenticatedのSELECT権限も確認できない。現状の一般利用者向け共通データとしては扱えない。
- race_odds_cache：RLS有効。anon/authenticatedのテーブル権限・SELECTポリシーを確認できず、service_role向けの権限が中心。Edge Function等のサーバー経由で利用する設計を前提に、実際の呼び出し経路を別途確認する。

重要：テーブルにデータが入っていることと、アプリ利用者がそのデータを読めることは別。現状の権限のまま全利用者に表示できると判断しない。

## 3. 重複防止キーの確認

| テーブル | 現在の一意キー |
|---|---|
| historical_weather_entries | 日付＋場＋レース番号 |
| motor_maintenance_source_events | 場＋モーター番号＋整備日＋整備内容＋登録番号（NULLは空文字として扱う） |
| official_venue_status | 日付＋場 |
| official_series_score_snapshots | 日付＋場＋選手登録番号 |
| race_odds_cache | 日付＋場＋レース番号＋オッズ種別 |
| venue_original_exhibition_capabilities | 場コード。場名にも一意制約あり |
| venue_equipment_generations | 場コード |

既存の一意キーがあるため、これらのテーブルを別保存先へ複製する必要性は低い。まず既存テーブルをそのまま利用し、アクセス方法・権限・アプリの読み取り経路を確認する方が安全。

## 4. 第1グループの推奨順

### 優先A：現在の共通テーブルをそのまま使う
- official_venue_status
- official_series_score_snapshots
- venue_equipment_generations

共通キーと一般利用者向けSELECTポリシーが確認できた。新しい表へ移すより、アプリ側の参照経路を確認するのが先。現時点でアプリの変更はしない。

### 優先B：ログイン利用者向けの読み取りを確認してから利用
- motor_maintenance_source_events
- venue_original_exhibition_capabilities

authenticated向けの読み取りポリシーがある。実際にアプリのログイン利用者が読めるか、画面でどの処理から参照しているかを確認する。未ログイン利用を許可する必要があるかは、サービス設計に合わせて別途決める。

### 優先C：サーバー経由の読み取りを先に確認
- historical_weather_entries
- race_odds_cache

どちらも一般利用者の直接読み取りを確認できなかった。権限を安易に開放せず、既存Edge Function/API経由の読み取りがあるか、アプリの呼び出し箇所と照合する。サーバー経由で安全に読めるなら、直接公開権限を追加せずに共通利用できる可能性がある。

## 5. 次に必要な読み取り確認

1. 開発アプリの画面・処理が7テーブルを直接読むか、Edge Function経由で読むかを、現在のindex.htmlと関数ソースで照合する。
2. Edge Function経由のものは、ログイン確認・返却項目・利用者間のデータ分離を確認する。
3. ログイン利用者2人相当の権限で、読み取り可能範囲をテストする。ただし本番データや権限は変更しない。
4. アプリが現在読んでいない共通テーブルは、共通化のためだけに無理に接続しない。
5. 読み取り経路と権限が安全だと確認できたテーブルから、共通データ利用の候補として確定する。

## 6. 今回の結論

この7テーブルは、既に共通キーを持つものが多く、今すぐ新しい共通テーブルへコピーする必要はない。

- 開催状況・シリーズ得点・モーター世代は、既存の共通保存先を維持して使う方針が最も安全。
- 整備情報・展示計測可否は、ログイン利用者向け読み取り経路を確認してから利用する。
- 気象・オッズキャッシュは、一般利用者の直接読み取り権限がないため、サーバー経由の既存経路を確認する。権限を安易に公開しない。
- 新規テーブル作成、既存データ複製、RLS変更、Edge Function再配備、アプリ変更は今回行っていない。

現在の開発アプリを守るため、次はアプリの読み取り箇所と各Edge Functionを突き合わせ、既存の共通データがどこから使われているかを読み取りだけで確認する。
